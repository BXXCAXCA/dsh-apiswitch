// The OpenAI-compatible endpoint.
//
// The harness reaches providers through the adapter; this server exists so the
// same routing is available to anything else that speaks Chat Completions (a
// workspace .env, a script, another tool) without a second gateway process.
// It binds loopback only and answers with the unified catalog.

import http from 'node:http'
import { modelCatalog } from './models.js'
import { emptyUsage } from './openai.js'

/** Token counters in the shape an OpenAI client expects. */
function openaiUsage(usage) {
  return {
    prompt_tokens: usage.inputTokens,
    completion_tokens: usage.outputTokens,
    total_tokens: usage.totalTokens
  }
}

const MAX_BODY_BYTES = 8 * 1024 * 1024

/** Status the OpenAI clients understand for one engine failure. */
function httpStatus(error) {
  const status = typeof error?.status === 'number' ? error.status : 0
  if (status >= 400 && status <= 599) return status
  if (error?.code === 'ABORTED') return 499
  if (error?.code === 'UNKNOWN_MODEL' || error?.code === 'INVALID_REQUEST') return 400
  if (error?.code === 'AUTH') return 401
  if (error?.code === 'RATE_LIMIT') return 429
  if (error?.code === 'TIMEOUT') return 504
  return 502
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('request body too large'), { code: 'INVALID_REQUEST', status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

/** Collect the whole answer for a non-streaming caller. */
async function collect(events) {
  let text = ''
  const toolCalls = []
  let usage = emptyUsage()
  let finish = 'stop'
  let provider = null
  const byIndex = new Map()
  for await (const event of events) {
    if (event.kind === 'route') {
      provider = event.provider
      continue
    }
    if (event.kind === 'reasoning-delta') continue
    if (event.kind === 'text-delta') {
      text += event.text
      continue
    }
    if (event.kind === 'tool-call-start') {
      const call = { id: event.id, name: event.name, arguments: '' }
      byIndex.set(event.index, call)
      toolCalls.push(call)
      continue
    }
    if (event.kind === 'tool-call-name') {
      const call = byIndex.get(event.index)
      if (call !== undefined) call.name = event.name
      continue
    }
    if (event.kind === 'tool-call-delta') {
      const call = byIndex.get(event.index)
      if (call !== undefined) call.arguments += event.delta
      continue
    }
    if (event.kind === 'usage') {
      usage = event.usage
      continue
    }
    if (event.kind === 'finish') finish = event.reason
  }
  return { text, toolCalls, usage, finish, provider }
}

/** One SSE frame. */
function frame(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`
}

/**
 * Create the gateway. `start()` binds loopback on the requested port (0 picks
 * a free one) and returns the resulting address.
 *
 * @param context - { engine, getConfig, version }
 */
export function createGateway({ engine, getConfig, version = '0.0.0' }) {
  let server = null
  let port = 0
  const sockets = new Set()

  const info = () => ({
    running: server !== null,
    host: '127.0.0.1',
    port,
    baseUrl: port > 0 ? `http://127.0.0.1:${port}/v1` : '',
    webUrl: port > 0 ? `http://127.0.0.1:${port}/ui/` : ''
  })

  const authorized = (req) => {
    const token = getConfig()?.gateway?.token
    if (typeof token !== 'string' || token.length === 0) return true
    const header = req.headers.authorization
    return typeof header === 'string' && header.replace(/^Bearer\s+/i, '') === token
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/v1/health')) {
      sendJson(res, 200, { status: 'ok', service: 'apiswitch', version })
      return
    }
    if (!authorized(req)) {
      sendJson(res, 401, { error: { message: 'missing or invalid API key', type: 'invalid_request_error', code: 'AUTH' } })
      return
    }
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      const models = modelCatalog(getConfig()).map((entry) => ({
        id: entry.id,
        object: 'model',
        created: 0,
        owned_by: 'apiswitch'
      }))
      sendJson(res, 200, { object: 'list', data: models })
      return
    }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      let body
      try {
        body = JSON.parse(await readBody(req))
      } catch (error) {
        sendJson(res, 400, { error: { message: String(error?.message ?? error), type: 'invalid_request_error' } })
        return
      }
      if (typeof body?.model !== 'string' || body.model.length === 0) {
        sendJson(res, 400, { error: { message: 'model is required', type: 'invalid_request_error', code: 'INVALID_REQUEST' } })
        return
      }
      const controller = new AbortController()
      res.on('close', () => controller.abort())
      const request = {
        model: body.model,
        messages: Array.isArray(body.messages) ? body.messages : [],
        tools: Array.isArray(body.tools) ? body.tools : undefined,
        toolChoice: body.tool_choice,
        temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
        maxTokens: typeof body.max_tokens === 'number' ? body.max_tokens : undefined,
        requestId: `gw-${Date.now().toString(36)}`,
        signal: controller.signal
      }
      const id = `chatcmpl-${Date.now().toString(36)}`
      try {
        if (body.stream === true) {
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache',
            connection: 'keep-alive'
          })
          res.write(frame({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] }))
          let usage = null
          for await (const event of engine.stream(request)) {
            if (event.kind === 'text-delta') {
              res.write(frame({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { content: event.text }, finish_reason: null }] }))
              continue
            }
            if (event.kind === 'tool-call-start') {
              res.write(frame({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { tool_calls: [{ index: event.index, id: event.id, type: 'function', function: { name: event.name, arguments: '' } }] }, finish_reason: null }] }))
              continue
            }
            if (event.kind === 'tool-call-delta') {
              res.write(frame({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { tool_calls: [{ index: event.index, function: { arguments: event.delta } }] }, finish_reason: null }] }))
              continue
            }
            if (event.kind === 'usage') {
              usage = event.usage
              continue
            }
            if (event.kind === 'finish') {
              const finishReason = event.reason === 'length' ? 'length' : event.reason === 'tool-calls' ? 'tool_calls' : 'stop'
              res.write(frame({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }))
            }
          }
          if (usage !== null) res.write(frame({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [], usage: openaiUsage(usage) }))
          res.write('data: [DONE]\n\n')
          res.end()
          return
        }
        const result = await collect(engine.stream(request))
        const message = { role: 'assistant', content: result.text.length > 0 ? result.text : null }
        if (result.toolCalls.length > 0) {
          message.tool_calls = result.toolCalls.map((call, index) => ({
            id: call.id,
            index,
            type: 'function',
            function: { name: call.name, arguments: call.arguments.length > 0 ? call.arguments : '{}' }
          }))
        }
        sendJson(res, 200, {
          id,
          object: 'chat.completion',
          created: 0,
          model: body.model,
          choices: [
            {
              index: 0,
              message,
              finish_reason: result.toolCalls.length > 0 ? 'tool_calls' : result.finish === 'length' ? 'length' : 'stop'
            }
          ],
          usage: openaiUsage(result.usage)
        })
      } catch (error) {
        if (res.headersSent) {
          res.write(frame({ error: { message: String(error?.message ?? error), type: 'upstream_error' } }))
          res.end()
          return
        }
        sendJson(res, httpStatus(error), {
          error: { message: String(error?.message ?? error), type: 'upstream_error', code: error?.code ?? 'UPSTREAM' }
        })
      }
      return
    }
    sendJson(res, 404, { error: { message: 'not found', type: 'invalid_request_error' } })
  }

  async function start(desiredPort = 0) {
    if (server !== null) return info()
    const created = http.createServer((req, res) => {
      handle(req, res).catch((error) => {
        if (!res.headersSent) sendJson(res, 500, { error: { message: String(error?.message ?? error) } })
        else res.end()
      })
    })
    created.on('connection', (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
    })
    await new Promise((resolve, reject) => {
      created.once('error', reject)
      created.listen(desiredPort, '127.0.0.1', () => {
        created.removeListener('error', reject)
        resolve()
      })
    })
    server = created
    port = created.address().port
    return info()
  }

  async function stop() {
    if (server === null) return info()
    const closing = server
    server = null
    port = 0
    for (const socket of sockets) socket.destroy()
    sockets.clear()
    await new Promise((resolve) => closing.close(() => resolve()))
    return info()
  }

  return { start, stop, info }
}
