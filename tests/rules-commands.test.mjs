// The reference cases of the commands: fixtures/rules/describe.json
// (what describe does with the record of an entity) and check-preview.json
// (the preliminary view of check), the cases of the channel homebrew-tap,
// run through the commands themselves: describe on a working copy of the
// tap, check on a working copy, the API answered by the replay of the snapshots. The
// publisher, the schema and the schemas accepted come from the case's
// package. HUB_FIXTURES points at another copy of the fixtures.

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { check } from '../scripts/check.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { describe } from '../scripts/describe.mjs'
import { replayClient } from '../scripts/offline.mjs'
import { packageVersion } from '../scripts/package.mjs'
import { canonical } from '../scripts/record.mjs'
import { ICON, read, scratch } from './fake.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(process.env.HUB_FIXTURES ?? join(here, 'fixtures', 'hub'))
const snapshots = join(root, 'snapshots')
const TAP = join(here, 'fixtures', 'homebrew-tap')
const CHANNEL = 'homebrew-tap'
const CATALOG = 'octolab/homebrew-tap'
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const pairs = (diagnostics) => [...new Set(diagnostics.map((d) => `${d.field} ${d.class}`))].sort()
const cue = await ensureCue()

const counts = new Map()
const count = (set, ok) => {
  const c = counts.get(set) ?? { pass: 0, fail: 0, other: 0 }
  c[ok] += 1
  counts.set(set, c)
}
async function counted(set, fn) {
  try {
    await fn()
    count(set, 'pass')
  } catch (err) {
    count(set, 'fail')
    throw err
  }
}

// --- describe.json ---------------------------------------------------------

// packageFile is the tap's file of the name with its version set to the
// artifact's: every spelling of the old version is replaced.
function packageFile(name, version) {
  for (const [dir, kind] of [['Formula', 'formula'], ['Casks', 'cask']]) {
    const p = join(TAP, dir, `${name}.rb`)
    if (!existsSync(p)) continue
    const text = readFileSync(p, 'utf8')
    return { kind, dir, text: version === null ? text : text.replaceAll(packageVersion(text), version.replace(/^v/, '')) }
  }
  throw new Error(`no package file for ${name} in ${TAP}`)
}

// media of a previous record: the files it names, valid ones.
const MEDIA = { 'thumb.png': () => read('record/thumb.png'), 'icon.svg': () => Buffer.from(ICON), 'og.png': () => read('record/thumb.png') }

const suite = json(join(rules(), 'describe.json'))
function rules() {
  return join(root, 'rules')
}

for (const c of suite.cases) {
  if (c.input.package.channel !== CHANNEL) {
    count('describe.json', 'other')
    continue
  }
  test(`describe.json ${c.name}`, () => counted('describe.json', async () => {
    const { publisher, schema, accepts } = c.input.package
    assert.equal(schema, 2, 'this action writes schema 2')
    assert.deepEqual(accepts, [2], 'this action accepts schema 2 as the record of its contract')
    const tap = scratch('describe-case-')
    for (const e of c.input.entities) {
      const f = packageFile(e.name, e.artifact.version)
      mkdirSync(join(tap, f.dir), { recursive: true })
      writeFileSync(join(tap, f.dir, `${e.name}.rb`), f.text)
      if (e.previous) {
        const dir = join(tap, 'catalog', e.name)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'index.json'), canonical(e.previous))
        const named = e.previous.schema === 1 ? [e.previous.icon, e.previous.og] : [e.previous.thumb, e.previous.icon]
        for (const m of named.filter(Boolean)) writeFileSync(join(dir, m), MEDIA[m]())
      }
    }
    const before = Object.fromEntries(c.input.entities.map((e) => [e.name, existsSync(join(tap, 'catalog', e.name, 'index.json')) ? readFileSync(join(tap, 'catalog', e.name, 'index.json')) : null]))
    const out = await describe({ dir: tap, catalog: CATALOG, publisher }, { sourceClient: replayClient(snapshots), cue, log: () => {}, warning: () => {} })
    for (const want of c.expected) {
      const got = out.results.find((r) => r.name === want.name)
      assert.ok(got, `${want.name}: no result`)
      assert.equal(got.action, want.action, `${want.name}: ${got.reason ?? ''}`)
      const file = join(tap, 'catalog', want.name, 'index.json')
      if (want.action === 'untouched' || want.action === 'skipped' || want.action === 'kept') {
        assert.deepEqual(existsSync(file) ? readFileSync(file) : null, before[want.name], `${want.name}: the record stays`)
        if (want.action === 'kept') assert.deepEqual(json(file), want.record)
        if (want.action === 'untouched') assert.ok(got.reason, 'a refusal names its reason')
        continue
      }
      const record = json(file)
      {
        // a derived record: the core is compared; package and service are the channel's
        const { package: pkg, service, ...core } = record
        assert.deepEqual(core, want.record)
        assert.equal(pkg, packageFile(want.name, null).kind)
      }
      // what the record names is next to it, nothing else
      for (const m of ['thumb.png', 'icon.svg', 'og.png']) {
        assert.equal(existsSync(join(tap, 'catalog', want.name, m)), record.thumb === m || record.icon === m, `${want.name}/${m}`)
      }
    }
  }))
}

// --- check-preview.json ----------------------------------------------------

const preview = json(join(rules(), 'check-preview.json'))
for (const c of preview.cases) {
  if (c.input.channel !== CHANNEL) {
    count('check-preview.json', 'other')
    continue
  }
  test(`check-preview.json ${c.name}`, () => counted('check-preview.json', async () => {
    // the snapshot as a working copy: README.md and docs/public/
    const snap = join(snapshots, c.input.snapshot)
    const cwd = scratch('working-copy-')
    mkdirSync(join(cwd, 'docs', 'public'), { recursive: true })
    if (existsSync(join(snap, 'README.md'))) cpSync(join(snap, 'README.md'), join(cwd, 'README.md'))
    for (const f of ['thumb.png', 'icon.svg']) if (existsSync(join(snap, f))) cpSync(join(snap, f), join(cwd, 'docs', 'public', f))
    const repo = json(join(snap, 'repo.json'))
    const out = await check({ cwd, repository: repo.full_name, name: c.input.name }, { sourceClient: replayClient(snapshots) })
    const { package: pkg, service, ...view } = out.preview
    assert.deepEqual(view, c.expected.preview)
    assert.deepEqual(Object.keys(view), Object.keys(c.expected.preview))
    assert.deepEqual(pairs(out.diagnostics), pairs(c.expected.diagnostics))
    assert.equal(pkg, null, 'no package file given and no tap')
    assert.deepEqual(out.refusals, [])
  }))
}

after(() => {
  const lines = [`command fixtures: ${root} (channel ${CHANNEL})`]
  for (const [set, c] of counts) lines.push(`  ${set.padEnd(20)} ${c.pass}/${c.pass + c.fail} of the channel, ${c.other} of other channels`)
  console.log(lines.join('\n'))
})
