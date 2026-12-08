import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeConfig, defaultConfig, loadConfig, saveConfig, redactConfig, resolveHome } from '../lib/native/config.js'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const provider = {
  id: 'deepseek-a',
  label: 'DeepSeek A',
  baseUrl: 'https://api.deepseek.com/v1/',
  apiKey: 'sk-secret',
  models: [{ id: 'deepseek-chat', contextWindow: 65536 }]
}

test('normalizeConfig fills defaults and trims the base url', () => {
  const config = normalizeConfig({ providers: [provider] })
  assert.equal(config.version, 1)
  assert.equal(config.providerId, 'apiswitch')
  assert.equal(config.providers[0].baseUrl, 'https://api.deepseek.com/v1')
  assert.equal(config.providers[0].enabled, true)
  assert.equal(config.providers[0].models[0].label, 'deepseek-chat')
  assert.deepEqual(config.unifiedModels, [])
})

test('normalizeConfig rejects unusable documents', () => {
  assert.throws(() => normalizeConfig({ providers: [{ id: 'x', baseUrl: 'ftp://nope' }] }), /http\(s\) baseUrl/)
  assert.throws(() => normalizeConfig({ providers: [provider, provider] }), /duplicate provider id/)
  assert.throws(() => normalizeConfig({
    providers: [provider],
    unifiedModels: [{ id: 'fast', candidates: [{ provider: 'missing', model: 'x' }] }]
  }), /unknown provider/)
  assert.throws(() => normalizeConfig({ unifiedModels: [{ id: 'empty', candidates: [] }] }), /at least one candidate/)
})

test('redactConfig never leaks keys or headers', () => {
  const config = normalizeConfig({ providers: [{ ...provider, headers: { 'x-extra': 'value' } }] })
  const safe = redactConfig(config)
  const text = JSON.stringify(safe)
  assert.equal(text.includes('sk-secret'), false)
  assert.equal(text.includes('x-extra'), false)
  assert.equal(safe.providers[0].hasApiKey, true)
  assert.equal(safe.providers[0].hasHeaders, true)
})

test('loadConfig reports a default document when the file is absent, saveConfig round-trips', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'apiswitch-config-'))
  const first = await loadConfig(home)
  assert.equal(first.created, true)
  assert.deepEqual(first.config, defaultConfig())
  await saveConfig(home, { ...first.config, providers: [provider] })
  const again = await loadConfig(home)
  assert.equal(again.created, false)
  assert.equal(again.config.providers[0].apiKey, 'sk-secret')
  const raw = await readFile(path.join(home, 'config.json'), 'utf8')
  assert.equal(raw.startsWith('\uFEFF'), false)
  assert.equal(raw.endsWith('\n'), true)
})

test('resolveHome honours an explicit directory first', () => {
  assert.equal(resolveHome({ APISWITCH_HOME: 'C:/tmp/beta' }, 'win32').endsWith('beta'), true)
  assert.equal(resolveHome({ DSH_HOME: 'C:/dsh' }, 'win32'), path.join('C:/dsh', 'apiswitch'))
  assert.equal(resolveHome({ LOCALAPPDATA: 'C:/la' }, 'win32'), path.join('C:/la', 'APISwitchDeepSeekHarness', 'native'))
})
