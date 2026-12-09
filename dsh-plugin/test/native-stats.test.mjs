import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readRetainedRecords, summarizeUsage } from '../lib/native/logs.js'

test('statistics distinguish retries from failover and attribute usage to the final provider', () => {
  const now = new Date(2026, 11, 8, 12).getTime()
  const records = [
    { ts: now, model: 'unified', ok: true, provider: 'b', usage: { inputTokens: 20, outputTokens: 5 }, attemptDetails: [
      { provider: 'a', model: 'm', ok: false }, { provider: 'a', model: 'm', ok: false }, { provider: 'b', model: 'm', ok: true }
    ] },
    { ts: now, model: 'unified', ok: false, provider: 'a', attemptDetails: [{ provider: 'a', model: 'm', ok: false }, { provider: 'a', model: 'm', ok: false }] },
    { ts: new Date(2026, 11, 7, 23).getTime(), model: 'older', ok: true, provider: 'a' }
  ]
  const today = summarizeUsage(records, 'today', now)
  assert.deepEqual([today.calls, today.ok, today.failed, today.failovers, today.inputTokens, today.outputTokens, today.usageReported], [2, 1, 1, 1, 20, 5, 1])
  assert.deepEqual(today.providers.find((p) => p.id === 'a'), { id: 'a', attempts: 4, failedAttempts: 4, finalCalls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, usageReported: 0 })
  assert.deepEqual(today.providers.find((p) => p.id === 'b'), { id: 'b', attempts: 1, failedAttempts: 0, finalCalls: 1, inputTokens: 20, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, usageReported: 1 })
  assert.equal(summarizeUsage(records, 'week', now).calls, 3)
  assert.equal(summarizeUsage(records, 'month', now).calls, 3)
})

test('relay usage groups final providers and avoids counting cached input twice', () => {
  const now = Date.now()
  const records = [
    { ts: now, provider: 'p1', upstreamModel: 'alpha', ok: true, usage: { inputTokens: 100, cachedInputTokens: 40, outputTokens: 10 } },
    { ts: now, provider: 'p2', ok: true, usage: { inputTokens: 30, cacheReadTokens: 20, cacheWriteTokens: 5, outputTokens: 10 } },
    { ts: now, provider: 'p2', ok: false, usage: null }
  ]
  const s = summarizeUsage(records, 'all', now)
  assert.equal(s.calls, 3)
  assert.equal(s.usageReported, 2)
  assert.deepEqual([s.inputTokens, s.cacheReadTokens, s.cacheWriteTokens, s.outputTokens], [90, 60, 5, 20])
  assert.equal(s.inputTokens + s.cacheReadTokens + s.cacheWriteTokens + s.outputTokens, 175)
  assert.equal(s.daily.reduce((total, day) => total + day.total, 0), 175)
  assert.equal(s.upstreamModels.find((m) => m.id === 'alpha').total, 110)
  assert.equal(s.providers.find((p) => p.id === 'p2').usageReported, 1)
})

test('statistics include retained rotated files and ignore incomplete lines', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-stats-'))
  try {
    await writeFile(path.join(home, 'requests.jsonl.2'), '{"ts":1}\n')
    await writeFile(path.join(home, 'requests.jsonl.1'), '{"ts":2}\n{broken\n')
    await writeFile(path.join(home, 'requests.jsonl'), '{"ts":3}\n')
    assert.deepEqual((await readRetainedRecords(home)).map((record) => record.ts), [1, 2, 3])
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('fixed date range includes both calendar days without including the next day', () => {
  const day = new Date(2026, 11, 8)
  const next = new Date(2026, 11, 9)
  const records = [{ ts: day.getTime(), ok: true }, { ts: next.getTime() - 1, ok: true }, { ts: next.getTime(), ok: true }]
  assert.equal(summarizeUsage(records, 'custom', next.getTime() + 1000, { start: day.getTime(), end: next.getTime() }).calls, 2)
})


test('dashboard slots group recorded usage by hour, final provider and upstream model', () => {
  const now = new Date(2026, 11, 8, 12, 30).getTime()
  const records = [
    { ts: now, provider: 'p', upstreamModel: 'm', usage: { inputTokens: 100, cachedInputTokens: 40, outputTokens: 5 } },
    { ts: now + 1, provider: 'p', upstreamModel: 'm', usage: { inputTokens: 10, cacheReadTokens: 5, outputTokens: 2 } },
    { ts: now + 2, provider: 'other', upstreamModel: 'm', usage: { inputTokens: 3 } }
  ]
  const slots = summarizeUsage(records, 'all', now + 2).usageSlots
  assert.equal(slots.length, 2)
  assert.deepEqual(slots.find((slot) => slot[1] === 'p').slice(4), [70, 45, 0, 7])
})


test('dashboard normalizes real upstream names while keeping V4 and V4.1 separate', () => {
  const now = new Date(2026, 11, 9, 12).getTime()
  const models = ['deepseek-v4.1-flash', 'deepseek-ai/DeepSeek-V4.1-Flash-1017', 'deepseek-v4-flash']
  const records = models.map((upstreamModel) => ({ ts: now, provider: 'p', upstreamModel, usage: { inputTokens: 10 } }))
  const slots = summarizeUsage(records, 'all', now).usageSlots
  assert.equal(slots.length, 2)
  assert.equal(slots.find((slot) => slot[2] === 'deepseek-v4-1-flash')[4], 20)
  assert.equal(slots.find((slot) => slot[2] === 'deepseek-v4-flash')[4], 10)
})
