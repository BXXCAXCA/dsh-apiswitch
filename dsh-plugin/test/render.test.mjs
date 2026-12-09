import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.join(here, '..', 'lib', 'client.js')

function stubReact(state) {
  const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) })
  h.createElement = h
  h.Fragment = 'Fragment'
  h.__reset = () => {
    state.cursor = 0
  }
  h.useState = (initial) => {
    const index = state.cursor++
    if (!(index in state.values)) state.values[index] = typeof initial === 'function' ? initial() : initial
    return [state.values[index], (next) => {
      state.values[index] = typeof next === 'function' ? next(state.values[index]) : next
    }]
  }
  h.useEffect = () => {}
  h.useMemo = (factory) => factory()
  h.useCallback = (factory) => factory
  h.useRef = (value) => ({ current: value })
  return h
}

function textOf(node) {
  if (node == null || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return [textOf(node.props && node.props.children), ...node.children.map(textOf)].join(' ')
}

async function loadPanel() {
  const source = await readFile(clientPath, 'utf8')
  const state = { cursor: 0, values: [] }
  const React = stubReact(state)
  let mod = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load: (definition) => {
          mod = definition.factory((id) => {
            if (id === 'react' || id === 'react/jsx-runtime') return React
            throw new Error('unexpected require: ' + id)
          })
        },
      },
      localStorage: { getItem: () => null, setItem: () => {} },
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
    fetch: async () => ({ ok: true, json: async () => ({}) }),
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox, { filename: clientPath })

  const registered = []
  const slots = {
    inject: (name, factory) => factory(),
    register: (spec, component) => {
      registered.push({ spec, component })
      return () => {}
    },
  }
  const ctx = {
    get: (name) => (name === 'slots' ? slots : name === 'locale' ? { getLocale: () => 'en', register: () => {} } : undefined),
    slots,
    effect: (fn) => fn(),
  }
  mod.apply(ctx)
  const section = registered.find((entry) => entry.spec.name === 'settings.section')
  return { React, section, render: (props) => { React.__reset(); return section.component(props) } }
}

test('panel renders without throwing and shows its title', async () => {
  const { React, section } = await loadPanel()
  assert.ok(section, 'settings.section was not registered')
  const tree = section.component({})
  assert.match(textOf(tree), /APISwitch/)
})

test('panel renders the empty state with the three tabs and no upstream warning', async () => {
  const { render } = await loadPanel()
  const rendered = textOf(render({}))
  assert.match(rendered, /Providers/)
  assert.match(rendered, /Unified models/)
  assert.match(rendered, /Logs/)
  assert.doesNotMatch(rendered, /no upstream/)
})
