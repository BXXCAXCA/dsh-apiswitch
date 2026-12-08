// The plugin's browser-facing API.
//
// Every route is same-origin guarded by the host wiring and speaks JSON. No
// route ever returns an upstream API key: configuration goes out through
// `redactConfig`, and probe answers carry only model ids.

import { normalizeConfig, redactConfig } from './config.js'
import { modelCatalog, hasUpstream } from './models.js'
import { diagnostics } from './routing.js'
import { readRecords, summarize } from './logs.js'
import { listUpstreamModels } from './openai.js'

/** Route table: exact paths, one handler signature for the host to register. */
export function apiRoutes(context) {
  return [
    { method: 'GET', path: '/api/apiswitch/state', handler: (req, res) => state(context, res) },
    { method: 'PUT', path: '/api/apiswitch/config', handler: (req, res, body) => replaceConfig(context, res, body) },
    { method: 'GET', path: '/api/apiswitch/logs', handler: (req, res, url) => logs(context, res, url) },
    { method: 'POST', path: '/api/apiswitch/discover', handler: (req, res, body) => discover(context, res, body) },
    { method: 'POST', path: '/api/apiswitch/probe', handler: (req, res, body) => probe(context, res, body) }
  ]
}

async function state(context, res) {
  const config = await context.getConfig()
  let totals = null
  try {
    totals = summarize(await readRecords(context.home, 500))
  } catch {
    totals = null
  }
  sendJson(res, 200, {
    ok: true,
    config: redactConfig(config),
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
