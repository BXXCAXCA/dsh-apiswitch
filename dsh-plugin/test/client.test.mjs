import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(here, '..', 'lib', 'client.js'), 'utf8')

const PACKAGE_NAME = 'apiswitch-deepseek-harness-dsh'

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
    useEffect(fn) {
      hooks.effects.push(fn)
    },
    useCallback(fn) {
      return fn
    }
  }
  return { React, hooks }
}

/** Load the browser module the way the Harness web shell does: through __ModuleLoader__. */
function loadClient(fetchImpl) {
  let loaded = null
  const window = {
    __ModuleLoader__: {
      load(entry) {
        loaded = entry
      }
    },
    localStorage: { getItem: () => null, setItem: () => {} },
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
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(loaded, 'the module must register through window.__ModuleLoader__.load')
  const { React, hooks } = createReact()
  const module = loaded.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  return { id: loaded.id, module, hooks }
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

function mountPanel(fetchImpl) {
  const { module, hooks } = loadClient(fetchImpl)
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

test('apply registers both entry points with the documented fields', () => {
  const { module } = loadClient()
  const { ctx, registrations, injections, localeRegistrations } = makeCtx()
  module.apply(ctx)
  assert.deepEqual(injections.sort(), ['plugins.bundle.config', 'settings.section'])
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

test('the panel renders its title and the three tab labels', () => {
  const { Panel, hooks } = mountPanel()
  let tree
  assert.doesNotThrow(() => {
    tree = render(Panel, hooks)
  })
  const { text, buttons } = walk(tree)
  assert.match(text, /APISwitch/)
  for (const label of ['供应商', '统一模型', '日志']) {
    assert.ok(buttons.some((button) => button.label === label), 'missing tab button: ' + label)
  }
  assert.ok(text.includes('未配置上游'), 'the header must show the status chip')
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
  assert.ok(loaded.text.includes('未配置上游'), 'the header reflects the loaded state')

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
