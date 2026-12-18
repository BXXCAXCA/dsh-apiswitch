// APISwitch native configuration store.
//
// Everything the native engine needs lives in one JSON document under the
// plugin data directory. There is no database and no Python process: the file
// is small, human editable, and rewritten atomically after every change.

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const CONFIG_VERSION = 1

/** Default provider id exposed to the harness model picker. */
export const DEFAULT_PROVIDER_ID = 'apiswitch'

/**
 * Resolve the data directory for the native engine.
 *
 * APISWITCH_HOME wins, then the harness home (DSH_HOME or ~/.dsh), so an
 * installation keeps its providers next to the rest of its harness state.
 */
export function resolveHome(env = process.env, platform = process.platform) {
  const explicit = env.APISWITCH_HOME || env.APISWITCH_DATA_DIR
  if (explicit && explicit.trim().length > 0) return path.resolve(explicit.trim())
  const dshHome = env.DSH_HOME
  if (dshHome && dshHome.trim().length > 0) return path.join(dshHome.trim(), 'apiswitch')
  const base = platform === 'win32'
    ? env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    : env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
  return path.join(base, 'APISwitchDeepSeekHarness', 'native')
}

/** Absolute path of the configuration document inside `home`. */
export function configPath(home) {
  return path.join(home, 'config.json')
}

/** Absolute path of the append-only request log inside `home`. */
export function logPath(home) {
  return path.join(home, 'requests.jsonl')
}

/** A provider record with every optional field filled in. */
function normalizeProvider(raw, index) {
  const id = typeof raw?.id === 'string' ? raw.id.trim() : ''
  if (id.length === 0) throw new Error(`provider #${index + 1} is missing an id`)
  const dshProvider = typeof raw?.dshProvider === 'string' ? raw.dshProvider.trim() : ''
  const baseUrl = typeof raw?.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/, '') : ''
  if (!dshProvider && !/^https?:\/\//.test(baseUrl)) throw new Error(`provider "${id}" needs an http(s) baseUrl`)
  const models = Array.isArray(raw?.models) ? raw.models : []
  return {
    id,
    ...(dshProvider ? { dshProvider } : {}),
    label: typeof raw?.label === 'string' && raw.label.trim().length > 0 ? raw.label.trim() : id,
    baseUrl,
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '',
    apiKeyEnv: typeof raw?.apiKeyEnv === 'string' ? raw.apiKeyEnv.trim() : '',
    headers: isPlainObject(raw?.headers) ? { ...raw.headers } : {},
    enabled: raw?.enabled !== false,
    internalOnly: raw?.internalOnly === true,
    timeoutMs: positiveInt(raw?.timeoutMs, 120000),
    models: models.map((model, position) => normalizeModel(model, id, position))
  }
}

function normalizeModel(raw, providerId, index) {
  const id = typeof raw?.id === 'string' ? raw.id.trim() : ''
  if (id.length === 0) throw new Error(`provider "${providerId}" model #${index + 1} is missing an id`)
  return {
    id,
    label: typeof raw?.label === 'string' && raw.label.trim().length > 0 ? raw.label.trim() : id,
    contextWindow: positiveInt(raw?.contextWindow, 0),
    maxTokens: positiveInt(raw?.maxTokens, 0),
    ...(Array.isArray(raw?.reasoningEfforts) ? {
      reasoningEfforts: [...new Set(raw.reasoningEfforts.filter((effort) => typeof effort === 'string').map((effort) => effort.trim()).filter(Boolean))]
    } : {}),
    enabled: raw?.enabled !== false
  }
}

/** A unified model plus its ordered upstream candidates. */
function normalizeUnified(raw, index, providerIds) {
  const id = typeof raw?.id === 'string' ? raw.id.trim() : ''
  if (id.length === 0) throw new Error(`unified model #${index + 1} is missing an id`)
  const candidates = Array.isArray(raw?.candidates) ? raw.candidates : []
  if (candidates.length === 0) throw new Error(`unified model "${id}" needs at least one candidate`)
  return {
    id,
    label: typeof raw?.label === 'string' && raw.label.trim().length > 0 ? raw.label.trim() : id,
    enabled: raw?.enabled !== false,
    strategy: raw?.strategy === 'round-robin' ? 'round-robin' : 'priority',
    contextWindow: positiveInt(raw?.contextWindow, 0),
    maxTokens: positiveInt(raw?.maxTokens, 0),
    candidates: candidates.map((candidate, position) => {
      const provider = typeof candidate?.provider === 'string' ? candidate.provider.trim() : ''
      const model = typeof candidate?.model === 'string' ? candidate.model.trim() : ''
      if (provider.length === 0 || model.length === 0) {
        throw new Error(`unified model "${id}" candidate #${position + 1} needs provider and model`)
      }
      if (providerIds !== undefined && !providerIds.has(provider)) {
        throw new Error(`unified model "${id}" references unknown provider "${provider}"`)
      }
      return { provider, model }
    })
  }
}

export function defaultConfig() {
  return {
    version: CONFIG_VERSION,
    providerId: DEFAULT_PROVIDER_ID,
    displayName: 'APISwitch',
    gateway: { enabled: true, port: 0, token: '' },
    routing: { cooldownMs: 30000, failureThreshold: 2 },
    providers: [],
    unifiedModels: []
  }
}

/** Validate and fill in a configuration document. Throws on anything unusable. */
export function normalizeConfig(raw) {
  const base = defaultConfig()
  const providers = (Array.isArray(raw?.providers) ? raw.providers : []).map(normalizeProvider)
  const seen = new Set()
  for (const provider of providers) {
    if (seen.has(provider.id)) throw new Error(`duplicate provider id "${provider.id}"`)
    seen.add(provider.id)
  }
  const unifiedModels = (Array.isArray(raw?.unifiedModels) ? raw.unifiedModels : [])
    .map((entry, index) => normalizeUnified(entry, index, seen))
  const unifiedSeen = new Set()
  for (const model of unifiedModels) {
    if (unifiedSeen.has(model.id)) throw new Error(`duplicate unified model id "${model.id}"`)
    unifiedSeen.add(model.id)
  }
  return {
    version: CONFIG_VERSION,
    providerId: typeof raw?.providerId === 'string' && raw.providerId.trim().length > 0
      ? raw.providerId.trim()
      : base.providerId,
    displayName: typeof raw?.displayName === 'string' && raw.displayName.trim().length > 0
      ? raw.displayName.trim()
      : base.displayName,
    gateway: {
      enabled: raw?.gateway?.enabled !== false,
      port: positiveInt(raw?.gateway?.port, 0),
      token: typeof raw?.gateway?.token === 'string' ? raw.gateway.token.trim() : ''
    },
    routing: {
      cooldownMs: clamp(positiveInt(raw?.routing?.cooldownMs, base.routing.cooldownMs), 0, 3600000),
      failureThreshold: clamp(positiveInt(raw?.routing?.failureThreshold, base.routing.failureThreshold), 1, 20)
    },
    providers,
    unifiedModels
  }
}

/** Read the configuration, creating a default document when absent. */
export async function loadConfig(home) {
  const file = configPath(home)
  let text
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    const fresh = defaultConfig()
    return { config: fresh, file, created: true, text: JSON.stringify(fresh, null, 2) }
  }
  const parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
  return { config: normalizeConfig(parsed), file, created: false, text }
}

/** Write the configuration atomically with owner-only permissions. */
export async function saveConfig(home, config) {
  const normalized = normalizeConfig(config)
  const file = configPath(home)
  await fs.mkdir(home, { recursive: true, mode: 0o700 })
  const body = JSON.stringify(normalized, null, 2) + '\n'
  const temporary = file + '.' + process.pid + '.tmp'
  await fs.writeFile(temporary, body, { encoding: 'utf8', mode: 0o600 })
  await fs.rename(temporary, file)
  return normalized
}

/** Copy safe for a browser: no secrets ever leave the host through this shape. */
export function redactConfig(config) {
  return {
    ...config,
    gateway: {
      enabled: config.gateway.enabled,
      port: config.gateway.port,
      hasToken: config.gateway.token.length > 0
    },
    providers: config.providers.map(({ apiKey, headers, ...rest }) => ({
      ...rest,
      hasApiKey: apiKey.length > 0,
      hasHeaders: Object.keys(headers ?? {}).length > 0
    }))
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positiveInt(value, fallback) {
  const number = typeof value === 'number' ? value : Number.parseInt(value, 10)
  return Number.isFinite(number) && number >= 0 ? Math.trunc(number) : fallback
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value))
}
