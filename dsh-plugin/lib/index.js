/**
 * APISwitch for DeepSeek Harness - host half.
 *
 * Owns the loopback gateway lifecycle and exposes same-origin routes the
 * browser half talks to:
 *   GET  /api/apiswitch/status   gateway state (port, webUrl, baseUrl, roots)
 *   POST /api/apiswitch/start    run scripts/start-plugin.ps1
 *   POST /api/apiswitch/stop     run scripts/stop-plugin.ps1
 *   POST /api/apiswitch/connect  run scripts/connect-harness.ps1 -Workspace <path>
 *   GET  /api/apiswitch/models   proxied /v1/models (the token never leaves the host)
 *
 * The token file is read here and never serialized into a response body.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'apiswitch-deepseek-harness'
export const inject = ['webServer']

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url))
const STATUS_PATH = '/api/apiswitch/status'
const START_PATH = '/api/apiswitch/start'
const STOP_PATH = '/api/apiswitch/stop'
const CONNECT_PATH = '/api/apiswitch/connect'
const MODELS_PATH = '/api/apiswitch/models'

const HEALTH_TIMEOUT_MS = 2000
const START_TIMEOUT_MS = 240000
const STOP_TIMEOUT_MS = 60000
const CONNECT_TIMEOUT_MS = 60000
const DEFAULT_PORT = 8080

/** Data root that start-plugin.ps1 writes runtime.json and harness.token into. */
function dataRoot(config) {
  const explicit = config && typeof config.dataDir === 'string' ? config.dataDir.trim() : ''
  if (explicit) return path.resolve(explicit)
  if (process.env.APISWITCH_DATA_DIR) return path.resolve(process.env.APISWITCH_DATA_DIR)
  const base = process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
  return path.join(base, 'APISwitchDeepSeekHarness')
}

function readJsonFile(file) {
  try {
    // PowerShell's `Set-Content -Encoding utf8` writes a BOM on Windows PowerShell 5.1,
    // which JSON.parse rejects. Strip it so the runtime record is readable either way.
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    return JSON.parse(text)
  } catch {
    return null
  }
}

function readToken(config) {
  try {
    const value = fs.readFileSync(path.join(dataRoot(config), 'harness.token'), 'utf8').trim()
    return value || ''
  } catch {
    return ''
  }
}

/** A directory qualifies when its scripts and backend package are both present. */
function isPluginRoot(dir) {
  if (!dir) return false
  try {
    return fs.existsSync(path.join(dir, 'scripts', 'start-plugin.ps1')) &&
      fs.existsSync(path.join(dir, 'backend', 'apiswitch'))
  } catch {
    return false
  }
}

function findPluginRoot(config, runtime) {
  const candidates = []
  const configured = config && typeof config.root === 'string' ? config.root.trim() : ''
  if (configured) candidates.push(configured)
  if (process.env.APISWITCH_PLUGIN_ROOT) candidates.push(process.env.APISWITCH_PLUGIN_ROOT)
  if (runtime && typeof runtime.plugin_root === 'string') candidates.push(runtime.plugin_root)
  // Installed from a checkout? lib/ -> dsh-plugin/ -> repo root.
  candidates.push(SELF_DIR, path.join(SELF_DIR, '..'), path.join(SELF_DIR, '..', '..'), path.join(SELF_DIR, '..', '..', '..'))
  for (const candidate of candidates) {
    if (isPluginRoot(candidate)) return path.resolve(candidate)
  }
  return ''
}

async function probe(port) {
  if (!Number.isInteger(port) || port <= 0) return null
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
    if (!res.ok) return null
    const body = await res.json()
    if (!body || body.service !== 'apiswitch') return null
    return body
  } catch {
    return null
  }
}

/** Does the gateway serve a built console? A source checkout without frontend/dist does not. */
async function probeConsole(port) {
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/ui/', {
      redirect: 'follow',
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS)
    })
    return response.ok
  } catch {
    return false
  }
}

/** Current gateway state. Never throws: a missing gateway is simply "not running". */
async function snapshot(config) {
  const runtime = readJsonFile(path.join(dataRoot(config), 'runtime.json'))
  const pluginRoot = findPluginRoot(config, runtime)
  const preferred = config && Number.isInteger(config.port) && config.port > 0 ? config.port : DEFAULT_PORT
  const ports = []
  if (runtime && Number.isInteger(runtime.port) && runtime.port > 0) ports.push(runtime.port)
  if (!ports.includes(preferred)) ports.push(preferred)

  let port = 0
  let health = null
  for (const candidate of ports) {
    const result = await probe(candidate)
    if (result) {
      port = candidate
      health = result
      break
    }
  }
  const running = Boolean(health)
  const consoleReady = running ? await probeConsole(port) : false
  const knownPort = running ? port : (runtime && Number.isInteger(runtime.port) ? runtime.port : 0)
  return {
    ok: true,
    running,
    port: knownPort,
    webUrl: running ? 'http://127.0.0.1:' + port + '/ui/' : '',
    baseUrl: running ? 'http://127.0.0.1:' + port + '/v1' : '',
    consoleReady,
    version: health && typeof health.version === 'string' ? health.version : '',
    pluginRoot: pluginRoot || '',
    dataRoot: dataRoot(config),
    hasToken: Boolean(readToken(config)),
    startedAt: runtime && runtime.started_at ? String(runtime.started_at) : '',
    platform: process.platform,
    probedAt: new Date().toISOString()
  }
}

/** Run one PowerShell script and pull the JSON object it prints. */
function runPowerShell(script, args, timeoutMs) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, code: 'unsupported-platform', message: 'APISwitch scripts require Windows PowerShell.' })
      return
    }
    let child
    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
      )
    } catch (error) {
      resolve({ ok: false, code: 'spawn-failed', message: String(error && error.message ? error.message : error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (payload) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(payload)
    }
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish({ ok: false, code: 'timeout', message: 'The script did not finish within ' + timeoutMs + ' ms.', stdout: stdout, stderr: stderr })
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', (error) => {
      finish({ ok: false, code: 'spawn-failed', message: String(error && error.message ? error.message : error) })
    })
    // The gateway script starts a detached Python process. That grandchild can keep the stdio
    // handles of this powershell alive, so 'close' may never fire even though the script is done.
    // Settle on 'exit' (plus a short drain) and let 'close' finish earlier when it can.
    child.on('exit', (code) => {
      setTimeout(() => {
        finish({ ok: code === 0, code: code === 0 ? 'ok' : 'exit-' + code, stdout: stdout, stderr: stderr, pid: child.pid })
      }, 250)
    })
    child.on('close', (code) => {
      finish({ ok: code === 0, code: code === 0 ? 'ok' : 'exit-' + code, stdout: stdout, stderr: stderr, pid: child.pid })
    })
  })
}

/** The scripts print a JSON object as their last line; take the last { ... } block. */
function lastJsonObject(text) {
  const value = String(text || '')
  const end = value.lastIndexOf('}')
  if (end < 0) return null
  const start = value.lastIndexOf('{', end)
  if (start < 0) return null
  try {
    return JSON.parse(value.slice(start, end + 1))
  } catch {
    return null
  }
}

function tail(text, limit) {
  const value = String(text || '').trim()
  return value.length > limit ? '...' + value.slice(-limit) : value
}

function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('too-large'), { code: 'too-large' }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(Object.assign(new Error('invalid-json'), { code: 'invalid-json' }))
      }
    })
    req.on('error', reject)
  })
}

/** Only same-origin POSTs: another page must not start/stop a local process. */
function sameOriginRequest(req) {
  const headers = (req && req.headers) || {}
  const site = headers['sec-fetch-site']
  if (typeof site === 'string' && site) return site === 'same-origin' || site === 'none'
  const origin = headers.origin
  if (typeof origin !== 'string' || !origin) return true
  try {
    return new URL(origin).host === String(headers.host || '')
  } catch {
    return false
  }
}

function jsonRequest(req) {
  const type = req && req.headers ? req.headers['content-type'] : ''
  return String(type || '').toLowerCase().startsWith('application/json')
}

export function apply(ctx, config) {
  const options = config && typeof config === 'object' ? config : {}
  const sendJson = (res, status, payload) => {
    const body = JSON.stringify(payload)
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.setHeader('content-length', Buffer.byteLength(body))
    res.end(body)
  }
  const acceptPost = (req, res, withBody) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
      return false
    }
    if (!sameOriginRequest(req)) {
      sendJson(res, 403, { ok: false, error: 'cross-origin' })
      return false
    }
    if (withBody && !jsonRequest(req)) {
      sendJson(res, 415, { ok: false, error: 'json-only' })
      return false
    }
    return true
  }
  const scriptArgs = (base) => [...base]

  // Start/stop mutate one machine-local process, so serialize them: two clicks
  // must not race two gateways onto two ports.
  let chain = Promise.resolve()
  const serialize = (task) => {
    const next = chain.then(task, task)
    chain = next.catch(() => {})
    return next
  }

  const requireRoot = async (res) => {
    const state = await snapshot(options)
    if (state.pluginRoot) return state
    sendJson(res, 409, {
      ok: false,
      error: 'plugin-root-missing',
      message: 'Set the "root" config (or APISWITCH_PLUGIN_ROOT) to the APISwitch checkout that holds scripts/start-plugin.ps1.',
      state
    })
    return null
  }

  const startGateway = (requestedPort) =>
    serialize(async () => {
      const state = await snapshot(options)
      if (state.running) return { ok: true, alreadyRunning: true, state: await snapshot(options) }
      if (!state.pluginRoot) {
        return { ok: false, error: 'plugin-root-missing', message: 'Set the "root" config to the APISwitch checkout.', state }
      }
      const script = path.join(state.pluginRoot, 'scripts', 'start-plugin.ps1')
      const port = Number.isInteger(requestedPort) && requestedPort > 0
        ? ['-Port', String(requestedPort)]
        : (Number.isInteger(options.port) && options.port > 0 ? ['-Port', String(options.port)] : [])
      const result = await runPowerShell(script, port, START_TIMEOUT_MS)
      const reported = lastJsonObject(result.stdout)
      const after = await snapshot(options)
      if (after.running) {
        return { ok: true, state: after, script: reported, port: after.port }
      }
      return {
        ok: false,
        error: result.code === 'ok' ? 'not-running' : result.code,
        message: tail(result.stderr || result.stdout, 2000) || 'The gateway did not report a healthy service.',
        state: after
      }
    })

  const stopGateway = () =>
    serialize(async () => {
      const state = await snapshot(options)
      if (!state.pluginRoot) {
        return { ok: false, error: 'plugin-root-missing', message: 'Set the "root" config to the APISwitch checkout.', state }
      }
      const script = path.join(state.pluginRoot, 'scripts', 'stop-plugin.ps1')
      const result = await runPowerShell(script, [], STOP_TIMEOUT_MS)
      const after = await snapshot(options)
      if (after.running) {
        return { ok: false, error: 'still-running', message: tail(result.stderr || result.stdout, 2000), state: after }
      }
      return { ok: true, state: after }
    })

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: STATUS_PATH,
      handler: async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
          return
        }
        sendJson(res, 200, await snapshot(options))
      }
    })
  )

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: START_PATH,
      handler: async (req, res) => {
        if (!acceptPost(req, res, true)) return
        let body
        try {
          body = await readJsonBody(req, 4096)
        } catch (error) {
          sendJson(res, error && error.code === 'too-large' ? 413 : 400, { ok: false, error: error && error.code ? error.code : 'bad-body' })
          return
        }
        const requested = body && Number.isInteger(body.port) ? body.port : undefined
        const outcome = await startGateway(requested)
        sendJson(res, outcome.ok ? 200 : 500, outcome)
      }
    })
  )

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: STOP_PATH,
      handler: async (req, res) => {
        if (!acceptPost(req, res, false)) return
        const outcome = await stopGateway()
        sendJson(res, outcome.ok ? 200 : 500, outcome)
      }
    })
  )

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: CONNECT_PATH,
      handler: async (req, res) => {
        if (!acceptPost(req, res, true)) return
        let body
        try {
          body = await readJsonBody(req, 16384)
        } catch (error) {
          sendJson(res, error && error.code === 'too-large' ? 413 : 400, { ok: false, error: error && error.code ? error.code : 'bad-body' })
          return
        }
        const workspace = body && typeof body.workspace === 'string' ? body.workspace.trim() : ''
        if (!workspace) {
          sendJson(res, 400, { ok: false, error: 'workspace-required' })
          return
        }
        const gate = await requireRoot(res)
        if (!gate) return
        const script = path.join(gate.pluginRoot, 'scripts', 'connect-harness.ps1')
        const result = await runPowerShell(script, ['-Workspace', workspace], CONNECT_TIMEOUT_MS)
        sendJson(res, result.ok ? 200 : 500, {
          ok: result.ok,
          workspace,
          error: result.ok ? undefined : result.code,
          message: result.ok ? undefined : tail(result.stderr || result.stdout, 2000),
          state: await snapshot(options)
        })
      }
    })
  )

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: MODELS_PATH,
      handler: async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
          return
        }
        const state = await snapshot(options)
        if (!state.running) {
          sendJson(res, 200, { ok: false, error: 'not-running', models: [] })
          return
        }
        const token = readToken(options)
        try {
          const headers = token ? { authorization: 'Bearer ' + token } : {}
          const upstream = await fetch('http://127.0.0.1:' + state.port + '/v1/models', { headers, signal: AbortSignal.timeout(4000) })
          const body = await upstream.json()
          const models = Array.isArray(body && body.data)
            ? body.data.map((entry) => ({
                id: entry && typeof entry.id === 'string' ? entry.id : '',
                ownedBy: entry && typeof entry.owned_by === 'string' ? entry.owned_by : ''
              })).filter((entry) => entry.id)
            : []
          sendJson(res, 200, { ok: true, models })
        } catch (error) {
          sendJson(res, 200, { ok: false, error: 'upstream-failed', message: String(error && error.message ? error.message : error), models: [] })
        }
      }
    })
  )

  // Optional auto-start: off by default so installing the plugin never installs
  // Python dependencies behind the user's back.
  if (options.autoStart === true) {
    ctx.effect(() => {
      const timer = setTimeout(() => {
        snapshot(options)
          .then((state) => (state.running ? null : startGateway(undefined)))
          .catch(() => {})
      }, 4000)
      return () => clearTimeout(timer)
    })
  }
}
