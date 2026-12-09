import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { configureProfileHome } from '../lib/vendor/dsh-profile-stats.js'

test('legacy cache and settings migrate once without modifying the original files', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'apiswitch-profile-migration-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const legacy = path.join(root, 'dsh-profile-stats')
  const home = path.join(root, 'apiswitch-data')
  try {
    await mkdir(legacy, { recursive: true })
    await writeFile(path.join(legacy, 'cache.json'), '{"old":true}')
    await writeFile(path.join(legacy, 'billing.json'), '{"currency":"CNY"}')
    configureProfileHome(home)
    const own = path.join(home, 'profile-stats')
    assert.equal(await readFile(path.join(own, 'cache.json'), 'utf8'), '{"old":true}')
    assert.equal(await readFile(path.join(own, 'billing.json'), 'utf8'), '{"currency":"CNY"}')
    await writeFile(path.join(own, 'billing.json'), '{"updated":true}')
    configureProfileHome(home)
    assert.equal(await readFile(path.join(own, 'billing.json'), 'utf8'), '{"updated":true}')
    assert.equal(await readFile(path.join(legacy, 'billing.json'), 'utf8'), '{"currency":"CNY"}')
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(root, { recursive: true, force: true })
  }
})
