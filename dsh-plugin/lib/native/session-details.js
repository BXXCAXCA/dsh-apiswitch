// Reconstruct content estimates from DSH sessions, attributing relay records only
// when token parts and timing identify one record and one session event.
import { createContext, trackContext, providerOf, stepParts, projectOf } from '../vendor/dsh-profile-stats.js'

const partsOf = (usage) => {
  const input = Number(usage?.inputTokens) || 0
  const read = Number(usage?.cacheReadTokens ?? usage?.cachedInputTokens) || 0
  return [Math.max(0, usage?.cachedInputTokens !== undefined && usage?.cacheReadTokens === undefined ? input - read : input), Math.max(0, read), Math.max(0, Number(usage?.cacheWriteTokens) || 0), Math.max(0, Number(usage?.outputTokens) || 0)]
}
const keyOf = (parts) => parts.join(':')
const dateOf = (ts) => { const d = new Date(ts); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-') }

export async function sessionDetails(sessionQuery, records, route) {
  if (!sessionQuery?.listSessions || !sessionQuery?.readSession) return { available: false, direct: [], relay: [] }
  const listed = await sessionQuery.listSessions()
  if (!Array.isArray(listed)) throw new Error('DSH session list unavailable')
  const ids = new Set(listed.map((item) => item?.header?.id).filter(Boolean).map(String))
  const events = []
  let failed = 0
  for (const id of ids) {
    let snapshot
    try { snapshot = await sessionQuery.readSession(id) } catch { failed++; continue }
    const context = createContext()
    const header = snapshot?.session || {}
    const project = projectOf(header.cwd)
    const skipPrefix = Boolean(header.parentSession && ids.has(String(header.parentSession)))
    for (const event of snapshot?.events || []) {
      let mix
      try { mix = trackContext(context, event) } catch { mix = null }
      if (event?.type !== 'assistant/message' || !event.data?.usage || !Number.isFinite(event.time) || !Array.isArray(mix)) continue
      if (skipPrefix && Number(event.seq) < Number(snapshot.inheritedEventCount || 0)) continue
      const p = stepParts(event.data.usage)
      const parts = [p.inputTokens, p.cacheReadTokens, p.cacheWriteTokens, p.outputTokens]
      if (!parts.some((x) => x > 0)) continue
      events.push({ time: event.time, provider: providerOf(event), parts, mix, project: project.key, projectPath: project.path })
    }
  }
  const direct = events.filter((event) => event.provider !== route && event.provider !== 'unknown').map((event) => ({ date: dateOf(event.time), ...event }))
  const candidates = (records || []).filter((record) => record.ok && record.provider && record.usage && Number.isFinite(record.ts)).map((record) => ({ record, parts: partsOf(record.usage) }))
  const relayEvents = events.filter((event) => event.provider === route)
  const byParts = new Map()
  candidates.forEach((entry, index) => { const key = keyOf(entry.parts); const group = byParts.get(key) || []; group.push(index); byParts.set(key, group) })
  const matches = relayEvents.map((event) => (byParts.get(keyOf(event.parts)) || []).filter((index) => Math.abs(candidates[index].record.ts - event.time) <= 5 * 60 * 1000))
  const occurrences = new Map()
  for (const match of matches) for (const index of match) occurrences.set(index, (occurrences.get(index) || 0) + 1)
  const relay = []
  for (let i = 0; i < relayEvents.length; i++) {
    if (matches[i].length !== 1 || occurrences.get(matches[i][0]) !== 1) continue
    const record = candidates[matches[i][0]].record
    relay.push({ date: dateOf(record.ts), time: record.ts, provider: record.provider, model: record.upstreamModel || 'unknown', parts: candidates[matches[i][0]].parts, mix: relayEvents[i].mix, project: relayEvents[i].project, projectPath: relayEvents[i].projectPath })
  }
  return { available: true, direct, relay, failed }
}
