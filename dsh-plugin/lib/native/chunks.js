// Routing-engine events → harness stream chunks.
//
// The harness reads a model call as an append-only chunk stream and expects it
// to end with exactly one `usage` and one `finish` chunk; a stream that stops
// early is a silent failure (STREAM_CLOSED), so this module always terminates
// one, either with a normal reason or with an in-band error finish.
//
// Failures travel in-band rather than as throws: the harness keeps the `code` of
// a thrown value only when it is its own HarnessError class, and this plugin
// does not depend on that package, so a thrown plain Error would degrade to
// UNKNOWN. `finish.reason.failure` is passed through untouched.

import { emptyUsage } from './openai.js'

/** Codes the harness recognises on a failure. */
const HARNESS_CODES = new Set([
  'ABORTED', 'AUTH', 'CONTEXT_WINDOW_EXCEEDED', 'DUPLICATE_ADAPTER', 'DUPLICATE_DISCOVERY',
  'EMPTY_RESPONSE', 'FILES_API', 'IMAGE_OFFLOAD_REQUIRED', 'INVALID_ADAPTER', 'INVALID_CATALOG',
  'INVALID_CONFIG', 'INVALID_CREDENTIAL', 'INVALID_DIRECTORY', 'INVALID_DISCOVERY', 'INVALID_MODEL_CONTEXT',
  'INVALID_MODEL_INFO', 'INVALID_MODEL_MAX_TOKENS', 'INVALID_MODEL_REASONING', 'INVALID_PREPARED_CALL',
  'INVALID_REPLAY_STATE', 'INVALID_REQUEST', 'INVALID_RESPONSE', 'MALFORMED_RESPONSE', 'MISSING_CREDENTIAL',
  'MODEL_SWITCH_COMPACTION_FAILED', 'MODEL_UNSUPPORTED', 'NO_ADAPTER', 'NO_CREDENTIAL_STORE',
  'NO_DISCOVERY', 'PI_AI_ERROR', 'QUOTA', 'RATE_LIMIT', 'REGISTRATION_DISPOSED', 'REQUEST_EXTENSION',
  'REQUEST_HEADERS', 'SERVER', 'STREAM_CLOSED', 'TIMEOUT', 'TRANSPORT', 'UNKNOWN', 'UNKNOWN_MODEL',
  'UNSTORABLE_PROVIDER_ID', 'UNSUPPORTED_CONTENT', 'UNSUPPORTED_OPTION', 'UNSUPPORTED_REASONING_EFFORT'
])

/** Upstream failure codes that have a harness equivalent. */
const UPSTREAM_CODES = {
  ABORTED: 'ABORTED',
  UNKNOWN_MODEL: 'UNKNOWN_MODEL',
  NO_UPSTREAM: 'INVALID_REQUEST',
  AUTH: 'AUTH',
  NOT_FOUND: 'UNKNOWN_MODEL',
  RATE_LIMIT: 'RATE_LIMIT',
  TIMEOUT: 'TIMEOUT',
  IDLE_TIMEOUT: 'TIMEOUT',
  NETWORK: 'TRANSPORT',
  STREAM_TRUNCATED: 'STREAM_CLOSED',
  STREAM_ERROR: 'SERVER',
  EMPTY_BODY: 'EMPTY_RESPONSE',
  UPSTREAM: 'SERVER'
}

/** Map one thrown engine/upstream failure onto a harness failure code. */
export function harnessCode(error) {
  const code = error?.code
  if (typeof code === 'string' && HARNESS_CODES.has(code)) return code
  if (typeof code === 'string' && UPSTREAM_CODES[code] !== undefined) return UPSTREAM_CODES[code]
  const status = typeof error?.status === 'number' ? error.status : 0
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 404) return 'UNKNOWN_MODEL'
  if (status === 408) return 'TIMEOUT'
  if (status === 429) return 'RATE_LIMIT'
  if (status === 400 || status === 413 || status === 422) return 'INVALID_REQUEST'
  return 'SERVER'
}

/** Detach one failure into the harness LlmFailure shape. */
export function harnessFailure(error) {
  const failure = {
    message: typeof error?.message === 'string' && error.message.length > 0 ? error.message : 'upstream request failed',
    code: harnessCode(error)
  }
  if (typeof error?.status === 'number' && error.status > 0) failure.status = error.status
  return failure
}

/**
 * Map engine usage onto the harness token vocabulary.
 *
 * The harness counts uncached input only and reports cache hits separately, so
 * the upstream's prompt total is split instead of copied.
 */
export function toHarnessUsage(usage) {
  const prompt = numberOr(usage?.inputTokens, 0)
  const output = numberOr(usage?.outputTokens, 0)
  const cached = numberOr(usage?.cachedInputTokens ?? usage?.cacheReadTokens, 0)
  const input = Math.max(0, prompt - cached)
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: numberOr(usage?.totalTokens, prompt + output),
    ...(cached > 0 ? { cacheReadTokens: cached } : {})
  }
}

/**
 * Stream one engine call as harness chunks.
 *
 * @param events - async iterable of routing-engine events.
 * @param options - { signal } for caller cancellation.
 */
export async function* toHarnessChunks(events, options = {}) {
  const signal = options.signal
  const blocks = []
  let nextIndex = 0
  let textBlock
  let reasoningBlock
  const toolBlocks = new Map()
  let usage = null
  let reason = null
  let failure = null

  const allocate = (type) => {
    const block = { index: nextIndex, type, text: '', args: '', id: '', name: '' }
    nextIndex += 1
    blocks.push(block)
    return block
  }

  try {
    for await (const event of events) {
      if (event?.kind === 'route') continue
      if (event?.kind === 'reasoning-delta') {
        if (reasoningBlock === undefined) {
          reasoningBlock = allocate('reasoning')
          yield { type: 'block-start', index: reasoningBlock.index, blockType: 'reasoning' }
        }
        reasoningBlock.text += event.text
        yield { type: 'reasoning-delta', index: reasoningBlock.index, text: event.text }
        continue
      }
      if (event?.kind === 'text-delta') {
        if (textBlock === undefined) {
          textBlock = allocate('text')
          yield { type: 'block-start', index: textBlock.index, blockType: 'text' }
        }
        textBlock.text += event.text
        yield { type: 'text-delta', index: textBlock.index, text: event.text }
        continue
      }
      if (event?.kind === 'tool-call-start') {
        const key = typeof event.index === 'number' ? event.index : toolBlocks.size
        if (toolBlocks.has(key)) continue
        const block = allocate('tool-call')
        block.id = typeof event.id === 'string' && event.id.length > 0 ? event.id : `call_${block.index}`
        block.name = typeof event.name === 'string' ? event.name : ''
        toolBlocks.set(key, block)
        yield { type: 'block-start', index: block.index, blockType: 'tool-call' }
        continue
      }
      if (event?.kind === 'tool-call-name') {
        const block = toolBlocks.get(typeof event.index === 'number' ? event.index : 0)
        if (block !== undefined && block.name.length === 0 && typeof event.name === 'string') block.name = event.name
        continue
      }
      if (event?.kind === 'tool-call-delta') {
        const key = typeof event.index === 'number' ? event.index : 0
        let block = toolBlocks.get(key)
        if (block === undefined) {
          block = allocate('tool-call')
          block.id = `call_${block.index}`
          toolBlocks.set(key, block)
          yield { type: 'block-start', index: block.index, blockType: 'tool-call' }
        }
        block.args += event.delta
        yield {
          type: 'tool-call-delta',
          index: block.index,
          id: block.id,
          ...(block.name.length > 0 ? { name: block.name } : {}),
          argumentsDelta: event.delta
        }
        continue
      }
      if (event?.kind === 'usage') {
        usage = event.usage
        continue
      }
      if (event?.kind === 'finish') reason = event.reason
    }
  } catch (error) {
    failure = harnessFailure(error)
  }

  for (const block of blocks) {
    if (block.type === 'text') yield { type: 'block-end', index: block.index, block: { type: 'text', text: block.text } }
    else if (block.type === 'reasoning') yield { type: 'block-end', index: block.index, block: { type: 'reasoning', text: block.text } }
    else if (block.type === 'tool-call') {
      yield {
        type: 'block-end',
        index: block.index,
        block: { type: 'tool-call', id: block.id, name: block.name, arguments: block.args.length > 0 ? block.args : '{}' }
      }
    }
  }

  yield { type: 'usage', usage: toHarnessUsage(usage ?? emptyUsage()) }

  if (signal?.aborted === true || failure?.code === 'ABORTED' || reason === 'aborted') {
    yield { type: 'finish', reason: { kind: 'aborted', failure: failure ?? { message: 'request aborted by caller', code: 'ABORTED' } } }
    return
  }
  if (failure !== null) {
    yield { type: 'finish', reason: { kind: 'error', failure } }
    return
  }
  if (reason === null) {
    yield {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'upstream stream ended without a terminal event', code: 'STREAM_CLOSED' } }
    }
    return
  }
  const hasToolCalls = blocks.some((block) => block.type === 'tool-call')
  if (reason === 'length') {
    yield { type: 'finish', reason: { kind: 'max-tokens' } }
    return
  }
  if (hasToolCalls) {
    yield { type: 'finish', reason: { kind: 'tool-calls' } }
    return
  }
  if (blocks.length === 0) {
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'the model returned an empty response', code: 'EMPTY_RESPONSE' } } }
    return
  }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

function numberOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}
