// Candidate ordering and per-upstream health for the native engine.
//
// Routing is a pure function of (unified model, configuration, runtime state),
// so it is cheap to test and impossible to get out of sync with the catalog.

/** Fresh runtime routing state: failure counters, cooldown deadlines, cursors. */
export function createRouterState() {
  return { failures: new Map(), cursor: new Map() }
}

/** Stable key for one upstream candidate. */
export function candidateKey(provider, model) {
  return provider + '/' + model
}

/** The provider record behind an id, or undefined. */
export function providerById(config, id) {
  return config.providers.find((provider) => provider.id === id)
}

/** The model record of one provider, or undefined. */
export function modelById(provider, id) {
  return provider?.models.find((model) => model.id === id)
}

/**
 * Upstream candidates for one unified model, in preference order.
 *
 * Disabled providers and disabled models are dropped. A `priority` model keeps
 * declaration order; a `round-robin` model rotates its starting point on every
 * call so load spreads across healthy upstreams.
 */
export function candidateList(config, unified, state) {
  const resolved = []
  for (const candidate of unified.candidates) {
    const provider = providerById(config, candidate.provider)
    if (provider === undefined || provider.enabled === false) continue
    const model = modelById(provider, candidate.model)
    if (model === undefined || model.enabled === false) continue
    resolved.push({ provider, model })
  }
  if (unified.strategy !== 'round-robin' || resolved.length < 2) return resolved
  const cursor = state.cursor.get(unified.id) ?? 0
  state.cursor.set(unified.id, (cursor + 1) % resolved.length)
  return [...resolved.slice(cursor), ...resolved.slice(0, cursor)]
}

/** Whether one candidate is currently in its cooldown window. */
export function isCooling(state, key, now) {
  const failure = state.failures.get(key)
  return failure !== undefined && failure.until > now
}

/**
 * Attempts to make for one call: every healthy candidate first, then the
 * cooling ones as a last resort. A 429 cooldown is respected even as a last resort.
 *
 * A cooling upstream is not removed outright: if every candidate is cooling,
 * failing the call without a single request would be worse than trying the
 * least recently failed one.
 */
export function planAttempts(config, unified, state, now = Date.now()) {
  const candidates = candidateList(config, unified, state)
  const healthy = []
  const cooling = []
  for (const candidate of candidates) {
    const key = candidateKey(candidate.provider.id, candidate.model.id)
    if ((state.failures.get(key)?.rateLimitUntil ?? 0) > now) continue
    ;(isCooling(state, key, now) ? cooling : healthy).push({ ...candidate, key })
  }
  cooling.sort((left, right) => (state.failures.get(left.key)?.until ?? 0) - (state.failures.get(right.key)?.until ?? 0))
  return [...healthy, ...cooling]
}

/** Record a successful call: the candidate is healthy again. */
export function noteSuccess(state, key) {
  state.failures.delete(key)
}

/**
 * Record a failed call. Returns true when the candidate has just tripped its
 * cooldown, which is what the caller logs and surfaces in diagnostics.
 */
export function noteFailure(state, key, config, now = Date.now(), failure) {
  const previous = state.failures.get(key)
  const count = (previous?.count ?? 0) + 1
  const rateLimited = failure?.code === 'RATE_LIMIT' || failure?.status === 429
  const rateLimitCount = (previous?.rateLimitCount ?? 0) + (rateLimited ? 1 : 0)
  const tripped = rateLimited || count >= config.routing.failureThreshold
  const until = rateLimited ? rateLimitDeadline(now, rateLimitCount) : now + config.routing.cooldownMs
  state.failures.set(key, {
    count,
    rateLimitCount,
    rateLimitUntil: rateLimited ? Math.max(until, previous?.rateLimitUntil ?? 0) : previous?.rateLimitUntil ?? 0,
    until: tripped ? Math.max(until, previous?.until ?? 0) : 0,
    at: now
  })
  return tripped
}

/** Escalate repeated 429s for the same candidate; success resets the sequence. */
export function rateLimitDeadline(now, count) {
  const durations = [60000, 300000, 1800000, 3600000, 18000000, null, 86400000, 604800000]
  const duration = durations[Math.min(Math.max(1, count), durations.length) - 1]
  if (duration !== null) return now + duration
  const next = new Date(now)
  next.setHours(24, 0, 0, 0)
  return next.getTime()
}

/** Health snapshot for the console. */
export function diagnostics(state, now = Date.now()) {
  return [...state.failures.entries()].map(([key, failure]) => ({
    key,
    failures: failure.count,
    cooling: failure.until > now,
    until: failure.until,
    lastFailureAt: failure.at
  }))
}
