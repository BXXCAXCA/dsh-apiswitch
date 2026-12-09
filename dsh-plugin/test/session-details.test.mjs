import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionDetails } from '../lib/native/session-details.js'

test('session content and project are attributed to a uniquely matching relay record', async () => {
  const now = Date.now()
  const usage = { inputTokens: 100, cacheReadTokens: 20, cacheWriteTokens: 0, outputTokens: 10 }
  const event = { type: 'assistant/message', seq: 1, time: now, data: { usage, message: { source: { provider: 'apiswitch' }, content: [{ type: 'text', text: 'test' }] } } }
  const query = { async listSessions() { return [{ header: { id: 's' } }] }, async readSession() { return { session: { id: 's', cwd: 'E:\\work' }, events: [event] } } }
  const record = { ts: now + 100, ok: true, provider: 'p', upstreamModel: 'm', usage }
  const result = await sessionDetails(query, [record], 'apiswitch')
  assert.equal(result.relay.length, 1)
  assert.equal(result.relay[0].project, 'e:/work')
  assert.equal(result.relay[0].mix.reduce((a, b) => a + b, 0), 130)
  assert.equal((await sessionDetails(query, [record, record], 'apiswitch')).relay.length, 0)
})
