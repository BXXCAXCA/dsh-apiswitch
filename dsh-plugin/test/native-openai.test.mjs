import assert from 'node:assert/strict'
import { test } from 'node:test'
import http from 'node:http'
import { streamChat, listUpstreamModels, UpstreamError, mapUsage, mapFinishReason, joinUrl } from '../lib/native/openai.js'

/** Start a throwaway upstream; `handler(req, res, url)` answers requests. */
async function upstream(handler) {
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => handler(req, res, Buffer.concat(chunks).toString('utf8')))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    provider: { id: 'mock', baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: 'sk-mock', headers: {}, timeoutMs: 5000 },
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

function sse(res, payloads) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const payload of payloads) res.write('data: ' + JSON.stringify(payload) + '\n\n')
  res.write('data: [DONE]\n\n')
  res.end()
}

async function collect(iterator) {
  const events = []
  for await (const event of iterator) events.push(event)
  return events
}

test('streamChat normalizes text deltas, reasoning and usage', async () => {
  const server = await upstream((req, res, body) => {
    const parsed = JSON.parse(body)
    assert.equal(parsed.model, 'm1')
    assert.equal(parsed.stream, true)
    assert.equal(req.headers.authorization, 'Bearer sk-mock')
    sse(res, [
      { choices: [{ delta: { reasoning_content: 'think ' } }] },
      { choices: [{ delta: { content: 'hel' } }] },
      { choices: [{ delta: { content: 'lo' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 } }
    ])
  })
  try {
    const events = await collect(streamChat(server.provider, { model: 'm1', messages: [{ role: 'user', content: 'hi' }] }))
    assert.deepEqual(events.map((event) => event.kind), ['reasoning-delta', 'text-delta', 'text-delta', 'usage', 'finish'])
    assert.equal(events[1].text, 'hel')
    assert.deepEqual(events[3].usage, { inputTokens: 11, outputTokens: 3, totalTokens: 14, cachedInputTokens: 0, reasoningTokens: 0 })
    assert.equal(events[4].reason, 'stop')
  } finally {
    await server.close()
  }
})

test('streamChat streams tool calls and maps the finish reason', async () => {
  const server = await upstream((req, res) => {
    sse(res, [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'read_file', arguments: '' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"pa' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"a"}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }
    ])
  })
  try {
    const events = await collect(streamChat(server.provider, { model: 'm1', messages: [], tools: [{ type: 'function', function: { name: 'read_file' } }] }))
    const kinds = events.map((event) => event.kind)
    assert.deepEqual(kinds, ['tool-call-start', 'tool-call-delta', 'tool-call-delta', 'usage', 'finish'])
    assert.equal(events[0].id, 'call_1')
    assert.equal(events[0].name, 'read_file')
    assert.equal(events[1].delta + events[2].delta, '{"path":"a"}')
    assert.equal(events[4].reason, 'tool-calls')
  } finally {
    await server.close()
  }
})

test('streamChat classifies upstream failures', async () => {
  const server = await upstream((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'slow down' } }))
  })
  try {
    await assert.rejects(
      collect(streamChat(server.provider, { model: 'm1', messages: [] })),
      (error) => {
        assert.equal(error instanceof UpstreamError, true)
        assert.equal(error.status, 429)
        assert.equal(error.code, 'RATE_LIMIT')
        assert.equal(error.retryable, true)
        return true
      }
    )
  } finally {
    await server.close()
  }
})

test('a stalled stream trips the idle watchdog', async () => {
  const server = await upstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'a' } }] }) + '\n\n')
    // never ends
  })
  try {
    const provider = { ...server.provider, timeoutMs: 120 }
    await assert.rejects(collect(streamChat(provider, { model: 'm1', messages: [] })), { code: 'TIMEOUT' })
  } finally {
    await server.close()
  }
})

test('CRLF SSE frames are delivered before the upstream closes, even across byte boundaries', async () => {
  let finishResponse
  const server = await upstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'first' } }] }) + '\r\n\r')
    setTimeout(() => res.write('\n'), 10)
    finishResponse = () => res.end('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\r\n\r\ndata: [DONE]\r\n\r\n')
  })
  try {
    const iterator = streamChat(server.provider, { model: 'm1', messages: [] })
    const first = await iterator.next()
    assert.equal(first.value.text, 'first')
    finishResponse()
    assert.equal((await collect(iterator)).at(-1).kind, 'finish')
  } finally {
    finishResponse?.()
    await server.close()
  }
})

test('listUpstreamModels reads ids and reports auth failures', async () => {
  const server = await upstream((req, res) => {
    if (req.headers.authorization !== 'Bearer sk-mock') {
      res.writeHead(401)
      res.end('{}')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }, { nope: true }] }))
  })
  try {
    assert.deepEqual(await listUpstreamModels(server.provider), ['m1', 'm2'])
    await assert.rejects(listUpstreamModels({ ...server.provider, apiKey: 'wrong' }), /answered 401/)
  } finally {
    await server.close()
  }
})

test('helpers map usage, finish reasons and urls', () => {
  assert.equal(mapUsage({ input_tokens: 2, output_tokens: 4 }).totalTokens, 6)
  assert.equal(mapUsage({ prompt_tokens_details: { cached_tokens: 7 }, completion_tokens_details: { reasoning_tokens: 5 } }).cachedInputTokens, 7)
  assert.equal(mapFinishReason('length'), 'length')
  assert.equal(mapFinishReason('content_filter'), 'content-filter')
  assert.equal(mapFinishReason('weird'), 'stop')
  assert.equal(joinUrl('https://a.test/v1/', '/chat/completions'), 'https://a.test/v1/chat/completions')
})
