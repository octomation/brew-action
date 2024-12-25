// describeOne and the check of a tap on the rules of describe: a published
// card of contract 1 is kept whatever its tag, one of the former contract
// gives way to a derived card, a record of a newer contract is
// skipped before the package file is read, a revoked package gets no record,
// a derived record is written anew with the neighbours of the link files,
// and the check of a tap passes a record of a newer contract whatever its
// shape.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { describeOne, linkFiles, neighborsFor } from '../scripts/describe.mjs'
import { replayClient } from '../scripts/offline.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const SNAPSHOTS = join(here, 'fixtures', 'hub', 'snapshots')
const FORMULA = readFileSync(join(here, 'fixtures', 'homebrew-tap', 'Formula', 'maintainer.rb'), 'utf8')
const PUBLISHED = JSON.parse(readFileSync(join(here, 'fixtures', 'records', 'published', 'catalog', 'maintainer', 'index.json'), 'utf8'))
const ID = PUBLISHED.repository_id
const src = replayClient(SNAPSHOTS)
const publisher = 'octomation/brew-action@v0.2.0'
const CATALOG = 'octolab/homebrew-tap'
const one = (previous, text = FORMULA, links = []) => describeOne({ name: 'maintainer', kind: 'formula', text, previous }, { src, publisher, catalog: CATALOG, links })

async function refusal(promise) {
  try {
    await promise
  } catch (err) {
    return err.code ?? err.message
  }
  assert.fail('no refusal')
}

test('a published card of contract 1 is kept on any tag; behind the package file it is a warning', async () => {
  const same = await one(PUBLISHED)
  assert.equal(same.action, 'kept')
  assert.deepEqual(same.warnings, [])
  const behind = { ...PUBLISHED, tag: 'v0.6.1' }
  const d = await one(behind)
  assert.equal(d.action, 'kept')
  assert.equal(d.record, behind)
  assert.equal(d.media, null)
  assert.deepEqual(d.warnings, ['stale record: the published record is of v0.6.1, the package file of 0.6.2; the next publication fixes it'])
  // even one without its fields: describe never touches a published record
  const { project, ...bare } = PUBLISHED
  assert.equal((await one(bare, 'not a formula at all')).action, 'kept')
})

test('a record of a newer contract is skipped before the package file is read', async () => {
  const newer = { schema: 3, type: 'brew', anything: true }
  const d = await one(newer, 'not a formula at all')
  assert.equal(d.action, 'skipped')
  assert.deepEqual(d.record, newer)
})

test('a revoked package gets no derived record', async () => {
  const revoked = FORMULA.replace(/^(class .*< Formula)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: the owner asked"')
  assert.notEqual(revoked, FORMULA)
  for (const previous of [null, { ...PUBLISHED, profile: 'derived' }]) {
    const d = await one(previous, revoked)
    assert.equal(d.action, 'skipped')
    assert.match(d.reason, /^revoked/)
  }
  // a disable! of another reason is no revocation
  const disabled = FORMULA.replace(/^(class .*< Formula)$/m, '$1\n  disable! date: "2026-12-06", because: :unmaintained')
  assert.equal((await one(null, disabled)).action, 'written')
})

test('a derived record is written anew, with the neighbours of the link files', async () => {
  const fresh = await one(null)
  assert.equal(fresh.action, 'written')
  assert.equal(fresh.record.profile, 'derived')
  assert.equal(fresh.record.tag, 'v0.6.2')
  assert.deepEqual(fresh.record.neighbors, [])
  // the card of contract 1: the facts of the package file, no address and no command
  assert.deepEqual([fresh.record.schema, fresh.record.type, fresh.record.written_by], [1, 'brew', publisher])
  assert.deepEqual(fresh.record.binaries, ['maintainer'])
  assert.equal(fresh.record.version_command, 'maintainer version')
  assert.ok(!('link' in fresh.record) && !('publisher' in fresh.record))
  // a published card of the former contract: a derived card takes its place, with the fix
  const { type: _t, written_by: writtenBy, neighbors: _n, ...former } = PUBLISHED
  const old = await one({ ...former, schema: 2, publisher: 'octomation/brew-action@v0.2.2' })
  assert.equal(old.action, 'replaced-by-derived')
  assert.deepEqual([old.record.profile, old.record.type, old.record.written_by], ['derived', 'brew', publisher])
  assert.match(old.warnings[0], /a derived card takes its place; the project publishes again with brew-action v0\.2\.4 or later/)
  // a derived card of the former contract is replaced
  assert.equal((await one({ ...former, profile: 'derived', publisher: writtenBy })).action, 'replaced-by-derived')
  const changelog = { type: 'changelog', showcase: 'octolab/changelog', name: 'maintainer', tag: 'v0.6.2', notes: null, slogan: 'Keeps checkouts' }
  const skills = { type: 'skills', showcase: 'octolab/skills', name: 'maintainer', tag: 'v0.6.2', skills: ['maintainer', 'review'] }
  const links = [
    // by repository_id
    { [ID]: { repository: 'octomation/maintainer', ...changelog } },
    // by repository, without ASCII case; another repository's link stays out
    { 1: { repository: 'Octomation/Maintainer', ...skills }, 2: { repository: 'octopot/sushi', type: 'vanity', showcase: 'octolab/vanity', name: 'sushi', tag: 'v0.3.1', module: 'go.octolab.org/sushi', main_packages: ['go.octolab.org/sushi'] } },
    // the link into the tap itself goes
    { [ID]: { repository: 'octomation/maintainer', type: 'brew', showcase: CATALOG, name: 'maintainer', tag: 'v0.6.2', package: 'formula', service: true } },
  ]
  const d = await one({ ...PUBLISHED, profile: 'derived' }, FORMULA, links)
  assert.equal(d.action, 'replaced-by-derived')
  assert.deepEqual(d.record.neighbors, [skills, changelog])
  // two links of one type into one showcase refuse the package
  assert.equal(await refusal(one(null, FORMULA, [links[0], { [ID]: { repository: 'octomation/maintainer', ...changelog, slogan: 'Other' } }])), 'links')
  assert.deepEqual(neighborsFor([], { id: ID, full_name: 'octomation/maintainer' }, CATALOG), { neighbors: [], warnings: [] })
})

test('--links: files of an object keyed by repository_id, as link --hub of another showcase gives', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brew-links-'))
  writeFileSync(join(dir, 'ok.json'), JSON.stringify({ 1: { repository: 'o/x', type: 'skills' } }))
  writeFileSync(join(dir, 'list.json'), '[]')
  assert.deepEqual(linkFiles([join(dir, 'ok.json')]), [{ 1: { repository: 'o/x', type: 'skills' } }])
  for (const [file, message] of [
    [join(dir, 'none.json'), /no such file/],
    [join(dir, 'list.json'), /not an object keyed by repository_id/],
  ]) assert.throws(() => linkFiles([file]), message)
})

test('the check of a tap passes a record of a newer contract whatever its shape', () => {
  const root = mkdtempSync(join(tmpdir(), 'brew-newer-'))
  mkdirSync(join(root, 'catalog', 'sushi'), { recursive: true })
  writeFileSync(join(root, 'catalog', 'sushi', 'index.json'), '{"schema":3,"type":"brew","whatever":true}\n')
  writeFileSync(join(root, 'catalog', 'sushi', 'extra.bin'), '')
  // its name is held all the same: a record of any contract has its line
  writeFileSync(join(root, 'ownership.yml'), 'sushi: {"1462596894": "octopot/sushi"}\n')
  const r = spawnSync(process.execPath, [join(here, '..', 'scripts', 'catalog-check.mjs'), root], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^OK 1 record\(s\)$/m)
  assert.match(r.stderr, /^warning: catalog\/sushi\/index\.json: contract 3, newer than 1/m)
})

test('a package that downloads from another repository is refused, not taken for a rename', async () => {
  const other = FORMULA.replaceAll('github.com/octomation/maintainer/releases', 'github.com/octopot/sushi/releases')
  assert.equal(await refusal(one({ ...PUBLISHED, profile: 'derived' }, other)), 'other-repository')
})
