// The reference cases of the commands: fixtures/rules/describe.json
// (what describe does with the record of an entity) and check-preview.json
// (the preliminary view of check), the cases of the channel homebrew-tap,
// run through the commands themselves: describe on a working copy of the
// tap, check on a working copy, the API answered by the replay of the snapshots. The
// publisher, the schema and the schemas accepted come from the case's
// package. HUB_FIXTURES points at another copy of the fixtures.
//
// The reference data predates contract 1: its records of the channel are
// of schema 2, as brew-action v0.2.0 to v0.2.2 wrote them. The runner reads
// them in the form of contract 1 (type, written_by for publisher, no
// neighbours, the facts of the package file), and compares the core of what
// describe writes; the contract's fields and the facts are this action's
// own, checked against the package file.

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
import { cardFacts } from '../scripts/channel.mjs'
import { canonical, isFormer, recordOf } from '../scripts/record.mjs'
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
// the fields of the contract and of the channel in a card of contract 1
const OWN = ['schema', 'type', 'written_by', 'neighbors', 'package', 'service', 'platforms', 'binaries', 'apps', 'version_command', 'macos']
const without = (record, keys) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k)))
// asCard reads a card of schema 2 of the reference data in the form of
// contract 1: the core as it is, the writer, the facts of its package file
function asCard(record, name) {
  if (!isFormer(record) || record.schema !== 2) return record
  const f = packageFile(name, record.tag)
  const { profile, publisher, project: { name: _, ...project }, package: pkg, service, ...core } = record
  return JSON.parse(canonical(recordOf({ profile, writtenBy: publisher, name, core: { ...core, project }, pkg, service, facts: cardFacts(f.text, f.kind) })))
}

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
    assert.equal(schema, 2, 'the reference data predates the card of schema 1')
    assert.deepEqual(accepts, [2])
    const tap = scratch('describe-case-')
    for (const e of c.input.entities) {
      const f = packageFile(e.name, e.artifact.version)
      mkdirSync(join(tap, f.dir), { recursive: true })
      writeFileSync(join(tap, f.dir, `${e.name}.rb`), f.text)
      if (e.previous) {
        const dir = join(tap, 'catalog', e.name)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'index.json'), canonical(asCard(e.previous, e.name)))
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
        if (want.action === 'kept') assert.deepEqual(json(file), asCard(want.record, want.name))
        if (want.action === 'untouched') assert.ok(got.reason, 'a refusal names its reason')
        continue
      }
      const record = json(file)
      {
        // a derived card: the core is compared; the contract's fields, the
        // package, the service and the facts are the channel's
        assert.deepEqual(without(record, OWN), without(want.record, ['schema', 'publisher']))
        assert.deepEqual([record.schema, record.type, record.written_by, record.neighbors], [1, 'brew', publisher, []])
        const f = packageFile(want.name, null)
        assert.equal(record.package, f.kind)
        const { platforms, binaries, apps, version_command: vc, macos } = record
        assert.deepEqual({ platforms, binaries, apps, version_command: vc, macos }, cardFacts(f.text, f.kind))
        assert.ok(!('link' in record) && !('publisher' in record), 'no address, no command, no publisher')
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
    const { package: pkg, service, platforms, binaries, apps, version_command: vc, macos, ...view } = out.preview
    assert.deepEqual(view, c.expected.preview)
    assert.deepEqual(Object.keys(view), Object.keys(c.expected.preview))
    assert.deepEqual([platforms, binaries, apps, vc, macos], [null, null, null, null, null], 'no package file, no facts')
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
