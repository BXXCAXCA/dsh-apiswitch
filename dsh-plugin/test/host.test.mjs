import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { apply, name, inject } from '../lib/index.js'

/** A plugin context with just the services the host half uses. */
function fakeContext(sessionQuery) {
  const routes = new Map()
  const disposers = []
  const adapters = []
  const webCtx = {
    sessionQuery,
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      }
    }
  }
  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    llm: {
      listProviders() { return [{ id: 'apiswitch', name: 'APISwitch' }, { id: 'source', name: 'Source', baseURL: 'https://source.example.invalid/v1', api: 'openai-completions' }] },
      async listModels() { return [{ id: 'test-model', name: 'Test Model' }] },
      registerAdapter(providers, adapter) {
        adapters.push({ providers, adapter })
        return { dispose() {} }
      }
    },
    inject(services, callback) {
      if (services.includes('sessionQuery') && !sessionQuery) return
      if (services.includes('webServer') || services.includes('sessionQuery')) callback(webCtx)
    }
  }
  return { ctx, routes, adapters, disposeAll: () => { for (const dispose of disposers.splice(0)) dispose() } }
}

function invoke(route, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const listeners = new Map()
    const req = {
      method,
      url,
      headers,
      async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(body) },
      on(event, listener) {
        listeners.set(event, listener)
        return req
      },
      destroy() {}
    }
    const res = {
      statusCode: 0,
      headers: {},
      body: '',
      headersSent: false,
      setHeader(key, value) {
        this.headers[key] = value
      },
      writeHead(status, headers) {
        this.statusCode = status
        Object.assign(this.headers, headers)
        this.headersSent = true
      },
      end(chunk) {
        if (chunk !== undefined) this.body += chunk
        resolve({ status: this.statusCode, headers: this.headers, body: this.body })
      }
    }
    Promise.resolve(route.handler(req, res)).catch(reject)
    const end = listeners.get('end')
    const data = listeners.get('data')
    if (body !== undefined && data !== undefined) data(Buffer.from(body))
    if (end !== undefined) end()
  })
}

async function withPlugin(run, config = {}) {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-host-'))
  const { ctx, routes, adapters, disposeAll } = fakeContext()
  const info = await apply(ctx, { home, ...config })
  try {
    // Cordis accepts an empty result or a disposer, not an arbitrary object.
    assert.equal(info, undefined)
    await run({ routes, adapters, info, home })
  } finally {
    disposeAll()
    await rm(home, { recursive: true, force: true })
  }
}

test('the host declares the model service and a stable name', () => {
  assert.equal(name, 'apiswitch-deepseek-harness')
  assert.deepEqual(Array.from(inject), ['llm'])
})

test('apply registers one route with the model service', async () => {
  await withPlugin(async ({ adapters }) => {
    assert.equal(adapters.length, 1)
    assert.deepEqual(Array.from(adapters[0].providers), ['apiswitch'])
    const info = await adapters[0].adapter.providerInfo('apiswitch')
    assert.deepEqual(info, { id: 'apiswitch', name: 'APISwitch' })
    assert.deepEqual(await adapters[0].adapter.listModels('apiswitch'), [])
  })
})

test('apply registers the panel API on the web server', async () => {
  await withPlugin(async ({ routes }) => {
    assert.deepEqual([...routes.keys()].sort(), [
      '/api/apiswitch/config',
      '/api/apiswitch/copy-provider',
      '/api/apiswitch/discover',
      '/api/apiswitch/import-dsh',
      '/api/apiswitch/logs',
      '/api/apiswitch/probe',
      '/api/apiswitch/session-details',
      '/api/apiswitch/state',
      '/api/apiswitch/stats'
    ])
    assert.equal(routes.get('/api/apiswitch/state').kind, 'exact')
  })
})

test('statistics endpoint validates range and aggregates the retained logs', async () => {
  await withPlugin(async ({ routes, home }) => {
    const { appendRecord } = await import('../lib/native/logs.js')
    await appendRecord(home, { model: 'unified', provider: 'up', ok: true, usage: { inputTokens: 11, outputTokens: 4 } })
    const route = routes.get('/api/apiswitch/stats')
    const result = await invoke(route, { url: '/api/apiswitch/stats?range=today' })
    const body = JSON.parse(result.body)
    assert.equal(body.range, 'today')
    assert.equal(body.summary.calls, 1)
    assert.equal(body.summary.inputTokens, 11)
    assert.equal((await invoke(route, { url: '/api/apiswitch/stats?range=bad' })).status, 400)
    assert.equal((await invoke(route, { url: '/api/apiswitch/stats?range=custom&from=2026-02-30&to=2026-03-02' })).status, 400)
    assert.equal((await invoke(route, { url: '/api/apiswitch/stats?range=custom&from=2026-12-09&to=2026-12-08' })).status, 400)
    const custom = await invoke(route, { url: '/api/apiswitch/stats?range=custom&from=2020-01-01&to=2099-12-31' })
    assert.equal(JSON.parse(custom.body).summary.calls, 1)
  })
})

test('DSH import reuses source routes and is idempotent', async () => {
  await withPlugin(async ({ routes }) => {
    const route = routes.get('/api/apiswitch/import-dsh')
    const call = () => invoke(route, { method: 'POST', body: '{}' })
    const first = JSON.parse((await call()).body)
    const second = JSON.parse((await call()).body)
    assert.equal(first.models, 1)
    assert.equal(second.models, 0)
    const state = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    assert.equal(state.config.providers.length, 1)
    assert.equal(state.config.providers[0].dshProvider, 'source')
    assert.equal(state.config.providers[0].models[0].id, 'test-model')
    state.config.providers[0].label = 'Old label'
    state.config.providers[0].models[0].label = 'Old model label'
    await invoke(routes.get('/api/apiswitch/config'), { method: 'PUT', body: JSON.stringify(state.config) })
    await call()
    const refreshed = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    assert.equal(refreshed.config.providers[0].label, 'Source')
    assert.equal(refreshed.config.providers[0].models[0].label, 'Test Model')
    const copied = JSON.parse((await invoke(routes.get('/api/apiswitch/copy-provider'), { method: 'POST', body: JSON.stringify({ providerId: state.config.providers[0].id }) })).body)
    assert.equal(copied.config.providers[1].dshProvider, 'source')
    assert.equal(copied.config.providers[1].baseUrl, 'https://source.example.invalid/v1')
    assert.equal(copied.config.providers[1].internalOnly, true)
    const afterCopy = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    assert.equal(afterCopy.catalog.length, 1)
  })
})

test('state answers with the config, the catalog and the loopback address', async () => {
  await withPlugin(async ({ routes }) => {
    const response = await invoke(routes.get('/api/apiswitch/state'))
    assert.equal(response.status, 200)
    const body = JSON.parse(response.body)
    assert.equal(body.ok, true)
    assert.equal(body.config.providerId, 'apiswitch')
    assert.deepEqual(body.catalog, [])
    assert.equal(body.gateway.running, true)
    assert.equal(body.gateway.host, '127.0.0.1')
    assert.ok(body.gateway.port > 0)
    assert.equal(body.gateway.baseUrl, 'http://127.0.0.1:' + body.gateway.port + '/v1')
  })
})

test('a saved configuration reaches the next request and keeps secrets', async () => {
  await withPlugin(async ({ routes }) => {
    const saved = await invoke(routes.get('/api/apiswitch/config'), {
      method: 'PUT',
      url: '/api/apiswitch/config',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({
        providerId: 'apiswitch',
        providers: [
          {
            id: 'up',
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'sk-secret',
            models: [{ id: 'alpha' }]
          }
        ],
        unifiedModels: [{ id: 'unified/one', candidates: [{ provider: 'up', model: 'alpha' }] }]
      })
    })
    assert.equal(saved.status, 200)
    const body = JSON.parse(saved.body)
    assert.equal(body.ok, true)
    assert.equal(body.config.providers[0].hasApiKey, true)
    assert.equal(body.config.providers[0].apiKey, undefined)
    assert.deepEqual(body.catalog.map((entry) => entry.id), ['unified/one'])

    // A client that sends the redacted document back must not erase the key.
    const again = await invoke(routes.get('/api/apiswitch/config'), {
      method: 'PUT',
      url: '/api/apiswitch/config',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify(JSON.parse(saved.body).config)
    })
    assert.equal(again.status, 200)

    const state = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    assert.equal(state.config.providers[0].hasApiKey, true)
    assert.equal(state.config.providers[0].apiKey, undefined)
  })
})

test('cross-origin writes and malformed bodies are refused', async () => {
  await withPlugin(async ({ routes }) => {
    const foreign = await invoke(routes.get('/api/apiswitch/config'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
      body: '{}'
    })
    assert.equal(foreign.status, 403)

    const malformed = await invoke(routes.get('/api/apiswitch/config'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: '{not json'
    })
    assert.equal(malformed.status, 400)

    const wrongMethod = await invoke(routes.get('/api/apiswitch/state'), { method: 'POST', body: '{}' })
    assert.equal(wrongMethod.status, 405)
  })
})

test('stopping the plugin closes the loopback endpoint', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-host-'))
  const { ctx, routes, disposeAll } = fakeContext()
  await apply(ctx, { home })
  const state = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
  const port = state.gateway.port
  await fetch('http://127.0.0.1:' + port + '/health')
  disposeAll()
  await assert.rejects(fetch('http://127.0.0.1:' + port + '/health'))
  await rm(home, { recursive: true, force: true })
})


test('copying a provider preserves secrets and models without adding DSH catalog entries', async () => {
  await withPlugin(async ({ routes, home }) => {
    const config = { providers: [{ id: 'up', baseUrl: 'https://example.invalid/v1', apiKey: 'sk-test-secret', headers: { 'X-Example': 'secret' }, models: [{ id: 'm' }] }], unifiedModels: [] }
    assert.equal((await invoke(routes.get('/api/apiswitch/config'), { method: 'PUT', body: JSON.stringify(config) })).status, 200)
    const copy = () => invoke(routes.get('/api/apiswitch/copy-provider'), { method: 'POST', body: JSON.stringify({ providerId: 'up' }) })
    const first = JSON.parse((await copy()).body)
    assert.equal(first.providerId, 'up-copy')
    assert.equal(first.config.providers[1].apiKey, undefined)
    assert.equal(first.config.providers[1].internalOnly, true)
    assert.equal(JSON.parse((await copy()).body).providerId, 'up-copy-2')
    const state = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    assert.deepEqual(state.catalog.map((item) => item.id), ['up/m'])
    const saved = await (await import('../lib/native/config.js')).loadConfig(home)
    assert.equal(saved.config.providers[1].apiKey, 'sk-test-secret')
    assert.equal(saved.config.providers[1].headers['X-Example'], 'secret')
    assert.equal(saved.config.providers[1].models[0].id, 'm')
    const again = await invoke(routes.get('/api/apiswitch/config'), { method: 'PUT', body: JSON.stringify(state.config) })
    assert.equal(again.status, 200)
    assert.equal((await (await import('../lib/native/config.js')).loadConfig(home)).config.providers[1].internalOnly, true)
    const foreign = await invoke(routes.get('/api/apiswitch/copy-provider'), { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: JSON.stringify({ providerId: 'up' }) })
    assert.equal(foreign.status, 403)
  })
})


test('an existing DSH copy can be converted to a separate API key without changing its source', async () => {
  await withPlugin(async ({ routes, home }) => {
    await invoke(routes.get('/api/apiswitch/import-dsh'), { method: 'POST', body: '{}' })
    const initial = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    const source = initial.config.providers[0]
    await invoke(routes.get('/api/apiswitch/copy-provider'), { method: 'POST', body: JSON.stringify({ providerId: source.id }) })
    const updated = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body).config
    const copy = updated.providers[1]
    copy.dshProvider = ''
    copy.baseUrl = 'https://example.invalid/v1'
    copy.apiKey = 'copy-secret'
    const response = await invoke(routes.get('/api/apiswitch/config'), { method: 'PUT', body: JSON.stringify(updated) })
    assert.equal(response.status, 200)
    const stored = (await (await import('../lib/native/config.js')).loadConfig(home)).config
    assert.equal(stored.providers[0].dshProvider, 'source')
    assert.equal(stored.providers[1].dshProvider, undefined)
    assert.equal(stored.providers[1].apiKey, 'copy-secret')
    assert.equal(stored.providers[1].internalOnly, true)
    assert.deepEqual(JSON.parse(response.body).catalog.map((item) => item.id), [source.id + '/test-model'])
  })
})


test('existing DSH copies without an address receive a safe URL suggestion', async () => {
  await withPlugin(async ({ routes }) => {
    const config = { providers: [{ id: 'source-copy', dshProvider: 'source', internalOnly: true, models: [{ id: 'test-model' }] }], unifiedModels: [] }
    const saved = await invoke(routes.get('/api/apiswitch/config'), { method: 'PUT', body: JSON.stringify(config) })
    assert.equal(saved.status, 200)
    const state = JSON.parse((await invoke(routes.get('/api/apiswitch/state'))).body)
    assert.equal(state.config.providers[0].suggestedBaseUrl, 'https://source.example.invalid/v1')
    assert.equal(state.config.providers[0].baseUrl, '')
  })
})


test('APISwitch scans DSH sessions using its own profile routes without the reference plugin', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-owned-profile-'))
  const oldDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const time = Date.now()
  const sessionQuery = {
    async listSessions() { return [{ header: { id: 'local-session' } }] },
    async readSession() { return { session: { id: 'local-session', cwd: 'E:/work' }, events: [
      { type: 'assistant/message', seq: 1, time, data: { message: { source: { provider: 'direct', model: 'deepseek-v4.1-flash' }, content: [{ type: 'text', text: 'answer' }] }, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 20 } } }
    ] } }
  }
  const { ctx, routes, disposeAll } = fakeContext(sessionQuery)
  try {
    await apply(ctx, { home })
    assert.ok(routes.has('/api/apiswitch/profile/snapshot'))
    assert.ok(routes.has('/api/apiswitch/profile/refresh'))
    assert.ok(routes.has('/api/apiswitch/profile/billing'))
    assert.ok(routes.has('/api/apiswitch/profile/alias'))
    assert.equal(routes.has('/api/dsh-profile-stats/snapshot'), false)
    let snapshot
    for (let attempt = 0; attempt < 100; attempt++) {
      snapshot = JSON.parse((await invoke(routes.get('/api/apiswitch/profile/snapshot'))).body)
      if (snapshot.totals.tokens > 0 && !snapshot.scanning) break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(snapshot.totals.tokens, 130)
    assert.equal(snapshot.totals.byProvider.direct, 130)
    assert.ok(snapshot.daily.some((day) => day.byProvider.direct === 130))
    assert.equal(Object.prototype.hasOwnProperty.call(snapshot, 'update'), false)
    const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
    const alias = await invoke(routes.get('/api/apiswitch/profile/alias'), { method: 'POST', headers, body: JSON.stringify({ provider: 'direct', name: 'Local' }) })
    assert.equal(alias.status, 200)
    const billing = await invoke(routes.get('/api/apiswitch/profile/billing'), { method: 'POST', headers, body: JSON.stringify({ provider: 'direct', billing: { mode: 'free' } }) })
    assert.equal(billing.status, 200)
    const updated = JSON.parse((await invoke(routes.get('/api/apiswitch/profile/snapshot'))).body)
    assert.equal(updated.aliases.providers.direct, 'Local')
    assert.equal(updated.billing.providers.direct.mode, 'free')
    const refresh = await invoke(routes.get('/api/apiswitch/profile/refresh'), { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })
    assert.equal(refresh.status, 403)
  } finally {
    disposeAll()
    if (oldDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldDshHome
    await rm(home, { recursive: true, force: true })
  }
})
