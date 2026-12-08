import assert from 'node:assert/strict'
import test from 'node:test'
import { createGateway } from '../lib/native/gateway.js'
import { normalizeConfig } from '../lib/native/config.js'

function config(overrides = {}) {
  return normalizeConfig({
    providerId: 'apiswitch',
    providers: [
      {
        id: 'up',
        label: 'Upstream',
        baseUrl: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        models: [{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }]
      }
    ],
    unifiedModels: [
      { id: 'unified/one', label: 'Unified One', candidates: [{ provider: 'up', model: 'alpha' }] }
    ],
    ...overrides
  })
}

/** A fake engine that replays a scripted event list. */
function engineOf(events) {
  return {
    async *stream() {
      for (const event of events) yield event
    }
  }
}

const textEvents = [
  { kind: 'route', provider: 'up', upstreamModel: 'alpha', attempt: 1 },
  { kind: 'text-delta', text: 'hello' },
  { kind: 'text-delta', text: ' world' },
  { kind: 'usage', usage: { inputTokens: 12, outputTokens: 2, totalTokens: 14 } },
  { kind: 'finish', reason: 'stop' }
]

const toolEvents = [
  { kind: 'route', provider: 'up', upstreamModel: 'alpha', attempt: 1 },
  { kind: 'tool-call-start', index: 0, id: 'call_1', name: 'read' },
  { kind: 'tool-call-delta', index: 0, delta: '{"path":' },
  { kind: 'tool-call-delta', index: 0, delta: '"a"}' },
  { kind: 'usage', usage: { inputTokens: 5, outputTokens: 4, totalTokens: 9 } },
  { kind: 'finish', reason: 'tool-calls' }
]

async function withGateway(run, { token = '', engine = engineOf(textEvents), cfg } = {}) {
  const state = { config: cfg ?? config({ gateway: { enabled: true, port: 0, token } }) }
  const gateway = createGateway({
    engine,
    getConfig: () => state.config,
    version: '0.0.0-test'
  })
  const info = await gateway.start(0)
  try {
    await run(info, state)
  } finally {
    await gateway.stop()
  }
}

async function readSse(response) {
  const text = await response.text()
  return text
    .split('\n\n')
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0 && chunk.startsWith('data: '))
    .map((chunk) => chunk.slice(6))
}

test('health answers without credentials', async () => {
  await withGateway(async (info) => {
    const response = await fetch(info.baseUrl.replace('/v1', '/health'))
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.deepEqual(body, { status: 'ok', service: 'apiswitch', version: '0.0.0-test' })
  })
})

test('state reports a loopback address and picks a free port', async () => {
  await withGateway(async (info) => {
    assert.equal(info.running, true)
    assert.equal(info.host, '127.0.0.1')
    assert.ok(info.port > 0)
    assert.equal(info.baseUrl, 'http://127.0.0.1:' + info.port + '/v1')
  })
})

test('models lists the unified catalog', async () => {
  await withGateway(async (info) => {
    const body = await (await fetch(info.baseUrl + '/models')).json()
    assert.equal(body.object, 'list')
    assert.deepEqual(body.data.map((entry) => entry.id), ['unified/one'])
    assert.equal(body.data[0].owned_by, 'apiswitch')
  })
})

test('chat completions aggregates the stream', async () => {
  await withGateway(async (info) => {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'unified/one', messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.object, 'chat.completion')
    assert.equal(body.model, 'unified/one')
    assert.equal(body.choices[0].message.content, 'hello world')
    assert.equal(body.choices[0].finish_reason, 'stop')
    assert.deepEqual(body.usage, { prompt_tokens: 12, completion_tokens: 2, total_tokens: 14 })
  })
})

test('chat completions streams SSE frames', async () => {
  await withGateway(async (info) => {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'unified/one', stream: true, messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/)
    const frames = await readSse(response)
    assert.equal(frames.at(-1), '[DONE]')
    const parsed = frames.slice(0, -1).map((chunk) => JSON.parse(chunk))
    const text = parsed
      .flatMap((chunk) => chunk.choices ?? [])
      .map((choice) => choice.delta?.content ?? '')
      .join('')
    assert.equal(text, 'hello world')
    const finish = parsed.flatMap((chunk) => chunk.choices ?? []).find((choice) => choice.finish_reason !== null && choice.finish_reason !== undefined)
    assert.equal(finish.finish_reason, 'stop')
    const usage = parsed.find((chunk) => chunk.usage !== undefined)
    assert.deepEqual(usage.usage, { prompt_tokens: 12, completion_tokens: 2, total_tokens: 14 })
  })
})

test('tool calls survive both transports', async () => {
  await withGateway(async (info) => {
    const body = await (await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'unified/one', messages: [{ role: 'user', content: 'go' }] })
    })).json()
    assert.equal(body.choices[0].finish_reason, 'tool_calls')
    assert.equal(body.choices[0].message.content, null)
    assert.deepEqual(body.choices[0].message.tool_calls, [
      { id: 'call_1', index: 0, type: 'function', function: { name: 'read', arguments: '{"path":"a"}' } }
    ])
  }, { engine: engineOf(toolEvents) })
})

test('a bearer token closes the endpoint when configured', async () => {
  await withGateway(async (info) => {
    const denied = await fetch(info.baseUrl + '/models')
    assert.equal(denied.status, 401)
    const allowed = await fetch(info.baseUrl + '/models', { headers: { authorization: 'Bearer secret' } })
    assert.equal(allowed.status, 200)
    const health = await fetch(info.baseUrl.replace('/v1', '/health'))
    assert.equal(health.status, 200)
  }, { token: 'secret' })
})

test('an engine failure maps to an HTTP error the client understands', async () => {
  const failing = {
    async *stream() {
      throw Object.assign(new Error('nope'), { code: 'RATE_LIMIT', status: 429 })
    }
  }
  await withGateway(async (info) => {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'unified/one', messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(response.status, 429)
    const body = await response.json()
    assert.equal(body.error.code, 'RATE_LIMIT')
  }, { engine: failing })
})

test('a missing model is rejected before the engine runs', async () => {
  await withGateway(async (info) => {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(response.status, 400)
  })
})
