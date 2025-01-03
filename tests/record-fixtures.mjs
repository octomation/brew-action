// Offline tap and publication cases shared by the tests and fixture command.
import assert from 'node:assert/strict'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ensureCue } from '@octolab/hugs/cue'

import { main } from '../dist/scripts/action.mjs'
import { copyStubs, describeTap, FIXTURES } from '../scripts/dev/dry-run.mjs'
import { scratch } from './fake.mjs'

const here = (p) => fileURLToPath(new URL(`./${p}`, import.meta.url))
export const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const STUBS = join(FIXTURES.tap, 'stubs')
// the records publish and describe write, golden fixtures (golden.mjs)
export const RECORDS = here('fixtures/records')
// the clock of a publication: listed_at of the file of the version
const NOW = new Date('2026-11-27T18:31:02Z')
export const CATALOG = 'octolab/homebrew-tap'
export const GATE = readFileSync(FIXTURES.gate, 'utf8')
export const cue = await ensureCue()

// tapOf makes a local tap: its configuration (hugs.json), the package files
// of the tap and, optionally, a catalog/ to start from, as this version of
// the action writes it, with the ownership.yml next to it; without one, an
// empty ownership.yml, which holds no names.
export function tapOf(catalog = null) {
  const dir = scratch('tap-')
  cpSync(join(FIXTURES.tap, 'hugs.json'), join(dir, 'hugs.json'))
  for (const d of ['Formula', 'Casks']) cpSync(join(FIXTURES.tap, d), join(dir, d), { recursive: true })
  if (catalog) copyStubs(catalog, join(dir, 'catalog'))
  // the names the stub holds, next to its catalog/
  if (catalog && existsSync(join(catalog, '..', 'ownership.yml'))) cpSync(join(catalog, '..', 'ownership.yml'), join(dir, 'ownership.yml'))
  else writeFileSync(join(dir, 'ownership.yml'), '')
  return dir
}

// run calls the action as a workflow step would, offline.
export async function run(inputs, env) {
  const lines = []
  const vars = { BREW_ACTION_SNAPSHOTS: FIXTURES.snapshots, BREW_ACTION_ASSETS: FIXTURES.assets, ...env }
  for (const [k, v] of Object.entries({ 'catalog-repository': CATALOG, ...inputs })) vars[`INPUT_${k.toUpperCase()}`] = v
  const code = await main(vars, { log: (m) => lines.push(m), cue, now: () => NOW })
  return { code, log: lines.join('\n') }
}

export const OFFLINE = { BREW_ACTION_SNAPSHOTS: FIXTURES.snapshots, BREW_ACTION_ASSETS: FIXTURES.assets }
export const describeOf = (tap, env = {}) => describeTap(tap, { ...OFFLINE, ...env })

export async function published() {
  const tap = tapOf()
  const env = {
    BREW_ACTION_TAP_DIR: tap, BREW_ACTION_OVERLAY: FIXTURES.overlay, BREW_ACTION_PUB_BREW: GATE,
    GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885', GITHUB_WORKSPACE: ROOT,
  }
  const inputs = { command: 'publish', formula: 'tests/fixtures/tap/maintainer.rb', tag: 'v0.6.2', 'service-open': 'maintainer service open', token: 'offline' }
  const r = await run(inputs, env)
  assert.equal(r.code, 0, r.log)
  assert.match(r.log, /decision: publish/)
  return { tap, fixture: join(RECORDS, 'published'), options: { paths: ['catalog/maintainer', 'history/maintainer', 'ownership.yml'] }, r, inputs, env }
}

export async function mixed() {
  // the derived cards of the first filling
  const tap = tapOf(join(STUBS, 'as-is', 'catalog'))
  const harness = readFileSync(join(tap, 'catalog/harness/index.json'))
  for (const [name, repository, tag] of [['reminders', 'tact-app/reminders', 'v0.1.0'], ['pulse', 'octomation/pulse', 'v0.2.1']]) {
    const r = await run(
      { command: 'publish', formula: join(FIXTURES.tap, 'Formula', `${name}.rb`), tag, token: 'offline' },
      { BREW_ACTION_TAP_DIR: tap, BREW_ACTION_OVERLAY: FIXTURES.overlay, BREW_ACTION_PUB_BREW: GATE, GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: Object.keys(JSON.parse(GATE)).find((id) => JSON.parse(GATE)[id] === repository) },
    )
    assert.equal(r.code, 0, r.log)
    assert.match(r.log, /decision: publish/)
  }
  assert.ok(readFileSync(join(tap, 'catalog/harness/index.json')).equals(harness), 'publish leaves the other records')
  return { tap, fixture: join(RECORDS, 'mixed'), options: { paths: ['catalog/pulse', 'catalog/reminders', 'history', 'ownership.yml'] } }
}

export async function neighbors() {
  const tap = tapOf()
  const links = readFileSync(join(RECORDS, 'neighbors.links.json'), 'utf8')
  const r = await run(
    { command: 'publish', formula: 'tests/fixtures/tap/maintainer.rb', tag: 'v0.6.2', 'service-open': 'maintainer service open', links, token: 'offline' },
    { BREW_ACTION_TAP_DIR: tap, BREW_ACTION_OVERLAY: FIXTURES.overlay, BREW_ACTION_PUB_BREW: GATE, GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885', GITHUB_WORKSPACE: ROOT },
  )
  assert.equal(r.code, 0, r.log)
  return { tap, fixture: join(RECORDS, 'neighbors'), options: { paths: ['catalog/maintainer', 'history/maintainer', 'ownership.yml'] } }
}

export async function derived() {
  const tap = tapOf()
  assert.equal((await describeOf(tap)).code, 0)
  const names = ['godownloader', 'indexit', 'service', 'sushi']
  return { tap, fixture: join(RECORDS, 'derived'), options: { paths: [...names.flatMap((n) => [`catalog/${n}`, `history/${n}`]), 'ownership.yml'] } }
}
