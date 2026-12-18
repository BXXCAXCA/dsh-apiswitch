import assert from 'node:assert/strict'
import test from 'node:test'
import { toWireMessages, toWireTools, IMAGE_PLACEHOLDER } from '../lib/native/wire.js'
import { toHarnessChunks, toHarnessUsage, harnessCode, harnessFailure } from '../lib/native/chunks.js'
import { createAdapter } from '../lib/native/adapter.js'
import { createEngine } from '../lib/native/engine.js'
import { normalizeConfig } from '../lib/native/config.js'

const config = {
  displayName: 'APISwitch',
  providers: [
    { id: 'p1', label: 'One', enabled: true, baseUrl: 'http://127.0.0.1:1/v1', models: [{ id: 'm1', label: 'M One', enabled: true }] },
    { id: 'p2', label: 'Two', enabled: true, baseUrl: 'http://127.0.0.1:2/v1', models: [{ id: 'm2', label: 'M Two', enabled: true }] }
  ],
  unifiedModels: [
    { id: 'smart', label: 'Smart', enabled: true, candidates: [{ provider: 'p1', model: 'm1' }, { provider: 'p2', model: 'm2' }] }
  ]
}

test('wire: leading system messages fold into the request system prompt', () => {
  const messages = toWireMessages({
    system: 'You are a harness.',
    messages: [
      { role: 'system', content: [{ type: 'text', text: 'Second rule.' }] },
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'system', content: [{ type: 'text', text: 'mid-conversation note' }] }
    ]
  })
  assert.deepEqual(messages, [
    { role: 'system', content: 'You are a harness.\n\nSecond rule.' },
    { role: 'user', content: 'hello' },
    { role: 'system', content: 'mid-conversation note' }
  ])
})

test('wire: assistant tool calls and tool results keep their pairing', () => {
  const messages = toWireMessages({
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'read a file' }] },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'thinking' },
          { type: 'text', text: 'on it' },
          { type: 'tool-call', id: 'call_1', name: 'read', arguments: { path: 'a.txt' } }
        ]
      },
      { role: 'tool', toolCallId: 'call_1', content: [{ type: 'text', text: 'contents' }], isError: false }
    ]
  })
  assert.deepEqual(messages[1], {
    role: 'assistant',
    content: 'on it',
    tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read', arguments: '{"path":"a.txt"}' } }]
  })
  assert.deepEqual(messages[2], { role: 'tool', tool_call_id: 'call_1', content: 'contents' })
})

test('wire: images degrade to a placeholder and developer prose becomes a system turn', () => {
  const messages = toWireMessages({
    messages: [
      { role: 'developer', content: [{ type: 'text', text: 'be terse' }] },
      { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image', attachment: { attachmentId: 'a1' } }] }
    ]
  })
  assert.deepEqual(messages[0], { role: 'system', content: 'be terse' })
  assert.equal(messages[1].content, 'look\n' + IMAGE_PLACEHOLDER)
})

test('wire: deferred tools are withheld from the wire', () => {
  const tools = toWireTools([
    { name: 'ready', description: 'r', parameters: { type: 'object' } },
    { name: 'waiting', description: 'w', parameters: { type: 'object' }, deferLoading: true }
  ])
  assert.deepEqual(tools, [{ type: 'function', function: { name: 'ready', description: 'r', parameters: { type: 'object' } } }])
  assert.equal(toWireTools([]), undefined)
})

test('chunks: text becomes block-start/delta/block-end plus usage and stop', async () => {
  async function* events() {
    yield { kind: 'route', provider: 'p1', upstreamModel: 'm1', attempt: 1 }
    yield { kind: 'text-delta', text: 'he' }
    yield { kind: 'text-delta', text: 'llo' }
    yield { kind: 'usage', usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6, cachedInputTokens: 3 } }
    yield { kind: 'finish', reason: 'stop' }
  }
  const chunks = []
  for await (const chunk of toHarnessChunks(events())) chunks.push(chunk)
  assert.deepEqual(chunks.map((chunk) => chunk.type), ['block-start', 'text-delta', 'text-delta', 'block-end', 'usage', 'finish'])
  assert.deepEqual(chunks[3].block, { type: 'text', text: 'hello' })
  assert.deepEqual(chunks[4].usage, { inputTokens: 1, outputTokens: 2, totalTokens: 6, cacheReadTokens: 3 })
  assert.deepEqual(chunks[5].reason, { kind: 'stop' })
})

test('chunks: tool calls complete with tool-calls and keep their index order', async () => {
  async function* events() {
    yield { kind: 'tool-call-start', index: 0, id: 'call_a', name: 'one' }
    yield { kind: 'tool-call-delta', index: 0, delta: '{"x":' }
    yield { kind: 'tool-call-start', index: 1, id: 'call_b', name: 'two' }
    yield { kind: 'tool-call-delta', index: 1, delta: '{}' }
    yield { kind: 'tool-call-delta', index: 0, delta: '1}' }
    yield { kind: 'usage', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }
    yield { kind: 'finish', reason: 'tool-calls' }
  }
  const chunks = []
  for await (const chunk of toHarnessChunks(events())) chunks.push(chunk)
  const ends = chunks.filter((chunk) => chunk.type === 'block-end')
  assert.equal(ends.length, 2)
  assert.deepEqual(ends[0].block, { type: 'tool-call', id: 'call_a', name: 'one', arguments: '{"x":1}' })
  assert.deepEqual(ends[1].block, { type: 'tool-call', id: 'call_b', name: 'two', arguments: '{}' })
  assert.deepEqual(chunks.at(-1).reason, { kind: 'tool-calls' })
})

test('chunks: an empty completion is reported as EMPTY_RESPONSE', async () => {
  async function* events() {
    yield { kind: 'usage', usage: { inputTokens: 1, outputTokens: 0, totalTokens: 1 } }
    yield { kind: 'finish', reason: 'stop' }
  }
  const chunks = []
  for await (const chunk of toHarnessChunks(events())) chunks.push(chunk)
  assert.deepEqual(chunks.at(-1).reason, { kind: 'error', failure: { message: 'the model returned an empty response', code: 'EMPTY_RESPONSE' } })
})

test('chunks: a stream without a terminal event finishes with STREAM_CLOSED', async () => {
  async function* events() {
    yield { kind: 'text-delta', text: 'partial' }
  }
  const chunks = []
  for await (const chunk of toHarnessChunks(events())) chunks.push(chunk)
  assert.deepEqual(chunks.at(-1), {
    type: 'finish',
    reason: { kind: 'error', failure: { message: 'upstream stream ended without a terminal event', code: 'STREAM_CLOSED' } }
  })
})

test('chunks: length stops before tool calls and usage maps downstream faults', async () => {
  async function* events() {
    yield { kind: 'tool-call-start', index: 0, id: 'call_a', name: 'one' }
    yield { kind: 'finish', reason: 'length' }
  }
  const chunks = []
  for await (const chunk of toHarnessChunks(events())) chunks.push(chunk)
  assert.deepEqual(chunks.at(-1).reason, { kind: 'max-tokens' })
  assert.equal(harnessCode({ code: 'RATE_LIMIT' }), 'RATE_LIMIT')
  assert.equal(harnessCode({ code: 'NETWORK' }), 'TRANSPORT')
  assert.equal(harnessCode({ status: 401 }), 'AUTH')
  assert.equal(harnessCode({ status: 503 }), 'SERVER')
  assert.equal(harnessCode({ code: 'SOMETHING_NEW' }), 'SERVER')
  assert.deepEqual(harnessFailure({ message: 'no key', code: 'AUTH' }), { message: 'no key', code: 'AUTH' })
  assert.deepEqual(harnessFailure({ code: 'UPSTREAM', status: 502 }), { message: 'upstream request failed', code: 'SERVER', status: 502 })
})

test('chunks: usage falls back to zero and splits cached prompt tokens out', () => {
  assert.deepEqual(toHarnessUsage(undefined), { inputTokens: 0, outputTokens: 0, totalTokens: 0 })
  assert.deepEqual(toHarnessUsage({ inputTokens: 10, outputTokens: 2, totalTokens: 12, cachedInputTokens: 4 }), {
    inputTokens: 6, outputTokens: 2, totalTokens: 12, cacheReadTokens: 4
  })
})

test('adapter: catalog, model info and a prepared call reach the engine', async () => {
  let captured
  const engine = {
    stream(request) {
      captured = request
      return (async function* () {
        yield { kind: 'text-delta', text: 'hi' }
        yield { kind: 'finish', reason: 'stop' }
      })()
    }
  }
  const adapter = createAdapter({ getConfig: () => config, engine })
  assert.deepEqual(adapter.providerInfo('apiswitch'), { id: 'apiswitch', name: 'APISwitch' })
  assert.deepEqual(adapter.providerRetryPolicy('apiswitch'), { mode: 'normal', maxRetries: 0 })
  const catalog = await adapter.listModels('apiswitch')
  assert.deepEqual(catalog.map((entry) => entry.id), ['smart'])
  assert.deepEqual(catalog[0], { provider: 'apiswitch', id: 'smart', name: 'Smart', inputModalities: ['text'] })
  const prepared = await adapter.prepareCall('apiswitch', 'smart', undefined)
  assert.equal(prepared.model.id, 'smart')
  const chunks = []
  for await (const chunk of prepared.stream({ system: 'sys', messages: [{ role: 'user', content: [{ type: 'text', text: 'go' }] }] })) chunks.push(chunk)
  assert.equal(captured.model, 'smart')
  assert.deepEqual(captured.messages, [{ role: 'system', content: 'sys' }, { role: 'user', content: 'go' }])
  assert.deepEqual(chunks.at(-1).reason, { kind: 'stop' })
})

test('unified routes expose common reasoning efforts across DSH and independent candidates', async () => {
  const cfg = normalizeConfig({
    providers: [
      { id: 'dsh-a', dshProvider: 'a', models: [{ id: 'm' }] },
      { id: 'http', baseUrl: 'https://example.invalid', models: [{ id: 'm', reasoningEfforts: ['low', 'high'] }] },
      { id: 'disabled', enabled: false, baseUrl: 'https://example.invalid', models: [{ id: 'm' }] }
    ],
    unifiedModels: [{ id: 'alias', candidates: ['dsh-a', 'http', 'disabled'].map((provider) => ({ provider, model: 'm' })) }]
  })
  const llm = {
    async resolveModelInfo() {
      return { reasoning: { efforts: ['low', 'medium', 'high'].map((id) => ({ id, name: id })) } }
    }
  }
  const adapter = createAdapter({ getConfig: () => cfg, engine: {}, llm })
  const info = await adapter.resolveModel('apiswitch', 'alias')
  assert.deepEqual(info.reasoning.efforts.map((effort) => effort.id), ['low', 'high'])
})

test('DeepSeek V4.1 Flash 1214 keeps its reasoning selector with a legacy independent copy', async () => {
  const model = 'deepseek-ai/DeepSeek-V4.1-Flash-1214'
  const cfg = normalizeConfig({
    providers: [
      { id: 'dsh-modelscope', dshProvider: 'modelscope', models: [{ id: model }] },
      { id: 'dsh-modelscope-copy', baseUrl: 'https://example.invalid', models: [{ id: model }] },
      { id: 'dsh-tokenrhythm', dshProvider: 'tokenrhythm', models: [{ id: 'deepseek-v4.1-flash-1214' }] }
    ],
    unifiedModels: [{
      id: 'DeepSeek-V4.1-Flash-1214',
      candidates: [
        { provider: 'dsh-modelscope', model },
        { provider: 'dsh-modelscope-copy', model },
        { provider: 'dsh-tokenrhythm', model: 'deepseek-v4.1-flash-1214' }
      ]
    }]
  })
  const efforts = ['off', 'low', 'medium', 'high', 'xhigh', 'max'].map((id) => ({ id, name: id }))
  const llm = { async resolveModelInfo() { return { reasoning: { efforts } } } }
  const adapter = createAdapter({ getConfig: () => cfg, engine: {}, llm })
  const info = await adapter.resolveModel('apiswitch', cfg.unifiedModels[0].id)
  assert.deepEqual(info.reasoning.efforts.map((effort) => effort.id), ['low', 'medium', 'high', 'xhigh', 'max'])
  const call = await adapter.prepareCall('apiswitch', cfg.unifiedModels[0].id)
  assert.deepEqual(call.model.reasoning, info.reasoning)
})

test('imported DSH routes reuse the original adapter and fail over before output', async () => {
  const cfg = normalizeConfig({
    routing: { attempts: 2, failureThreshold: 1 },
    providers: [
      { id: 'dsh-a', dshProvider: 'a', models: [{ id: 'a-model' }] },
      { id: 'dsh-b', dshProvider: 'b', models: [{ id: 'b-model' }] }
    ],
    unifiedModels: [{ id: 'fallback', candidates: [{ provider: 'dsh-a', model: 'a-model' }, { provider: 'dsh-b', model: 'b-model' }] }]
  })
  const seen = []
  const records = []
  const llm = { async *stream(options) {
    seen.push([options.provider, options.model, options.messages[0].content[0].text])
    if (options.provider === 'a') {
      yield { type: 'finish', reason: { kind: 'error', failure: { code: 'AUTH', message: 'bad key' } } }
      return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'answer' } }
    yield { type: 'usage', usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  } }
  const engine = createEngine({ getConfig: () => cfg, append: async (_home, record) => records.push(record) })
  const adapter = createAdapter({ getConfig: () => cfg, engine, llm })
  const prepared = await adapter.prepareCall('apiswitch', 'fallback')
  const chunks = []
  for await (const chunk of prepared.stream({ messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] })) chunks.push(chunk)
  assert.deepEqual(seen, [...Array.from({ length: 4 }, () => ['a', 'a-model', 'hello']), ['b', 'b-model', 'hello']])
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta').text, 'answer')
  assert.equal(chunks.at(-1).reason.kind, 'stop')
  assert.ok(engine.state.failures.get('dsh-a/a-model').until > Date.now())
  assert.equal(records.length, 1)
  assert.equal(records[0].model, 'fallback')
  assert.equal(records[0].provider, 'dsh-b')
  assert.equal(records[0].attempts, 2)
  assert.equal(records[0].ok, true)
  assert.equal(records[0].usage.totalTokens, 6)
  assert.deepEqual(records[0].attemptDetails.map((item) => [item.provider, item.ok, item.status]), [
    ...Array.from({ length: 4 }, () => ['dsh-a', false, 'AUTH']), ['dsh-b', true, 'ok']
  ])
})

test('an imported DSH route is not switched after it emits content', async () => {
  const cfg = normalizeConfig({
    providers: [{ id: 'dsh-a', dshProvider: 'a', models: [{ id: 'm' }] }, { id: 'dsh-b', dshProvider: 'b', models: [{ id: 'm' }] }],
    unifiedModels: [{ id: 'fallback', candidates: [{ provider: 'dsh-a', model: 'm' }, { provider: 'dsh-b', model: 'm' }] }]
  })
  const seen = []
  const records = []
  const llm = { async *stream(options) {
    seen.push(options.provider)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'partial' }
    yield { type: 'finish', reason: { kind: 'error', failure: { code: 'TRANSPORT', message: 'disconnected' } } }
  } }
  const engine = createEngine({ getConfig: () => cfg, append: async (_home, record) => records.push(record) })
  const prepared = await createAdapter({ getConfig: () => cfg, engine, llm }).prepareCall('apiswitch', 'fallback')
  const chunks = []
  for await (const chunk of prepared.stream({ messages: [] })) chunks.push(chunk)
  assert.deepEqual(seen, ['a'])
  assert.equal(chunks.at(-1).reason.failure.code, 'TRANSPORT')
  assert.equal(records.length, 1)
  assert.equal(records[0].ok, false)
  assert.equal(records[0].status, 'TRANSPORT')
  assert.equal(records[0].attemptDetails[0].afterOutput, true)
})

test('DSH failover can reach a fifth candidate despite a legacy limit of three', async () => {
  const providers = Array.from({ length: 5 }, (_, index) => ({ id: 'dsh-p' + index, dshProvider: 'p' + index, models: [{ id: 'm' }] }))
  const cfg = normalizeConfig({ routing: { attempts: 3 }, providers, unifiedModels: [{ id: 'fallback', candidates: providers.map((p) => ({ provider: p.id, model: 'm' })) }] })
  const tried = []
  const llm = { async *stream(options) {
    tried.push(options.provider)
    if (options.provider !== 'p4') {
      yield { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'unavailable' } } }
      return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'fifth works' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  } }
  const engine = createEngine({ getConfig: () => cfg, logEnabled: false })
  const prepared = await createAdapter({ getConfig: () => cfg, engine, llm }).prepareCall('apiswitch', 'fallback')
  const chunks = []
  for await (const chunk of prepared.stream({ messages: [] })) chunks.push(chunk)
  assert.deepEqual(tried, ['p0', 'p1', 'p2', 'p3'].flatMap((id) => Array(4).fill(id)).concat('p4'))
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta').text, 'fifth works')
  assert.equal(chunks.at(-1).reason.kind, 'stop')
})

test('DSH 429 retries three times before applying one cooldown and failing over', async () => {
  const cfg = normalizeConfig({ providers: [{ id: 'dsh-a', dshProvider: 'a', models: [{ id: 'm' }] }, { id: 'dsh-b', dshProvider: 'b', models: [{ id: 'm' }] }], unifiedModels: [{ id: 'fallback', candidates: [{ provider: 'dsh-a', model: 'm' }, { provider: 'dsh-b', model: 'm' }] }] })
  const seen = []
  const llm = { async *stream(options) {
    seen.push(options.provider)
    if (options.provider === 'a') {
      yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'limited' } } }
      return
    }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  } }
  const engine = createEngine({ getConfig: () => cfg, logEnabled: false })
  const prepared = await createAdapter({ getConfig: () => cfg, engine, llm }).prepareCall('apiswitch', 'fallback')
  for await (const _ of prepared.stream({ messages: [] })) void _
  assert.deepEqual(seen, ['a', 'a', 'a', 'a', 'b'])
  assert.equal(engine.state.failures.get('dsh-a/m').rateLimitCount, 1)
  assert.ok(engine.state.failures.get('dsh-a/m').rateLimitUntil > Date.now())
})

test('a successful retry does not switch or apply cooldown', async () => {
  const cfg = normalizeConfig({ providers: [{ id: 'dsh-a', dshProvider: 'a', models: [{ id: 'm' }] }, { id: 'dsh-b', dshProvider: 'b', models: [{ id: 'm' }] }], unifiedModels: [{ id: 'fallback', candidates: [{ provider: 'dsh-a', model: 'm' }, { provider: 'dsh-b', model: 'm' }] }] })
  let calls = 0
  const llm = { async *stream(options) {
    assert.equal(options.provider, 'a')
    calls++
    if (calls < 3) {
      yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'limited' } } }
      return
    }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  } }
  const engine = createEngine({ getConfig: () => cfg, logEnabled: false })
  const prepared = await createAdapter({ getConfig: () => cfg, engine, llm }).prepareCall('apiswitch', 'fallback')
  const chunks = []
  for await (const chunk of prepared.stream({ messages: [] })) chunks.push(chunk)
  assert.equal(calls, 3)
  assert.equal(chunks.at(-1).reason.kind, 'stop')
  assert.equal(engine.state.failures.size, 0)
})
