// The routing engine: one call, several possible upstreams, one answer.
//
// Failover happens only before the first piece of content. Once the user can
// read (or a tool call is underway) switching upstreams would duplicate output,
// so a late failure is surfaced instead of retried.

import { createRouterState, planAttempts, noteFailure, noteSuccess } from './routing.js'
import { resolveModelEntry } from './models.js'
import { streamChat, UpstreamError } from './openai.js'
import { appendRecord } from './logs.js'

/** Request-level failures: another upstream would receive the same bad input. */
const REQUEST_LEVEL_STATUS = new Set([400, 413, 422])

export function shouldFailover(error) {
  if (error instanceof UpstreamError) {
    if (error.code === 'ABORTED') return false
    if (REQUEST_LEVEL_STATUS.has(error.status)) return false
    return true
  }
  return false
}

/**
 * Build the engine over a configuration getter.
 *
 * `getConfig()` returns the current validated configuration; the engine never
 * caches it, so a saved change applies to the next call.
 */
export function createEngine({ getConfig, routerState = createRouterState(), append = appendRecord, home, now = () => Date.now(), logEnabled = true }) {
  const state = routerState
  return {
    state,
    /** Normalized event stream for one unified (or passthrough) model id. */
    async *stream(request) {
      const config = getConfig()
      const entry = resolveModelEntry(config, request.model)
      if (entry === undefined) throw new UpstreamError(`unknown model "${request.model}"`, { code: 'UNKNOWN_MODEL', retryable: false })
      const attempts = planAttempts(config, entry.record, state, now())
      if (attempts.length === 0) throw new UpstreamError(`no usable upstream for "${request.model}"`, { code: 'NO_UPSTREAM', retryable: false })
      const startedAt = now()
      let attemptIndex = 0
      let lastError
      for (const attempt of attempts) {
        attemptIndex += 1
        const firstTokenAt = { value: 0 }
        let emitted = false
        const buffered = []
        try {
          const events = streamChat(attempt.provider, {
            model: attempt.model.id,
            messages: request.messages,
            tools: request.tools,
            toolChoice: request.toolChoice,
            temperature: request.temperature,
            maxTokens: request.maxTokens
          }, { signal: request.signal })
          for await (const event of events) {
            if (event.kind === 'usage' || event.kind === 'finish') {
              buffered.push(event)
              continue
            }
            if (!emitted) {
              emitted = true
              firstTokenAt.value = now() - startedAt
              yield { kind: 'route', provider: attempt.provider.id, upstreamModel: attempt.model.id, attempt: attemptIndex }
              for (const pending of buffered) yield pending
              buffered.length = 0
            }
            yield event
          }
          for (const pending of buffered) {
            if (!emitted) {
              emitted = true
              firstTokenAt.value = now() - startedAt
              yield { kind: 'route', provider: attempt.provider.id, upstreamModel: attempt.model.id, attempt: attemptIndex }
            }
            yield pending
          }
          noteSuccess(state, attempt.key)
          if (logEnabled) {
            const usage = buffered.find((event) => event.kind === 'usage')?.usage ?? null
            await recordSafely(append, home, {
              id: request.requestId,
              model: request.model,
              provider: attempt.provider.id,
              upstreamModel: attempt.model.id,
              ok: true,
              status: 'ok',
              latencyMs: now() - startedAt,
              firstTokenMs: firstTokenAt.value,
              attempts: attemptIndex,
              usage
            })
          }
          return
        } catch (error) {
          lastError = error
          noteFailure(state, attempt.key, config, now())
          const more = attemptIndex < attempts.length
          if (more && !emitted && shouldFailover(error)) continue
          if (logEnabled) {
            await recordSafely(append, home, {
              id: request.requestId,
              model: request.model,
              provider: attempt.provider.id,
              upstreamModel: attempt.model.id,
              ok: false,
              status: error?.code ?? 'ERROR',
              httpStatus: error?.status ?? 0,
              latencyMs: now() - startedAt,
              firstTokenMs: firstTokenAt.value,
              attempts: attemptIndex,
              error: String(error?.message ?? error).slice(0, 500)
            })
          }
          throw error
        }
      }
      throw lastError ?? new UpstreamError(`no usable upstream for "${request.model}"`, { code: 'NO_UPSTREAM', retryable: false })
    }
  }
}

async function recordSafely(append, home, record) {
  try {
    await append(home, record)
  } catch {
    // logging must never break a model call
  }
}
