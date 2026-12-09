// OpenAI Chat Completions upstream client.
//
// The engine speaks exactly one dialect upstream (Chat Completions) because
// scope is provider switching, not protocol conversion. What this module adds
// over fetch is: a normalized delta stream, a usage tally, retry classification
// and a first-token/idle watchdog.

/** An upstream answered in a way the routing layer should classify. */
export class UpstreamError extends Error {
  constructor(message, { status = 0, code = '', retryable = true, body = '' } = {}) {
    super(message)
    this.name = 'UpstreamError'
    this.status = status
    this.code = code
    this.retryable = retryable
    this.body = body
  }
}

/** Whether an HTTP status is worth another candidate. */
export function isRetryableStatus(status) {
  return status === 401 || status === 403 || status === 404 || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500
}

/** HTTP status → a short code the console and logs can group on. */
export function statusCode(status) {
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 404) return 'NOT_FOUND'
  if (status === 429) return 'RATE_LIMIT'
  if (status >= 500) return 'UPSTREAM'
  return 'HTTP_' + status
}

/** Join a base url and a path without doubling slashes. */
export function joinUrl(baseUrl, suffix) {
  return baseUrl.replace(/\/+$/, '') + '/' + suffix.replace(/^\/+/, '')
}

/** Authorization and extra header lines for one provider. */
export function providerHeaders(provider) {
  const headers = { 'content-type': 'application/json', accept: 'text/event-stream' }
  const key = resolveApiKey(provider)
  if (key.length > 0) headers.authorization = 'Bearer ' + key
  for (const [name, value] of Object.entries(provider.headers ?? {})) {
    if (typeof value === 'string' && value.length > 0) headers[name.toLowerCase()] = value
  }
  return headers
}

/** The key for a provider: literal first, then the named environment variable. */
export function resolveApiKey(provider, env = process.env) {
  if (typeof provider.apiKey === 'string' && provider.apiKey.length > 0) return provider.apiKey
  if (typeof provider.apiKeyEnv === 'string' && provider.apiKeyEnv.length > 0) {
    const value = env[provider.apiKeyEnv]
    if (typeof value === 'string') return value
  }
  return ''
}

/**
 * Stream one Chat Completions call as normalized events.
 *
 * Events: {kind:'text-delta'|'reasoning-delta', text},
 * {kind:'tool-call-start', index, id, name}, {kind:'tool-call-delta', index, delta},
 * {kind:'usage', usage}, {kind:'finish', reason, status?}.
 */
export async function* streamChat(provider, request, options = {}) {
  const signal = options.signal
  const idleTimeoutMs = options.idleTimeoutMs ?? provider.timeoutMs ?? 120000
  const headers = { ...providerHeaders(provider), ...(options.headers ?? {}) }
  const body = JSON.stringify({
    model: request.model,
    messages: request.messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(request.tools !== undefined && request.tools.length > 0 ? { tools: request.tools } : {}),
    ...(request.toolChoice !== undefined ? { tool_choice: request.toolChoice } : {}),
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.reasoningEffort !== undefined ? { reasoning_effort: request.reasoningEffort } : {}),
    ...(request.maxTokens !== undefined && request.maxTokens > 0 ? { max_tokens: request.maxTokens } : {})
  })
  const consumer = new AbortController()
  const watchdog = createWatchdog(idleTimeoutMs, consumer, signal)
  try {
    let response
    try {
      response = await fetch(joinUrl(provider.baseUrl, 'chat/completions'), {
        method: 'POST',
        headers,
        body,
        signal: watchdog.signal
      })
    } catch (error) {
      throw networkFailure(error, signal, watchdog.signal)
    }
    if (!response.ok) {
      const text = await safeText(response)
      throw new UpstreamError(
        `upstream "${provider.id}" answered ${response.status}`,
        {
          status: response.status,
          code: statusCode(response.status),
          retryable: isRetryableStatus(response.status),
          body: text.slice(0, 2000)
        }
      )
    }
    if (response.body === null) throw new UpstreamError('upstream returned an empty body', { code: 'EMPTY_BODY' })
    let finishReason = 'stop'
    let sawUsage = false
    let sawFinishReason = false
    for await (const payload of readSse(response.body, watchdog, signal)) {
      if (payload === '[DONE]') break
      let chunk
      try {
        chunk = JSON.parse(payload)
      } catch {
        continue
      }
      if (chunk.error !== undefined) {
        throw new UpstreamError(
          typeof chunk.error?.message === 'string' ? chunk.error.message : 'upstream stream error',
          { code: 'STREAM_ERROR', body: payload.slice(0, 2000) }
        )
      }
      if (chunk.usage !== undefined && chunk.usage !== null) {
        sawUsage = true
        yield { kind: 'usage', usage: mapUsage(chunk.usage) }
      }
      const choice = chunk.choices?.[0]
      if (choice === undefined) continue
      const delta = choice.delta ?? {}
      const reasoning = delta.reasoning_content ?? delta.reasoning
      if (typeof reasoning === 'string' && reasoning.length > 0) {
        yield { kind: 'reasoning-delta', text: reasoning }
      }
      if (typeof delta.content === 'string' && delta.content.length > 0) {
        yield { kind: 'text-delta', text: delta.content }
      } else if (Array.isArray(delta.content)) {
        for (const part of delta.content) {
          if (typeof part?.text === 'string' && part.text.length > 0) yield { kind: 'text-delta', text: part.text }
        }
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          const index = typeof call?.index === 'number' ? call.index : 0
          if (typeof call?.id === 'string' && call.id.length > 0) {
            yield { kind: 'tool-call-start', index, id: call.id, name: call?.function?.name ?? '' }
          }
          if (typeof call?.function?.name === 'string' && call.function.name.length > 0 && !(typeof call?.id === 'string' && call.id.length > 0)) {
            yield { kind: 'tool-call-name', index, name: call.function.name }
          }
          if (typeof call?.function?.arguments === 'string' && call.function.arguments.length > 0) {
            yield { kind: 'tool-call-delta', index, delta: call.function.arguments }
          }
        }
      }
      if (typeof choice.finish_reason === 'string' && choice.finish_reason.length > 0) {
        finishReason = choice.finish_reason
        sawFinishReason = true
      }
    }
    if (!sawFinishReason && !sawUsage) {
      throw new UpstreamError('upstream stream ended before it reported a terminal event', { code: 'STREAM_TRUNCATED', retryable: true })
    }
    if (!sawUsage) yield { kind: 'usage', usage: emptyUsage() }
    yield { kind: 'finish', reason: mapFinishReason(finishReason) }
  } finally {
    watchdog.dispose()
  }
}

/** Fetch the upstream model list (used by "discover models" in the console). */
export async function listUpstreamModels(provider, options = {}) {
  const timeoutMs = options.timeoutMs ?? provider.timeoutMs ?? 20000
  const consumer = new AbortController()
  const watchdog = createWatchdog(timeoutMs, consumer, options.signal)
  try {
    const response = await fetch(joinUrl(provider.baseUrl, 'models'), {
      method: 'GET',
      headers: { ...providerHeaders(provider), accept: 'application/json' },
      signal: watchdog.signal
    })
    if (!response.ok) {
      throw new UpstreamError(`upstream "${provider.id}" model list answered ${response.status}`, {
        status: response.status,
        code: statusCode(response.status),
        retryable: false,
        body: (await safeText(response)).slice(0, 500)
      })
    }
    const parsed = await response.json()
    const data = Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed) ? parsed : []
    return data
      .map((entry) => (typeof entry?.id === 'string' ? entry.id : ''))
      .filter((id) => id.length > 0)
  } finally {
    watchdog.dispose()
  }
}

/** Split an SSE byte stream into `data:` payloads. */
export async function* readSse(stream, watchdog, callerSignal) {
  const decoder = new TextDecoder()
  let buffer = ''
  const reader = stream.getReader()
  try {
    for (;;) {
      if (callerSignal?.aborted === true) throw abortFailure(callerSignal)
      let result
      try {
        result = await reader.read()
      } catch (error) {
        throw networkFailure(error, callerSignal, watchdog.signal)
      }
      if (result.done === true) break
      watchdog.touch()
      buffer += decoder.decode(result.value, { stream: true })
      let boundary = /\r?\n\r?\n/.exec(buffer)
      while (boundary !== null) {
        const block = buffer.slice(0, boundary.index)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        const payload = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (payload.length > 0) yield payload
        boundary = /\r?\n\r?\n/.exec(buffer)
      }
    }
    buffer += decoder.decode()
    const rest = buffer.trim()
    if (rest.length > 0) {
      const payload = rest
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (payload.length > 0) yield payload
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // the stream is already closed; nothing to release
    }
  }
}

/** Map an OpenAI usage object onto the harness vocabulary. */
export function mapUsage(raw) {
  const input = numberOr(raw?.prompt_tokens, raw?.input_tokens)
  const output = numberOr(raw?.completion_tokens, raw?.output_tokens)
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: numberOr(raw?.total_tokens, input + output),
    cachedInputTokens: numberOr(raw?.prompt_tokens_details?.cached_tokens, 0),
    reasoningTokens: numberOr(raw?.completion_tokens_details?.reasoning_tokens, 0)
  }
}

export function emptyUsage() {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, reasoningTokens: 0 }
}

/** OpenAI finish_reason → the harness stop reason. */
export function mapFinishReason(reason) {
  if (reason === 'length') return 'length'
  if (reason === 'tool_calls' || reason === 'function_call') return 'tool-calls'
  if (reason === 'content_filter') return 'content-filter'
  return 'stop'
}

function numberOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function createWatchdog(idleTimeoutMs, consumer, callerSignal) {
  let timer
  const arm = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => consumer.abort(new UpstreamError('upstream stream went idle', { code: 'IDLE_TIMEOUT' })), idleTimeoutMs)
    timer.unref?.()
  }
  arm()
  const signal = callerSignal === undefined ? consumer.signal : AbortSignal.any([callerSignal, consumer.signal])
  return {
    signal,
    touch: arm,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer)
    }
  }
}

function abortFailure(signal) {
  return new UpstreamError('request aborted', { code: 'ABORTED', retryable: false, body: String(signal?.reason ?? '') })
}

function networkFailure(error, signal, watchdogSignal) {
  if (signal?.aborted === true) return abortFailure(signal)
  if (watchdogSignal?.aborted === true && watchdogSignal.reason?.code === 'IDLE_TIMEOUT') {
    return new UpstreamError('upstream stream went idle', { code: 'TIMEOUT', retryable: true })
  }
  const code = error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK'
  return new UpstreamError(error?.message ?? 'upstream request failed', { code, retryable: true })
}

async function safeText(response) {
  try {
    return await response.text()
  } catch {
    return ''
  }
}
