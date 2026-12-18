// The plugin's browser-facing API.
//
// Every route is same-origin guarded by the host wiring and speaks JSON. No
// route ever returns an upstream API key: configuration goes out through
// `redactConfig`, and probe answers carry only model ids.

import { normalizeConfig, redactConfig } from './config.js'
import { modelCatalog, hasUpstream } from './models.js'
import { diagnostics } from './routing.js'
import { readRecords, readRetainedRecords, summarize, summarizeUsage } from './logs.js'
import { listUpstreamModels } from './openai.js'
import { sessionDetails } from './session-details.js'
import { dshProviderUrl } from './dsh-provider-url.js'

/** Route table: exact paths, one handler signature for the host to register. */
export function apiRoutes(context) {
  return [
    { method: 'GET', path: '/api/apiswitch/state', handler: (req, res) => state(context, res) },
    { method: 'PUT', path: '/api/apiswitch/config', handler: (req, res, body) => replaceConfig(context, res, body) },
    { method: 'GET', path: '/api/apiswitch/logs', handler: (req, res, url) => logs(context, res, url) },
    { method: 'GET', path: '/api/apiswitch/session-details', handler: (req, res, url) => details(context, res, url) },
    { method: 'GET', path: '/api/apiswitch/stats', handler: (req, res, url) => stats(context, res, url) },
    { method: 'POST', path: '/api/apiswitch/discover', handler: (req, res, body) => discover(context, res, body) },
    { method: 'POST', path: '/api/apiswitch/probe', handler: (req, res, body) => probe(context, res, body) },
    { method: 'POST', path: '/api/apiswitch/copy-provider', handler: (req, res, body) => copyProvider(context, res, body) },
    { method: 'POST', path: '/api/apiswitch/import-dsh', handler: (req, res) => importDsh(context, res) }
  ]
}

async function details(context, res, url) {
  const query = context.getSessionQuery?.()
  if (!query) return sendJson(res, 200, { ok: true, available: false, direct: [], relay: [] })
  const now = Date.now()
  if (url?.searchParams?.get('refresh') === '1' || !context.detailsCache || now - context.detailsCache.time > 30000) {
    const records = await readRetainedRecords(context.home)
    const result = await sessionDetails(query, records, context.providerId)
    context.detailsCache = { time: now, result }
  }
  sendJson(res, 200, { ok: true, ...context.detailsCache.result })
}

async function stats(context, res, url) {
  const requested = url?.searchParams?.get('range') ?? 'all'
  if (!['today', 'week', 'month', 'all', 'custom'].includes(requested)) {
    sendJson(res, 400, { ok: false, error: 'invalid-range' })
    return
  }
  let bounds
  let from
  let to
  if (requested === 'custom') {
    from = url.searchParams.get('from')
    to = url.searchParams.get('to')
    const parseDate = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return undefined
      const [year, month, day] = value.split('-').map(Number)
      const date = new Date(year, month - 1, day)
      if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined
      return date
    }
    const start = parseDate(from)
    const end = parseDate(to)
    if (!start || !end || start > end) {
      sendJson(res, 400, { ok: false, error: 'invalid-date-range' })
      return
    }
    end.setDate(end.getDate() + 1)
    bounds = { start: start.getTime(), end: end.getTime() }
  }
  const records = await readRetainedRecords(context.home)
  sendJson(res, 200, { ok: true, range: requested, ...(requested === 'custom' ? { from, to } : {}), summary: summarizeUsage(records, requested, Date.now(), bounds) })
}

async function copyProvider(context, res, body) {
  const sourceId = typeof body?.providerId === 'string' ? body.providerId : ''
  const current = await context.getConfig()
  const source = current.providers.find((provider) => provider.id === sourceId)
  if (!source) return sendJson(res, 404, { ok: false, error: 'provider-not-found' })
  const ids = new Set(current.providers.map((provider) => provider.id))
  const base = source.id + '-copy'
  let id = base
  for (let n = 2; ids.has(id); n++) id = base + '-' + n
  const inheritedUrl = source.baseUrl || (source.dshProvider ? await dshProviderUrl(source.dshProvider, { llm: context.llm }) : '')
  const copy = { ...source, id, label: source.label + ' (副本)', internalOnly: true, baseUrl: inheritedUrl,
    headers: { ...source.headers }, models: source.models.map((model) => ({ ...model })) }
  const saved = await context.setConfig({ ...current, providers: [...current.providers, copy] })
  if (context.onConfigChanged !== undefined) context.onConfigChanged(saved)
  sendJson(res, 200, { ok: true, providerId: id, config: redactConfig(saved) })
}

async function importDsh(context, res) {
  const llm = context.llm
  if (typeof llm?.listProviders !== 'function' || typeof llm?.listModels !== 'function') {
    sendJson(res, 503, { ok: false, error: 'dsh-catalog-unavailable' })
    return
  }
  const current = await context.getConfig()
  const providers = current.providers.slice()
  const skipped = []
  let imported = 0
  let models = 0
  for (const entry of await llm.listProviders()) {
    if (!entry?.id || entry.id === context.providerId) continue
    let catalog
    try { catalog = await llm.listModels(entry.id) } catch { skipped.push(entry.id); continue }
    const items = (Array.isArray(catalog) ? catalog : []).filter((item) => typeof item?.id === 'string' && item.id.length > 0)
    if (items.length === 0) continue
    let existing = providers.find((p) => p.dshProvider === entry.id && !p.internalOnly)
    if (!existing) {
      const id = 'dsh-' + encodeURIComponent(entry.id).replaceAll('%', '_')
      if (providers.some((p) => p.id === id)) { skipped.push(entry.id); continue }
      existing = { id, dshProvider: entry.id, label: entry.name || entry.id, models: [] }
      providers.push(existing)
    }
    const mergedModels = existing.models.map((model) => ({ ...model }))
    const modelIndexes = new Map(mergedModels.map((model, index) => [model.id, index]))
    const added = []
    for (const item of items) {
      let info
      if (typeof llm.resolveModelInfo === 'function') {
        try {
          info = await llm.resolveModelInfo(entry.id, item.id)
        } catch {
          // Keep the imported model usable; its context window can be entered manually.
        }
      }
      const contextWindow = positiveContextWindow(info?.context?.contextWindow ?? item?.context?.contextWindow ?? item?.contextWindow)
      const efforts = (info?.reasoning ?? item?.reasoning)?.efforts
      const metadata = {
        label: info?.name || item.name || item.id,
        ...(contextWindow > 0 ? { contextWindow } : {}),
        ...(Array.isArray(efforts) ? { reasoningEfforts: efforts.map((effort) => effort.id) } : info ? { reasoningEfforts: [] } : {})
      }
      const existingIndex = modelIndexes.get(item.id)
      if (existingIndex !== undefined) {
        mergedModels[existingIndex] = { ...mergedModels[existingIndex], ...metadata }
        continue
      }
      modelIndexes.set(item.id, mergedModels.length)
      const model = { id: item.id, ...metadata }
      mergedModels.push(model)
      added.push(model)
    }
    const index = providers.indexOf(existing)
    providers[index] = { ...existing, label: entry.name || entry.id, models: mergedModels }
    imported++
    models += added.length
  }
  if (imported > 0) {
    const saved = await context.setConfig({ ...current, providers })
    context.onConfigChanged?.(saved)
  }
  sendJson(res, 200, { ok: true, providers: imported, models, skipped })
}

function positiveContextWindow(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0
}

async function state(context, res) {
  const config = await context.getConfig()
  let totals = null
  try {
    totals = summarize(await readRecords(context.home, 500))
  } catch {
    totals = null
  }
  const safeConfig = redactConfig(config)
  await Promise.all(safeConfig.providers.map(async (provider) => {
    if (provider.internalOnly && provider.dshProvider && !provider.baseUrl) provider.suggestedBaseUrl = await dshProviderUrl(provider.dshProvider, { llm: context.llm })
  }))
  sendJson(res, 200, {
    ok: true,
    config: safeConfig,
    catalog: modelCatalog(config),
    hasUpstream: hasUpstream(config),
    health: diagnostics(context.routerState),
    gateway: typeof context.gatewayInfo === 'function' ? context.gatewayInfo() : null,
    totals
  })
}

async function replaceConfig(context, res, body) {
  if (body === undefined || body === null || typeof body !== 'object') {
    sendJson(res, 400, { ok: false, error: 'config-required' })
    return
  }
  let next
  try {
    next = normalizeConfig(body)
  } catch (error) {
    sendJson(res, 400, { ok: false, error: 'invalid-config', message: String(error?.message ?? error) })
    return
  }
  // A client never sends keys back; keep the secrets of providers it kept.
  const previous = await context.getConfig()
  const incoming = new Map(next.providers.map((provider) => [provider.id, provider]))
  next.providers = next.providers.map((provider) => {
    const old = previous.providers.find((entry) => entry.id === provider.id)
    if (old === undefined) return provider
    return {
      ...provider,
      apiKey: provider.apiKey.length > 0 ? provider.apiKey : old.apiKey,
      apiKeyEnv: provider.apiKeyEnv.length > 0 ? provider.apiKeyEnv : old.apiKeyEnv,
      headers: Object.keys(provider.headers).length > 0 ? provider.headers : old.headers
    }
  })
  // The token never round-trips through the browser; an empty one means keep.
  if (next.gateway.token.length === 0) next.gateway.token = previous.gateway.token
  const saved = await context.setConfig(next)
  if (context.onConfigChanged !== undefined) context.onConfigChanged(saved)
  sendJson(res, 200, { ok: true, config: redactConfig(saved), catalog: modelCatalog(saved) })
}

async function logs(context, res, url) {
  const requested = Number.parseInt(url?.searchParams?.get('limit') ?? '200', 10)
  const limit = Number.isFinite(requested) ? Math.min(1000, Math.max(1, requested)) : 200
  let records = []
  try {
    records = await readRecords(context.home, limit)
  } catch {
    records = []
  }
  sendJson(res, 200, { ok: true, records: records.reverse(), summary: summarize(records) })
}

async function discover(context, res, body) {
  const config = await context.getConfig()
  const id = typeof body?.providerId === 'string' ? body.providerId : ''
  const provider = config.providers.find((entry) => entry.id === id)
  if (provider === undefined) {
    sendJson(res, 404, { ok: false, error: 'unknown-provider', message: `no provider with id "${id}"` })
    return
  }
  try {
    const models = await listUpstreamModels(provider)
    sendJson(res, 200, { ok: true, models })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: String(error?.code ?? 'ERROR'), message: String(error?.message ?? error) })
  }
}

/** Probe a draft provider record without saving it. */
async function probe(context, res, body) {
  let draft
  try {
    draft = normalizeConfig({
      providers: [{
        id: typeof body?.provider?.id === 'string' && body.provider.id.length > 0 ? body.provider.id : 'probe',
        baseUrl: body?.provider?.baseUrl,
        apiKey: body?.provider?.apiKey,
        apiKeyEnv: body?.provider?.apiKeyEnv,
        headers: body?.provider?.headers,
        timeoutMs: 20000,
        models: [{ id: 'probe' }]
      }]
    }).providers[0]
  } catch (error) {
    sendJson(res, 400, { ok: false, error: 'invalid-provider', message: String(error?.message ?? error) })
    return
  }
  const saved = await context.getConfig()
  const existing = saved.providers.find((entry) => entry.id === draft.id)
  if (draft.apiKey.length === 0 && existing !== undefined) draft.apiKey = existing.apiKey
  try {
    const models = await listUpstreamModels(draft)
    sendJson(res, 200, { ok: true, models })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: String(error?.code ?? 'ERROR'), message: String(error?.message ?? error) })
  }
}

/** Minimal JSON responder used by every route. */
export function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(text)
}
