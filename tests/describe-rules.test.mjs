// describeOne and the check of a tap on the rules of describe since v0.2.0: a published record is kept whatever its version,
// a record of a newer schema is skipped before the package file is read, a
// revoked package gets no record, a derived record is written anew with the
// neighbours of the link files, and the check of a tap passes a record of a
// newer schema whatever its shape.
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
const one = (previous, text = FORMULA, links = {}) => describeOne({ name: 'maintainer', kind: 'formula', text, previous }, { src, publisher, catalog: 'octolab/homebrew-tap', links })

async function refusal(promise) {
  try {
    await promise
  } catch (err) {
    return err.code ?? err.message
  }
  assert.fail('no refusal')
}

test('a published record is kept on any version; behind the package file it is a warning', async () => {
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

test('a record of a newer schema is skipped before the package file is read', async () => {
  const newer = { schema: 3, anything: true }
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
  assert.equal('neighbors' in fresh.record, false)
  // the card of schema 1: the facts of the package file and the link of the rule of addresses
  assert.equal(fresh.record.schema, 1)
  assert.deepEqual(fresh.record.binaries, ['maintainer'])
  assert.equal(fresh.record.version_command, 'maintainer version')
  assert.deepEqual(fresh.record.link.install, [{ id: 'brew', command: 'brew install --formula octolab/tap/maintainer' }])
  assert.deepEqual(fresh.record.link.life.map((l) => l.role), ['upgrade', 'remove', 'start', 'stop'])
  // a published card of schema 2 is kept, with the fix
  const old = await one({ ...PUBLISHED, schema: 2, publisher: 'octomation/brew-action@v0.2.2' })
  assert.equal(old.action, 'kept')
  assert.match(old.warnings[0], /rewrite the cards first/)
  const links = {
    // by repository_id
    changelog: { [ID]: { url: 'https://changelog.octolab.org/maintainer/', slogan: 'Keeps checkouts' } },
    // by repository, without ASCII case
    skills: { 1: { repository: 'Octomation/Maintainer', url: 'https://skills.octolab.org/maintainer/', skills: ['maintainer', 'review'] } },
    // another repository's link stays out
    vanity: { 1: { repository: 'octopot/sushi', url: 'https://go.octolab.org/sushi' } },
  }
  const d = await one({ ...PUBLISHED, profile: 'derived' }, FORMULA, links)
  assert.equal(d.action, 'replaced-by-derived')
  assert.deepEqual(d.record.neighbors, {
    skills: { url: 'https://skills.octolab.org/maintainer/', skills: ['maintainer', 'review'] },
    changelog: { url: 'https://changelog.octolab.org/maintainer/', slogan: 'Keeps checkouts' },
  })
  // a bad fact is a warning, the link stays with its url
  const bad = neighborsFor({ changelog: { [ID]: { url: 'https://c.example/', slogan: 'x'.repeat(49) } } }, { id: ID, full_name: 'octomation/maintainer' })
  assert.deepEqual(bad.neighbors, { changelog: { url: 'https://c.example/' } })
  assert.deepEqual(bad.warnings, ['links.changelog.slogan: not a valid slogan; left out'])
  assert.deepEqual(neighborsFor({}, { id: ID, full_name: 'octomation/maintainer' }), { neighbors: null, warnings: [] })
})

test('--links: <channel>=<file> of an object keyed by repository_id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brew-links-'))
  writeFileSync(join(dir, 'ok.json'), JSON.stringify({ 1: { url: 'https://x.example/' } }))
  writeFileSync(join(dir, 'list.json'), '[]')
  assert.deepEqual(linkFiles([`skills=${join(dir, 'ok.json')}`]), { skills: { 1: { url: 'https://x.example/' } } })
  for (const [spec, message] of [
    [`brew=${join(dir, 'ok.json')}`, /the channel one of install, skills, vanity, changelog/],
    ['skills', /<channel>=<file>/],
    [`skills=${join(dir, 'none.json')}`, /no such file/],
    [`skills=${join(dir, 'list.json')}`, /not an object keyed by repository_id/],
  ]) assert.throws(() => linkFiles([spec]), message)
})

test('the check of a tap passes a record of a newer schema whatever its shape', () => {
  const root = mkdtempSync(join(tmpdir(), 'brew-newer-'))
  mkdirSync(join(root, 'catalog', 'sushi'), { recursive: true })
  writeFileSync(join(root, 'catalog', 'sushi', 'index.json'), '{"schema":3,"whatever":true}\n')
  writeFileSync(join(root, 'catalog', 'sushi', 'extra.bin'), '')
  const r = spawnSync(process.execPath, [join(here, '..', 'scripts', 'catalog-check.mjs'), root], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^OK 1 record\(s\)$/m)
})

test('a package that downloads from another repository is refused, not taken for a rename', async () => {
  const other = FORMULA.replaceAll('github.com/octomation/maintainer/releases', 'github.com/octopot/sushi/releases')
  assert.equal(await refusal(one({ ...PUBLISHED, profile: 'derived' }, other)), 'other-repository')
})
