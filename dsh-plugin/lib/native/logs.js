// Append-only request log and its aggregates.
//
// JSONL, one line per call, rotated by size. The console reads the tail; totals
// are computed over that tail so a long-running install never scans a huge file.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { logPath } from './config.js'
import { normalizeModelId } from '../vendor/dsh-profile-stats.js'

const MAX_BYTES = 2 * 1024 * 1024
const ROTATED = 2

/** One record per call: what was asked, who answered, how it went. */
export function makeRecord(entry) {
  return {
    ts: entry.ts ?? Date.now(),
    id: entry.id ?? '',
    model: entry.model ?? '',
    provider: entry.provider ?? '',
    upstreamModel: entry.upstreamModel ?? '',
    ok: entry.ok === true,
    status: entry.status ?? '',
    httpStatus: entry.httpStatus ?? 0,
    latencyMs: entry.latencyMs ?? 0,
    firstTokenMs: entry.firstTokenMs ?? 0,
    attempts: entry.attempts ?? 1,
    attemptDetails: Array.isArray(entry.attemptDetails) ? entry.attemptDetails : [],
    usage: entry.usage ?? null,
    error: entry.error ?? ''
  }
}

/** Append one record, rotating first when the file grew past the cap. */
export async function appendRecord(home, record) {
  const file = logPath(home)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await rotateIfNeeded(file)
  await fs.appendFile(file, JSON.stringify(makeRecord(record)) + '\n', 'utf8')
}

async function rotateIfNeeded(file) {
  let size
  try {
    size = (await fs.stat(file)).size
  } catch (error) {
    if (error?.code === 'ENOENT') return
    throw error
  }
  if (size < MAX_BYTES) return
  for (let index = ROTATED - 1; index >= 1; index--) {
    try {
      await fs.rename(file + '.' + index, file + '.' + (index + 1))
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  await fs.rename(file, file + '.1')
}

/** Read at most `limit` newest records, oldest first. */
export async function readRecords(home, limit = 200) {
  const file = logPath(home)
  let text
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const records = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().length === 0) continue
    try {
      records.push(JSON.parse(line))
    } catch {
      // a torn last line after a crash is not worth failing a page read over
    }
  }
  return records.slice(-limit)
}

/** Read the current log and retained rotations, oldest first. */
export async function readRetainedRecords(home) {
  const file = logPath(home)
  const records = []
  for (const suffix of ['.2', '.1', '']) {
    let text
    try { text = await fs.readFile(file + suffix, 'utf8') } catch (error) {
      if (error?.code === 'ENOENT') continue
      throw error
    }
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      try { records.push(JSON.parse(line)) } catch { /* ignore a torn line */ }
    }
  }
  return records
}

/** Aggregate only retained APISwitch requests, using local calendar boundaries. */
export function summarizeUsage(records, range = 'all', now = Date.now(), bounds = {}) {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (range === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7)
  if (range === 'month') start.setDate(1)
  const since = range === 'custom' ? bounds.start : range === 'all' ? -Infinity : start.getTime()
  const until = range === 'custom' ? Math.min(now + 1, bounds.end) : now + 1
  const selected = records.filter((record) => Number.isFinite(record?.ts) && record.ts >= since && record.ts < until)
  const providers = new Map()
  const models = new Map()
  const upstreamModels = new Map()
  const daily = new Map()
  const usageSlots = new Map()
  const summary = { calls: 0, ok: 0, failed: 0, failovers: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, usageReported: 0, unattributedTokens: 0, providers: [], models: [], upstreamModels: [], daily: [] }
  const providerRow = (id) => {
    if (!providers.has(id)) providers.set(id, { id, attempts: 0, failedAttempts: 0, finalCalls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, usageReported: 0 })
    return providers.get(id)
  }
  for (const record of selected) {
    summary.calls++
    if (record.ok === true) summary.ok++
    else summary.failed++
    const details = Array.isArray(record.attemptDetails) ? record.attemptDetails : []
    const candidates = new Set(details.map((item) => JSON.stringify([item?.provider, item?.model])))
    if (candidates.size > 1 || (details.length === 0 && record.attempts > 1)) summary.failovers++
    for (const item of details) {
      if (!item?.provider) continue
      const row = providerRow(item.provider)
      row.attempts++
      if (item.ok !== true) row.failedAttempts++
    }
    const reportedInput = Number.isFinite(record.usage?.inputTokens) ? Math.max(0, record.usage.inputTokens) : 0
    const output = Number.isFinite(record.usage?.outputTokens) ? Math.max(0, record.usage.outputTokens) : 0
    const cacheRead = Number.isFinite(record.usage?.cacheReadTokens) ? Math.max(0, record.usage.cacheReadTokens) : Number.isFinite(record.usage?.cachedInputTokens) ? Math.max(0, record.usage.cachedInputTokens) : 0
    const cacheWrite = Number.isFinite(record.usage?.cacheWriteTokens) ? Math.max(0, record.usage.cacheWriteTokens) : 0
    // The direct OpenAI client records the inclusive prompt count; DSH chunks
    // already report uncached input separately from cache reads.
    const input = Number.isFinite(record.usage?.cachedInputTokens) && !Number.isFinite(record.usage?.cacheReadTokens) ? Math.max(0, reportedInput - cacheRead) : reportedInput
    const hasUsage = record.usage && (Number.isFinite(record.usage.inputTokens) || Number.isFinite(record.usage.outputTokens))
    if (hasUsage) summary.usageReported++
    summary.inputTokens += input
    summary.outputTokens += output
    summary.cacheReadTokens += cacheRead
    summary.cacheWriteTokens += cacheWrite
    if (hasUsage) {
      const hour = Math.floor(record.ts / 3600000)
      const provider = String(record.provider || '')
      const model = normalizeModelId(record.upstreamModel) || 'unknown'
      const key = JSON.stringify([hour, provider, model])
      const slot = usageSlots.get(key) || [hour, provider, model, '', 0, 0, 0, 0]
      slot[4] += input; slot[5] += cacheRead; slot[6] += cacheWrite; slot[7] += output
      usageSlots.set(key, slot)
      const date = new Date(record.ts)
      const dateKey = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
      const day = daily.get(dateKey) ?? { date: dateKey, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
      day.input += input
      day.output += output
      day.cacheRead += cacheRead
      day.cacheWrite += cacheWrite
      day.total += input + output + cacheRead + cacheWrite
      daily.set(dateKey, day)
    }
    const modelId = record.model || '-'
    const model = models.get(modelId) ?? { id: modelId, calls: 0, inputTokens: 0, outputTokens: 0 }
    model.calls++
    model.inputTokens += input
    model.outputTokens += output
    models.set(modelId, model)
    if (hasUsage && record.upstreamModel) {
      const name = String(record.upstreamModel)
      const upstream = upstreamModels.get(name) ?? { id: name, total: 0 }
      upstream.total += input + output + cacheRead + cacheWrite
      upstreamModels.set(name, upstream)
    }
    if (record.provider) {
      const row = providerRow(record.provider)
      row.finalCalls++
      row.inputTokens += input
      row.outputTokens += output
      row.cacheReadTokens += cacheRead
      row.cacheWriteTokens += cacheWrite
      if (hasUsage) row.usageReported++
    } else {
      summary.unattributedTokens += input + output + cacheRead + cacheWrite
    }
  }
  summary.providers = [...providers.values()].sort((a, b) => b.finalCalls - a.finalCalls || b.attempts - a.attempts || a.id.localeCompare(b.id))
  summary.models = [...models.values()].sort((a, b) => b.calls - a.calls || a.id.localeCompare(b.id))
  summary.upstreamModels = [...upstreamModels.values()].sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
  summary.usageSlots = [...usageSlots.values()]
  summary.daily = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date))
  return summary
}

/** Totals over the records: per model, per provider, and the failure rate. */
export function summarize(records) {
  const models = new Map()
  const providers = new Map()
  let ok = 0
  let failed = 0
  let inputTokens = 0
  let outputTokens = 0
  let latency = 0
  for (const record of records) {
    const model = models.get(record.model) ?? { model: record.model, calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, latencyMs: 0 }
    const provider = providers.get(record.provider) ?? { provider: record.provider, calls: 0, failed: 0, latencyMs: 0 }
    model.calls += 1
    provider.calls += 1
    if (record.ok === true) ok += 1
    else {
      failed += 1
      model.failed += 1
      provider.failed += 1
    }
    inputTokens += record.usage?.inputTokens ?? 0
    outputTokens += record.usage?.outputTokens ?? 0
    latency += record.latencyMs ?? 0
    model.inputTokens += record.usage?.inputTokens ?? 0
    model.outputTokens += record.usage?.outputTokens ?? 0
    model.latencyMs += record.latencyMs ?? 0
    provider.latencyMs += record.latencyMs ?? 0
    models.set(record.model, model)
    providers.set(record.provider, provider)
  }
  const calls = records.length
  return {
    calls,
    ok,
    failed,
    failureRate: calls === 0 ? 0 : failed / calls,
    inputTokens,
    outputTokens,
    averageLatencyMs: calls === 0 ? 0 : Math.round(latency / calls),
    models: [...models.values()].sort((left, right) => right.calls - left.calls),
    providers: [...providers.values()].sort((left, right) => right.calls - left.calls)
  }
}
