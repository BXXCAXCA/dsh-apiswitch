import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')

test('declares a dsh bundle whose patch file exists', () => {
  assert.equal(typeof pkg.dsh.bundle.patch, 'string')
  assert.ok(existsSync(path.join(root, pkg.dsh.bundle.patch)))
})

test('patch inserts exactly this package and the host half answers to the same id', async () => {
  const rows = patch.split('\n').filter((line) => line.trim().startsWith('name:'))
  assert.deepEqual(rows.map((line) => line.split(':').slice(1).join(':').trim()), [pkg.name])
  const host = await import(pathToFileURL(path.join(root, pkg.main)).href)
  assert.equal(host.name, 'apiswitch-deepseek-harness')
  assert.equal(typeof host.apply, 'function')
  assert.deepEqual(Array.from(host.inject), ['llm'])
})

test('every declared entry point ships', () => {
  const targets = [pkg.main, './lib/client.js', './cordis.patch.yml', './icon.svg', './package.json', './locale/zh.json', './locale/en.json']
  for (const target of targets) assert.ok(existsSync(path.join(root, target)), target)
  const declared = pkg.files.flatMap((pattern) => pattern.includes('*') ? ['locale/zh.json', 'locale/en.json'] : [pattern])
  for (const file of declared) { const stat = statSync(path.join(root, file)); assert.ok(stat.isFile() || stat.isDirectory(), file) }
  assert.ok(existsSync(path.join(root, "lib/vendor/yaml/dist/index.js")))
  assert.ok(existsSync(path.join(root, "lib/vendor/profile-stats.js")))
})

test('client half uses the module loader envelope keyed by the package name', () => {
  const client = readFileSync(path.join(root, 'lib/client.js'), 'utf8')
  assert.match(client, /window\.__ModuleLoader__\.load\(\{/)
  assert.ok(client.includes("id: '" + pkg.name + "'"), 'loader id must equal the package name')
})

test('compatibility is declared for the bundle', () => {
  assert.equal(typeof pkg.engines.dsh, 'string')
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.3.1-0')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.deepEqual(pkg.dsh.client.inject, ['slots'])
})

test('locale files are valid JSON with meta titles', () => {
  for (const lang of ['zh', 'en']) {
    const dict = JSON.parse(readFileSync(path.join(root, 'locale', lang + '.json'), 'utf8'))
    assert.equal(typeof dict.meta.title, 'string')
    assert.equal(dict.nav, 'APISwitch')
  }
})
