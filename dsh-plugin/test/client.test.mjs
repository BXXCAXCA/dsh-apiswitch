import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(here, '..', 'lib', 'client.js'), 'utf8')

const PACKAGE_NAME = 'dsh-apiswitch'

const EMPTY_STATE = {
  ok: true,
  config: {
    version: 1,
    providerId: 'apiswitch',
    displayName: 'APISwitch',
    gateway: { enabled: true, port: 0 },
    routing: { attempts: 3, cooldownMs: 30000, failureThreshold: 2 },
    providers: [],
    unifiedModels: []
  },
  catalog: [],
  hasUpstream: false,
  health: [],
  totals: { calls: 0, ok: 0, failed: 0, failureRate: 0, inputTokens: 0, outputTokens: 0, averageLatencyMs: 0 }
}

/**
 * A very small React stand-in: element records, keyed hook state, recorded effects and
 * a cursor so a component can be re-rendered after a state setter ran (tab clicks).
 */
function createReact() {
  const hooks = { states: [], cursor: 0, effects: [], ranEffects: false }
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState(initial) {
      const index = hooks.cursor++
      if (!(index in hooks.states)) hooks.states[index] = typeof initial === 'function' ? initial() : initial
      const set = (next) => {
        hooks.states[index] = typeof next === 'function' ? next(hooks.states[index]) : next
      }
      return [hooks.states[index], set]
    },
    useRef(initial) {
      const index = hooks.cursor++
      if (!(index in hooks.states)) hooks.states[index] = { current: initial }
      return hooks.states[index]
    },
    useEffect(fn) {
      hooks.effects.push(fn)
    },
    useCallback(fn) {
      return fn
    },
    useMemo(fn) { return fn() },
    useLayoutEffect() {},
    Fragment: 'fragment'
  }
  return { React, hooks }
}

/** Load the browser module the way the Harness web shell does: through __ModuleLoader__. */
function loadClient(fetchImpl, storage) {
  let loaded = null
  const window = {
    __ModuleLoader__: {
      load(entry) {
        loaded = entry
      }
    },
    localStorage: storage || { getItem: () => null, setItem: () => {} },
    confirm: () => true,
    open: () => {}
  }
  const sandbox = {
    window,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch: fetchImpl || (async () => ({ ok: true, json: async () => ({}) })),
    navigator: {}
  }
  const sourceForTest = source.replace("    return { inject: ['slots'], apply }", "    return { inject: ['slots'], apply, _DshUsagePane: DshUsagePane, _providerDraft: providerDraft, _providerPayload: providerPayload }")
  vm.runInNewContext(sourceForTest, sandbox, { filename: 'client.js' })
  assert.ok(loaded, 'the module must register through window.__ModuleLoader__.load')
  const { React, hooks } = createReact()
  const module = loaded.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  return { id: loaded.id, module, hooks, sandbox, React }
}

/** Render a function component with the stub: reset the hook cursor, call it. */
function render(component, hooks) {
  hooks.cursor = 0
  hooks.effects = []
  return component()
}

/** Run the effects recorded by the latest render, once. */
function runEffects(hooks) {
  if (hooks.ranEffects) return
  hooks.ranEffects = true
  for (const effect of hooks.effects) effect()
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Walk an element tree, calling function components the way React would. Returns the
 * flattened text and every host <button> with its text label.
 */
function walk(tree) {
  const text = []
  const buttons = []
  const visit = (node) => {
    if (node === null || node === undefined || node === true || node === false) return
    if (typeof node === 'string' || typeof node === 'number') {
      text.push(String(node))
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item)
      return
    }
    if (typeof node !== 'object') return
    if (typeof node.type === 'function') {
      const children = node.children.length === 0 ? undefined : node.children.length === 1 ? node.children[0] : node.children
      const props = children === undefined ? Object.assign({}, node.props) : Object.assign({}, node.props, { children })
      visit(node.type(props))
      return
    }
    if (node.type === 'button') {
      buttons.push({ label: node.children.map((child) => (typeof child === 'string' ? child : '')).join(''), node })
    }
    for (const child of node.children) visit(child)
  }
  visit(tree)
  return { text: text.join(' '), buttons }
}

function click(tree, label) {
  const found = walk(tree).buttons.find((button) => button.label === label)
  assert.ok(found, 'missing button: ' + label)
  found.node.props.onClick()
}

function makeCtx() {
  const registrations = []
  const injections = []
  const localeRegistrations = []
  const ctx = {
    get(name) {
      if (name === 'slots') {
        return {
          inject(slot, factory) {
            injections.push(slot)
            factory()
          },
          register(spec, component) {
            registrations.push({ spec, component })
            return () => {}
          }
        }
      }
      if (name === 'locale') {
        return {
          getLocale: () => ({ active: 'zh-CN', locales: [{ id: 'zh-CN' }, { id: 'en' }] }),
          bind: () => () => undefined,
          register(namespace, id, dict) {
            localeRegistrations.push({ namespace, id, dict })
          },
          subscribe: () => {}
        }
      }
      return undefined
    }
  }
  return { ctx, registrations, injections, localeRegistrations }
}

function mountPanel(fetchImpl, storage) {
  const { module, hooks } = loadClient(fetchImpl, storage)
  const { ctx, registrations } = makeCtx()
  module.apply(ctx)
  const settings = registrations.find((entry) => entry.spec.name === 'settings.section')
  return { Panel: settings.component, hooks, registrations }
}

test('the browser half exposes inject and apply', () => {
  const { id, module } = loadClient()
  assert.equal(id, PACKAGE_NAME)
  // The module is loaded in another vm realm, so compare a copy of the array.
  assert.deepEqual(Array.from(module.inject), ['slots'])
  assert.equal(typeof module.apply, 'function')
})

test('apply registers settings, plugin and sidebar entry points', () => {
  const { module } = loadClient()
  const { ctx, registrations, injections, localeRegistrations } = makeCtx()
  module.apply(ctx)
  assert.deepEqual(injections.sort(), ['main', 'plugins.bundle.config', 'settings.section', 'sidebar.panellist'])
  const settings = registrations.find((entry) => entry.spec.name === 'settings.section')
  const bundle = registrations.find((entry) => entry.spec.name === 'plugins.bundle.config')
  assert.ok(settings && bundle, 'both slots must be registered')
  assert.equal(settings.spec.id, 'apiswitch')
  assert.equal(settings.spec.locale, 'apiswitch')
  assert.equal(settings.spec.order, 35)
  assert.equal(typeof settings.spec.label, 'function')
  assert.equal(settings.spec.label(), 'APISwitch')
  assert.equal(bundle.spec.key, PACKAGE_NAME)
  assert.equal(typeof settings.component, 'function')
  const sidebar = registrations.find((entry) => entry.spec.name === 'sidebar.panellist')
  const main = registrations.find((entry) => entry.spec.name === 'main')
  assert.equal(sidebar.spec.id, 'apiswitch-stats')
  assert.equal(sidebar.spec.label(), 'APISwitch')
  assert.equal(main.spec.key, 'apiswitch-stats')
  assert.equal(typeof main.component, 'function')
  assert.ok(
    localeRegistrations.some((entry) => entry.namespace === 'apiswitch' && entry.id === 'zh-CN'),
    'the zh dictionary must be registered'
  )
  assert.ok(
    localeRegistrations.some((entry) => entry.namespace === 'apiswitch' && entry.id === 'en'),
    'the en dictionary must be registered'
  )
})

test('apply survives a context without the slots service', () => {
  const { module } = loadClient()
  const ctx = { get: () => undefined }
  assert.doesNotThrow(() => module.apply(ctx))
  assert.doesNotThrow(() => module.apply({}))
  assert.doesNotThrow(() => module.apply({ slots: undefined }))
})

test('late locale injection returns no invalid effect to Cordis', () => {
  const { module } = loadClient()
  let localeReady = false
  let injectCallback
  const ctx = {
    get(name) {
      if (name === 'locale' && localeReady) return { getLocale: () => ({ active: 'en' }), register() {} }
      return undefined
    },
    inject(_services, callback) { injectCallback = callback }
  }
  module.apply(ctx)
  localeReady = true
  assert.equal(injectCallback(), undefined)
})

test('the panel renders its title and the three tab labels', () => {
  const { Panel, hooks } = mountPanel()
  let tree
  assert.doesNotThrow(() => {
    tree = render(Panel, hooks)
  })
  const { text, buttons } = walk(tree)
  assert.ok(buttons.some((button) => button.label === '刷新'))
  for (const label of ['供应商', '统一模型', '日志']) {
    assert.ok(buttons.some((button) => button.label === label), 'missing tab button: ' + label)
  }
  assert.ok(!text.includes('未配置上游'), 'the status header is hidden')
  assert.ok(text.includes('还没有供应商。'), 'the provider tab must show its empty state')
})

test('switching between the three tabs renders without throwing', () => {
  const { Panel, hooks } = mountPanel()
  let tree = render(Panel, hooks)

  click(tree, '统一模型')
  assert.doesNotThrow(() => {
    tree = render(Panel, hooks)
  })
  const unified = walk(tree)
  assert.ok(unified.text.includes('还没有统一模型。'), 'the unified tab must show its empty state')
  assert.ok(unified.text.includes('设置'), 'the unified tab hosts the settings section')

  click(tree, '日志')
  assert.doesNotThrow(() => {
    tree = render(Panel, hooks)
  })
  const logs = walk(tree)
  assert.ok(logs.text.includes('还没有调用记录。'), 'the log tab must show its empty state')

  click(tree, '供应商')
  assert.doesNotThrow(() => {
    tree = render(Panel, hooks)
  })
  assert.ok(walk(tree).text.includes('还没有供应商。'))
})

test('the panel reads /api/apiswitch/state and shows host validation errors', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    const method = options && options.method ? options.method : 'GET'
    calls.push({ url, method, body: options && options.body ? options.body : null })
    return { ok: true, status: 200, json: async () => EMPTY_STATE }
  }
  const { Panel, hooks } = mountPanel(fetchImpl)

  let tree = render(Panel, hooks)
  runEffects(hooks)
  await tick()
  tree = render(Panel, hooks)

  assert.equal(calls[0].url, '/api/apiswitch/state')
  assert.equal(calls[0].method, 'GET')
  const loaded = walk(tree)
  assert.ok(!loaded.text.includes('未配置上游'), 'the status header stays hidden after loading')

  // Open the provider editor and save it untouched: the id is required.
  click(tree, '新增供应商')
  tree = render(Panel, hooks)
  assert.ok(walk(tree).text.includes('新增供应商'), 'the editor must open')
  click(tree, '保存')
  await tick()
  tree = render(Panel, hooks)

  const afterSave = walk(tree)
  assert.ok(afterSave.text.includes('请填写 ID。'), 'the validation error must be shown')
  assert.equal(calls.length, 1, 'no PUT is sent for an invalid draft')
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 0)
  assert.ok(!/sk-/.test(afterSave.text), 'the panel must never render a key')
})

test('the DSH import button calls the import endpoint and refreshes state', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, method: options.method })
    return { ok: true, status: 200, json: async () => url.endsWith('import-dsh') ? { ok: true, providers: 1, models: 2, skipped: [] } : EMPTY_STATE }
  }
  const { Panel, hooks } = mountPanel(fetchImpl)
  let tree = render(Panel, hooks)
  runEffects(hooks)
  await tick()
  tree = render(Panel, hooks)
  click(tree, '导入 DSH 供应商与模型')
  await tick()
  assert.ok(calls.some((call) => call.url === '/api/apiswitch/import-dsh' && call.method === 'POST'))
  assert.equal(calls.filter((call) => call.url === '/api/apiswitch/state').length, 2)
})

test('logs show the failed candidate and the successful fallback', async () => {
  const fetchImpl = async (url) => ({ ok: true, status: 200, json: async () => url.includes('/logs')
    ? { records: [{ ts: new Date(2026, 11, 18, 10, 20, 30).getTime(), model: 'unified', ok: true, provider: 'backup', upstreamModel: 'm2', attemptDetails: [{ provider: 'primary', model: 'm1', ok: false, status: 'RATE_LIMIT', httpStatus: 429, latencyMs: 12 }, { provider: 'backup', model: 'm2', ok: true, latencyMs: 20 }] }], summary: null }
    : EMPTY_STATE })
  const { Panel, hooks } = mountPanel(fetchImpl)
  let tree = render(Panel, hooks)
  runEffects(hooks)
  await tick()
  tree = render(Panel, hooks)
  click(tree, '日志')
  tree = render(Panel, hooks)
  walk(tree).buttons.filter((button) => button.label === '刷新').at(-1).node.props.onClick()
  await tick()
  tree = render(Panel, hooks)
  const text = walk(tree).text
  assert.match(text, /2026-12-18 10:20:30/)
  assert.match(text, /primary \/ m1.*RATE_LIMIT.*HTTP 429/)
  assert.match(text, /backup \/ m2.*成功/)
})

test('statistics page renders totals and provider breakdown', async () => {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    return { ok: true, status: 200, json: async () => url.includes('/stats')
      ? { ok: true, range: 'month', summary: { calls: 3, ok: 2, failed: 1, failovers: 1, inputTokens: 42, outputTokens: 9, providers: [{ id: 'source-a', attempts: 4, failedAttempts: 2, finalCalls: 2, inputTokens: 42, outputTokens: 9 }], models: [{ id: 'unified', calls: 3, inputTokens: 42, outputTokens: 9 }] } }
      : EMPTY_STATE }
  }
  const { Panel, hooks } = mountPanel(fetchImpl)
  let tree = render(Panel, hooks)
  runEffects(hooks)
  await tick()
  tree = render(Panel, hooks)
  click(tree, '故障转移统计')
  tree = render(Panel, hooks)
  walk(tree).buttons.filter((button) => button.label === '刷新').at(-1).node.props.onClick()
  await tick()
  tree = render(Panel, hooks)
  assert.ok(calls.includes('/api/apiswitch/stats?range=month'))
  assert.match(walk(tree).text, /source-a/)
  assert.match(walk(tree).text, /unified/)
  assert.match(walk(tree).text, /42 \/ 9/)
})

test('embedded DSH profile page can render its initial loading state', () => {
  const { sandbox, React, hooks } = loadClient()
  let saved
  const ui = sandbox.createAPISwitchProfileUI(() => React, () => ({ range: 'custom', from: '2026-01-01', to: '2026-12-31' }), (value) => { saved = value })
  assert.doesNotThrow(() => render(ui.ProfilePage, hooks))
  const persist = hooks.effects.find((effect) => String(effect).includes('saveRange'))
  assert.ok(persist)
  persist()
  assert.equal(saved.range, 'custom')
  assert.equal(saved.from, '2026-01-01')
  assert.equal(saved.to, '2026-12-31')
})

test('DSH usage separates APISwitch, direct routes and missing attribution without double counting', () => {
  const { sandbox } = loadClient()
  const snapshot = { daily: [
    { date: '2026-12-08', tokens: 65, slots: [
      [0, 'apiswitch', 'm1', '', 10, 5, 0, 5],
      [0, 'sensenova', 'm1', '', 15, 0, 5, 10],
      [0, 'unknown', 'm1', '', 3, 0, 0, 2]
    ] },
    { date: '2026-12-07', tokens: 40, slots: [[0, 'apiswitch', 'm1', '', 40, 0, 0, 0]] }
  ] }
  const result = sandbox.splitDSHUsage(snapshot, 'custom', '2026-12-08', '2026-12-08', 'apiswitch', new Date(2026, 11, 8, 12))
  assert.equal(result.relay.total, 20)
  assert.equal(result.direct.total, 30)
  assert.equal(result.unattributed, 15)
  assert.equal(result.relay.total + result.direct.total + result.unattributed, 65)
  assert.equal(result.relay.cacheRead, 5)
  assert.equal(result.direct.cacheWrite, 5)
  assert.equal(result.direct.providers[0].id, 'sensenova')
  assert.equal(result.direct.models[0].id, 'm1')
  assert.equal(result.direct.models[0].total, 30)
})

test('original provider usage includes routed calls under the real provider once', () => {
  const { sandbox } = loadClient()
  const snapshot = { daily: [{ date: '2026-12-08', tokens: 90, slots: [
    [0, 'apiswitch', 'm', '', 35, 5, 0, 10],
    [0, 'sensenova', 'm', '', 25, 5, 0, 10]
  ] }] }
  const split = sandbox.splitDSHUsage(snapshot, 'custom', '2026-12-08', '2026-12-08', 'apiswitch', new Date(2026, 11, 8, 12))
  const relay = { inputTokens: 35, outputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 0, daily: [{ date: '2026-12-08', total: 50 }], upstreamModels: [{ id: 'm', total: 50 }],
    providers: [{ id: 'dsh-sensenova', inputTokens: 35, outputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 0, usageReported: 1 }] }
  const config = [{ id: 'dsh-sensenova', dshProvider: 'sensenova', label: '商汤' }]
  const original = sandbox.originalProviderUsage(split.direct, relay, config)
  const routed = sandbox.relayUsage(relay, config)
  assert.equal(routed.total, 50)
  assert.equal(routed.providers[0].label, '商汤')
  assert.equal(original.total, 90)
  assert.equal(original.providers.length, 1)
  assert.equal(original.providers[0].id, 'sensenova')
  assert.equal(original.providers[0].total, 90)
  assert.equal(original.daily[0].total, 90)
  assert.equal(original.models[0].id, 'm')
  assert.equal(original.models[0].total, 90)
})

test('usage calendar respects fixed dates and distinguishes missing from reported zero', () => {
  const { sandbox } = loadClient()
  const now = new Date(2026, 11, 9, 12)
  const cells = sandbox.usageCalendar([{ date: '2026-12-07', total: 20 }, { date: '2026-12-09', total: 0 }], 'custom', '2026-12-07', '2026-12-09', now)
  assert.deepEqual(Array.from(cells, (cell) => [cell.date, cell.total]), [['2026-12-07', 20], ['2026-12-08', null], ['2026-12-09', 0]])
  assert.equal(sandbox.usageCalendar([], 'all', '', '', now).length, 84)
})

test('routed and original usage open as separate pages', () => {
  const { Panel, hooks } = mountPanel()
  let tree = render(Panel, hooks)
  click(tree, '中转用量')
  tree = render(Panel, hooks)
  assert.equal(tree.children.at(-1).props.mode, 'relay')
  click(tree, '供应商用量')
  tree = render(Panel, hooks)
  assert.equal(tree.children.at(-1).props.mode, 'original')
})

test('usage dashboards render activity, token composition, models and providers', () => {
  const { module } = loadClient()
  module.apply(makeCtx().ctx)
  const date = new Date()
  const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
  const summary = { calls: 1, usageReported: 1, inputTokens: 35, outputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 0,
    daily: [{ date: key, total: 50 }], upstreamModels: [{ id: 'relay-model', total: 50 }],
    providers: [{ id: 'dsh-sensenova', inputTokens: 35, outputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 0, usageReported: 1 }] }
  const common = { range: 'all', from: key, to: key, providerId: 'apiswitch', providers: [{ id: 'dsh-sensenova', dshProvider: 'sensenova', label: '商汤' }], relayData: { range: 'all', summary }, onRefresh() {} }
  const routed = walk(module._DshUsagePane({ ...common, mode: 'relay' })).text
  for (const label of ['用量日历', 'Token 构成', '模型分布', '供应商分布', 'relay-model', '商汤']) assert.ok(routed.includes(label), label)
  const original = walk(module._DshUsagePane({ ...common, mode: 'original', snapshotState: { snapshot: { daily: [{ date: key, tokens: 90, slots: [[0, 'apiswitch', 'relay-model', '', 35, 5, 0, 10], [0, 'sensenova', 'direct-model', '', 25, 5, 0, 10]] }] } } })).text
  assert.ok(original.includes('供应商用量'))
  assert.ok(original.includes('direct-model'))
  assert.ok(original.includes('relay-model'))
})

test('statistics range survives reopening on the same device', () => {
  const data = new Map()
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  const first = mountPanel(undefined, storage)
  let tree = render(first.Panel, first.hooks)
  click(tree, '故障转移统计')
  tree = render(first.Panel, first.hooks)
  const find = (node, type) => {
    if (!node || typeof node !== 'object') return undefined
    if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean)
    if (typeof node.type === 'function') return find(node.type(Object.assign({}, node.props, { children: node.children })), type)
    if (node.type === type) return node
    return find(node.children, type)
  }
  find(tree, 'select').props.onChange({ target: { value: 'week' } })
  assert.equal(JSON.parse(data.get('apiswitch.stats.range.v1')).range, 'week')
  const reopened = mountPanel(undefined, storage)
  tree = render(reopened.Panel, reopened.hooks)
  click(tree, '故障转移统计')
  tree = render(reopened.Panel, reopened.hooks)
  assert.equal(find(tree, 'select').props.value, 'week')
})


test('reference dashboard attributes relay usage to upstream without duplicating DSH route', () => {
  const { sandbox } = loadClient()
  const date = new Date(2026, 11, 8, 12)
  const hour = Math.floor(date.getTime() / 3600000)
  const snapshot = { daily: [{ date: '2026-12-08', slots: [
    [hour, 'apiswitch', 'unified', 'project', 100, 0, 0, 0],
    [hour, 'sense', 'model', 'project', 20, 5, 0, 5]
  ] }] }
  const relay = { usageSlots: [[hour, 'p1', 'model', '', 60, 20, 0, 20]] }
  const providers = [{ id: 'p1', dshProvider: 'sense' }]
  const raw = sandbox.projectUsageSnapshot(snapshot, relay, providers, 'apiswitch', 'original')
  const routed = sandbox.projectUsageSnapshot(snapshot, relay, providers, 'apiswitch', 'relay')
  assert.equal(raw.totals.tokens, 130)
  assert.equal(raw.daily[0].byProvider.sense, 130)
  assert.equal(raw.daily[0].byProvider.apiswitch, undefined)
  assert.equal(raw.daily[0].byProject.project, 30)
  assert.equal(routed.totals.tokens, 100)
  assert.equal(routed.daily[0].byProvider.sense, 100)
})


test('historical content breakdown is retained only when the source day is wholly attributable', () => {
  const { sandbox } = loadClient()
  const hour = Math.floor(new Date(2026, 11, 8, 12).getTime() / 3600000)
  const mix = [10, 10, 10, 0, 0, 0, 0, 0]
  const direct = { date: '2026-12-08', tokens: 30, mix, slots: [[hour, 'sense', 'model', 'project', 20, 5, 0, 5]] }
  const source = { daily: [direct] }
  const emptyRelay = { usageSlots: [] }
  const result = sandbox.projectUsageSnapshot(source, emptyRelay, [], 'apiswitch', 'original')
  assert.deepEqual(Array.from(result.daily[0].mix), mix)
  const mixed = { daily: [{ ...direct, tokens: 40, slots: [...direct.slots, [hour, 'apiswitch', 'model', '', 10, 0, 0, 0]] }] }
  const unsafe = sandbox.projectUsageSnapshot(mixed, emptyRelay, [], 'apiswitch', 'original')
  assert.equal(unsafe.daily[0].mix.length, 0)
  const relay = { usageSlots: [[hour, 'p', 'model', '', 1, 0, 0, 0]] }
  const withRelay = sandbox.projectUsageSnapshot(source, relay, [{ id: 'p', dshProvider: 'sense' }], 'apiswitch', 'original')
  assert.equal(withRelay.daily[0].mix.length, 0)
})


test('matched session details restore relay project and content breakdown', () => {
  const { sandbox } = loadClient()
  const hour = Math.floor(new Date(2026, 11, 8, 12).getTime() / 3600000)
  const relay = { usageSlots: [[hour, 'p', 'model', '', 20, 5, 0, 5]] }
  const details = { available: true, direct: [], relay: [{ date: '2026-12-08', provider: 'p', parts: [20, 5, 0, 5], mix: [10, 10, 10, 0, 0, 0, 0, 0], project: 'e:/work', projectPath: 'E:/work' }] }
  const result = sandbox.projectUsageSnapshot({ daily: [] }, relay, [{ id: 'p', dshProvider: 'sense' }], 'apiswitch', 'relay', details)
  assert.equal(result.daily[0].byProject['e:/work'], 30)
  assert.equal(result.daily[0].mix.reduce((sum, value) => sum + value, 0), 30)
  assert.equal(result.projects['e:/work'], 'E:/work')
})


test('DSH provider copies can be edited without losing their source or internal-only status', async () => {
  const state = structuredClone(EMPTY_STATE)
  state.config.providers = [{ id: 'source-copy', label: '副本', dshProvider: 'source', internalOnly: true, enabled: true, models: [{ id: 'model', label: 'model' }] }]
  let saved
  const fetchImpl = async (_url, options) => {
    if (options?.method === 'PUT') saved = JSON.parse(options.body)
    return { ok: true, status: 200, json: async () => state }
  }
  const { Panel, hooks } = mountPanel(fetchImpl)
  let tree = render(Panel, hooks)
  runEffects(hooks)
  await tick()
  tree = render(Panel, hooks)
  assert.ok(walk(tree).buttons.some((button) => button.label === '编辑'))
  assert.ok(!walk(tree).text.includes('使用 DSH 原有配置'))
  click(tree, '编辑')
  tree = render(Panel, hooks)
  assert.ok(!walk(tree).text.includes('使用 DSH 原有配置'))
  assert.ok(walk(tree).text.includes('使用独立 API Key'))
  click(tree, '保存')
  await tick()
  assert.equal(saved.providers[0].dshProvider, 'source')
  assert.equal(saved.providers[0].internalOnly, true)
  assert.equal(saved.providers[0].models[0].id, 'model')
})


test('a DSH copy can switch to an independent API key without changing its internal status', () => {
  const { module } = loadClient()
  const draft = module._providerDraft({ id: 'copy', label: 'copy', dshProvider: 'source', suggestedBaseUrl: 'https://example.invalid/v1', internalOnly: true, models: [{ id: 'm' }] })
  assert.equal(module._providerPayload(draft).dshProvider, 'source')
  assert.equal(draft.baseUrl, 'https://example.invalid/v1')
  draft.independentKey = true
  assert.throws(() => module._providerPayload(draft))
  draft.baseUrl = 'https://example.invalid/v1'
  draft.apiKey = 'sk-copy'
  const payload = module._providerPayload(draft)
  assert.equal(payload.dshProvider, '')
  assert.equal(payload.apiKey, 'sk-copy')
  assert.equal(payload.internalOnly, true)
  assert.equal(payload.models[0].id, 'm')
})
