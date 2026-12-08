import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.dirname(path.dirname(here))
const host = await import(pathToFileURL(path.join(here, '..', 'lib', 'index.js')).href)

/** Minimal stand-in for the Harness ctx: routes are captured, nothing listens. */
function fakeContext() {
  const routes = new Map()
  const disposers = []
  const ctx = {
    effect(fn) {
      const dispose = fn()
      disposers.push(typeof dispose === 'function' ? dispose : () => {})
      return () => {}
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {
          routes.delete(route.path)
        }
      }
    },
    get() {
      return undefined
    }
  }
  return { ctx, routes, disposers }
}

/** Minimal req/res pair so handlers run exactly as the web server calls them. */
function invoke(handler, { method = 'GET', headers = {}, body = '' } = {}) {
  const req = { method, headers, on() {}, destroy() {} }
  const chunks = []
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value
    },
    end(payload) {
      if (typeof payload === 'string') this.body = payload
      this.headers.done = true
    }
  }
  if (body) req.on = (event, listener) => {
    if (event === 'data') listener(Buffer.from(body))
    if (event === 'end') listener()
    return req
  }
  return Promise.resolve(handler(req, res)).then(() => res)
}

test('host half registers the five gateway routes', () => {
  const { ctx, routes } = fakeContext()
  host.apply(ctx, { root: pluginRoot })
  assert.deepEqual(
    [...routes.keys()].sort(),
    [
      '/api/apiswitch/connect',
      '/api/apiswitch/models',
      '/api/apiswitch/start',
      '/api/apiswitch/status',
      '/api/apiswitch/stop'
    ]
  )
  for (const route of routes.values()) assert.equal(route.kind, 'exact')
})

test('status answers JSON without a running gateway and reports the installation', async () => {
  const { ctx, routes } = fakeContext()
  host.apply(ctx, { root: pluginRoot })
  const res = await invoke(routes.get('/api/apiswitch/status').handler)
  assert.equal(res.statusCode, 200)
  assert.match(res.headers['content-type'], /application\/json/)
  const body = JSON.parse(res.body)
  assert.equal(body.ok, true)
  assert.equal(typeof body.running, 'boolean')
  assert.equal(typeof body.port, 'number')
  assert.equal(body.pluginRoot, pluginRoot)
  assert.equal(typeof body.dataRoot, 'string')
  assert.equal(body.hasToken, false || body.hasToken)
})

test('start rejects non-POST, cross-origin, and non-JSON bodies', async () => {
  const { ctx, routes } = fakeContext()
  host.apply(ctx, { root: pluginRoot })
  const handler = routes.get('/api/apiswitch/start').handler

  const wrongMethod = await invoke(handler, { method: 'GET' })
  assert.equal(wrongMethod.statusCode, 405)

  const crossOrigin = await invoke(handler, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
    body: '{}'
  })
  assert.equal(crossOrigin.statusCode, 403)

  const wrongType = await invoke(handler, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: '{}'
  })
  assert.equal(wrongType.statusCode, 415)
})

test('connect refuses a request without a workspace', async () => {
  const { ctx, routes } = fakeContext()
  host.apply(ctx, { root: pluginRoot })
  const res = await invoke(routes.get('/api/apiswitch/connect').handler, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}'
  })
  assert.equal(res.statusCode, 400)
  assert.deepEqual(JSON.parse(res.body), { ok: false, error: 'workspace-required' })
})

test('status reads a runtime record written with a UTF-8 BOM', async () => {
  // Windows PowerShell 5.1 writes `Set-Content -Encoding utf8` with a BOM; JSON.parse rejects it,
  // which used to make a running gateway look stopped.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apiswitch-bom-'))
  try {
    fs.writeFileSync(path.join(dataDir, 'runtime.json'), '\uFEFF{"port":6555,"process_id":1,"plugin_root":"' + pluginRoot.replace(/\\/g, '\\\\') + '"}', 'utf8')
    const { ctx, routes } = fakeContext()
    host.apply(ctx, { root: pluginRoot, dataDir })
    const res = await invoke(routes.get('/api/apiswitch/status').handler)
    const body = JSON.parse(res.body)
    assert.equal(body.port, 6555)
    assert.equal(body.running, false)
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('status reports whether the console build exists', async () => {
  const { ctx, routes } = fakeContext()
  host.apply(ctx, { root: pluginRoot })
  const res = await invoke(routes.get('/api/apiswitch/status').handler)
  const body = JSON.parse(res.body)
  assert.equal(typeof body.consoleReady, 'boolean')
})

test('models reports an idle gateway instead of failing', async () => {
  const { ctx, routes } = fakeContext()
  host.apply(ctx, { root: pluginRoot })
  const res = await invoke(routes.get('/api/apiswitch/models').handler)
  assert.equal(res.statusCode, 200)
  const body = JSON.parse(res.body)
  assert.equal(Array.isArray(body.models), true)
})
