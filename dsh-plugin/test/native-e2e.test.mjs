// End-to-end: two mock upstreams, one failing, one answering.
//
// This exercises the path a real caller takes: gateway HTTP request -> engine ->
// first upstream fails before any content -> second upstream streams -> answer.
// It also proves the failing provider cools down for later requests.

import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { mkdirSync, rmSync } from 'node:fs'

import { normalizeConfig } from '../lib/native/config.js'
import { createEngine } from '../lib/native/engine.js'
import { createGateway } from '../lib/native/gateway.js'
import { createAdapter } from '../lib/native/adapter.js'

/** Start one mock upstream and count the calls it receives. */
async function mockUpstream(handler) {
  const requests = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
      handler(req, res)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseUrl: 'http://127.0.0.1:' + port + '/v1',
    requests,
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

function sseChunk(payload) {
  return 'data: ' + JSON.stringify(payload) + '\n\n'
}

function failingUpstream(req, res) {
  res.writeHead(500, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: { message: 'upstream a is down' } }))
}

function answeringUpstream(text) {
  return (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    res.write(sseChunk({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] }))
    for (const piece of [text.slice(0, 5), text.slice(5)]) {
      res.write(sseChunk({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: piece } }] }))
    }
    res.write(sseChunk({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }))
    res.write(sseChunk({ id: 'x', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 } }))
    res.write('data: [DONE]\n\n')
    res.end()
  }
}

function configWith(providers) {
  return normalizeConfig({
    providerId: 'apiswitch',
    displayName: 'APISwitch',
    gateway: { enabled: true, port: 0, token: '' },
    routing: { attempts: 3, cooldownMs: 60000, failureThreshold: 1 },
    providers,
    unifiedModels: [{ id: 'fast', label: 'Fast', candidates: [{ provider: 'a', model: 'a-model' }, { provider: 'b', model: 'b-model' }] }]
  })
}

async function boot(providers) {
  const home = path.join(os.tmpdir(), 'apiswitch-e2e-' + Math.random().toString(36).slice(2))
  mkdirSync(home, { recursive: true })
  const config = configWith(providers)
  const engine = createEngine({ getConfig: () => config, home })
  const gateway = createGateway({ engine, getConfig: () => config, version: '0.0.0-test' })
  const info = await gateway.start(0)
  return { home, config, gateway, info }
}

test('gateway fails over before the first token and answers from the second upstream', async () => {
  const a = await mockUpstream(failingUpstream)
  const b = await mockUpstream(answeringUpstream('hello from b'))
  const { home, gateway, info } = await boot([
    { id: 'a', label: 'A', baseUrl: a.baseUrl, apiKey: 'k-a', models: [{ id: 'a-model', label: 'A model' }] },
    { id: 'b', label: 'B', baseUrl: b.baseUrl, apiKey: 'k-b', models: [{ id: 'b-model', label: 'B model' }] }
  ])
  try {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fast', messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.choices[0].message.content, 'hello from b')
    assert.equal(body.usage.prompt_tokens, 11)
    assert.equal(a.requests.length, 4)
    assert.equal(b.requests.length, 1)
    assert.equal(a.requests[0].model, 'a-model')
    assert.equal(b.requests[0].model, 'b-model')

    // The failure cooled upstream A, so the next request starts at B.
    const second = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fast', messages: [{ role: 'user', content: 'again' }] })
    })
    assert.equal(second.status, 200)
    assert.equal((await second.json()).choices[0].message.content, 'hello from b')
    assert.equal(a.requests.length, 4)
    assert.equal(b.requests.length, 2)
  } finally {
    await gateway.stop()
    await a.close()
    await b.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('streaming call emits the content of the healthy upstream as SSE', async () => {
  const a = await mockUpstream(failingUpstream)
  const b = await mockUpstream(answeringUpstream('streamed answer'))
  const { home, gateway, info } = await boot([
    { id: 'a', label: 'A', baseUrl: a.baseUrl, models: [{ id: 'a-model', label: 'A model' }] },
    { id: 'b', label: 'B', baseUrl: b.baseUrl, models: [{ id: 'b-model', label: 'B model' }] }
  ])
  try {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fast', stream: true, messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/)
    const text = await response.text()
    const deltas = text.split('\n\n').filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    const content = deltas
      .map((line) => JSON.parse(line.slice(6)))
      .map((chunk) => chunk.choices?.[0]?.delta?.content ?? '')
      .join('')
    assert.equal(content, 'streamed answer')
    assert.match(text, /data: \[DONE\]/)
  } finally {
    await gateway.stop()
    await a.close()
    await b.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('every candidate failing surfaces one error and no partial answer', async () => {
  const a = await mockUpstream(failingUpstream)
  const b = await mockUpstream(failingUpstream)
  const { home, gateway, info } = await boot([
    { id: 'a', label: 'A', baseUrl: a.baseUrl, models: [{ id: 'a-model', label: 'A model' }] },
    { id: 'b', label: 'B', baseUrl: b.baseUrl, models: [{ id: 'b-model', label: 'B model' }] }
  ])
  try {
    const response = await fetch(info.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fast', messages: [{ role: 'user', content: 'hi' }] })
    })
    // An upstream HTTP status is passed through, so two failing 500s answer 500.
    assert.ok(response.status >= 500, 'expected a server error, got ' + response.status)
    const body = await response.json()
    assert.match(body.error.message, /upstream/i)
    assert.equal(a.requests.length, 4)
    assert.equal(b.requests.length, 4)
  } finally {
    await gateway.stop()
    await a.close()
    await b.close()
    rmSync(home, { recursive: true, force: true })
  }
})


test('independent copy sends its own API key without invoking the original DSH provider', async () => {
  let authorization = ''
  const upstream = await mockUpstream((req, res) => {
    authorization = req.headers.authorization
    answeringUpstream('copy reply')(req, res)
  })
  const home = path.join(os.tmpdir(), 'apiswitch-copy-' + Math.random().toString(36).slice(2))
  mkdirSync(home, { recursive: true })
  try {
    const cfg = normalizeConfig({ providers: [
      { id: 'source', dshProvider: 'dsh-source', models: [{ id: 'm' }] },
      { id: 'source-copy', internalOnly: true, baseUrl: upstream.baseUrl, apiKey: 'copy-secret', models: [{ id: 'm' }] }
    ], unifiedModels: [{ id: 'unified', candidates: [{ provider: 'source-copy', model: 'm' }] }] })
    const engine = createEngine({ getConfig: () => cfg, home })
    let dshCalls = 0
    const adapter = createAdapter({ getConfig: () => cfg, engine, llm: { stream() { dshCalls++; throw Error('unexpected DSH call') } } })
    const call = await adapter.prepareCall('apiswitch', 'unified')
    const chunks = []
    for await (const chunk of call.stream({ messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] })) chunks.push(chunk)
    assert.equal(authorization, 'Bearer copy-secret')
    assert.equal(dshCalls, 0)
    assert.ok(chunks.some((chunk) => chunk.type === 'text-delta'))
  } finally { await upstream.close(); rmSync(home, { recursive: true, force: true }) }
})
