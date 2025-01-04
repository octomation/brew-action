// What v0.2 added, in the form of contract 1: the link of the tap (#BrewRef),
// the history of a package in the tap (describe from git, the check of the
// tap), the layout of the workflows the skill connects (and the migration
// from the earlier skill), and the revocation the owner runs.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkCatalog } from '../scripts/catalog.mjs'
import { check } from '../scripts/check.mjs'
import { cli } from '../scripts/cli.mjs'
import { ensureCue } from '@octolab/hugs/cue'
import { describe, versionsHeld } from '../scripts/describe.mjs'
import { historyPath, versionOf } from '../scripts/history.mjs'
import { goreleaserEntries, goreleaserFacts, hubLinks, isRevoked, link } from '../scripts/link.mjs'
import { replayClient } from '../scripts/offline.mjs'
import { canonical } from '../scripts/record.mjs'
import { main as revokeMain, REVOKED, revokedText, withdrawal } from '../skills/brew-action/scripts/revoke.mjs'
import { addJob, areas, connect, EARLIER, fromAreas, jobsOf, main as workflows, MERGE, mergeStep, ownRepository, PIN, pinOf, place, resolveTag, TAG, renameNeeds, renameSourceTag, withoutJobs } from '../skills/brew-action/scripts/workflows.mjs'
import { ghCommand, HAS_JQ, scratch } from './fake.mjs'

// the skill resolves the tag of the action with git ls-remote: no network in
// the tests, a repository that does not exist stands for it being down
process.env.BREW_ACTION_REMOTE = join(scratch('no-remote-'), 'missing.git')

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const here = (p) => join(ROOT, 'tests', p)
const TAP = here('fixtures/homebrew-tap')
const SNAPSHOTS = here('fixtures/hub/snapshots')
// published records, as publish writes them (golden fixtures, e2e-hub.test.mjs)
const PUBLISHED = join(ROOT, 'tests/fixtures/records/published/catalog')
const RECORD_OF = (n) => (n === 'maintainer' ? join(PUBLISHED, n) : join(ROOT, 'tests/fixtures/records/mixed/catalog', n))
// the workflows of octomation/maintainer v0.6.2 as the earlier skill connected them (v0.1)
const PROTOTYPE = here('fixtures/legacy/workflows')
const cue = await ensureCue()
// the tap the tests name: the skill and the commands know none of their own
const CATALOG = 'octolab/homebrew-tap'
// the link of a changelog, as the changelog's link --hub gives it
const CHANGELOG = { type: 'changelog', showcase: 'octolab/changelog', name: 'maintainer', tag: 'v0.6.2', notes: 'https://maintainer.octolab.org/changelog/v0.6.2/', slogan: 'Room to breathe' }
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
// git for the temporary repositories of the tests only
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

// ------------------------------------------------------------------ link

test('.goreleaser.yml: the entry of the name, its service block and the address in its caveats', () => {
  const yml = [
    'version: 2',
    'project_name: hello # the name',
    'brews:',
    '  - name: "{{ .ProjectName }}"',
    '    service: |',
    '      run [opt_bin/"hello", "serve"]',
    '    caveats: >-',
    '      Open http://hello.localhost:17999/',
    '      in a browser.',
    '  - name: hello-cli',
    "    caveats: 'It''s a CLI.'",
    '  - name: "{{ .Env.NAME }}"',
    'homebrew_casks:',
    '  - name: hello-app',
    '    caveats: "Starts \\"Hello\\"."',
    '',
  ].join('\n')
  assert.equal(goreleaserEntries(yml, 'brews').project, 'hello')
  assert.equal(goreleaserEntries(yml, 'brews').entries.length, 3)
  assert.deepEqual(goreleaserFacts(yml, { kind: 'formula', name: 'hello', repository: 'o/x' }), { found: true, service: true, caveats: 'Open http://hello.localhost:17999/ in a browser.' })
  assert.deepEqual(goreleaserFacts(yml, { kind: 'formula', name: 'hello-cli', repository: 'o/x' }), { found: true, service: false, caveats: "It's a CLI." })
  assert.deepEqual(goreleaserFacts(yml, { kind: 'cask', name: 'hello-app', repository: 'o/x' }), { found: true, service: false, caveats: 'Starts "Hello".' })
  assert.deepEqual(goreleaserFacts(yml, { kind: 'formula', name: 'nope', repository: 'o/x' }), { found: false }, 'a template other than .ProjectName is never guessed')
  // without project_name and name: the name of the repository
  assert.deepEqual(goreleaserFacts('brews:\n  - service: |\n      run x\n', { kind: 'formula', name: 'x', repository: 'o/x' }), { found: true, service: true, caveats: null })
  assert.deepEqual(goreleaserFacts('brews: [{ name: x }]\n', { kind: 'formula', name: 'x', repository: 'o/x' }), { found: false }, 'a flow sequence reads as no entry')
})

test('link: the #BrewRef of the release; no link for a prerelease or a private source; usage errors', async () => {
  const repo = { id: 1, full_name: 'octomation/hello', private: false }
  const rest = (r) => ({ sourceClient: { rest: async () => r } })
  const cwd = scratch('link-')
  const opts = { catalog: 'example/homebrew-tap', repository: 'octomation/hello', name: 'hello', kind: 'formula', tag: 'v1.2.3', cwd }
  const ref = { type: 'brew', showcase: 'example/homebrew-tap', name: 'hello', tag: 'v1.2.3', package: 'formula', service: false }
  let a = await link(opts, rest(repo))
  assert.deepEqual(a.link, ref)
  assert.equal(a.note, 'no .goreleaser.yml at the tag: service is false')
  writeFileSync(join(cwd, '.goreleaser.yaml'), 'brews:\n  - name: other\n')
  a = await link(opts, rest(repo))
  assert.equal(a.note, '.goreleaser.yaml has no brews entry hello: service is false')
  writeFileSync(join(cwd, '.goreleaser.yaml'), 'brews:\n  - name: hello\n    service: |\n      run [opt_bin/"hello"]\n')
  assert.deepEqual((await link(opts, rest(repo))).link, { ...ref, service: true })
  assert.deepEqual((await link({ ...opts, kind: 'cask' }, rest(repo))).link, { ...ref, package: 'cask' }, 'a Cask runs no service')
  // any tap: the showcase is the one named
  assert.equal((await link({ ...opts, catalog: 'someone/tap' }, rest(repo))).link.showcase, 'someone/tap')
  assert.match((await link({ ...opts, tag: 'v1.2.3-rc.1' }, rest(repo))).reason, /prerelease/)
  assert.match((await link(opts, rest({ ...repo, private: true }))).reason, /is not public/)
  assert.match((await link(opts, rest({ ...repo, visibility: 'internal' }))).reason, /is not public/)
  assert.match((await link(opts, rest(null))).reason, /is not readable with the github-token/)
  // an empty tag is the latest stable release; a release marked a draft or a prerelease gives no link
  const releases = (list, mark = {}) => ({ sourceClient: { rest: async (_, path) => (path.includes('/releases/tags/') ? mark[path.split('/').pop()] ?? null : path.includes('/releases?') ? list : repo) } })
  assert.equal((await link({ ...opts, tag: '' }, releases([{ tag_name: 'v1.3.0', prerelease: true }, { tag_name: 'v1.2.9' }, { tag_name: 'v1.10.0', draft: true }]))).link.tag, 'v1.2.9')
  assert.match((await link({ ...opts, tag: '' }, releases([]))).reason, /octomation\/hello has no stable vX\.Y\.Z release/)
  assert.match((await link(opts, releases([], { 'v1.2.3': { tag_name: 'v1.2.3', prerelease: true } }))).reason, /the release v1\.2\.3 is marked a prerelease/)
  assert.match((await link(opts, releases([{ tag_name: 'v1.2.3', draft: true }]))).reason, /the release v1\.2\.3 is marked a draft/)
  for (const [o, message] of [
    [{ tag: 'main' }, /release tags look like vX\.Y\.Z/],
    [{ kind: 'bottle' }, /formula or cask/],
    [{ repository: 'nope' }, /is not owner\/name/],
    [{ catalog: '' }, /catalog-repository \(none\) is not owner\/name/],
    [{ catalog: 'nope' }, /catalog-repository nope is not owner\/name/],
  ]) await assert.rejects(link({ ...opts, ...o }, rest(repo)), message)
})

test('the revocation sign: disable! or deprecate! whose because: starts with revoked', () => {
  assert.ok(isRevoked('class A < Formula\n  disable! date: "2026-12-06", because: "revoked: the owner asked"\nend\n'))
  assert.ok(isRevoked("cask \"a\" do\n  deprecate! date: \"2026-12-06\", because: 'revoked'\nend\n"))
  assert.ok(!isRevoked('class A < Formula\n  disable! date: "2026-12-06", because: :unmaintained\nend\n'))
  assert.ok(!isRevoked('class A < Formula\n  # disable! date: "2026-12-06", because: "revoked"\nend\n'), 'a comment is no sign')
  assert.ok(!isRevoked('class A < Formula\n  desc "disable! because: \\"revoked\\""\nend\n'))
})

// tapWith makes a working copy of a tap: package files and records, and
// the ownership.yml of the fixture tap, which holds every name of it.
function tapWith({ formula = [], cask = [], records = [] } = {}) {
  const dir = scratch('tap7-')
  cpSync(join(TAP, 'ownership.yml'), join(dir, 'ownership.yml'))
  for (const n of formula) cpSync(join(TAP, 'Formula', `${n}.rb`), join(dir, 'Formula', `${n}.rb`))
  for (const n of cask) cpSync(join(TAP, 'Casks', `${n}.rb`), join(dir, 'Casks', `${n}.rb`))
  for (const n of records) cpSync(RECORD_OF(n), join(dir, 'catalog', n), { recursive: true })
  return dir
}

test('link --hub: the links of a working copy of the tap, keyed by repository_id', async () => {
  const dir = tapWith({ formula: ['maintainer', 'reminders', 'harness'], records: ['maintainer', 'reminders'] })
  // a card of the former contract and a revoked package are left out
  cpSync(join(TAP, 'catalog/harness'), join(dir, 'catalog/harness'), { recursive: true })
  let { links, notes } = hubLinks(dir, { catalog: CATALOG })
  assert.deepEqual(Object.keys(links), ['325270885', '1477481831'])
  assert.deepEqual(links['325270885'], { repository: 'octomation/maintainer', type: 'brew', showcase: CATALOG, name: 'maintainer', tag: 'v0.6.2', package: 'formula', service: true })
  assert.deepEqual(links['1477481831'], { repository: 'tact-app/reminders', type: 'brew', showcase: CATALOG, name: 'reminders', tag: 'v0.1.0', package: 'formula', service: true })
  assert.deepEqual(notes, ['harness: not a card of contract 1, left out'])
  assert.throws(() => hubLinks(dir), /--catalog \(none\): name the tap the working copy is of/)
  const f = join(dir, 'Formula/reminders.rb')
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^(class .*< Formula)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: test"'))
  ;({ links, notes } = hubLinks(dir, { catalog: CATALOG }))
  assert.deepEqual(Object.keys(links), ['325270885'])
  assert.ok(notes.includes('reminders: revoked, left out'))
  // two packages of one repository: the one named as the repository
  const other = json(join(dir, 'catalog/maintainer/index.json'))
  mkdirSync(join(dir, 'catalog/mt'))
  writeFileSync(join(dir, 'catalog/mt/index.json'), JSON.stringify({ ...other, project: { ...other.project, name: 'mt' }, thumb: null, icon: null }))
  writeFileSync(join(dir, 'Formula/mt.rb'), 'class Mt < Formula\nend\n')
  ;({ links, notes } = hubLinks(dir, { catalog: CATALOG }))
  assert.equal(links['325270885'].name, 'maintainer')
  assert.ok(notes.includes("octomation/maintainer: maintainer and mt share the repository; the link is maintainer's, mt left out"), notes.join('\n'))
  // none named as the repository: the newest tag, then the first by name
  const rec = json(join(dir, 'catalog/maintainer/index.json'))
  rmSync(join(dir, 'catalog/maintainer'), { recursive: true })
  rmSync(join(dir, 'Formula/maintainer.rb'))
  for (const [n, tag] of [['ma', 'v0.6.2'], ['mb', 'v0.10.0']]) {
    mkdirSync(join(dir, 'catalog', n))
    writeFileSync(join(dir, 'catalog', n, 'index.json'), JSON.stringify({ ...rec, tag, project: { ...rec.project, name: n }, thumb: null, icon: null }))
    writeFileSync(join(dir, 'Formula', `${n}.rb`), `class ${n[0].toUpperCase()}${n.slice(1)} < Formula\nend\n`)
  }
  ;({ links, notes } = hubLinks(dir, { catalog: CATALOG }))
  assert.equal(links['325270885'].name, 'mb', 'the newest tag')
  assert.ok(notes.includes("octomation/maintainer: mb and ma, mt share the repository; the link is mb's, ma, mt left out"), notes.join('\n'))
  writeFileSync(join(dir, 'catalog/mb/index.json'), JSON.stringify({ ...rec, tag: 'v0.6.2', project: { ...rec.project, name: 'mb' }, thumb: null, icon: null }))
  assert.equal(hubLinks(dir, { catalog: CATALOG }).links['325270885'].name, 'ma', 'a tie: the first by name')
  // the name of the repository wins over the newest tag, case aside
  writeFileSync(join(dir, 'catalog/mt/index.json'), JSON.stringify({ ...rec, repository: 'octomation/MT', tag: 'v0.1.0', project: { ...rec.project, name: 'mt' }, thumb: null, icon: null }))
  assert.equal(hubLinks(dir, { catalog: CATALOG }).links['325270885'].name, 'mt')
  // the command
  let out = ''
  let err = ''
  const io = { env: { PATH: process.env.PATH }, stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } }
  assert.equal(await cli(['link', '--hub', dir, '--catalog', CATALOG], io), 0)
  assert.deepEqual(Object.keys(JSON.parse(out)), ['325270885'])
  assert.match(err, /^1 link\(s\)$/m)
  assert.equal(await cli(['link', '--hub', dir, '--catalog', CATALOG, '--name', 'x'], io), 2)
  assert.equal(await cli(['link', '--hub', join(dir, 'nope'), '--catalog', CATALOG], io), 2)
  assert.equal(await cli(['link', '--hub', dir], io), 2, 'no tap named')
})

test('link: the command prints the link of a working copy from its .goreleaser.yml', async () => {
  const cwd = scratch('link-cli-')
  writeFileSync(join(cwd, '.goreleaser.yml'), 'project_name: maintainer\nbrews:\n  - name: maintainer\n    service: |\n      run [opt_bin/"maintainer", "service"]\n')
  let out = ''
  let err = ''
  const io = { env: { PATH: process.env.PATH, BREW_ACTION_SNAPSHOTS: SNAPSHOTS }, stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } }
  assert.equal(await cli(['link', '--catalog', 'acme/homebrew-tap', '--formula', 'dist/homebrew/Formula/maintainer.rb', '--repository', 'octomation/maintainer', '--tag', 'v0.6.2', '--dir', cwd], io), 0, err)
  const ref = JSON.parse(out)
  assert.deepEqual(ref, { type: 'brew', showcase: 'acme/homebrew-tap', name: 'maintainer', tag: 'v0.6.2', package: 'formula', service: true })
  assert.equal(await cli(['link', '--catalog', CATALOG, '--formula', 'x.rb', '--service-open', 'x'], io), 2)
  assert.equal(await cli(['link', '--catalog', CATALOG, '--formula', 'x.rb', '--service-url', 'http://x.localhost:1/'], io), 2, 'the address is no fact of the link')
  assert.equal(await cli(['link', '--formula', 'x.rb'], io), 2, 'no tap named')
  assert.equal(await cli(['check', '--formula', 'x.rb', '--links', 'x.json'], io), 2, '--links is describe’s')
})

// ------------------------------------------------------------------ history

// published is a tap with the published record of maintainer, its package
// file and the file of its version, as publish writes them.
function published() {
  const dir = tapWith({ formula: ['maintainer'], records: ['maintainer'] })
  const r = json(join(dir, 'catalog/maintainer/index.json'))
  const v = versionOf({ repositoryId: r.repository_id, tag: r.tag, sha: r.sha, publishedAt: r.published_at, slogan: r.slogan, release: r.links.release, listedAt: '2026-11-30T10:00:00Z', profile: r.profile, writtenBy: r.written_by, pkg: r.package })
  mkdirSync(join(dir, 'history/maintainer'), { recursive: true })
  writeFileSync(join(dir, historyPath('maintainer', r.tag)), canonical(v))
  return { dir, record: r, version: v }
}
const catalogCheck = (dir) => spawnSync(process.execPath, [join(ROOT, 'scripts/catalog-check.mjs'), dir], { encoding: 'utf8' })

test('the check of the tap: the history agrees with the record, the package files with the records', async () => {
  const { dir, record, version } = published()
  let r = catalogCheck(dir)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '')
  const file = join(dir, 'history/maintainer/v0.6.2.json')
  const findings = async () => (await checkCatalog(dir, { cue: () => cue })).problems
  // (a) another writer than the record's
  writeFileSync(file, canonical({ ...version, written_by: 'octomation/brew-action@v9.9.9' }))
  r = catalogCheck(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^history\/maintainer\/v0\.6\.2\.json: written_by "octomation\/brew-action@v9\.9\.9", the record's "octomation\/brew-action@v\d+\.\d+\.\d+"$/m)
  // (b) the record keeps a changelog neighbour, the file has no notes
  writeFileSync(file, canonical(version))
  const changelog = { type: 'changelog', showcase: 'octolab/changelog', name: 'maintainer', tag: 'v0.6.2', notes: 'https://maintainer.octolab.org/changelog/v0.6.2/', slogan: 'Keeps checkouts' }
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical({ ...record, neighbors: [changelog] }))
  r = catalogCheck(dir)
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /^history\/maintainer\/v0\.6\.2\.json: notes null, the record's changelog neighbour gives \{"url":"https:\/\/maintainer\.octolab\.org\/changelog\/v0\.6\.2\/","slogan":"Keeps checkouts"\}$/m)
  writeFileSync(file, canonical({ ...version, notes: { url: changelog.notes, slogan: changelog.slogan } }))
  assert.deepEqual(await findings(), [])
  // notes without a changelog neighbour are a finding too
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical(record))
  assert.ok((await findings()).some((p) => p.startsWith('history/maintainer/v0.6.2.json: notes {')))
  // a changelog neighbour without notes gives none
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical({ ...record, neighbors: [{ ...changelog, notes: null }] }))
  writeFileSync(file, canonical(version))
  assert.deepEqual(await findings(), [])
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical(record))
  // the tag against the file name, another repository, a file that is no version
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.0', repository_id: 1 }))
  writeFileSync(join(dir, 'history/maintainer/notes.txt'), 'x')
  let p = await findings()
  assert.ok(p.includes('history/maintainer/v0.6.1.json: its tag is "v0.6.0", the file name v0.6.1.json'), p.join('\n'))
  assert.ok(p.includes('history/maintainer/v0.6.1.json: repository 1 does not hold maintainer; ownership.yml gives it to octomation/maintainer (325270885)'), p.join('\n'))
  assert.ok(p.includes('history/maintainer/notes.txt: not a file of a version, <tag>.json'), p.join('\n'))
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  rmSync(join(dir, 'history/maintainer/notes.txt'))
  // a file that #BrewVersion refuses
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', listed_at: 'yesterday' }))
  assert.ok((await findings()).length, 'cue vet -d #BrewVersion')
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  // a history without its record
  mkdirSync(join(dir, 'history/gone'))
  writeFileSync(join(dir, 'history/gone/v1.0.0.json'), canonical({ ...version, tag: 'v1.0.0' }))
  assert.ok((await findings()).includes('history/gone/: no card catalog/gone/index.json of contract 1; a revocation removes both'))
  rmSync(join(dir, 'history/gone'), { recursive: true })
  // a file of a version of the former contract: its install, its publisher
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ schema: 1, repository_id: version.repository_id, tag: 'v0.6.1', profile: 'derived', publisher: version.written_by, package: 'formula', install: null }))
  p = await findings()
  assert.ok(p.includes('history/maintainer/v0.6.1.json: a file of the contract before number 1 (it names its writer in publisher): publish maintainer again with brew-action v0.2.4 or later, or describe writes the history anew'), p.join('\n'))
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  // a card without its package file, in a tap
  const formulaText = readFileSync(join(dir, 'Formula/maintainer.rb'))
  rmSync(join(dir, 'Formula/maintainer.rb'))
  p = await findings()
  assert.ok(p.includes('catalog/maintainer/index.json: no Formula/maintainer.rb or Casks/maintainer.rb; a card goes with its package file, and a revocation keeps the file with the sign'), p.join('\n'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formulaText)
  // a package file whose platforms cannot be read
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formulaText.toString('utf8').replace(/^\s*url\s.*$/gm, ''))
  p = await findings()
  assert.ok(p.some((x) => x.startsWith('Formula/maintainer.rb: its platforms are not said clearly')), p.join('\n'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formulaText)
  // what is not a directory in catalog/ or history/, a symbolic link included
  symlinkSync(join(dir, 'catalog/maintainer'), join(dir, 'catalog/alias'))
  writeFileSync(join(dir, 'history/stray.json'), '{}')
  p = await findings()
  assert.ok(p.includes('catalog/alias: not a directory; a card and its history are directories of the tap'), p.join('\n'))
  assert.ok(p.includes('history/stray.json: not a directory; a card and its history are directories of the tap'), p.join('\n'))
  rmSync(join(dir, 'catalog/alias'))
  rmSync(join(dir, 'history/stray.json'))
  // a name with a leading dot is no entry of the tap
  writeFileSync(join(dir, 'catalog/.DS_Store'), 'x')
  writeFileSync(join(dir, 'history/.DS_Store'), 'x')
  assert.deepEqual(await findings(), [])
  rmSync(join(dir, 'catalog/.DS_Store'))
  rmSync(join(dir, 'history/.DS_Store'))
  // a name too long for a package is named, not a stack trace
  const long = 'a'.repeat(101)
  mkdirSync(join(dir, 'catalog', long))
  writeFileSync(join(dir, 'catalog', long, 'index.json'), canonical({ ...record, project: { ...record.project, name: long } }))
  p = await findings()
  assert.ok(p.includes(`catalog/${long}/index.json: the directory "${long}" is not a package name, kebab-case of at most 100 characters`), p.join('\n'))
  rmSync(join(dir, 'catalog', long), { recursive: true })
  // the facts: those of the package file
  const card = join(dir, 'catalog/maintainer/index.json')
  writeFileSync(card, canonical({ ...record, platforms: ['darwin/arm64'], version_command: null }))
  p = await findings()
  assert.ok(p.includes('catalog/maintainer/index.json: platforms ["darwin/arm64"], Formula/maintainer.rb says ["darwin/amd64","darwin/arm64","linux/amd64","linux/arm64"]'), p.join('\n'))
  assert.ok(p.includes('catalog/maintainer/index.json: version_command null, Formula/maintainer.rb says "maintainer version"'), p.join('\n'))
  writeFileSync(card, canonical(record))
  // the cards of the former contract: v0.2.3 (publisher and link), v0.2.0 to v0.2.2 (schema 2), v0.1.0; refused with the fix, their history left to it
  const { type: _t, written_by: writtenBy, neighbors: _n, ...former } = record
  for (const [old, sign] of [
    [{ ...former, publisher: writtenBy, link: { url: 'https://brew.example.org/maintainer/' } }, 'it names its writer in publisher'],
    [{ ...former, schema: 2, publisher: 'octomation/brew-action@v0.2.2' }, 'it names its writer in publisher'],
    [{ ...record, link: { url: 'https://brew.example.org/maintainer/' } }, 'it carries a link'],
    [{ schema: 1, name: 'maintainer', repository: 'octomation/maintainer' }, 'it has no type'],
  ]) {
    writeFileSync(card, canonical(old))
    p = await findings()
    assert.deepEqual(p.filter((x) => !x.startsWith('history/')), [`catalog/maintainer/index.json: a record of the contract before number 1 (${sign}): publish maintainer again with brew-action v0.2.4 or later, or describe writes a derived card in its place`], sign)
  }
  writeFileSync(card, canonical(record))
  // refusals: a package without a card, a card behind its package; a warning: a published card without its file
  rmSync(file)
  cpSync(join(TAP, 'Casks/sushi.rb'), join(dir, 'Casks/sushi.rb'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), readFileSync(join(dir, 'Formula/maintainer.rb'), 'utf8').replaceAll('0.6.2', '0.6.3'))
  r = catalogCheck(dir)
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /^warning: catalog\/maintainer\/index\.json: version v0\.6\.2 has no file history\/maintainer\/v0\.6\.2\.json; the next publication writes it$/m)
  assert.match(r.stderr, /^Casks\/sushi\.rb: no card catalog\/sushi\/index\.json; the project publishes it with brew-action, or describe writes a derived one$/m)
  assert.match(r.stderr, /^catalog\/maintainer\/index\.json: the card is of v0\.6\.2, Formula\/maintainer\.rb is at 0\.6\.3; publish maintainer v0\.6\.3 again \(its Hubs workflow by hand\), or describe writes a derived card of it$/m)
  assert.match(r.stdout, /^FAIL 1 record\(s\), 2 problem\(s\)$/m)
  // a package file of another kind than its record; a revoked one that keeps its record
  cpSync(join(dir, 'Formula/maintainer.rb'), join(dir, 'Casks/maintainer.rb'))
  rmSync(join(dir, 'Formula/maintainer.rb'))
  assert.ok((await findings()).includes('catalog/maintainer/index.json: package formula, the file is Casks/maintainer.rb'))
  writeFileSync(join(dir, 'Casks/sushi.rb'), readFileSync(join(dir, 'Casks/sushi.rb'), 'utf8').replace(/^(cask .* do)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: x"'))
  mkdirSync(join(dir, 'history/sushi'))
  assert.ok((await findings()).includes('Casks/sushi.rb: revoked, but catalog/sushi/ or history/sushi/ is still there'))
})

test('the check of the tap keeps a name to one repository: the card and its history, one namespace for Formulae and Casks; no gate read', async () => {
  const { dir, version } = published()
  const findings = async () => (await checkCatalog(dir, { cue: () => cue })).problems
  assert.deepEqual(await findings(), [])
  // a file of the history of another repository than the line's
  const foreign = 'history/maintainer/v0.6.1.json: repository 7 does not hold maintainer; ownership.yml gives it to octomation/maintainer (325270885)'
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', repository_id: 7 }))
  assert.deepEqual(await findings(), [foreign])
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  // a file of the former contract of another repository: the owner is named too
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', repository_id: 7, publisher: 'octomation/brew-action@v0.2.3' }))
  let p = await findings()
  assert.ok(p.includes(foreign), p.join('\n'))
  assert.ok(p.some((x) => x.startsWith('history/maintainer/v0.6.1.json: a file of the contract before number 1')), p.join('\n'))
  // of the card's repository, it is only out of step
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', publisher: 'octomation/brew-action@v0.2.3' }))
  p = await findings()
  assert.ok(!p.some((x) => x.includes('does not hold')), p.join('\n'))
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  // the card of another repository than the line's
  const card = join(dir, 'catalog/maintainer/index.json')
  const cardText = readFileSync(card, 'utf8')
  writeFileSync(card, cardText.replace('"repository_id": 325270885', '"repository_id": 7'))
  p = await findings()
  assert.ok(p.includes('catalog/maintainer/index.json: repository 7 does not hold maintainer; ownership.yml gives it to octomation/maintainer (325270885)'), p.join('\n'))
  writeFileSync(card, cardText)
  // ownership.yml decides: a name with records and no line is an error at
  // once, a line without records is a reservation, a missing or broken
  // file fails the check
  const lines = readFileSync(join(dir, 'ownership.yml'), 'utf8')
  writeFileSync(join(dir, 'ownership.yml'), lines.split('\n').filter((l) => !l.startsWith('maintainer:')).join('\n'))
  assert.deepEqual(await findings(), ['maintainer has records but no line in ownership.yml'])
  writeFileSync(join(dir, 'ownership.yml'), `${lines}zzz-reserved: {"7": "someone/reserved"}\n`)
  assert.deepEqual(await findings(), [], 'a reservation')
  writeFileSync(join(dir, 'ownership.yml'), lines.replace('"325270885": "octomation/maintainer"', '"7": "someone/maintainer"'))
  p = await findings()
  assert.ok(p.includes('catalog/maintainer/index.json: repository 325270885 does not hold maintainer; ownership.yml gives it to someone/maintainer (7)'), p.join('\n'))
  assert.ok(p.includes('history/maintainer/v0.6.2.json: repository 325270885 does not hold maintainer; ownership.yml gives it to someone/maintainer (7)'), p.join('\n'))
  writeFileSync(join(dir, 'ownership.yml'), `# names\n${lines}`)
  assert.deepEqual(await findings(), ['ownership.yml:1: expected <name>: {"<repository id>": "owner/repo"}'])
  rmSync(join(dir, 'ownership.yml'))
  assert.deepEqual(await findings(), ['ownership.yml is missing; every showcase holds its names in it'])
  writeFileSync(join(dir, 'ownership.yml'), lines)
  // a revoked package keeps its line: revocation does not free the name
  const formula = readFileSync(join(dir, 'Formula/maintainer.rb'), 'utf8')
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formula.replace(/^(class .*< Formula)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: x"'))
  rmSync(join(dir, 'catalog/maintainer'), { recursive: true })
  rmSync(join(dir, 'history/maintainer'), { recursive: true })
  assert.deepEqual(await findings(), [])
  writeFileSync(join(dir, 'ownership.yml'), lines.split('\n').filter((l) => !l.startsWith('maintainer:')).join('\n'))
  assert.deepEqual(await findings(), ['maintainer has records but no line in ownership.yml'], 'the package file is a record of the name')
  writeFileSync(join(dir, 'ownership.yml'), lines)
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formula)
  cpSync(RECORD_OF('maintainer'), join(dir, 'catalog/maintainer'), { recursive: true })
  // a Cask of the name of a Formula
  mkdirSync(join(dir, 'Casks'), { recursive: true })
  writeFileSync(join(dir, 'Casks/maintainer.rb'), 'cask "maintainer" do\nend\n')
  assert.ok((await findings()).includes('Casks/maintainer.rb: Formula/maintainer.rb holds the name too; a name is either a Formula or a Cask'))
  // the check of the showcase reads no organization variable
  for (const f of ['scripts/catalog.mjs', 'scripts/catalog-check.mjs']) assert.doesNotMatch(readFileSync(join(ROOT, f), 'utf8'), /gate\.mjs|process\.env/, f)
})

// a field absent on both sides
// agrees; on one side only, or with other values, it differs, derived too
test('the file of a derived record\'s tag agrees with it field by field; an older derived file has nulls for what is not known', async () => {
  const { dir, record } = published()
  const derived = { ...record, profile: 'derived' }
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical(derived))
  writeFileSync(join(dir, 'history/maintainer/v0.6.2.json'), canonical(versionOf({ repositoryId: record.repository_id, tag: 'v0.6.2', sha: record.sha, publishedAt: record.published_at, slogan: record.slogan, release: record.links.release, profile: 'derived', writtenBy: record.written_by, pkg: 'formula' })))
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical(versionOf({ repositoryId: record.repository_id, tag: 'v0.6.1', profile: 'derived', writtenBy: record.written_by, pkg: 'formula' })))
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
  writeFileSync(join(dir, 'history/maintainer/v0.6.2.json'), canonical(versionOf({ repositoryId: record.repository_id, tag: 'v0.6.2', profile: 'derived', writtenBy: record.written_by, pkg: 'formula' })))
  const problems = (await checkCatalog(dir, { cue: () => cue })).problems
  assert.ok(problems.some((p) => p.startsWith('history/maintainer/v0.6.2.json: sha ')), problems.join('\n'))
})

test('check refuses a package file whose platforms are not said', () => {
  const cwd = scratch('working-copy-')
  const formula = readFileSync(join(TAP, 'Formula/maintainer.rb'), 'utf8')
  const repo = json(join(SNAPSHOTS, 'octomation__maintainer/repo.json'))
  writeFileSync(join(cwd, 'maintainer.rb'), formula)
  const run = () => check({ cwd, repo, name: 'maintainer', formula: 'maintainer.rb' })
  let out = run()
  assert.ok(!out.refusals.some((r) => /platforms/.test(r)), out.refusals.join('\n'))
  assert.ok(!('link' in out.preview), 'no address, no command: Hugs makes them')
  assert.equal(out.packageChecked, true)
  writeFileSync(join(cwd, 'maintainer.rb'), formula.replace(/^\s*url\s.*$/gm, ''))
  out = run()
  assert.ok(out.refusals.some((r) => r.startsWith('the formula of maintainer: its platforms are not said clearly')), out.refusals.join('\n'))
})

test('describe needs the tap named, and writes nothing without it', async () => {
  const dir = scratch('tap-noname-')
  await assert.rejects(
    describe({ dir, publisher: 'octomation/brew-action@v0.2.0' }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} }),
    /catalog/,
  )
  assert.deepEqual(readdirSync(dir), [])
})

test('describe writes the derived history of the versions the tap held: its git log and its tags', async () => {
  const dir = scratch('tap-git-')
  git(dir, 'init', '-q')
  const formula = readFileSync(join(TAP, 'Formula/maintainer.rb'), 'utf8')
  mkdirSync(join(dir, 'Formula'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formula.replaceAll('0.6.2', '0.6.1'))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'maintainer 0.6.1')
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formula)
  git(dir, 'commit', '-q', '-am', 'maintainer 0.6.2')
  execFileSync('git', ['-C', dir, '-c', 'tag.gpgsign=false', 'tag', 'maintainer--v0.6.2'], { env: { ...process.env, GIT_COMMITTER_DATE: '2026-03-04T05:06:07Z' } })
  // a tag of a version no package file held, and one of another name
  git(dir, 'tag', 'maintainer--v0.5.0', 'HEAD~1')
  git(dir, 'tag', 'pulse--v1.0.0')
  const held = versionsHeld(dir, 'maintainer', 'formula')
  assert.deepEqual([...held.keys()].sort(), ['v0.5.0', 'v0.6.1', 'v0.6.2'])
  assert.equal(held.get('v0.6.1'), null, 'no tag, no date')
  const logs = []
  const out = await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0' }, { sourceClient: replayClient(SNAPSHOTS), cue, log: (m) => logs.push(m), warning: () => {} })
  assert.ok(out.written.includes('history/maintainer/v0.6.2.json'), logs.join('\n'))
  const v062 = json(join(dir, 'history/maintainer/v0.6.2.json'))
  assert.equal(v062.profile, 'derived')
  assert.equal(v062.repository_id, 325270885)
  assert.equal(v062.sha, '8b73de35768ff20dada7cd4930983e92c0513ba4')
  const tagDate = git(dir, 'for-each-ref', '--format=%(creatordate:iso-strict)', 'refs/tags/maintainer--v0.6.2').trim()
  assert.equal(v062.listed_at, new Date(tagDate).toISOString().replace(/\.\d{3}Z$/, 'Z'))
  const v061 = json(join(dir, 'history/maintainer/v0.6.1.json'))
  assert.deepEqual([v061.sha, v061.listed_at], [null, null], 'what is not known is null')
  assert.ok(existsSync(join(dir, 'history/maintainer/v0.5.0.json')))
  assert.ok(!existsSync(join(dir, 'history/pulse')))
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
  // a file already there stays; a second run writes nothing
  writeFileSync(join(dir, 'history/maintainer/v0.5.0.json'), readFileSync(join(dir, 'history/maintainer/v0.5.0.json'), 'utf8'))
  const again = await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0' }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} })
  assert.deepEqual(again.written, [])
  assert.equal(git(dir, 'status', '--porcelain').split('\n').filter((l) => l && !l.includes('catalog/') && !l.includes('history/') && !l.includes('ownership.yml')).length, 0, 'describe writes the working copy, never commits')
  // the name of what it described is claimed, the file made for it
  assert.equal(readFileSync(join(dir, 'ownership.yml'), 'utf8'), 'maintainer: {"325270885": "octomation/maintainer"}\n')
})

// ------------------------------------------------------------------ workflows

const project = (files) => {
  const dir = scratch('wf-')
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(join(dir, p, '..'), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
  return dir
}
const write = (dir, files) => {
  for (const [p, t] of files) {
    if (t === null) rmSync(join(dir, p))
    else {
      mkdirSync(join(dir, p, '..'), { recursive: true })
      writeFileSync(join(dir, p), t)
    }
  }
}
const quiet = { log: () => {}, error: () => {} }

test('addJob: at the end of jobs:, one blank line before it, one line break at the end of the file', () => {
  const job = ['  hub:', '    uses: ./.github/workflows/cd.hub.yml', '']
  for (const text of ['on: push\njobs:\n  a:\n    runs-on: x\n', 'on: push\njobs:\n  a:\n    runs-on: x', 'on: push\njobs:\n  a:\n    runs-on: x\n\n\n\n']) {
    assert.equal(addJob(text, job), 'on: push\njobs:\n  a:\n    runs-on: x\n\n  hub:\n    uses: ./.github/workflows/cd.hub.yml\n', JSON.stringify(text))
  }
  // a key after jobs: stays after the job, one blank line between
  assert.equal(addJob('jobs:\n  a:\n    runs-on: x\n\n\nenv:\n  A: 1\n', job), 'jobs:\n  a:\n    runs-on: x\n\n  hub:\n    uses: ./.github/workflows/cd.hub.yml\n\nenv:\n  A: 1\n')
  assert.throws(() => addJob('on: push\n', job), /has no jobs:/)
})

test('place: an area between its markers, by channel; replaced when changed, kept when newer', () => {
  const p = { catalog: CATALOG, name: 'hello', kind: 'formula', package: 'dist/homebrew/Formula/hello.rb' }
  const { link: area } = areas(p)
  const skeleton = 'steps:\n      # hub:links begin\n      # hub:link:skills v1\n      - name: Link skills\n      # /hub:link:skills\n      # hub:links end\n'
  const once = place(skeleton, 'links', 'link', area)
  assert.equal(once.note, 'hub:link:brew added')
  assert.ok(once.text.indexOf('# hub:link:brew v1') < once.text.indexOf('# hub:link:skills v1'), 'brew before skills')
  assert.deepEqual(place(once.text, 'links', 'link', area), { text: once.text, note: null })
  const edited = once.text.replace('name: hello', 'name: hallo')
  const back = place(edited, 'links', 'link', area)
  assert.equal(back.text, once.text)
  assert.match(back.note, /^hub:link:brew replaced:\n- .*name: hallo\n\+ .*name: hello$/)
  const newer = once.text.replace('# hub:link:brew v1', '# hub:link:brew v9')
  assert.match(place(newer, 'links', 'link', area).note, /v9 is newer than this skill's v1: left as it is/)
  assert.throws(() => place('# hub:links begin\n', 'links', 'link', area), /are not one pair/)
  assert.throws(() => place(`# hub:links begin\n${area.join('\n')}\n${area.join('\n')}\n# hub:links end\n`, 'links', 'link', area), /there twice/)
  assert.throws(() => place('# hub:links begin\n      # hub:link:brew v1\n# hub:links end\n', 'links', 'link', area), /does not close/)
  assert.deepEqual(fromAreas(place(readFileSync(join(ROOT, 'skills/brew-action/templates/cd.hub.yml'), 'utf8'), 'publish', 'publish', areas({ ...p, serviceOpen: 'hello open' }).publish).text), { catalog: CATALOG, name: 'hello', kind: 'formula', package: 'dist/homebrew/Formula/hello.rb', serviceUrl: undefined, serviceOpen: 'hello open' })
})

test('the areas name the tap given in link and publish, check uses event-file with no catalog; link takes no address; the job links merges a list', () => {
  const a = areas({ catalog: 'acme/homebrew-tap', name: 'hello', kind: 'formula', package: 'dist/homebrew/Formula/hello.rb', serviceUrl: 'http://hello.localhost:17999/' })
  const all = [...a.link, ...a.publish, ...a.check].join('\n')
  assert.equal((all.match(/catalog-repository: acme\/homebrew-tap$/gm) ?? []).length, 2)
  assert.match(a.check.join('\n'), /event-file: \$\{\{ github\.event_path \}\}/)
  assert.doesNotMatch(a.check.join('\n'), /catalog-repository/)
  assert.match(a.publish.join('\n'), /owner: acme\n {10}repositories: homebrew-tap/)
  assert.doesNotMatch(all, /octolab/)
  assert.doesNotMatch(a.link.join('\n'), /service-url/, 'link gives facts, not the address')
  assert.match(a.publish.join('\n'), /service-url: http:\/\/hello\.localhost:17999\//)
  const skeleton = readFileSync(join(ROOT, 'skills/brew-action/templates/cd.hub.yml'), 'utf8')
  const step = (run, head = '      - name: Merge the links\n        id: merge') => `${head}\n        run: |\n${run.map((l) => `          ${l}\n`).join('')}`
  assert.ok(skeleton.includes(step(MERGE)))
  assert.ok(skeleton.startsWith('# hub:cd.hub v1 '))
  assert.equal(mergeStep(skeleton).changed, false)
  // a cd.hub.yml of the earlier skeleton: its merge into an object becomes the list
  const earlier = skeleton.replace(step(MERGE), step(EARLIER[0], '      - id: merge\n        name: Merge the links'))
  assert.notEqual(earlier, skeleton)
  const dir = project({ '.github/workflows/cd.hub.yml': earlier })
  const r = connect(dir, { catalog: CATALOG, name: 'hello' })
  assert.ok(r.files.get('.github/workflows/cd.hub.yml').includes(step(MERGE)))
  assert.ok(!r.files.get('.github/workflows/cd.hub.yml').includes('reduce inputs'))
  assert.ok(r.notes.some((n) => n.includes('merges the link files into a list')), r.notes.join('\n'))
  // the list that hid a broken file is moved too; a merge it does not know is refused with its line
  assert.equal(mergeStep(skeleton.replace(step(MERGE), step(EARLIER[1]))).text, skeleton)
  const unknown = skeleton.replace(step(MERGE), step(['links=$(cat .hub-links/*.json)', 'echo "links=$links" >> "$GITHUB_OUTPUT"']))
  assert.throws(() => mergeStep(unknown), /the step merge at line \d+ merges the link files in a way this skill does not know \(line \d+: links=\$\(cat/)
  assert.throws(() => connect(project({ '.github/workflows/cd.hub.yml': unknown }), { catalog: CATALOG, name: 'hello' }), /does not know/)
  assert.throws(() => mergeStep(skeleton.replace(/id: merge/, 'id: gather')), /no step with id: merge/)
  // the run of the skeleton under another header is written as the skeleton's step
  assert.equal(mergeStep(skeleton.replace(step(MERGE), step(MERGE, '      - id: merge\n        name: Merge the links'))).text, skeleton)
  assert.equal(mergeStep(skeleton.replace(step(MERGE), step(MERGE, '      - name: Merge the links\n        id: merge\n        shell: bash'))).text, skeleton)
  write(dir, r.files)
  assert.equal(connect(dir, {}).files.size, 0, 'the tap and the name come back from the areas')
})

test('the migration helpers: jobs removed with their comment, needs renamed, source-tag rewritten', () => {
  const text = 'jobs:\n  release:\n    runs-on: x\n\n  # publishes to the tap\n  brew:\n    needs: [ release ]\n    uses: ./.github/workflows/brew.yml\n\n  # notifies\n  notify:\n    needs: [ release, brew ]\n'
  assert.equal(withoutJobs(text, ['brew']), 'jobs:\n  release:\n    runs-on: x\n\n  # notifies\n  notify:\n    needs: [ release, brew ]\n')
  assert.equal(renameNeeds('    needs: [ release, brew, hub ]\n', ['brew'], 'hub'), '    needs: [ release, hub ]\n')
  assert.equal(renameNeeds('    needs: [ brew ]\n', ['brew'], null), '    needs: [  ]\n')
  assert.equal(renameNeeds('    needs: brew\n', ['brew'], 'hub'), '    needs: hub\n')
  assert.equal(renameNeeds('    needs: [ a ]\n', ['brew'], 'hub'), '    needs: [ a ]\n')
  const steps = '      - uses: octomation/brew-action@v0.2.0\n        with:\n          source-tag: v1\n      - uses: other/action@v1\n        with:\n          source-tag: v1\n'
  assert.equal(renameSourceTag(steps), `      - uses: octomation/brew-action@${TAG} # pin: sha after release\n        with:\n          tag: v1\n      - uses: other/action@v1\n        with:\n          source-tag: v1\n`)
})

test('connect over the workflows of a project the earlier skill set up: brew.yml goes, the job hub comes, a second run changes nothing', { skip: !existsSync(PROTOTYPE) && 'the prototype of maintainer is not here' }, () => {
  const dir = scratch('wf-proto-')
  cpSync(PROTOTYPE, join(dir, '.github/workflows'), { recursive: true })
  // a step of brew-action with the input of v0.1
  const ci = join(dir, '.github/workflows/ci.yml')
  const before = readdirSync(join(dir, '.github/workflows')).sort()
  assert.ok(before.includes('brew.yml'))
  const { files, notes } = connect(dir, { catalog: CATALOG, name: 'maintainer', serviceOpen: 'maintainer service open' })
  assert.deepEqual([...files.keys()].sort(), ['.github/workflows/brew.yml', '.github/workflows/cd.hub.yml', '.github/workflows/cd.yml', '.github/workflows/ci.yml'])
  assert.equal(files.get('.github/workflows/brew.yml'), null, 'the workflow of the earlier skill is removed')
  assert.ok(notes.includes('.github/workflows/cd.yml: the job brew that called brew.yml removed; needs: names hub instead'), notes.join('\n'))
  write(dir, files)
  const cd = readFileSync(join(dir, '.github/workflows/cd.yml'), 'utf8')
  const jobs = jobsOf(cd).list.map((j) => j.id)
  assert.ok(!jobs.includes('brew') && jobs.at(-1) === 'hub', jobs.join(', '))
  assert.doesNotMatch(cd, /brew\.yml/)
  assert.match(cd, /^ {4}needs: \[ release, hub, skill, vanity, install \]$/m)
  assert.match(cd, /\n\n {2}hub:\n {4}needs: \[ release \]\n {4}if: \$\{\{ !cancelled\(\) && needs\.release\.result == 'success' && startsWith\(github\.ref, 'refs\/tags\/'\) \}\}\n/)
  assert.ok(cd.endsWith('secrets: inherit\n') && !cd.endsWith('\n\n'), 'one line break at the end')
  assert.equal((cd.match(/\n\n {2}hub:/g) ?? []).length, 1, 'one blank line before the job')
  assert.doesNotMatch(cd, /\n\n\n/)
  const hub = readFileSync(join(dir, '.github/workflows/cd.hub.yml'), 'utf8')
  assert.match(hub, /# hub:link:brew v1\n/)
  assert.match(hub, /# hub:publish:brew v1\n/)
  assert.match(hub, /service-open: maintainer service open\n/)
  assert.match(readFileSync(ci, 'utf8'), /# hub:check:brew v1\n/)
  // a second run changes nothing, and --check says so; the values come from the areas
  assert.equal(connect(dir, {}).files.size, 0)
  const lines = []
  assert.equal(workflows(['--dir', dir, '--check'], { log: (m) => lines.push(m), error: (m) => lines.push(m) }), 0)
  assert.equal(lines.at(-1), 'up to date')
  assert.ok(lines.slice(0, -1).every((l) => l.includes('the commit of the tag is not known')), lines.join('\n'))
})

test('connect: a project without workflows gets cd.hub.yml, cd.yml and ci.hub.yml; source-tag of brew-action is rewritten', () => {
  const dir = project({ 'README.md': '# x\n' })
  assert.equal(workflows(['--dir', dir, '--name', 'hello'], quiet), 2, 'no tap named')
  assert.equal(workflows(['--dir', dir, '--catalog', 'nope', '--name', 'hello'], quiet), 2)
  assert.equal(workflows(['--dir', dir, '--catalog', CATALOG, '--name', 'hello', '--check'], quiet), 1)
  assert.equal(workflows(['--dir', dir, '--catalog', CATALOG, '--name', 'hello'], quiet), 0)
  assert.deepEqual(readdirSync(join(dir, '.github/workflows')).sort(), ['cd.hub.yml', 'cd.yml', 'ci.hub.yml'])
  assert.equal(workflows(['--dir', dir, '--check'], quiet), 0)
  // a release workflow of its own, a step of brew-action with source-tag
  const other = project({
    '.github/workflows/release.yml': 'on:\n  push:\n    tags: [ "v*" ]\njobs:\n  release:\n    runs-on: x\n    steps:\n      - uses: goreleaser/goreleaser-action@v7\n  check:\n    runs-on: x\n    steps:\n      - uses: octomation/brew-action@v0.1.0\n        with:\n          source-tag: v1\n',
  })
  const r = connect(other, { catalog: CATALOG, name: 'hello' })
  const text = r.files.get('.github/workflows/release.yml')
  assert.match(text, /^ {10}tag: v1$/m)
  assert.match(text, /\n\n {2}hub:\n {4}needs: \[ release \]\n/)
  assert.ok(r.notes.some((n) => n.includes('the input source-tag of brew-action is tag since v0.2.0: rewritten')))
  assert.ok(r.notes.some((n) => n.includes('keeps no artifact homebrew')), 'the upload step is proposed')
  write(other, r.files)
  assert.equal(connect(other, {}).files.size, 0)
  // two jobs that release: nothing changed, the edit printed
  const two = project({ '.github/workflows/release.yml': 'on:\n  push:\n    tags: [ "v*" ]\njobs:\n  a:\n    steps:\n      - run: goreleaser release\n  b:\n    steps:\n      - run: gh release create x\n' })
  const t = connect(two, { catalog: CATALOG, name: 'hello' })
  assert.ok(!t.files.has('.github/workflows/release.yml'))
  assert.ok(t.notes.some((n) => n.startsWith('the job that releases is not found for sure')))
  // a broken pair of markers changes nothing and exits 2
  const broken = project({ '.github/workflows/cd.hub.yml': '# hub:cd.hub v1 x\njobs:\n  # hub:links begin\n' })
  assert.equal(workflows(['--dir', broken, '--catalog', CATALOG, '--name', 'hello'], quiet), 2)
  assert.throws(() => connect(project({}), {}), /--catalog/)
  assert.throws(() => connect(project({}), { catalog: CATALOG }), /--name/)
})

// ------------------------------------------------------------------ revoke

test('revoke: the command that takes a key out of PUB_BREW; the sign goes under the class or cask line, once', () => {
  assert.equal(
    withdrawal({ org: 'octolab', id: 325270885 }),
    `v="$(gh variable get PUB_BREW --org octolab)" ` +
      `&& v="$(printf '%s' "$v" | jq -ce --arg id 325270885 'if type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string") then del(.[$id]) else error("PUB_BREW is not in the form {\\"<repository id>\\": \\"owner/repo\\"}") end')" ` +
      `&& gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null ` +
      `&& gh variable get PUB_BREW --org octolab | jq -e --arg id 325270885 '.[$id] == null'`,
  )
  const formula = 'class A < Formula\n  desc "x"\n  disable! date: "2020-01-01", because: :unmaintained\nend\n'
  const once = revokedText(formula, { date: '2026-12-06', reason: 'the owner asked "why"' })
  assert.equal(once, 'class A < Formula\n  disable! date: "2026-12-06", because: "revoked: the owner asked \\"why\\""\n  desc "x"\nend\n')
  assert.ok(isRevoked(once))
  assert.equal(revokedText(once, { date: '2027-01-01', reason: 'again' }), once, 'a second run changes nothing')
  assert.equal(revokedText('cask "a" do\n  app "A.app"\nend\n', { date: '2026-12-06', reason: 'x' }), 'cask "a" do\n  disable! date: "2026-12-06", because: "revoked: x"\n  app "A.app"\nend\n')
  assert.throws(() => revokedText('# nothing\n', { date: 'd', reason: 'r' }), /no class/)
})

test('revoke: a trial run on a clone with a bare origin and a stand-in gh; PUB_BREW is never touched', () => {
  const base = scratch('revoke-')
  const origin = join(base, 'origin.git')
  const seed = join(base, 'seed')
  const hub = join(base, 'hub')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  mkdirSync(seed)
  git(seed, 'init', '-q', '-b', 'main')
  const { dir: tap } = published()
  for (const d of ['Formula', 'catalog', 'history', 'ownership.yml']) cpSync(join(tap, d), join(seed, d), { recursive: true })
  cpSync(join(TAP, 'Casks'), join(seed, 'Casks'), { recursive: true })
  // every package of the tap has its card
  cpSync(join(TAP, 'stubs/as-is/catalog/sushi'), join(seed, 'catalog/sushi'), { recursive: true })
  git(seed, 'add', '-A')
  git(seed, 'commit', '-q', '-m', 'the tap')
  git(seed, 'remote', 'add', 'origin', origin)
  git(seed, 'push', '-q', 'origin', 'main')
  execFileSync('git', ['clone', '-q', origin, hub])
  // the stand-in gh: the organization variable in a file, every call logged
  const state = join(base, 'pub_brew.json')
  const value = JSON.stringify({ 325270885: 'octomation/maintainer', 1: 'octopot/sushi' })
  writeFileSync(state, JSON.stringify({ name: 'PUB_BREW', value }))
  const gh = join(base, 'gh')
  writeFileSync(gh, `#!${process.execPath}\nconst fs = require('node:fs')\nconst a = process.argv.slice(2)\nfs.appendFileSync(${JSON.stringify(join(base, 'gh.log'))}, a.join(' ') + '\\n')\nif (a[0] === 'api' && a[1] === '-X') { const s = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8')); s.value = a[a.indexOf('-f') + 1].slice(6); fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(s)) }\nelse if (a[0] === 'api') process.stdout.write(fs.readFileSync(${JSON.stringify(state)}, 'utf8'))\nelse process.exit(3)\n`)
  chmodSync(gh, 0o755)
  const gitconfig = join(base, 'gitconfig')
  writeFileSync(gitconfig, '[user]\n\tname = t\n\temail = t@t\n[commit]\n\tgpgsign = false\n')
  const env = { PATH: process.env.PATH, HOME: base, GIT_CONFIG_GLOBAL: gitconfig, GIT_CONFIG_NOSYSTEM: '1', BREW_REVOKE_GH: gh }
  const revoke = (...args) => spawnSync(process.execPath, [join(ROOT, 'skills/brew-action/scripts/revoke.mjs'), ...args], { env, encoding: 'utf8' })
  assert.equal(revoke('maintainer', '--catalog', CATALOG).status, 1, 'no reason: usage')
  assert.equal(revoke('maintainer', '--reason', 'x').status, 1, 'no tap: usage')
  assert.equal(revoke('maintainer', '--reason', 'x', '--catalog', 'nope').status, 1)
  assert.equal(revoke('--reason', 'x', '--catalog', CATALOG, 'Bad_Name').status, 1)

  // the key of the repository: printed, never run; it stops every package of the repository
  const key = (stdout) => {
    assert.match(stdout, /^PUB_BREW: not changed; it admits repositories, not packages\. A revoked package does not come back by its next release: the tap refuses to publish over the sign of a revocation$/m)
    assert.match(stdout, /^ownership\.yml: not changed; a revocation does not free a name, its line stays\. Removing the line frees the name: a maintainer's commit of its own$/m)
    assert.ok(
      stdout.includes(`octomation/maintainer (repository 325270885), the repository of maintainer: if admitted, stays admitted. Removing its key is a separate decision of the owner and stops every package of that repository, not only maintainer; if the owner decides so: ${withdrawal({ org: 'octolab', id: 325270885 })}\n`),
      stdout,
    )
  }
  // a dry run prints the plan and writes nothing: no variable, no file, no commit
  let r = revoke('maintainer', '--catalog', CATALOG, '--reason', 'the owner asked', '--hub', hub, '--package', ROOT, '--dry-run')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  key(r.stdout)
  assert.match(r.stdout, /^would commit:\nchore\(maintainer\): revoke\n\nReason: the owner asked\n\n- catalog\/maintainer\/ removed\n- history\/maintainer\/ removed\n- Formula\/maintainer\.rb: disable!$/m)
  assert.equal(JSON.parse(readFileSync(state, 'utf8')).value, value)
  assert.ok(existsSync(join(hub, 'catalog/maintainer')))
  assert.equal(git(hub, 'status', '--porcelain'), '')
  assert.equal(git(hub, 'rev-list', '--count', 'HEAD').trim(), '1')

  r = revoke('--catalog', CATALOG, '--reason', 'the owner asked', '--hub', hub, '--package', ROOT, '--no-push', 'maintainer')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  key(r.stdout)
  assert.equal(JSON.parse(readFileSync(state, 'utf8')).value, value, 'PUB_BREW stays as it is')
  assert.match(r.stdout, /^OK 1 record\(s\)$/m, 'the check of the tap ran before the commit')
  assert.match(r.stdout, /^1 commit\(s\) not pushed \(--no-push\)$/m)
  assert.ok(!existsSync(join(hub, 'catalog/maintainer')) && !existsSync(join(hub, 'history/maintainer')))
  assert.ok(isRevoked(readFileSync(join(hub, 'Formula/maintainer.rb'), 'utf8')))
  assert.match(readFileSync(join(hub, 'ownership.yml'), 'utf8'), /^maintainer: \{"325270885": "octomation\/maintainer"\}$/m, 'the name stays held')
  const message = git(hub, 'log', '-1', '--format=%B')
  assert.match(message, /^chore\(maintainer\): revoke\n\nReason: the owner asked\n\n- catalog\/maintainer\/ removed\n- history\/maintainer\/ removed\n- Formula\/maintainer\.rb: disable!\n/)
  assert.equal(git(origin, 'rev-list', '--count', 'main').trim(), '1', 'nothing pushed')

  // the second run finishes it: nothing left to remove, the commit pushed
  r = revoke('--catalog', CATALOG, '--reason', 'the owner asked', '--hub', hub, '--package', ROOT, 'maintainer')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  // the card is gone: its repository is read in the tap's git history
  key(r.stdout)
  assert.match(r.stdout, /^the tap holds nothing of the names to remove$/m)
  assert.match(r.stdout, /^pushed 1 commit\(s\)$/m)
  assert.equal(git(origin, 'rev-list', '--count', 'main').trim(), '2')
  r = revoke('--catalog', CATALOG, '--reason', 'the owner asked', '--hub', hub, '--package', ROOT, 'maintainer')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^nothing to push$/m)
  // a working copy with changes outside the names is refused
  writeFileSync(join(hub, 'notes.txt'), 'x')
  r = revoke('--catalog', CATALOG, '--reason', 'x', '--hub', hub, '--package', ROOT, 'sushi')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /has uncommitted changes outside the names \(notes\.txt\)/)
  rmSync(join(hub, 'notes.txt'))
  // an interrupted run: its own changes are taken and the run goes on
  writeFileSync(join(hub, 'Casks/sushi.rb'), readFileSync(join(hub, 'Casks/sushi.rb'), 'utf8').replace(/^(cask .* do)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: x"'))
  r = revoke('--catalog', CATALOG, '--reason', 'x', '--hub', hub, '--package', ROOT, '--no-push', 'sushi')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /change\(s\) of an interrupted run are taken as they are/)
  assert.match(readFileSync(join(hub, 'Casks/sushi.rb'), 'utf8'), /disable! date: "\d{4}-\d\d-\d\d", because: "revoked: x"/)
  assert.ok(!existsSync(join(base, 'gh.log')), 'gh was never called: the tap is a clone, the variable is the owner\'s')
})

// edge cases: concurrent runs, multi-line revocations, migrations

test('revoke: an earlier disable! or deprecate! over several lines goes whole; the sign is read over lines', () => {
  const text = 'class X < Formula\n  deprecate! date: "2026-01-01",\n             because: "old"\n  desc "x"\n'
  const out = revokedText(text, { date: '2026-12-06', reason: 'r' })
  assert.equal(out, 'class X < Formula\n  disable! date: "2026-12-06", because: "revoked: r"\n  desc "x"\n')
  assert.equal(revokedText(out, { date: 'x', reason: 'y' }), out)
  assert.ok(REVOKED.test('  deprecate! date: "2026-01-01",\n    because: "revoked: z"'))
  assert.ok(!REVOKED.test('  disable! date: "2026-01-01", because: :unmaintained\n  desc "revoked"'))
})

test('revoke: the command that takes a key out runs on a gate of the form only; null and the earlier form stop it', { skip: !HAS_JQ && 'no jq' }, () => {
  const del = withdrawal({ org: 'octolab', id: 325270885 })
  let r = ghCommand(del, { value: '{"1": "octopot/sushi", "325270885": "octomation/maintainer"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.value), { 1: 'octopot/sushi' })
  for (const value of ['{"maintainer": 325270885, "sushi": 1}', 'null', '[]', '{"325270885": 1}']) {
    r = ghCommand(del, { value })
    assert.notEqual(r.status, 0, value)
    assert.equal(r.value, value, `${value}: not written`)
    assert.match(r.stderr, /PUB_BREW is not in the form \{"<repository id>": "owner\/repo"\}/, value)
  }
  // the template for a repository the tap does not name runs too
  r = ghCommand(`id="$(gh api repos/octomation/maintainer -q .id)" && ${withdrawal({ org: 'octolab', id: '"$id"' })}`, { value: '{"4242": "o/r", "1": "x/y"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.value), { 1: 'x/y' })
})

test('revoke: without the check of the tap nothing changes; the command names the organization of the tap', async () => {
  const dir = scratch('revoke-nocheck-')
  const log = join(dir, 'gh.log')
  const gh = join(dir, 'gh')
  writeFileSync(gh, `#!/bin/sh\necho "$@" >> ${log}\necho '{"value":"{}"}'\n`)
  chmodSync(gh, 0o755)
  await assert.rejects(revokeMain(['--catalog', CATALOG, '--reason', 'r', '--hub', dir, '--package', join(dir, 'none'), 'x'], { BREW_REVOKE_GH: gh }, { log: () => {} }), /catalog-check\.mjs: not found; nothing changed/)
  assert.ok(!existsSync(log), 'gh was not called')
  // the variable is the one of the organization that owns the tap, --org another one
  const hub = join(dir, 'hub')
  mkdirSync(join(hub, 'catalog/x'), { recursive: true })
  git(hub, 'init', '-q', '-b', 'main')
  writeFileSync(join(hub, 'catalog/x/index.json'), JSON.stringify({ repository_id: 9, repository: 'acme/x' }))
  for (const [more, org] of [[[], 'acme'], [['--org', 'other'], 'other']]) {
    const lines = []
    await revokeMain(['--catalog', 'acme/homebrew-tap', '--reason', 'r', '--hub', hub, '--package', ROOT, '--dry-run', ...more, 'x'], { BREW_REVOKE_GH: gh }, { log: (l) => lines.push(l) })
    assert.ok(lines.some((l) => l.startsWith('acme/x (repository 9), the repository of x: if admitted, stays admitted.') && l.endsWith(withdrawal({ org, id: 9 }))), lines.join('\n'))
  }
  rmSync(join(hub, 'catalog'), { recursive: true })
  // a name whose card is gone, with a file of its history left
  mkdirSync(join(hub, 'history/h'), { recursive: true })
  writeFileSync(join(hub, 'history/h/v1.0.0.json'), JSON.stringify({ repository_id: 11 }))
  // a name nothing in the tap names the repository of
  let lines = []
  await revokeMain(['--catalog', 'acme/homebrew-tap', '--reason', 'r', '--hub', hub, '--package', ROOT, '--dry-run', 'h', 'nobody'], { BREW_REVOKE_GH: gh }, { log: (l) => lines.push(l) })
  assert.ok(lines.some((l) => l.startsWith('the repository (repository 11), the repository of h: if admitted, stays admitted.')), lines.join('\n'))
  assert.ok(lines.includes(
    'nobody: no card or history in the tap names the repository, so it is not known. If the owner decides to remove its key, they find the repository (the Source: trailer of the tap\'s commits of the name names it) and run, with it in place of <owner/repo>: ' +
      `id="$(gh api repos/<owner/repo> -q .id)" && ${withdrawal({ org: 'acme', id: '"$id"' })}`,
  ), lines.join('\n'))
  lines = []
  assert.ok(!existsSync(log), 'gh was not called')
})

test('place: an area that holds another marker is a broken pair: refused', () => {
  const text = ['jobs:', '  links:', '    steps:', '      # hub:links begin', '      # hub:link:brew v1', '      - run: brew', '      # hub:link:skills v1', '      - run: skills', '      # /hub:link:brew', '      # hub:links end', ''].join('\n')
  assert.throws(() => place(text, 'links', 'link', areas({ catalog: CATALOG, name: 'x', kind: 'formula', package: 'dist/homebrew/Formula/x.rb' }).link), /holds the marker # hub:link:skills v1/)
})

test('renameNeeds: the block form of needs: too', () => {
  const text = 'jobs:\n  notify:\n    needs:\n      - release\n      - brew\n      - hub\n    runs-on: x\n'
  assert.equal(renameNeeds(text, ['brew'], 'hub'), 'jobs:\n  notify:\n    needs:\n      - release\n      - hub\n    runs-on: x\n')
})

test('renameSourceTag: a step on a pin of v0.1 moves to the skill\'s pin with the input', () => {
  const text = 'steps:\n  - uses: octomation/brew-action@v0.1.0\n    with:\n      source-tag: v1\n  - uses: other/action@v1\n    with:\n      source-tag: v1\n'
  const out = renameSourceTag(text)
  assert.ok(out.includes(`- uses: octomation/brew-action@${TAG} # pin: sha after release\n    with:\n      tag: v1\n`), out)
  assert.match(out, /other\/action@v1\n {4}with:\n {6}source-tag: v1/)
})

test('connect: when the job that releases is not found for sure, the earlier layout stays as it is', () => {
  const dir = scratch('wf-ambiguous-')
  cpSync(PROTOTYPE, join(dir, '.github/workflows'), { recursive: true })
  const cd = join(dir, '.github/workflows/cd.yml')
  writeFileSync(cd, readFileSync(cd, 'utf8') + '  extra:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: gh release create x\n')
  const { files, notes } = connect(dir, { catalog: CATALOG, name: 'maintainer' })
  assert.ok(!files.has('.github/workflows/brew.yml'), 'brew.yml stays')
  assert.ok(!files.has('.github/workflows/cd.yml'), 'cd.yml stays')
  assert.ok(notes.some((n) => n.includes('stay as they are until the job hub is in the release workflow')), notes.join('\n'))
})

test('the check of the tap passes over the history of a record of a newer contract, with a warning', async () => {
  const { dir } = published()
  const rp = join(dir, 'catalog/maintainer/index.json')
  writeFileSync(rp, JSON.stringify({ schema: 3, type: 'brew', anything: true }))
  const checked = await checkCatalog(dir, { cue: () => cue })
  assert.ok(!checked.problems.some((p) => p.startsWith('history/maintainer/')), checked.problems.join('\n'))
  assert.ok(checked.warnings.includes('catalog/maintainer/index.json: contract 3, newer than 1, which this check knows; left to the check of that version'), checked.warnings.join('\n'))
})

test('describe keeps a published record and writes no derived file of its tag; the history of other versions still comes', async () => {
  const dir = scratch('tap-git-pub-')
  git(dir, 'init', '-q')
  const formula = readFileSync(join(TAP, 'Formula/maintainer.rb'), 'utf8')
  mkdirSync(join(dir, 'Formula'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formula.replaceAll('0.6.2', '0.6.1'))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'maintainer 0.6.1')
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formula)
  git(dir, 'commit', '-q', '-am', 'maintainer 0.6.2')
  mkdirSync(join(dir, 'catalog/maintainer'), { recursive: true })
  cpSync(join(PUBLISHED, 'maintainer'), join(dir, 'catalog/maintainer'), { recursive: true })
  const out = await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0' }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} })
  assert.equal(out.results.find((r) => r.name === 'maintainer').action, 'kept')
  assert.ok(!out.written.includes('history/maintainer/v0.6.2.json'), 'the published version is its publisher\'s to write')
  assert.ok(out.written.includes('history/maintainer/v0.6.1.json'))
  const checked = await checkCatalog(dir, { cue: () => cue })
  assert.deepEqual(checked.problems, [])
  assert.ok(checked.warnings.some((w) => w.includes('has no file history/maintainer/v0.6.2.json')))
})

// edge cases: brackets, the project's own brew.yml, renames, needs:

test('revoke: an earlier call in brackets over several lines goes whole', () => {
  const text = 'class X < Formula\n  deprecate!(\n    date: "2026-01-01",\n    because: "old (sic)"\n  )\n  desc "x"\n'
  assert.equal(revokedText(text, { date: '2026-12-06', reason: 'r' }), 'class X < Formula\n  disable! date: "2026-12-06", because: "revoked: r"\n  desc "x"\n')
})

test('connect: a brew.yml of the project\'s own and the job that calls it stay', () => {
  const dir = scratch('wf-own-brew-')
  cpSync(PROTOTYPE, join(dir, '.github/workflows'), { recursive: true })
  const brew = join(dir, '.github/workflows/brew.yml')
  writeFileSync(brew, readFileSync(brew, 'utf8').replace(/Added by the skill/g, 'Written by hand'))
  const { files } = connect(dir, { catalog: CATALOG, name: 'maintainer' })
  assert.ok(!files.has('.github/workflows/brew.yml'))
  assert.match(files.get('.github/workflows/cd.yml'), /uses: \.\/\.github\/workflows\/brew\.yml/)
  assert.match(files.get('.github/workflows/cd.yml'), /^ {2}hub:$/m)
})

test('renameNeeds: comments and blank lines inside the list, items at the indent of needs:, quoted ids', () => {
  assert.equal(renameNeeds('    needs:\n      - release\n      # the tap\n      - brew\n    x: 1\n', ['brew'], 'hub'), '    needs:\n      - release\n      # the tap\n      - hub\n    x: 1\n')
  assert.equal(renameNeeds('    needs:\n    - "brew"\n    x: 1\n', ['brew'], 'hub'), '    needs:\n    - hub\n    x: 1\n')
  assert.equal(renameNeeds('    needs: [ "release", "brew" ]\n', ['brew'], 'hub'), '    needs: [ release, hub ]\n')
})

test('describe with a changelog neighbour: the file of the record\'s tag carries it as its notes', async () => {
  const dir = scratch('tap-git-notes-')
  git(dir, 'init', '-q')
  mkdirSync(join(dir, 'Formula'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), readFileSync(join(TAP, 'Formula/maintainer.rb'), 'utf8'))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'maintainer 0.6.2')
  const links = join(scratch('links-'), 'changelog.json')
  writeFileSync(links, JSON.stringify({ 325270885: { repository: 'octomation/maintainer', ...CHANGELOG } }))
  const out = await describe({ dir, catalog: CATALOG, publisher: 'octomation/brew-action@v0.2.0', links: [links] }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} })
  assert.ok(out.written.includes('history/maintainer/v0.6.2.json'))
  assert.deepEqual(json(join(dir, 'catalog/maintainer/index.json')).neighbors, [CHANGELOG])
  assert.deepEqual(json(join(dir, 'history/maintainer/v0.6.2.json')).notes, { url: CHANGELOG.notes, slogan: 'Room to breathe' })
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
})

// edge cases: the sha of a record, a stale record, a rerun of describe

test('the revocation sign in brackets over several lines', () => {
  assert.ok(isRevoked('class X < Formula\n  deprecate!(\n    date: "2026-12-06",\n    because: "revoked: z"\n  )\n'))
  assert.ok(!isRevoked('class X < Formula\n  deprecate!(\n    date: "2026-12-06",\n    because: :unmaintained\n  )\n  desc "revoked"\n'))
})

test('describe again with a changelog neighbour: the file of the derived record\'s tag follows the record, its listed_at kept', async () => {
  const dir = scratch('tap-git-again-')
  git(dir, 'init', '-q')
  mkdirSync(join(dir, 'Formula'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), readFileSync(join(TAP, 'Formula/maintainer.rb'), 'utf8'))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'maintainer 0.6.2')
  const quietly = { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} }
  await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0' }, quietly)
  const hp = join(dir, 'history/maintainer/v0.6.2.json')
  const first = json(hp)
  writeFileSync(hp, canonical({ ...first, listed_at: '2020-01-01T00:00:00Z' }))
  const links = join(scratch('links-'), 'changelog.json')
  writeFileSync(links, JSON.stringify({ 325270885: { repository: 'octomation/maintainer', ...CHANGELOG } }))
  const out = await describe({ dir, catalog: CATALOG, publisher: 'octomation/brew-action@v0.2.0', links: [links] }, quietly)
  assert.ok(out.written.includes('history/maintainer/v0.6.2.json'))
  const v = json(hp)
  assert.equal(v.listed_at, '2020-01-01T00:00:00Z')
  assert.deepEqual(v.notes, { url: CHANGELOG.notes, slogan: 'Room to breathe' })
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
})

test('connect in the action\'s own repository: its areas call it as uses: ./, elsewhere by the pin', () => {
  const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' })
  // action.yml at the root and the origin octomation/brew-action
  const own = project({ 'action.yml': 'name: brew-action\n', 'README.md': '# x\n' })
  git(own, 'init', '-q')
  git(own, 'remote', 'add', 'origin', 'git@github.com:octomation/brew-action.git')
  assert.equal(ownRepository(own), true)
  const r = connect(own, { catalog: CATALOG, name: 'hello' })
  assert.ok(r.notes.some((n) => n.includes('uses: ./')), r.notes.join('\n'))
  write(own, r.files)
  const hub = readFileSync(join(own, '.github/workflows/cd.hub.yml'), 'utf8')
  const ci = readFileSync(join(own, '.github/workflows/ci.hub.yml'), 'utf8')
  assert.equal((hub.match(/uses: \.\/\n/g) ?? []).length, 2, 'link and publish')
  assert.match(ci, /# hub:check:brew v1\n.*\n.*\n {8}uses: \.\/\n/)
  assert.doesNotMatch(hub + ci, /octomation\/brew-action@/)
  assert.match(hub, /actions\/checkout@[0-9a-f]{40} # v/, 'the actions of others stay pinned by sha')
  assert.equal(connect(own, {}).files.size, 0, 'a second run changes nothing')
  // the same name without action.yml, or action.yml under another name: the pin
  const fork = project({ 'action.yml': 'name: x\n' })
  assert.equal(ownRepository(fork, 'someone/brew-action'), false)
  assert.equal(ownRepository(project({}), 'octomation/brew-action'), false)
  assert.equal(ownRepository(fork, 'Octomation/Brew-Action'), true)
  const f = connect(fork, { catalog: CATALOG, name: 'hello', repository: 'someone/brew-action' })
  assert.match(f.files.get('.github/workflows/cd.hub.yml'), new RegExp(`uses: ${PIN.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\n`))
  // an area of the pin in the own repository becomes ./ and back
  write(fork, f.files)
  const back = connect(fork, { repository: 'octomation/brew-action' })
  assert.doesNotMatch(back.files.get('.github/workflows/cd.hub.yml'), /octomation\/brew-action@/)
  assert.equal(renameSourceTag('      - uses: octomation/brew-action@v0.1.0\n        with:\n          source-tag: v1\n', './'), '      - uses: ./\n        with:\n          tag: v1\n')
})

test('connect pins the action by the commit of its tag: a lightweight and an annotated tag, no network, the own repository', () => {
  const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' } }).trim()
  const remote = scratch('remote-')
  git(remote, 'init', '-q')
  git(remote, 'commit', '-q', '--allow-empty', '-m', 'one')
  const one = git(remote, 'rev-parse', 'HEAD')
  git(remote, 'tag', 'v0.0.1')
  git(remote, 'commit', '-q', '--allow-empty', '-m', 'two')
  const two = git(remote, 'rev-parse', 'HEAD')
  git(remote, 'tag', '-a', TAG, '-m', 'annotated')
  const object = git(remote, 'rev-parse', TAG)
  assert.notEqual(object, two, 'an annotated tag is an object of its own')
  // the lightweight tag is its commit; the annotated one is peeled to it
  assert.equal(resolveTag('v0.0.1', remote), one)
  assert.equal(resolveTag(TAG, remote), two)
  assert.equal(resolveTag('v9.9.9', remote), null)
  assert.equal(resolveTag(TAG, join(remote, 'missing')), null)
  assert.equal(pinOf(two), `octomation/brew-action@${two} # ${TAG}`)
  assert.equal(pinOf(null), `octomation/brew-action@${TAG} # pin: sha after release`)

  const was = process.env.BREW_ACTION_REMOTE
  try {
    // the tag is there: the areas carry its commit, the tag in the comment
    process.env.BREW_ACTION_REMOTE = remote
    const dir = project({ 'README.md': '# x\n' })
    const r = connect(dir, { catalog: CATALOG, name: 'hello' })
    assert.ok(!r.notes.some((n) => n.includes('not known')), r.notes.join('\n'))
    write(dir, r.files)
    const hub = readFileSync(join(dir, '.github/workflows/cd.hub.yml'), 'utf8')
    const ci = readFileSync(join(dir, '.github/workflows/ci.hub.yml'), 'utf8')
    assert.equal((hub.match(new RegExp(`uses: octomation/brew-action@${two} # ${TAG}\n`, 'g')) ?? []).length, 2)
    assert.match(ci, new RegExp(`uses: octomation/brew-action@${two} # ${TAG}\n`))
    assert.doesNotMatch(hub + ci, new RegExp(`@${object}|pin: sha`), 'never the tag object, never the old remark')
    assert.equal(connect(dir, {}).files.size, 0, 'a second run changes nothing')
    // the same sha gives the same bytes: the areas converge with the other hubs' skills
    const twin = project({ 'README.md': '# x\n' })
    write(twin, connect(twin, { catalog: CATALOG, name: 'hello', sha: two }).files)
    assert.equal(readFileSync(join(twin, '.github/workflows/cd.hub.yml'), 'utf8'), hub)

    // no network: the tag, a note, and a later run with the network pins the sha
    process.env.BREW_ACTION_REMOTE = join(remote, 'missing')
    const off = project({ 'README.md': '# x\n' })
    const o = connect(off, { catalog: CATALOG, name: 'hello' })
    assert.ok(o.notes.some((n) => n.includes(`${TAG}: the commit of the tag is not known`)), o.notes.join('\n'))
    write(off, o.files)
    assert.match(readFileSync(join(off, '.github/workflows/cd.hub.yml'), 'utf8'), new RegExp(`uses: octomation/brew-action@${TAG} # pin: sha after release\n`))
    assert.equal(connect(off, {}).files.size, 0, 'offline again: nothing to change')
    process.env.BREW_ACTION_REMOTE = remote
    const on = connect(off, {})
    assert.deepEqual([...on.files.keys()].sort(), ['.github/workflows/cd.hub.yml', '.github/workflows/ci.hub.yml'])
    write(off, on.files)
    assert.equal(readFileSync(join(off, '.github/workflows/cd.hub.yml'), 'utf8'), hub)
    assert.equal(connect(off, {}).files.size, 0)

    // the own repository: ./, whatever the tag
    const own = project({ 'action.yml': 'name: brew-action\n' })
    const s = connect(own, { catalog: CATALOG, name: 'hello', repository: 'octomation/brew-action' })
    write(own, s.files)
    assert.doesNotMatch(readFileSync(join(own, '.github/workflows/cd.hub.yml'), 'utf8'), /octomation\/brew-action@/)
    assert.equal(connect(own, { repository: 'octomation/brew-action' }).files.size, 0)
  } finally {
    process.env.BREW_ACTION_REMOTE = was
  }
})

test('the step merge: no file is an empty list, the files a list, a broken file fails the step', { skip: spawnSync('jq', ['--version']).status !== 0 && 'no jq' }, () => {
  const run = (files) => {
    const dir = mkdtempSync(join(tmpdir(), 'brew-merge-'))
    try {
      mkdirSync(join(dir, '.hub-links'))
      for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, '.hub-links', f), text)
      const out = join(dir, 'out')
      writeFileSync(out, '')
      const r = spawnSync('bash', ['-e', '-c', MERGE.join('\n')], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: out }, encoding: 'utf8' })
      return { status: r.status, out: readFileSync(out, 'utf8') }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
  assert.deepEqual(run({}), { status: 0, out: 'links=[]\n' })
  const two = run({ 'brew.json': '{"type":"brew"}\n', 'changelog.json': '{"type":"changelog"}\n' })
  assert.equal(two.status, 0)
  assert.equal(two.out, 'links=[{"type":"brew"},{"type":"changelog"}]\n')
  assert.notEqual(run({ 'brew.json': '{"type":"brew"}', 'changelog.json': '{"type":"changelog"' }).status, 0)
})
