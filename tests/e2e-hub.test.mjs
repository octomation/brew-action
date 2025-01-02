// End to end without network, on the catalog's stubs: the action's entry
// point with the API answered by the replay of the snapshots and the tap a
// local directory (offline.mjs), and the command describe on a working copy
// of the tap. describe over the tap as it is and over a tap without catalog/
// gives the stubs as-is; publish of octomation/
// maintainer v0.6.2 gives the published example; check on the working copy
// of maintainer prints the preliminary view; the records of
// tests/fixtures/records are what publish and describe write (golden.mjs);
// the check of the tap passes on
// every state of the stubs and on the results; the trial records rebuild
// equal to the stubs; the core of all 62 snapshots is the hub package's.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main, VERSION } from '../dist/scripts/action.mjs'
import { cli } from '../scripts/cli.mjs'
import { ensureCue } from '@octolab/hugs/cue'
import { coreOut } from '../scripts/dev/core-out.mjs'
import { asThisVersion, compare, copyStubs, describeTap, dryRun, FIXTURES } from '../scripts/dev/dry-run.mjs'
import { tree } from '../scripts/offline.mjs'
import { asciiJSON, parseTrailers } from '../scripts/record.mjs'
import { vetFiles } from '../scripts/schema.mjs'
import { scratch } from './fake.mjs'
import { golden } from './golden.mjs'

const here = (p) => fileURLToPath(new URL(`./${p}`, import.meta.url))
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const STUBS = join(FIXTURES.tap, 'stubs')
// the records publish and describe write, golden fixtures (golden.mjs)
const RECORDS = here('fixtures/records')
// the clock of a publication: listed_at of the file of the version
const NOW = new Date('2026-11-27T18:31:02Z')
const CATALOG = 'octolab/homebrew-tap'
const GATE = readFileSync(FIXTURES.gate, 'utf8')
const cue = await ensureCue()
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))

// tapOf makes a local tap: its configuration (hugs.json), the package files
// of the tap and, optionally, a catalog/ to start from, as this version of
// the action writes it, with the ownership.yml next to it; without one, an
// empty ownership.yml, which holds no names.
function tapOf(catalog = null) {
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
async function run(inputs, env) {
  const lines = []
  const vars = { BREW_ACTION_SNAPSHOTS: FIXTURES.snapshots, BREW_ACTION_ASSETS: FIXTURES.assets, ...env }
  for (const [k, v] of Object.entries({ 'catalog-repository': CATALOG, ...inputs })) vars[`INPUT_${k.toUpperCase()}`] = v
  const code = await main(vars, { log: (m) => lines.push(m), cue, now: () => NOW })
  return { code, log: lines.join('\n') }
}

const snapshotOf = (dir) => Object.fromEntries(tree(dir).map((p) => [p, readFileSync(join(dir, p)).toString('base64')]))
const journal = (dir) => (existsSync(join(dir, '.brew-action', 'commits.jsonl')) ? readFileSync(join(dir, '.brew-action', 'commits.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const catalogCheck = (dir) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'catalog-check.mjs'), dir], { encoding: 'utf8' })

const OFFLINE = { BREW_ACTION_SNAPSHOTS: FIXTURES.snapshots, BREW_ACTION_ASSETS: FIXTURES.assets }
const describeOf = (tap, env = {}) => describeTap(tap, { ...OFFLINE, ...env })

// Keep the fresh records for the showcase reader to validate in a replay.
function saveReplay(dir, state, files) {
  const root = process.env.BREW_REPLAY_DIR
  if (!root) return
  const dest = join(root, state)
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dest, { recursive: true })
  for (const file of files) cpSync(join(dir, file), join(dest, file), { recursive: true })
}

test('describe over a tap without catalog/ gives the stubs as-is', async () => {
  const tap = tapOf()
  const r = await describeOf(tap)
  assert.equal(r.code, 0, r.log)
  assert.deepEqual(compare(tap, join(STUBS, 'as-is')), [])
  assert.ok(r.written.includes('catalog/maintainer/index.json'), r.written.join('\n'))
  assert.match(r.log, /wrote \d+ and deleted 0 file\(s\); commit them as a change of the tap, with the trailer Publisher: octomation\/brew-action@v\d+\.\d+\.\d+$/m)
  assert.ok(!existsSync(join(tap, '.brew-action')), 'no commit, no tag: the maintainer commits')
  // again: nothing changes
  const before = snapshotOf(tap)
  const again = await describeOf(tap)
  assert.equal(again.code, 0, again.log)
  assert.deepEqual(again.written, [])
  assert.deepEqual(snapshotOf(tap), before)
})

test('describe over the stubs as-is as they are changes nothing', async () => {
  const tap = tapOf(join(STUBS, 'as-is', 'catalog'))
  const before = snapshotOf(tap)
  const r = await describeOf(tap)
  assert.equal(r.code, 0, r.log)
  assert.deepEqual(r.written, [])
  for (const n of readdirSync(join(tap, 'catalog'))) assert.match(r.log, new RegExp(`^${n}: replaced-by-derived$`, 'm'))
  assert.deepEqual(snapshotOf(tap), before, 'not a byte changes: records are compared by value')
  // --dry-run writes nothing; --name describes one package
  const one = tapOf()
  let out = ''
  let err = ''
  const code = await cli(['describe', '--hub', one, '--catalog', CATALOG, '--name', 'sushi', '--dry-run'], { env: { PATH: process.env.PATH, ...OFFLINE }, stdout: { write: (x) => (out += x) }, stderr: { write: (x) => (err += x) } })
  assert.equal(code, 0, err)
  // the first filling claims the name of what it describes in ownership.yml
  assert.equal(out, 'catalog/sushi/icon.svg\ncatalog/sushi/index.json\nownership.yml\n', 'what it would write')
  assert.match(err, /^sushi: written, 2 file\(s\)\nsushi: claimed in ownership\.yml for octopot\/sushi \(repository 1462596894\)$/m)
  assert.doesNotMatch(err, /^maintainer: /m)
  assert.match(err, /^would write 3 and delete 0 file\(s\)$/m)
  assert.equal(readFileSync(join(one, 'ownership.yml'), 'utf8'), '', '--dry-run writes nothing')
  assert.ok(!existsSync(join(one, 'catalog')), '--dry-run writes nothing')
})

test('describe replaces the derived cards of the former contract with cards of contract 1', async () => {
  const tap = tapOf(join(FIXTURES.tap, 'catalog'))
  assert.equal(json(join(tap, 'catalog/harness/index.json')).schema, 2)
  // the check of the tap names each card of the former contract
  const before = catalogCheck(tap)
  assert.equal(before.status, 1)
  assert.match(before.stderr, /^catalog\/maintainer\/index\.json: a record of the contract before number 1 \(it names its writer in publisher\): publish maintainer again with brew-action v0\.2\.4 or later, or describe writes a derived card in its place$/m)
  const r = await describeOf(tap)
  assert.equal(r.code, 0, r.log)
  assert.match(r.log, /^harness: replaced-by-derived, \d+ file\(s\)$/m)
  assert.deepEqual(compare(tap, join(STUBS, 'as-is')), [])
  assert.equal(catalogCheck(tap).status, 0, catalogCheck(tap).stderr)
})

test('describe over a tap with no ownership.yml writes one, seeded from its records', async () => {
  const tap = tapOf(join(FIXTURES.tap, 'catalog'))
  rmSync(join(tap, 'ownership.yml'))
  assert.match(catalogCheck(tap).stderr, /^ownership\.yml is missing; every showcase holds its names in it$/m)
  const r = await describeOf(tap)
  assert.equal(r.code, 0, r.log)
  assert.ok(r.written.includes('ownership.yml'), r.written.join('\n'))
  assert.equal(readFileSync(join(tap, 'ownership.yml'), 'utf8'), readFileSync(join(FIXTURES.tap, 'ownership.yml'), 'utf8'))
  assert.deepEqual(compare(tap, join(STUBS, 'as-is')), [])
  assert.equal(catalogCheck(tap).status, 0, catalogCheck(tap).stderr)
})

test('describe moves a tap of the former contract: a published card and the files of its versions too', async () => {
  const tap = tapOf(join(FIXTURES.tap, 'catalog'))
  const card = join(tap, 'catalog/maintainer/index.json')
  writeFileSync(card, `${JSON.stringify({ ...json(card), profile: 'published' }, null, 2)}\n`)
  // the files of two versions as v0.2.3 wrote them: the record's tag and an older one
  const former = (tag, listedAt) => ({ schema: 1, repository_id: 325270885, tag, sha: '8b73de35768ff20dada7cd4930983e92c0513ba4', published_at: '2026-11-27T18:25:27Z', listed_at: listedAt, slogan: 'Room to breathe', links: { release: `https://github.com/octomation/maintainer/releases/tag/${tag}` }, notes: { url: `https://changelog.example.org/${tag}/`, slogan: 'Room to breathe' }, profile: 'published', publisher: 'octomation/brew-action@v0.2.3', package: 'formula', install: null })
  mkdirSync(join(tap, 'history/maintainer'), { recursive: true })
  writeFileSync(join(tap, 'history/maintainer/v0.6.2.json'), `${JSON.stringify(former('v0.6.2', '2026-11-27T18:31:02Z'), null, 2)}\n`)
  writeFileSync(join(tap, 'history/maintainer/v0.6.1.json'), `${JSON.stringify(former('v0.6.1', '2026-11-20T10:00:00Z'), null, 2)}\n`)
  // a package describe cannot describe keeps its card of the former contract; the others go on
  const broken = join(tap, 'Formula/goimports.rb')
  writeFileSync(broken, readFileSync(broken, 'utf8').replace(/^\s*version "[^"]*"\n/m, ''))
  assert.equal(catalogCheck(tap).status, 1)
  const r = await describeOf(tap)
  assert.equal(r.code, 1, 'a package left untouched fails the run, after the others are written')
  assert.match(r.log, /^wrote \d+ and deleted 0 file\(s\)/m)
  assert.match(r.log, /^maintainer: replaced-by-derived, \d+ file\(s\)$/m)
  assert.match(r.log, /^goimports: untouched/m)
  assert.match(r.log, /catalog\/goimports\/index\.json: a record of the contract before number 1 .*; the check of the tap refuses it/)
  assert.equal(json(join(tap, 'catalog/goimports/index.json')).schema, 2)
  assert.match(r.log, /a published record of the contract before number 1: a derived card takes its place/)
  assert.deepEqual([json(card).profile, json(card).type], ['derived', 'brew'])
  for (const [tag, listedAt] of [['v0.6.2', '2026-11-27T18:31:02Z'], ['v0.6.1', '2026-11-20T10:00:00Z']]) {
    const v = json(join(tap, `history/maintainer/${tag}.json`))
    assert.deepEqual([v.type, v.profile, v.listed_at, 'publisher' in v, 'install' in v], ['brew', 'derived', listedAt, false, false], tag)
  }
  // the older file keeps what it said: its commit, its release and its note
  const older = json(join(tap, 'history/maintainer/v0.6.1.json'))
  assert.equal(older.sha, '8b73de35768ff20dada7cd4930983e92c0513ba4')
  assert.equal(older.links.release, 'https://github.com/octomation/maintainer/releases/tag/v0.6.1')
  assert.deepEqual(older.notes, { url: 'https://changelog.example.org/v0.6.1/', slogan: 'Room to breathe' })
  // only the package describe could not move stays in the way of the check
  const after = catalogCheck(tap)
  assert.equal(after.status, 1)
  assert.deepEqual(after.stderr.split('\n').filter((l) => l.startsWith('catalog/') || l.startsWith('history/')).map((l) => l.split(':')[0]), ['catalog/goimports/index.json'], after.stderr)
})

test('describe over describe-failed, with the target, gives the stubs mixed; published records are kept', async () => {
  const tap = tapOf(join(STUBS, 'describe-failed', 'catalog'))
  const r = await describeOf(tap, { BREW_ACTION_OVERLAY: FIXTURES.overlay })
  assert.equal(r.code, 0, r.log)
  assert.deepEqual(compare(tap, join(STUBS, 'mixed')), [])
  assert.match(r.log, /^maintainer: kept$/m)
  assert.match(r.log, /^indexit: kept$/m)
})

test('describe: a record of a newer schema is skipped, a broken package file is refused alone', async () => {
  const tap = tapOf(join(STUBS, 'as-is', 'catalog'))
  writeFileSync(join(tap, 'catalog/sushi/index.json'), JSON.stringify({ schema: 3, type: 'brew', whatever: true }))
  writeFileSync(join(tap, 'Formula/pulse.rb'), readFileSync(join(tap, 'Formula/pulse.rb'), 'utf8').replaceAll('0.2.1', '0.2.9'))
  const r = await describeOf(tap)
  assert.equal(r.code, 1, 'a package left untouched fails the command')
  assert.match(r.log, /^sushi: skipped \(contract 3 is newer than 1, which this action writes\)$/m)
  assert.match(r.log, /^pulse: untouched \(octomation\/pulse has no tag v0\.2\.9\)$/m)
  assert.deepEqual(json(join(tap, 'catalog/sushi/index.json')), { schema: 3, type: 'brew', whatever: true })
  assert.deepEqual(json(join(tap, 'catalog/pulse/index.json')), asThisVersion(json(join(STUBS, 'as-is/catalog/pulse/index.json'))), 'the last valid record stays')
})

test('publish of octomation/maintainer v0.6.2 gives the published example, with its files', async () => {
  const tap = tapOf()
  const env = {
    BREW_ACTION_TAP_DIR: tap, BREW_ACTION_OVERLAY: FIXTURES.overlay, BREW_ACTION_PUB_BREW: GATE,
    GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885', GITHUB_WORKSPACE: ROOT,
  }
  const inputs = { command: 'publish', formula: 'tests/fixtures/tap/maintainer.rb', tag: 'v0.6.2', 'service-open': 'maintainer service open', token: 'offline' }
  const r = await run(inputs, env)
  assert.equal(r.code, 0, r.log)
  assert.match(r.log, /decision: publish/)
  // the record, its pictures and the file of the version: the fixture
  // and the line of the name in ownership.yml, claimed by this first publication
  golden(tap, join(RECORDS, 'published'), { paths: ['catalog/maintainer', 'history/maintainer', 'ownership.yml'] })
  saveReplay(tap, 'published', ['catalog', 'history', 'hugs.json', 'ownership.yml'])
  assert.match(r.log, /^::notice::maintainer: claimed in ownership\.yml for octomation\/maintainer \(repository 325270885\)$/m)
  assert.equal(readFileSync(join(tap, 'Formula/maintainer.rb'), 'utf8'), readFileSync(here('fixtures/tap/maintainer.rb'), 'utf8'))
  const [commit] = journal(tap)
  assert.deepEqual(parseTrailers(commit.message), { repository: 'octomation/maintainer', sha: '8b73de35768ff20dada7cd4930983e92c0513ba4', publisher: `octomation/brew-action@v${VERSION}` })
  assert.deepEqual(json(join(tap, '.brew-action/tags.json')), { 'maintainer--v0.6.2': commit.oid })
  const history = json(join(tap, 'history/maintainer/v0.6.2.json'))
  assert.equal(history.tag, 'v0.6.2')
  assert.equal(history.sha, '8b73de35768ff20dada7cd4930983e92c0513ba4')
  assert.equal(history.profile, 'published')
  // a rerun writes nothing and keeps the tag
  const again = await run(inputs, env)
  assert.equal(again.code, 0, again.log)
  assert.match(again.log, /decision: unchanged/)
  assert.equal(journal(tap).length, 1)
  // what refuses a publication: the admission, the identity, the artifact, an inapplicable input
  const refused = async (more, envMore, message) => {
    const x = await run({ ...inputs, ...more }, { ...env, ...envMore })
    assert.equal(x.code, 1, x.log)
    assert.match(x.log, message)
  }
  await refused({}, { BREW_ACTION_PUB_BREW: JSON.stringify({ 1: 'octomation/maintainer' }) }, /does not admit octomation\/maintainer \(repository 325270885\)/)
  await refused({}, { BREW_ACTION_PUB_BREW: JSON.stringify({ maintainer: 325270885 }) }, /PUB_BREW: a key is not a repository id; the gate is \{"<repository id>": "owner\/repo"\}/)
  await refused({}, { GITHUB_REPOSITORY_ID: '1' }, /octomation\/maintainer has id 325270885, but the workflow runs in repository 1/)
  await refused({ tag: 'v0.6.1' }, {}, /no published release v0\.6\.1/)
  // the tap holds v0.6.2: another file of that version is refused first
  await refused({ formula: 'tests/fixtures/tap/sushi.rb', name: 'maintainer', 'service-open': '' }, {}, /holds Formula\/maintainer\.rb of v0\.6\.2 with other content: the artifact of a version never changes/)
  assert.equal(journal(tap).length, 1, 'nothing written')
  // on a tap without it, the package file itself
  const fresh = tapOf()
  rmSync(join(fresh, 'Formula/maintainer.rb'))
  for (const [more, message] of [
    [{ formula: 'tests/fixtures/tap/sushi.rb', name: 'maintainer', 'service-open': '' }, /it is a Cask, not a Formula/],
    [{ formula: 'tests/fixtures/homebrew-tap/Formula/harness.rb', name: 'maintainer' }, /service-open: the Formula has no service block; the input does not apply/],
    [{ formula: 'tests/fixtures/homebrew-tap/Formula/harness.rb', name: 'maintainer', 'service-open': '' }, /class Harness does not match the name maintainer/],
  ]) await refused(more, { BREW_ACTION_TAP_DIR: fresh }, message)
  assert.equal(journal(fresh).length, 0, 'nothing written')
})

test('publish next to derived cards: reminders and pulse published, harness left as the tap holds it', async () => {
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
  golden(tap, join(RECORDS, 'mixed'), { paths: ['catalog/pulse', 'catalog/reminders', 'history', 'ownership.yml'] })
  assert.equal(catalogCheck(tap).status, 0, catalogCheck(tap).stderr)
})

test('publish with the links of the other hubs: the record keeps them as neighbors, the file of the version their notes', async () => {
  const tap = tapOf()
  const links = readFileSync(join(RECORDS, 'neighbors.links.json'), 'utf8')
  const r = await run(
    { command: 'publish', formula: 'tests/fixtures/tap/maintainer.rb', tag: 'v0.6.2', 'service-open': 'maintainer service open', links, token: 'offline' },
    { BREW_ACTION_TAP_DIR: tap, BREW_ACTION_OVERLAY: FIXTURES.overlay, BREW_ACTION_PUB_BREW: GATE, GITHUB_REPOSITORY: 'octomation/maintainer', GITHUB_REPOSITORY_ID: '325270885', GITHUB_WORKSPACE: ROOT },
  )
  assert.equal(r.code, 0, r.log)
  golden(tap, join(RECORDS, 'neighbors'), { paths: ['catalog/maintainer', 'history/maintainer', 'ownership.yml'] })
  saveReplay(tap, 'neighbors', ['catalog', 'history', 'hugs.json', 'ownership.yml'])
})

test('describe writes the derived records and the files of the versions the tap held', async () => {
  const tap = tapOf()
  assert.equal((await describeOf(tap)).code, 0)
  const names = ['godownloader', 'indexit', 'service', 'sushi']
  golden(tap, join(RECORDS, 'derived'), { paths: [...names.flatMap((n) => [`catalog/${n}`, `history/${n}`]), 'ownership.yml'] })
})

test('check on the working copy of maintainer prints the preliminary view and the warnings', () => {
  const snap = join(FIXTURES.snapshots, 'octomation__maintainer')
  const cwd = scratch('maintainer-')
  mkdirSync(join(cwd, 'docs/public'), { recursive: true })
  cpSync(join(snap, 'README.md'), join(cwd, 'README.md'))
  cpSync(join(snap, 'icon.svg'), join(cwd, 'docs/public/icon.svg'))
  const env = { PATH: process.env.PATH, BREW_ACTION_SNAPSHOTS: FIXTURES.snapshots, BREW_ACTION_TAP_DIR: FIXTURES.tap }
  const bin = join(ROOT, 'bin/brew-action.mjs')
  let r = spawnSync(process.execPath, [bin, 'check', '--name', 'maintainer', '--repository', 'octomation/maintainer', '--dir', cwd, '--catalog', CATALOG], { env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const expected = json(join(snap, 'expected.json')).core
  const { tag, sha, published_at, slogan, links, ...view } = expected
  const facts = { platforms: ['darwin/amd64', 'darwin/arm64', 'linux/amd64', 'linux/arm64'], binaries: ['maintainer'], apps: [], version_command: 'maintainer version', macos: null }
  assert.deepEqual(JSON.parse(r.stdout), { ...view, project: { name: 'maintainer', ...view.project }, package: 'formula', service: { url: null, open: null }, ...facts })
  assert.equal(r.stderr, [
    'note: axes: kind -, theme -, family -, status active',
    // the tap's ownership.yml gives the name to octomation/maintainer
    'note: maintainer: yours',
    'warning: project.kind: warning, no kind--… topic: add one, e.g. kind--cli, kind--app, kind--service; the field is null',
    'warning: project.theme: warning, no theme--… topic: add one, e.g. theme--agents, theme--dev-workflow; the field is null',
    'warning: project.description: warning, README.md has no paragraph of prose after its heading; the field is null',
    'warning: thumb: warning, no docs/public/thumb.png; the field is null',
    'warning: the service has no address: neither the service-url input nor the caveats name http://<name>.localhost:<port>/',
    'passed: 0 refusal(s), 5 warning(s)',
    '',
  ].join('\n'))
  // the target: the axes declared, thumb.png there; kind--service matches the service block
  cpSync(join(FIXTURES.overlay, 'media/octomation__maintainer/thumb.png'), join(cwd, 'docs/public/thumb.png'))
  r = spawnSync(process.execPath, [bin, 'check', '--formula', here('fixtures/tap/maintainer.rb'), '--repository', 'octomation/maintainer', '--dir', cwd, '--service-open', 'maintainer service open'], { env: { ...env, BREW_ACTION_OVERLAY: FIXTURES.overlay }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const target = JSON.parse(r.stdout)
  const example = json(join(RECORDS, 'published/catalog/maintainer/index.json'))
  for (const k of ['repository_id', 'repository', 'project', 'thumb', 'icon', 'package', 'service', 'platforms', 'binaries', 'apps', 'version_command', 'macos']) assert.deepEqual(target[k], example[k], k)
  // a Cask with an app against kind--service: check refuses
  r = spawnSync(process.execPath, [bin, 'check', '--cask', here('fixtures/tap/sushi.rb'), '--name', 'maintainer', '--repository', 'octomation/maintainer', '--dir', cwd], { env: { ...env, BREW_ACTION_OVERLAY: FIXTURES.overlay }, encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /refused: the topics declare kind--service, but the Cask has no service block/)
})

test('the check of the tap passes on every state of the stubs and on the trial records', async () => {
  for (const state of ['as-is', 'target', 'mixed', 'describe-failed']) {
    const r = catalogCheck(join(STUBS, state))
    assert.equal(r.status, 0, `${state}: ${r.stderr}`)
    assert.equal(r.stdout, `OK ${state === 'describe-failed' ? 10 : 11} record(s)\n`, state)
  }
  for (const state of ['published', 'derived', 'mixed', 'neighbors']) assert.equal(catalogCheck(join(RECORDS, state)).status, 0, state)
  const out = scratch('dry-run-')
  const report = await dryRun(out)
  for (const state of ['as-is', 'target']) {
    assert.deepEqual(report[state].checked.problems, [], state)
    assert.equal(report[state].checked.count, 11)
    assert.deepEqual(report[state].differences, [], `${state} equals the stub by value`)
    const r = catalogCheck(join(out, state))
    assert.equal(r.status, 0, r.stderr)
    saveReplay(join(out, state), state, ['catalog', 'ownership.yml'])
  }
  assert.deepEqual(report.target.published, ['harness', 'indexit', 'maintainer', 'pulse', 'reminders', 'sushi'])
  const vet = (path) => main({ INPUT_COMMAND: 'vet', INPUT_PATH: path, GITHUB_WORKSPACE: out, CUE_BIN: process.env.CUE_BIN, PATH: process.env.PATH }, { log: () => {} })
  assert.equal(await vet('as-is'), 0)
  // and a broken one fails
  const bad = scratch('bad-')
  cpSync(join(out, 'as-is'), bad, { recursive: true })
  writeFileSync(join(bad, 'catalog/sushi/thumb.png'), 'x')
  const r = catalogCheck(bad)
  assert.equal(r.status, 1)
  assert.equal(await vet(bad), 1)
  assert.match(r.stderr, /thumb\.png is next to the record, which does not name it/)
})

test('the core of the 62 snapshots, offline through the replay, is the hub package’s byte for byte', async () => {
  const expected = here('fixtures/hub/core/as-is')
  const blocks = await coreOut(FIXTURES.snapshots)
  assert.equal(blocks.length, 62)
  assert.deepEqual(blocks.map((b) => `${b.block}.json`).sort(), readdirSync(expected).sort())
  for (const b of blocks) assert.equal(asciiJSON(b.core), readFileSync(join(expected, `${b.block}.json`), 'utf8'), b.block)
  // the script writes the same files
  const out = scratch('core-out-')
  execFileSync(process.execPath, [join(ROOT, 'scripts/dev/core-out.mjs'), out])
  for (const f of readdirSync(expected)) assert.equal(readFileSync(join(out, f), 'utf8'), readFileSync(join(expected, f), 'utf8'), f)
})

test('catalog-check refuses a root that is not there, and passes a root without catalog/ that holds ownership.yml', () => {
  const missing = catalogCheck(join(ROOT, 'no-such-tap'))
  assert.equal(missing.status, 1)
  assert.match(missing.stdout, /^FAIL 0 record\(s\), 1 problem\(s\)$/m)
  const empty = mkdtempSync(join(tmpdir(), 'brew-empty-tap-'))
  // no ownership.yml is an error even with no records; an empty file holds no names
  const none = catalogCheck(empty)
  assert.equal(none.status, 1)
  assert.match(none.stdout + none.stderr, /ownership\.yml is missing; every showcase holds its names in it/)
  writeFileSync(join(empty, 'ownership.yml'), '')
  const r = catalogCheck(empty)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^OK 0 record\(s\)$/m)
})

test('what publish, describe and link write passes the contract: cue vet with schema/hugs, file by file', () => {
  const files = (state, dir) => existsSync(join(RECORDS, state, dir)) ? tree(join(RECORDS, state, dir)).filter((p) => p.endsWith('.json')).map((p) => join(RECORDS, state, dir, p)) : []
  const cards = ['published', 'derived', 'mixed', 'neighbors'].flatMap((s) => files(s, 'catalog'))
  const versions = ['published', 'derived', 'mixed', 'neighbors'].flatMap((s) => files(s, 'history'))
  assert.deepEqual([cards.length, versions.length], [8, 4])
  assert.deepEqual(vetFiles(cue, cards, '#BrewRecord'), [])
  assert.deepEqual(vetFiles(cue, versions, '#BrewVersion'), [])
  for (const state of ['as-is', 'target', 'mixed', 'describe-failed']) assert.deepEqual(vetFiles(cue, files(`../homebrew-tap/stubs/${state}`, 'catalog'), '#BrewRecord'), [], state)
  // the links: what the links of the neighbours fixture are, and what link gives
  assert.deepEqual(vetFiles(cue, [join(RECORDS, 'neighbors.links.json')], '#Neighbors'), [])
})

test('the made-up taps of the contract pass the check of the tap: nothing of OctoLab taken for granted', () => {
  for (const tap of ['example', 'acme']) {
    const r = catalogCheck(here(`fixtures/hugs/${tap}/homebrew-tap`))
    assert.equal(r.status, 0, `${tap}: ${r.stdout}${r.stderr}`)
    assert.equal(r.stdout, 'OK 1 record(s)\n')
  }
  // a card that falls behind its Formula fails it
  const bad = scratch('made-up-')
  cpSync(here('fixtures/hugs/example/homebrew-tap'), bad, { recursive: true })
  const f = join(bad, 'Formula/rocket.rb')
  writeFileSync(f, readFileSync(f, 'utf8').replaceAll('1.2.0', '1.3.0'))
  const r = catalogCheck(bad)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /rocket/)
})
