import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(here, '..', 'lib', 'client.js'), 'utf8')

/** Load the browser module the way the Harness web shell does: through __ModuleLoader__. */
function loadClient() {
  let loaded = null
  const window = {
    __ModuleLoader__: {
      load(entry) {
        loaded = entry
      }
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    open: () => {}
  }
  const sandbox = { window, console, setTimeout, clearTimeout, setInterval, clearInterval, fetch: async () => ({ ok: true, json: async () => ({}) }), navigator: {} }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(loaded, 'the module must register through window.__ModuleLoader__.load')
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (value) => [value, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn
  }
  const module = loaded.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  return { id: loaded.id, module }
}

test('the browser half exposes inject and apply', () => {
  const { id, module } = loadClient()
  assert.equal(id, 'apiswitch-deepseek-harness-dsh')
  // The module is loaded in another vm realm, so compare a copy of the array.
  assert.deepEqual(Array.from(module.inject), ['slots'])
  assert.equal(typeof module.apply, 'function')
})

test('apply registers both entry points with the documented fields', () => {
  const { module } = loadClient()
  const registrations = []
  const injections = []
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
          register: () => {},
          subscribe: () => {}
        }
      }
      return undefined
    }
  }
  module.apply(ctx)
  assert.deepEqual(injections.sort(), ['plugins.bundle.config', 'settings.section'])
  const settings = registrations.find((entry) => entry.spec.name === 'settings.section')
  const bundle = registrations.find((entry) => entry.spec.name === 'plugins.bundle.config')
  assert.ok(settings && bundle, 'both slots must be registered')
  assert.equal(settings.spec.id, 'apiswitch')
  assert.equal(settings.spec.locale, 'apiswitch')
  assert.equal(typeof settings.spec.label, 'function')
  assert.equal(settings.spec.label(), 'APISwitch')
  assert.equal(bundle.spec.key, 'apiswitch-deepseek-harness-dsh')
  assert.equal(typeof settings.component, 'function')
})

test('apply survives a context without the slots service', () => {
  const { module } = loadClient()
  const ctx = { get: () => undefined }
  assert.doesNotThrow(() => module.apply(ctx))
})
