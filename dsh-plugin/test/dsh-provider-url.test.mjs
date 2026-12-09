import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { dshProviderUrl } from '../lib/native/dsh-provider-url.js'

test('reads only safe OpenAI-compatible URLs from the DSH profile', async () => {
  const profileDir = await mkdtemp(path.join(os.tmpdir(), 'apiswitch-dsh-url-'))
  try {
    await writeFile(path.join(profileDir, 'cordis.patch.yml'), `- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      source:
        api: openai-completions
        baseURL: 'https://api.example.invalid/v1/'
        apiKey: sk-private
      other:
        api: anthropic-messages
        baseURL: https://other.example.invalid
      unsafe:
        api: openai-completions
        baseURL: 'https://user:secret@example.invalid/v1'
`)
    assert.equal(await dshProviderUrl('source', { profileDir, env: {} }), 'https://api.example.invalid/v1')
    assert.equal(await dshProviderUrl('other', { profileDir, env: {} }), '')
    assert.equal(await dshProviderUrl('unsafe', { profileDir, env: {} }), '')
    assert.equal(await dshProviderUrl('missing', { profileDir, env: {} }), '')
  } finally { await rm(profileDir, { recursive: true, force: true }) }
})
