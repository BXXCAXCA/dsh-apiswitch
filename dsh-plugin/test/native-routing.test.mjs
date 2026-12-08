import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeConfig } from '../lib/native/config.js'
import { createRouterState, planAttempts, noteFailure, noteSuccess, isCooling, diagnostics, candidateList } from '../lib/native/routing.js'
import { modelCatalog, resolveModelEntry, hasUpstream } from '../lib/native/models.js'

function fixture() {
  return normalizeConfig({
    routing: { attempts: 3, cooldownMs: 30000, failureThreshold: 2 },
    providers: [
      { id: 'a', baseUrl: 'https://a.test/v1', models: [{ id: 'm1' }, { id: 'm2' }] },
      { id: 'b', baseUrl: 'https://b.test/v1', models: [{ id: 'm1' }] },
      { id: 'off', baseUrl: 'https://off.test/v1', enabled: false, models: [{ id: 'm1' }] }
    ],
    unifiedModels: [{
      id: 'fast',
      candidates: [{ provider: 'a', model: 'm1' }, { provider: 'b', model: 'm1' }]
    }]
  })
}

test('candidateList drops disabled providers and keeps declaration order', () => {
  const config = fixture()
  const state = createRouterState()
  const list = candidateList(config, config.unifiedModels[0], state)
  assert.deepEqual(list.map((entry) => entry.provider.id), ['a', 'b'])
})

test('round-robin rotates the starting candidate', () => {
  const config = normalizeConfig({
    providers: [
      { id: 'a', baseUrl: 'https://a.test/v1', models: [{ id: 'm' }] },
      { id: 'b', baseUrl: 'https://b.test/v1', models: [{ id: 'm' }] }
    ],
    unifiedModels: [{ id: 'rr', strategy: 'round-robin', candidates: [{ provider: 'a', model: 'm' }, { provider: 'b', model: 'm' }] }]
  })
  const state = createRouterState()
  const first = candidateList(config, config.unifiedModels[0], state).map((entry) => entry.provider.id)
  const second = candidateList(config, config.unifiedModels[0], state).map((entry) => entry.provider.id)
  assert.deepEqual(first, ['a', 'b'])
  assert.deepEqual(second, ['b', 'a'])
})

test('a cooling candidate moves to the back but is not dropped', () => {
  const config = fixture()
  const state = createRouterState()
  noteFailure(state, 'a/m1', config, 1000)
  noteFailure(state, 'a/m1', config, 1000)
  assert.equal(isCooling(state, 'a/m1', 2000), true)
  const plan = planAttempts(config, config.unifiedModels[0], state, 2000)
  assert.deepEqual(plan.map((entry) => entry.key), ['b/m1', 'a/m1'])
  noteSuccess(state, 'a/m1')
  assert.equal(isCooling(state, 'a/m1', 2000), false)
  assert.equal(diagnostics(state, 2000).length, 0)
})

test('planAttempts caps attempts and tolerates every candidate cooling', () => {
  const config = fixture()
  const state = createRouterState()
  for (const key of ['a/m1', 'b/m1']) {
    noteFailure(state, key, config, 0)
    noteFailure(state, key, config, 0)
  }
  const plan = planAttempts(config, config.unifiedModels[0], state, 1000)
  assert.equal(plan.length, 2)
  assert.equal(plan.every((entry) => entry.key.length > 0), true)
  assert.equal(diagnostics(state, 1000).every((entry) => entry.cooling), true)
})

test('catalog uses unified models, and falls back to passthrough', () => {
  const config = fixture()
  const catalog = modelCatalog(config)
  assert.deepEqual(catalog.map((entry) => entry.id), ['fast'])
  assert.equal(catalog[0].candidates, 2)
  assert.equal(hasUpstream(config), true)
  const bare = normalizeConfig({ providers: [{ id: 'a', baseUrl: 'https://a.test/v1', models: [{ id: 'm1', contextWindow: 32000 }] }] })
  assert.deepEqual(modelCatalog(bare).map((entry) => entry.id), ['a/m1'])
  assert.equal(resolveModelEntry(bare, 'a/m1').kind, 'passthrough')
  assert.equal(resolveModelEntry(bare, 'nope'), undefined)
})
