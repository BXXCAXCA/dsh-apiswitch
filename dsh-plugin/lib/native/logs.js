// Append-only request log and its aggregates.
//
// JSONL, one line per call, rotated by size. The console reads the tail; totals
// are computed over that tail so a long-running install never scans a huge file.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { logPath } from './config.js'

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
