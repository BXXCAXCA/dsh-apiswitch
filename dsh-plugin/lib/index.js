// The host half of the APISwitch bundle.
//
// It does three things and nothing else:
//   1. registers the `apiswitch` route with the harness model service, backed by
//      the native routing engine (no Python process, no sidecar);
//   2. serves the panel's JSON API on the harness web server;
//   3. keeps the optional loopback OpenAI-compatible endpoint in step with the
//      saved configuration.
//
// Everything lives in ./native/*; this file is only wiring.

import { readFileSync } from 'node:fs'
import { loadConfig, saveConfig, resolveHome, DEFAULT_PROVIDER_ID } from './native/config.js'
import { createEngine } from './native/engine.js'
import { createAdapter } from './native/adapter.js'
import { createGateway } from './native/gateway.js'
import { apiRoutes, sendJson } from './native/api.js'
import { apply as applyProfile, configureProfileHome } from './vendor/dsh-profile-stats.js'

export const name = 'apiswitch-deepseek-harness'
export const inject = ['llm']

const MAX_BODY_BYTES = 2 * 1024 * 1024

let VERSION = '0.0.0'
try {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  if (typeof pkg.version === 'string') VERSION = pkg.version
} catch {
  VERSION = '0.0.0'
}

/** Only same-origin pages may change configuration. */
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string') return site === 'same-origin' || site === 'none'
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin.length > 0) {
    try {
      return new URL(origin).host === req.headers.host
    } catch {
      return false
    }
  }
  // No browser metadata at all: a local tool such as curl. Loopback only.
  return true
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('request body too large'), { code: 'TOO_LARGE' }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * Mount the model route and the panel API.
 *
 * @param ctx - the plugin context
 * @param config - plugin row config: { home?, gatewayPort? }
 */
export async function apply(ctx, config = {}) {
  const home = typeof config?.home === 'string' && config.home.length > 0
    ? config.home
    : resolveHome(process.env)
  const pinnedProvider = (typeof config?.providerId === 'string' && config.providerId.length > 0)
    ? config.providerId
    : DEFAULT_PROVIDER_ID

  let current = (await loadConfig(home)).config
  current.providerId = pinnedProvider
  if (typeof config?.gatewayPort === 'number' && config.gatewayPort > 0) {
    current.gateway.port = config.gatewayPort
  }
  const getConfig = () => current
  const engine = createEngine({ getConfig, home })
  const gateway = createGateway({ engine, getConfig, version: VERSION })
  const adapter = createAdapter({ getConfig, engine, llm: ctx.llm, providerId: pinnedProvider })

  const setConfig = async (next) => {
    next.providerId = pinnedProvider
    const saved = await saveConfig(home, next)
    current = saved
    if (typeof ctx.emit === 'function') ctx.emit('llm/models-updated', pinnedProvider)
    await syncGateway()
    return saved
  }

  /** Bind, rebind or close the loopback endpoint so it matches the config. */
  async function syncGateway() {
    const desired = current.gateway.enabled ? current.gateway.port : -1
    const info = gateway.info()
    if (desired === -1) {
      if (info.running) await gateway.stop()
      return
    }
    if (info.running && (desired === 0 || desired === info.port)) return
    if (info.running) await gateway.stop()
    try {
      await gateway.start(desired)
    } catch (error) {
      // A busy port must not take the plugin down; the panel shows the failure.
      gateway.lastError = String(error?.message ?? error)
    }
  }

  let sessionQuery
  if (typeof ctx.inject === 'function') ctx.inject(['sessionQuery'], (scope) => { sessionQuery = scope.sessionQuery ?? (typeof scope.get === 'function' ? scope.get('sessionQuery') : undefined) })
  else sessionQuery = ctx.sessionQuery ?? (typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined)

  const apiContext = {
    getSessionQuery: () => sessionQuery,
    home,
    getConfig,
    setConfig,
    routerState: engine.state,
    llm: ctx.llm,
    providerId: pinnedProvider,
    gatewayInfo: () => gateway.info(),
    onConfigChanged: () => {
      /* syncGateway already ran inside setConfig */
    }
  }

  if (ctx.llm !== undefined && typeof ctx.llm.registerAdapter === 'function') {
    // The runtime binds this registration to the plugin's own lifecycle.
    ctx.llm.registerAdapter([pinnedProvider], adapter)
  }

  const routes = apiRoutes(apiContext)
  const wrap = (route) => async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.method !== route.method) {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed', allow: route.method })
        return
      }
      if (route.method !== 'GET' && !sameOrigin(req)) {
        sendJson(res, 403, { ok: false, error: 'cross-origin-blocked' })
        return
      }
      let body
      if (route.method !== 'GET') {
        let text
        try {
          text = await readBody(req)
        } catch {
          sendJson(res, 413, { ok: false, error: 'body-too-large' })
          return
        }
        if (text.trim().length === 0) {
          body = undefined
        } else {
          try {
            body = JSON.parse(text)
          } catch {
            sendJson(res, 400, { ok: false, error: 'invalid-json' })
            return
          }
        }
      }
      await route.handler(req, res, route.method === 'GET' ? url : body)
    } catch (error) {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'internal', message: String(error?.message ?? error) })
      } else {
        res.end()
      }
    }
  }

  const mount = (web) => {
    const webServer = web?.webServer ?? (typeof web?.get === 'function' ? web.get('webServer') : undefined)
    if (webServer === undefined || typeof webServer.register !== 'function') return
    for (const route of routes) {
      web.effect(() => webServer.register({ kind: 'exact', path: route.path, handler: wrap(route) }), 'apiswitch: ' + route.path)
    }
  }

  const mountProfile = (scope) => {
    const webServer = scope?.webServer ?? (typeof scope?.get === 'function' ? scope.get('webServer') : undefined)
    const sessions = scope?.sessionQuery ?? (typeof scope?.get === 'function' ? scope.get('sessionQuery') : undefined)
    if (!webServer || !sessions || typeof scope?.effect !== 'function') return
    configureProfileHome(home)
    applyProfile({ webServer, sessionQuery: sessions, effect: scope.effect.bind(scope), get: typeof scope.get === 'function' ? scope.get.bind(scope) : () => undefined })
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer', 'sessionQuery'], (scope) => { mountProfile(scope) })
    ctx.inject(['webServer'], (web) => mount(web))
  } else if (typeof ctx.get === 'function' && ctx.get('webServer') !== undefined) {
    mount(ctx)
    mountProfile(ctx)
  }

  ctx.effect(() => () => gateway.stop(), 'apiswitch: loopback endpoint')
  await syncGateway()
}
