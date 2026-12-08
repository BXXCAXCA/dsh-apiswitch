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

/** Empty catalog label fallback: the id is always a usable display name. */
function labelOf(entry) {
  if (typeof entry?.label === 'string' && entry.label.length > 0) return entry.label
  return String(entry?.id ?? '')
}

/** Build the ModelInfo the harness expects for one catalog entry. */
function modelInfo(provider, id, entry) {
  return {
    provider,
    id,
    name: labelOf(entry) || id,
    inputModalities: ['text']
  }
}

/**
 * Create the adapter bound to a live configuration getter and routing engine.
 *
 * @param context - { getConfig(), engine } where getConfig() returns the current
 *   validated configuration and engine is a createEngine() result.
 */
export function createAdapter({ getConfig, engine }) {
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

    listModels(provider) {
      const entries = modelCatalog(getConfig())
      return Promise.resolve(entries.map((entry) => modelInfo(provider, String(entry.id), entry)))
    },

    resolveModel(provider, model) {
      const entry = resolveModelEntry(getConfig(), model)
      return Promise.resolve(modelInfo(provider, model, entry ?? { id: model, label: model }))
    },

    async prepareCall(provider, model, signal) {
      const info = await this.resolveModel(provider, model, signal)
      return {
        model: info,
        stream: (options) => {
          const callerSignal = options?.signal ?? signal
          const request = {
            model,
            messages: toWireMessages(options),
            tools: toWireTools(options?.tools),
            requestId: options?.requestId
          }
          if (callerSignal !== undefined) request.signal = callerSignal
          return toHarnessChunks(engine.stream(request), { signal: callerSignal })
        }
      }
    }
  }
}
