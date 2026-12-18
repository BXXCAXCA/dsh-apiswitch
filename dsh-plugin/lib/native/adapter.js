// The harness-facing adapter: one provider route, many upstreams behind it.
//
// `ctx.llm.registerAdapter(['apiswitch'], adapter)` makes the harness treat this
// plugin as the provider "apiswitch"; the adapter's job is only to lower a
// harness request into the routing engine and its events back into harness
// chunks. Which real endpoint answers is the engine's business, so switching
// providers or models never changes the selected provider or model id.

import { modelCatalog, resolveModelEntry } from './models.js'
import { toWireMessages, toWireTools } from './wire.js'
import { toHarnessChunks } from './chunks.js'
import { planAttempts, noteFailure, noteSuccess } from './routing.js'
import { MAX_CANDIDATE_RETRIES } from './engine.js'

function configuredReasoning(model) {
  if (model?.reasoningEfforts?.length) {
    return { efforts: model.reasoningEfforts.map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) })) }
  }
  if (/(?:^|\/)deepseek-v4\.1-flash-1017$/i.test(model?.id ?? '')) {
    return { efforts: ['low', 'high', 'max'].map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) })) }
  }
}

/** Empty catalog label fallback: the id is always a usable display name. */
function labelOf(entry) {
  if (typeof entry?.label === 'string' && entry.label.length > 0) return entry.label
  return String(entry?.id ?? '')
}

/** Build the ModelInfo the harness expects for one catalog entry. */
function modelInfo(provider, id, entry) {
  const contextWindow = Number.isSafeInteger(entry?.contextWindow) && entry.contextWindow > 0
    ? entry.contextWindow
    : undefined
  return {
    provider,
    id,
    name: labelOf(entry) || id,
    inputModalities: ['text'],
    ...(contextWindow === undefined ? {} : { context: { contextWindow } })
  }
}

/**
 * Create the adapter bound to a live configuration getter and routing engine.
 *
 * @param context - { getConfig(), engine } where getConfig() returns the current
 *   validated configuration and engine is a createEngine() result.
 */
export function createAdapter({ getConfig, engine, llm, providerId = 'apiswitch' }) {
  return {
    providerInfo(provider) {
      const config = getConfig()
      const name = typeof config?.displayName === 'string' && config.displayName.length > 0 ? config.displayName : 'APISwitch'
      return { id: provider, name }
    },

    providerRetryPolicy() {
      // The engine already fails over between upstreams; letting the harness
      // retry the whole route on top of that would multiply the attempts.
      return { mode: 'normal', maxRetries: 0 }
    },

    imageRequestPricing() {
      // APISwitch does not declare provider-specific visual-token pricing.
      // Match the harness adapter default so context metering can use its
      // neutral estimate instead of failing during compaction.
      return undefined
    },

    imageRequestTarget(_provider, _model, image) {
      // Match LlmAdapter's default projection: preserve normalized dimensions
      // and byte size. APISwitch's wire conversion remains text-only.
      return {
        width: image.width,
        height: image.height,
        maxImageBytes: image.bytes,
        imageTargetBytes: image.bytes
      }
    },

    listModels(provider) {
      const entries = modelCatalog(getConfig())
      return Promise.resolve(entries.map((entry) => modelInfo(provider, String(entry.id), entry)))
    },

    async resolveModel(provider, model, signal) {
      const config = getConfig()
      const resolved = resolveModelEntry(config, model)
      const catalogEntry = modelCatalog(config).find((entry) => entry.id === model)
      const result = modelInfo(provider, model, catalogEntry ?? resolved?.record ?? { id: model, label: model })
      const candidates = (resolved?.record.candidates ?? []).filter((candidate) => {
        const upstream = config.providers.find((item) => item.id === candidate.provider)
        return upstream?.enabled !== false && upstream?.models.some((item) => item.id === candidate.model && item.enabled !== false)
      })
      const metadata = await Promise.all(candidates.map(async (candidate) => {
        const upstream = config.providers.find((item) => item.id === candidate.provider)
        const configured = configuredReasoning(upstream.models.find((item) => item.id === candidate.model))
        if (!upstream.dshProvider) return { reasoning: configured }
        if (upstream.dshProvider === providerId) return undefined
        let info
        let listed
        try { info = await llm?.resolveModelInfo?.(upstream.dshProvider, candidate.model, signal) } catch {}
        if (info?.reasoning) return info
        try { listed = (await llm?.listModels?.(upstream.dshProvider))?.find((item) => item.id === candidate.model) } catch {}
        return { ...listed, ...info, reasoning: listed?.reasoning ?? configured }
      }))
      const windows = metadata.map((item) => item?.context?.contextWindow)
      if (!result.context && windows.length > 0 && windows.every((value) => Number.isSafeInteger(value) && value > 0)) {
        result.context = { contextWindow: Math.min(...windows) }
      }
      const reasons = metadata.map((item) => item?.reasoning)
      if (reasons.length > 0 && reasons.every((item) => Array.isArray(item?.efforts) && item.efforts.length > 0)) {
        const efforts = reasons[0].efforts.filter((effort) => reasons.every((item) => item.efforts.some((other) => other.id === effort.id)))
        if (efforts.length > 0) {
          const defaultEffort = reasons[0].defaultEffort
          result.reasoning = { efforts }
          if (efforts.some((effort) => effort.id === defaultEffort) && reasons.every((item) => item.defaultEffort === defaultEffort)) {
            result.reasoning.defaultEffort = defaultEffort
          }
        }
      }
      // The user can expose this model under its official id, including as a
      // unified route whose providers use different upstream model names.
      if (resolved && /(?:^|\/)deepseek-v4\.1-flash-1017$/i.test(model)) {
        if (!result.context) result.context = { contextWindow: 1048576 }
        if (!result.reasoning) result.reasoning = {
          efforts: [
            { id: 'low', name: 'Low' },
            { id: 'high', name: 'High' },
            { id: 'max', name: 'Max' }
          ]
        }
      }
      return result
    },

    async prepareCall(provider, model, signal) {
      const info = await this.resolveModel(provider, model, signal)
      return {
        model: info,
        stream: (options) => {
          const callerSignal = options?.signal ?? signal
          const entry = resolveModelEntry(getConfig(), model)
          const hasDsh = entry?.record.candidates.some((candidate) => getConfig().providers.find((p) => p.id === candidate.provider)?.dshProvider)
          if (hasDsh) return streamCandidates({ getConfig, engine, llm, providerId, model, entry, options, signal: callerSignal })
          const request = {
            model,
            messages: toWireMessages(options),
            tools: toWireTools(options?.tools),
            requestId: options?.requestId,
            reasoningEffort: options?.reasoningEffort
          }
          if (callerSignal !== undefined) request.signal = callerSignal
          return toHarnessChunks(engine.stream(request), { signal: callerSignal })
        }
      }
    }
  }
}

async function* streamCandidates({ getConfig, engine, llm, providerId, model, entry, options, signal }) {
  const config = getConfig()
  const attempts = planAttempts(config, entry.record, engine.state)
  const startedAt = Date.now()
  let firstTokenMs = 0
  let usage = null
  let currentAttempt
  let attempted = 0
  const attemptDetails = []
  const record = async (failure) => {
    if (typeof engine.record !== 'function') return
    await engine.record({
      id: options?.requestId, model, provider: currentAttempt?.provider.id,
      upstreamModel: currentAttempt?.model.id, ok: !failure,
      status: failure?.code ?? 'ok', httpStatus: failure?.status ?? 0,
      latencyMs: Date.now() - startedAt, firstTokenMs, attempts: attempted, attemptDetails, usage,
      error: failure ? String(failure.message ?? '').slice(0, 500) : ''
    })
  }
  let lastFailure = { message: 'no usable upstream', code: 'NO_UPSTREAM' }
  candidates: for (let index = 0; index < attempts.length; index++) {
    const attempt = attempts[index]
    currentAttempt = attempt
    attempted = index + 1
    const source = attempt.provider.dshProvider
    if (source === providerId) {
      lastFailure = { message: 'recursive APISwitch route is not allowed', code: 'INVALID_REQUEST' }
      attemptDetails.push({ provider: attempt.provider.id, model: attempt.model.id, ok: false, status: lastFailure.code, latencyMs: 0, afterOutput: false })
      break
    }
    for (let retry = 0; retry <= MAX_CANDIDATE_RETRIES; retry++) {
      const attemptStartedAt = Date.now()
      usage = null
      const buffered = []
      let emitted = false
      let terminal = false
      let failure
      try {
        const stream = source
          ? llm.stream({ ...options, provider: source, model: attempt.model.id, signal })
          : toHarnessChunks(engine.stream({ model: attempt.provider.id + '/' + attempt.model.id, messages: toWireMessages(options), tools: toWireTools(options?.tools), reasoningEffort: options?.reasoningEffort, signal, suppressLog: true, suppressHealth: true, maxRetries: 0 }), { signal })
        for await (const chunk of stream) {
          if (chunk?.type === 'usage') usage = chunk.usage ?? null
          if (chunk?.type === 'finish') {
            terminal = true
            if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
              failure = chunk.reason.failure ?? { message: 'upstream failed', code: 'SERVER' }
              if (chunk.reason.kind === 'aborted') failure = { ...failure, code: 'ABORTED' }
              if (emitted) {
                if (!signal?.aborted && failure.code !== 'ABORTED') noteFailure(engine.state, attempt.key, config, Date.now(), failure)
                attemptDetails.push({ provider: attempt.provider.id, model: attempt.model.id, ok: false, status: failure.code ?? 'ERROR', httpStatus: failure.status ?? 0, retry, latencyMs: Date.now() - attemptStartedAt, afterOutput: true })
                await record(failure)
                yield chunk
                return
              }
              break
            }
            noteSuccess(engine.state, attempt.key)
            attemptDetails.push({ provider: attempt.provider.id, model: attempt.model.id, ok: true, status: 'ok', retry, latencyMs: Date.now() - attemptStartedAt })
            await record()
            for (const item of buffered) yield item
            yield chunk
            return
          }
          if (emitted) yield chunk
          else {
            buffered.push(chunk)
            if (chunk?.type === 'text-delta' || chunk?.type === 'reasoning-delta' || chunk?.type === 'tool-call-delta' || chunk?.type === 'block-end') {
              emitted = true
              firstTokenMs = Date.now() - startedAt
              for (const item of buffered) yield item
              buffered.length = 0
            }
          }
        }
        if (!terminal) failure = { message: 'upstream stream ended without a terminal event', code: 'STREAM_CLOSED' }
      } catch (error) {
        failure = { message: String(error?.message ?? error), code: error?.code ?? 'SERVER' }
      }
      lastFailure = failure ?? lastFailure
      attemptDetails.push({ provider: attempt.provider.id, model: attempt.model.id, ok: false, status: lastFailure.code ?? 'ERROR', httpStatus: lastFailure.status ?? 0, retry, latencyMs: Date.now() - attemptStartedAt, afterOutput: emitted })
      const nonRetryable = signal?.aborted || ['ABORTED', 'INVALID_REQUEST', 'UNSUPPORTED_CONTENT', 'UNSUPPORTED_OPTION'].includes(lastFailure.code)
      if (!emitted && !nonRetryable && retry < MAX_CANDIDATE_RETRIES) continue
      if (!nonRetryable) noteFailure(engine.state, attempt.key, config, Date.now(), lastFailure)
      if (emitted || nonRetryable || index === attempts.length - 1) break candidates
      continue candidates
    }
  }
  await record(lastFailure)
  yield { type: 'finish', reason: signal?.aborted || lastFailure.code === 'ABORTED' ? { kind: 'aborted', failure: lastFailure } : { kind: 'error', failure: lastFailure } }
}
