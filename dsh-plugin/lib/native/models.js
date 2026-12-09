// The model catalog the harness sees.
//
// One harness provider ("apiswitch") exposes the unified models. When no
// unified model is defined yet, the catalog is the passthrough of every enabled
// upstream model, named "<provider>/<model>", so the plugin is useful before
// any routing is configured.

import { providerById, modelById } from './routing.js'

/** Unified models, or the passthrough catalog when none are declared. */
export function modelCatalog(config) {
  const declared = config.unifiedModels.filter((model) => model.enabled !== false)
  if (declared.length > 0) {
    return declared.map((unified) => {
      const first = unified.candidates[0]
      const provider = providerById(config, first.provider)
      const model = modelById(provider, first.model)
      return {
        id: unified.id,
        label: unified.label,
        contextWindow: unified.contextWindow > 0
          ? unified.contextWindow
          : model?.contextWindow ?? 0,
        maxTokens: unified.maxTokens > 0 ? unified.maxTokens : model?.maxTokens ?? 0,
        candidates: unified.candidates.length
      }
    })
  }
  const passthrough = []
  for (const provider of config.providers) {
    if (provider.enabled === false || provider.internalOnly === true) continue
    for (const model of provider.models) {
      if (model.enabled === false) continue
      passthrough.push({
        id: provider.id + '/' + model.id,
        label: provider.label + ' · ' + model.label,
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        candidates: 1
      })
    }
  }
  return passthrough
}

/** The unified-or-passthrough model record for one requested id. */
export function resolveModelEntry(config, id) {
  const unified = config.unifiedModels.find((model) => model.id === id && model.enabled !== false)
  if (unified !== undefined) return { kind: 'unified', record: unified }
  const separator = id.indexOf('/')
  if (separator > 0) {
    const provider = providerById(config, id.slice(0, separator))
    const model = modelById(provider, id.slice(separator + 1))
    if (provider !== undefined && provider.enabled !== false && model !== undefined && model.enabled !== false) {
      return {
        kind: 'passthrough',
        record: {
          id,
          label: provider.label + ' · ' + model.label,
          contextWindow: model.contextWindow,
          maxTokens: model.maxTokens,
          candidates: [{ provider: provider.id, model: model.id }]
        }
      }
    }
  }
  return undefined
}

/** Whether the catalog has at least one callable upstream. */
export function hasUpstream(config) {
  return config.providers.some((provider) => provider.enabled !== false
    && provider.models.some((model) => model.enabled !== false))
}
