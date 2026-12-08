import assert from 'node:assert/strict'
import { test } from 'node:test'
import http from 'node:http'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createEngine, shouldFailover } from '../lib/native/engine.js'
import { UpstreamError } from '../lib/native/openai.js'
import { normalizeConfig } from '../lib/native/config.js'
import { readRecords } from '../lib/native/logs.js'

async function upstream(kind) {
  const calls = []
  const server = http.createServer((req, res) => {
    calls.push(req.url)
    if (kind === 'fail') {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end('{"error":{"message":"boom"}}')
      return
    }
    if (kind === 'bad-request') {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end('{"error":{"message":"invalid"}}')
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'ok' } }] }) + '\n\n')
    if (kind === 'partial') {
      // flush the delta first, then break the connection mid-answer
      setTimeout(() => res.destroy(), 40)
      return
    }
    res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n')
    res.write('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) + '\n\n')
    res.write('data: [DONE]\n\n')
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    id: kind,
    baseUrl: 'http://127.0.0.1:' + port + '/v1',
    apiKey: 'sk',
    headers: {},
    timeoutMs: 5000,
    calls,
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

function configFor(providers) {
  return normalizeConfig({
    routing: { attempts: 3, cooldownMs: 60000, failureThreshold: 2 },
    providers,
    unifiedModels: [{ id: 'fast', candidates: providers.map((provider) => ({ provider: provider.id, model: 'm1' })) }]
  })
}

function providerRecord(provider) {
  return { id: provider.id, baseUrl: provider.baseUrl, apiKey: provider.apiKey, timeoutMs: 5000, models: [{ id: 'm1', contextWindow: 8192 }] }
}

test('a failing upstream is skipped for the next candidate', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-engine-'))
  const failing = await upstream('fail')
  const healthy = await upstream('ok')
  const config = configFor([providerRecord(failing), providerRecord(healthy)])
  const engine = createEngine({ home, getConfig: () => config })
  try {
    const events = []
    for await (const event of engine.stream({ model: 'fast', messages: [{ role: 'user', content: 'hi' }] })) events.push(event)
    const route = events.find((event) => event.kind === 'route')
    assert.equal(route.provider, 'ok')
    assert.equal(route.attempt, 2)
    assert.equal(events.filter((event) => event.kind === 'text-delta').length, 1)
    assert.equal(events.at(-1).kind, 'finish')
    const records = await readRecords(home)
    assert.equal(records.length, 1)
    assert.equal(records[0].ok, true)
    assert.equal(records[0].attempts, 2)
    assert.equal(records[0].usage.totalTokens, 2)
  } finally {
    await failing.close()
    await healthy.close()
  }
})

test('a failure after the first token is surfaced, not retried', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-engine-'))
  const partial = await upstream('partial')
  const spare = await upstream('ok')
  const config = configFor([providerRecord(partial), providerRecord(spare)])
  const engine = createEngine({ home, getConfig: () => config })
  try {
    const seen = []
    await assert.rejects(async () => {
      for await (const event of engine.stream({ model: 'fast', messages: [] })) seen.push(event.kind)
    })
    assert.deepEqual(seen, ['route', 'text-delta'])
    assert.equal(spare.calls.length, 0)
    const records = await readRecords(home)
    assert.equal(records.at(-1).ok, false)
  } finally {
    await partial.close()
    await spare.close()
  }
})

test('a request-level error does not touch another upstream', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-engine-'))
  const bad = await upstream('bad-request')
  const spare = await upstream('ok')
  const config = configFor([providerRecord(bad), providerRecord(spare)])
  const engine = createEngine({ home, getConfig: () => config })
  try {
    await assert.rejects(async () => {
      for await (const _event of engine.stream({ model: 'fast', messages: [] })) void _event
    }, /answered 400/)
    assert.equal(spare.calls.length, 0)
  } finally {
    await bad.close()
    await spare.close()
  }
})

test('repeated failures reorder the plan once cooling starts', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-engine-'))
  const failing = await upstream('fail')
  const healthy = await upstream('ok')
  const config = configFor([providerRecord(failing), providerRecord(healthy)])
  const engine = createEngine({ home, getConfig: () => config })
  try {
    for (let index = 0; index < 2; index++) {
      for await (const _event of engine.stream({ model: 'fast', messages: [] })) void _event
    }
    const before = failing.calls.length
    for await (const _event of engine.stream({ model: 'fast', messages: [] })) void _event
    assert.equal(failing.calls.length, before)
    assert.equal(engine.state.failures.get('fail/m1').until > 0, true)
  } finally {
    await failing.close()
    await healthy.close()
  }
})

test('unknown models fail without trying an upstream', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-engine-'))
  const healthy = await upstream('ok')
  const config = configFor([providerRecord(healthy)])
  const engine = createEngine({ home, getConfig: () => config })
  try {
    await assert.rejects(async () => {
      for await (const _event of engine.stream({ model: 'nope', messages: [] })) void _event
    }, /unknown model/)
    assert.equal(healthy.calls.length, 0)
  } finally {
    await healthy.close()
  }
})

test('shouldFailover distinguishes request-level and transport errors', () => {
  assert.equal(shouldFailover(new UpstreamError('a', { code: 'ABORTED' })), false)
  assert.equal(shouldFailover(new UpstreamError('b', { code: 'RATE_LIMIT', status: 429 })), true)
  assert.equal(shouldFailover(new UpstreamError('c', { code: 'HTTP_400', status: 400 })), false)
  assert.equal(shouldFailover(new UpstreamError('d', { code: 'STREAM_TRUNCATED' })), true)
  assert.equal(shouldFailover(new Error('plain')), false)
})
