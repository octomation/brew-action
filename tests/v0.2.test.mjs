// What v0.2.0 added: the thin link of the tap and its
// commands, the neighbours a publication keeps, the history of a package in
// the tap (describe from git, the check of the tap), the layout of the
// workflows the skill connects (and the migration from the earlier skill),
// and the revocation the owner runs.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkCatalog } from '../scripts/catalog.mjs'
import { check } from '../scripts/check.mjs'
import { cli } from '../scripts/cli.mjs'
import { ensureCue } from '../scripts/cue.mjs'
import { describe, versionsHeld } from '../scripts/describe.mjs'
import { historyPath, versionOf } from '../scripts/history.mjs'
import { cardUrl, goreleaserEntries, goreleaserFacts, hubLinks, isRevoked, link, linkOf, neighborsOf } from '../scripts/link.mjs'
import { replayClient } from '../scripts/offline.mjs'
import { canonical } from '../scripts/record.mjs'
import { main as revokeMain, REVOKED, revokedText, withoutNames } from '../skills/brew-action/scripts/revoke.mjs'
import { addJob, areas, connect, fromAreas, jobsOf, main as workflows, ownRepository, PIN, pinOf, place, resolveTag, TAG, renameNeeds, renameSourceTag, withoutJobs } from '../skills/brew-action/scripts/workflows.mjs'
import { scratch } from './fake.mjs'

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
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
// git for the temporary repositories of the tests only
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

// ------------------------------------------------------------------ link

// the link of a card in the tap, as address.mjs writes it
const card = (name, kind = 'formula', service = false) => ({
  url: `https://brew.octolab.org/${name}/`,
  install: [{ id: 'brew', command: `brew install --${kind} octolab/tap/${name}` }],
  life: [
    { role: 'upgrade', command: `brew upgrade --${kind} octolab/tap/${name}` },
    { role: 'remove', command: `brew uninstall --${kind} octolab/tap/${name}` },
    ...(service ? [{ role: 'start', command: `brew services start octolab/tap/${name}` }, { role: 'stop', command: `brew services stop octolab/tap/${name}` }] : []),
  ],
})

test('the card address is the public rule of the catalog; an unknown tap has none', () => {
  assert.equal(cardUrl('octolab/homebrew-tap', 'hello'), 'https://brew.octolab.org/hello/')
  assert.equal(cardUrl('Octolab/Homebrew-Tap', 'hello'), 'https://brew.octolab.org/hello/')
  assert.equal(cardUrl('someone/homebrew-tap', 'hello'), null)
  assert.deepEqual(linkOf({ catalog: 'octolab/homebrew-tap', name: 'hello', kind: 'formula', service: true, serviceUrl: 'http://hello.localhost:17999/' }), {
    ...card('hello', 'formula', true), name: 'hello', service: true, service_url: 'http://hello.localhost:17999/',
  })
  assert.deepEqual(linkOf({ catalog: 'octolab/homebrew-tap', name: 'hello', kind: 'formula' }), { ...card('hello'), name: 'hello' }, 'what is not known stays out, start and stop too')
  assert.deepEqual(linkOf({ catalog: 'Octolab/Homebrew-Tap', name: 'sushi', kind: 'cask', service: false }), { ...card('sushi', 'cask'), name: 'sushi', service: false }, 'the tap as brew names it, in lower case')
  assert.throws(() => linkOf({ catalog: 'octolab/homebrew-tap', name: 'a;b', kind: 'formula' }), /kebab-case/, 'no command of a bad name')
  assert.throws(() => linkOf({ catalog: 'octolab/homebrew-tap', name: 'a', kind: 'bottle' }), /formula or cask/)
  assert.equal('service_url' in linkOf({ catalog: 'octolab/homebrew-tap', name: 'a', kind: 'formula', service: false, serviceUrl: 'http://a.localhost:1/' }), false, 'no service, no address')
  assert.equal(linkOf({ catalog: 'someone/tap', name: 'a', kind: 'formula' }), null)
})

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

test('link: no link for a prerelease, a private source or an unknown tap; usage errors', async () => {
  const repo = { id: 1, full_name: 'octomation/hello', private: false }
  const rest = (r) => ({ sourceClient: { rest: async () => r } })
  const cwd = scratch('link-')
  const opts = { catalog: 'octolab/homebrew-tap', repository: 'octomation/hello', name: 'hello', kind: 'formula', tag: 'v1.2.3', cwd }
  let a = await link(opts, rest(repo))
  assert.deepEqual(a.link, { ...card('hello'), name: 'hello' })
  assert.equal(a.note, 'no .goreleaser.yml at the tag: the service facts are left out')
  a = await link({ ...opts, serviceUrl: 'http://hello.localhost:17999/' }, rest(repo))
  assert.equal(a.link.service_url, 'http://hello.localhost:17999/', 'the input names the address')
  writeFileSync(join(cwd, '.goreleaser.yaml'), 'brews:\n  - name: other\n')
  a = await link(opts, rest(repo))
  assert.equal(a.note, '.goreleaser.yaml has no brews entry hello: the service facts are left out')
  assert.match((await link({ ...opts, tag: 'v1.2.3-rc.1' }, rest(repo))).reason, /prerelease/)
  assert.match((await link(opts, rest({ ...repo, private: true }))).reason, /is not public/)
  assert.match((await link(opts, rest({ ...repo, visibility: 'internal' }))).reason, /is not public/)
  assert.match((await link(opts, rest(null))).reason, /is not readable with the github-token/)
  assert.match((await link({ ...opts, catalog: 'someone/tap' }, rest(repo))).reason, /no catalog site this action knows/)
  // an empty tag is the latest stable release; a release marked a draft or a prerelease gives no link
  const releases = (list, mark = {}) => ({ sourceClient: { rest: async (_, path) => (path.includes('/releases/tags/') ? mark[path.split('/').pop()] ?? null : path.includes('/releases?') ? list : repo) } })
  assert.equal((await link({ ...opts, tag: '' }, releases([{ tag_name: 'v1.3.0', prerelease: true }, { tag_name: 'v1.2.9' }, { tag_name: 'v1.10.0', draft: true }]))).link.url, 'https://brew.octolab.org/hello/')
  assert.match((await link({ ...opts, tag: '' }, releases([]))).reason, /octomation\/hello has no stable vX\.Y\.Z release/)
  assert.match((await link(opts, releases([], { 'v1.2.3': { tag_name: 'v1.2.3', prerelease: true } }))).reason, /the release v1\.2\.3 is marked a prerelease/)
  assert.match((await link(opts, releases([{ tag_name: 'v1.2.3', draft: true }]))).reason, /the release v1\.2\.3 is marked a draft/)
  for (const [o, message] of [
    [{ tag: 'main' }, /release tags look like vX\.Y\.Z/],
    [{ kind: 'bottle' }, /formula or cask/],
    [{ serviceUrl: 'http://localhost:1/' }, /is not http:\/\/<name>\.localhost:<port>\//],
    [{ repository: 'nope' }, /is not owner\/name/],
  ]) await assert.rejects(link({ ...opts, ...o }, rest(repo)), message)
})

test('the revocation sign: disable! or deprecate! whose because: starts with revoked', () => {
  assert.ok(isRevoked('class A < Formula\n  disable! date: "2026-12-06", because: "revoked: the owner asked"\nend\n'))
  assert.ok(isRevoked("cask \"a\" do\n  deprecate! date: \"2026-12-06\", because: 'revoked'\nend\n"))
  assert.ok(!isRevoked('class A < Formula\n  disable! date: "2026-12-06", because: :unmaintained\nend\n'))
  assert.ok(!isRevoked('class A < Formula\n  # disable! date: "2026-12-06", because: "revoked"\nend\n'), 'a comment is no sign')
  assert.ok(!isRevoked('class A < Formula\n  desc "disable! because: \\"revoked\\""\nend\n'))
})

// tapWith makes a working copy of a tap: package files and records.
function tapWith({ formula = [], cask = [], records = [] } = {}) {
  const dir = scratch('tap7-')
  for (const n of formula) cpSync(join(TAP, 'Formula', `${n}.rb`), join(dir, 'Formula', `${n}.rb`))
  for (const n of cask) cpSync(join(TAP, 'Casks', `${n}.rb`), join(dir, 'Casks', `${n}.rb`))
  for (const n of records) cpSync(RECORD_OF(n), join(dir, 'catalog', n), { recursive: true })
  return dir
}

test('link --hub: the links of a working copy of the tap, keyed by repository_id', async () => {
  const dir = tapWith({ formula: ['maintainer', 'reminders', 'harness'], records: ['maintainer', 'reminders'] })
  // a card of schema 2 (v0.2.0 to v0.2.2) and a revoked package are left out
  cpSync(join(TAP, 'catalog/harness'), join(dir, 'catalog/harness'), { recursive: true })
  let { links, notes } = hubLinks(dir)
  assert.deepEqual(Object.keys(links), ['325270885', '1477481831'])
  assert.deepEqual(links['325270885'], { repository: 'octomation/maintainer', ...card('maintainer', 'formula', true), name: 'maintainer', service: true })
  assert.deepEqual(links['1477481831'], { repository: 'tact-app/reminders', ...card('reminders', 'formula', true), name: 'reminders', service: true, service_url: 'http://reminders.localhost:17843/' })
  assert.deepEqual(notes, ['harness: a record of schema 2 is not a card of schema 1, left out'])
  const f = join(dir, 'Formula/reminders.rb')
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^(class .*< Formula)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: test"'))
  ;({ links, notes } = hubLinks(dir))
  assert.deepEqual(Object.keys(links), ['325270885'])
  assert.ok(notes.includes('reminders: revoked, left out'))
  // two packages of one repository: the one named as the repository
  const other = json(join(dir, 'catalog/maintainer/index.json'))
  mkdirSync(join(dir, 'catalog/mt'))
  writeFileSync(join(dir, 'catalog/mt/index.json'), JSON.stringify({ ...other, project: { ...other.project, name: 'mt' }, thumb: null, icon: null }))
  writeFileSync(join(dir, 'Formula/mt.rb'), 'class Mt < Formula\nend\n')
  ;({ links, notes } = hubLinks(dir))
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
  ;({ links, notes } = hubLinks(dir))
  assert.equal(links['325270885'].name, 'mb', 'the newest tag')
  assert.ok(notes.includes("octomation/maintainer: mb and ma, mt share the repository; the link is mb's, ma, mt left out"), notes.join('\n'))
  writeFileSync(join(dir, 'catalog/mb/index.json'), JSON.stringify({ ...rec, tag: 'v0.6.2', project: { ...rec.project, name: 'mb' }, thumb: null, icon: null }))
  assert.equal(hubLinks(dir).links['325270885'].name, 'ma', 'a tie: the first by name')
  // the name of the repository wins over the newest tag, case aside
  writeFileSync(join(dir, 'catalog/mt/index.json'), JSON.stringify({ ...rec, repository: 'octomation/MT', tag: 'v0.1.0', project: { ...rec.project, name: 'mt' }, thumb: null, icon: null }))
  assert.equal(hubLinks(dir).links['325270885'].name, 'mt')
  // the command
  let out = ''
  let err = ''
  const io = { env: { PATH: process.env.PATH }, stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } }
  assert.equal(await cli(['link', '--hub', dir], io), 0)
  assert.deepEqual(Object.keys(JSON.parse(out)), ['325270885'])
  assert.match(err, /^1 link\(s\)$/m)
  assert.equal(await cli(['link', '--hub', dir, '--name', 'x'], io), 2)
  assert.equal(await cli(['link', '--hub', join(dir, 'nope')], io), 2)
})

test('link: the command prints the link of a working copy from its .goreleaser.yml', async () => {
  const cwd = scratch('link-cli-')
  writeFileSync(join(cwd, '.goreleaser.yml'), 'project_name: maintainer\nbrews:\n  - name: maintainer\n    service: |\n      run [opt_bin/"maintainer", "service"]\n')
  let out = ''
  let err = ''
  const io = { env: { PATH: process.env.PATH, BREW_ACTION_SNAPSHOTS: SNAPSHOTS }, stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } }
  assert.equal(await cli(['link', '--formula', 'dist/homebrew/Formula/maintainer.rb', '--repository', 'octomation/maintainer', '--tag', 'v0.6.2', '--dir', cwd], io), 0, err)
  assert.deepEqual(JSON.parse(out), { ...card('maintainer', 'formula', true), name: 'maintainer', service: true })
  assert.equal(await cli(['link', '--formula', 'x.rb', '--service-open', 'x'], io), 2)
  assert.equal(await cli(['check', '--formula', 'x.rb', '--links', 'skills=x'], io), 2, '--links is describe’s')
})

// ------------------------------------------------------------------ neighbours

test('neighborsOf: the declared neighbours, cut to their fields, with a warning for what goes', () => {
  assert.deepEqual(neighborsOf(''), { neighbors: null, warnings: ['links: none given; the record has no neighbors'] }, 'no links is no error, but a warning')
  assert.deepEqual(neighborsOf('{'), { neighbors: null, warnings: ['links: the input is not JSON; the record has no neighbors'] })
  assert.deepEqual(neighborsOf('[]'), { neighbors: null, warnings: ['links: the input is not a JSON object; the record has no neighbors'] })
  assert.deepEqual(neighborsOf('{}'), { neighbors: null, warnings: [] })
  assert.deepEqual(neighborsOf('{"brew":{"url":"https://brew.octolab.org/x/"},"other":{"url":"https://o.example/"}}'), { neighbors: null, warnings: [] }, 'the tap itself and unknown channels go silently')
  const { neighbors, warnings } = neighborsOf(JSON.stringify({
    install: { url: 'https://install.octolab.org/x/', install: [{ id: 'curl', command: 'curl x | sh', extra: 1 }, { id: 'Bad', command: 'y' }, 'z'], since: 'v1.0.0', platforms: ['darwin/arm64'] },
    skills: { url: 'https://skills.octolab.org/x/', skills: ['x', 'x'] },
    vanity: { url: 'https://go.octolab.org/x', install: 'go install' },
    changelog: { url: 'ftp://c.example/' },
  }))
  assert.deepEqual(neighbors, {
    install: { url: 'https://install.octolab.org/x/', install: [{ id: 'curl', command: 'curl x | sh' }], since: 'v1.0.0' },
    skills: { url: 'https://skills.octolab.org/x/' },
    vanity: { url: 'https://go.octolab.org/x' },
  })
  assert.deepEqual(warnings, [
    'links.install.install: a command without an id; left out',
    'links.skills.skills: not a valid skills; left out',
    'links.vanity.install: not a list; left out',
    'links.changelog: no https url of one line and at most 2048 characters; the link is left out',
  ])
})

// The table every hub action shares for the links input: the same cases in
// each, each with what the tap keeps and the warnings it gives.
const VALID = {
  brew: { url: 'https://brew.octolab.org/x/', install: [{ id: 'brew', command: 'brew install octolab/tap/x' }], name: 'x', service: true, service_url: 'http://x.localhost:17999/' },
  changelog: { url: 'https://changelog.octolab.org/x/v1.2.3/', slogan: 'Says hello' },
  install: { url: 'https://install.octolab.org/x/', install: [{ id: 'curl', command: 'curl -sSf https://install.octolab.org/x | sh -s -- -b ~/.local/bin' }, { id: 'wget', command: 'wget -qO- https://install.octolab.org/x | sh -s -- -b ~/.local/bin' }], since: 'v1.2.3', platforms: ['darwin/arm64', 'linux/amd64'] },
  skills: { url: 'https://skills.octolab.org/x/', install: [{ id: 'claude', command: 'claude plugin install x@octolab' }], skills: ['x', 'x-extra'] },
  vanity: { url: 'https://go.octolab.org/x', install: [{ id: 'go-install', command: 'go install go.octolab.org/x@latest' }] },
}
const KEPT = {
  changelog: VALID.changelog,
  install: { url: VALID.install.url, install: VALID.install.install, since: 'v1.2.3' },
  skills: { url: VALID.skills.url, skills: VALID.skills.skills },
  vanity: VALID.vanity,
}
const one = (channel, link) => neighborsOf(JSON.stringify({ [channel]: link }))

test('the shared table of links: one valid link of every channel, each cut to the fields the tap declares', () => {
  const { neighbors, warnings } = neighborsOf(JSON.stringify(VALID))
  assert.deepEqual(neighbors, KEPT)
  assert.deepEqual(warnings, [])
})

test('the shared table of links: an unknown key, an unknown id, a bad command, a bad url', () => {
  // an unknown channel and an unknown field go silently
  assert.deepEqual(neighborsOf(JSON.stringify({ ...VALID, other: { url: 'https://o.example/' } })), { neighbors: KEPT, warnings: [] })
  assert.deepEqual(one('vanity', { ...VALID.vanity, extra: 1 }), { neighbors: { vanity: VALID.vanity }, warnings: [] })
  // a command of an unknown id goes silently; none left, no install
  assert.deepEqual(one('vanity', { url: VALID.vanity.url, install: [{ id: 'npm', command: 'npm i x' }, ...VALID.vanity.install] }), { neighbors: { vanity: VALID.vanity }, warnings: [] })
  assert.deepEqual(one('vanity', { url: VALID.vanity.url, install: [{ id: 'npm', command: 'npm i x' }] }), { neighbors: { vanity: { url: VALID.vanity.url } }, warnings: [] })
  // a bad command of a known id goes alone, with a warning
  for (const command of ['', 'a\nb', ' x', 'x'.repeat(513), 1]) {
    assert.deepEqual(one('vanity', { url: VALID.vanity.url, install: [{ id: 'go-get', command }, ...VALID.vanity.install] }), {
      neighbors: { vanity: VALID.vanity },
      warnings: ['links.vanity.install: the go-get command is not one line of at most 512 characters; left out'],
    }, JSON.stringify(command))
  }
  assert.deepEqual(one('vanity', { url: VALID.vanity.url, install: { id: 'go-get' } }), { neighbors: { vanity: { url: VALID.vanity.url } }, warnings: ['links.vanity.install: not a list; left out'] })
  // a bad url: the whole link goes, with a warning
  for (const url of [undefined, 'http://go.octolab.org/x', 'https://go.octolab.org/x\ny', `https://go.octolab.org/${'x'.repeat(2030)}`]) {
    assert.deepEqual(one('vanity', { ...VALID.vanity, url }), { neighbors: null, warnings: ['links.vanity: no https url of one line and at most 2048 characters; the link is left out'] }, String(url).slice(0, 40))
  }
  assert.deepEqual(one('vanity', `${VALID.vanity.url}`).warnings, ['links.vanity: no https url of one line and at most 2048 characters; the link is left out'])
})

test('the shared table of links: each bad fact goes alone, with a warning', () => {
  const bad = {
    since: ['v1', 'v1.2.3-rc.1', '1.2.3', 7],
    platforms: [[], ['Darwin/arm64'], ['darwin'], ['darwin/arm64', 'darwin/arm64'], 'darwin/arm64'],
    skills: [[], ['Bad Name'], ['x', 'x'], ['-x'], 'x'],
    name: ['Bad_Name', '', 'x..y', 1],
    service: ['yes', 1, null],
    service_url: ['', 'http://x.localhost:1/\n', `http://${'x'.repeat(510)}/`],
    slogan: ['', 'Ends with a dot.', ' x', 'x'.repeat(49), '.'],
  }
  for (const [fact, values] of Object.entries(bad)) {
    for (const value of values) {
      const { neighbors, warnings } = one('install', { ...VALID.install, [fact]: value })
      assert.deepEqual(neighbors, { install: fact === 'since' ? { url: VALID.install.url, install: VALID.install.install } : KEPT.install }, `${fact} ${JSON.stringify(value)}`)
      assert.deepEqual(warnings, [`links.install.${fact}: not a valid ${fact}; left out`], `${fact} ${JSON.stringify(value)}`)
    }
  }
  // the good forms pass, and an ellipsis ends a slogan
  for (const [fact, value] of [['name', 'x.y@2+z'], ['service', false], ['service_url', 'http://x.localhost:1/'], ['slogan', 'Wait for it...']]) {
    assert.deepEqual(one('install', { ...VALID.install, [fact]: value }).warnings, [], fact)
  }
})

test('the shared table of links: the edges every hub action decides the same way', () => {
  // an unknown channel alone: no neighbors, without a word
  assert.deepEqual(neighborsOf(JSON.stringify({ future: { url: 'https://future.octolab.org/' } })), { neighbors: null, warnings: [] })
  // an http url: the link goes, with exactly one warning
  const http = one('changelog', { url: 'http://changelog.octolab.org/x/', slogan: 'New things' })
  assert.equal(http.neighbors, null)
  assert.equal(http.warnings.length, 1)
  // an element of install[] without an id: left out, with one warning
  assert.deepEqual(one('vanity', { url: VALID.vanity.url, install: [{ command: 'go get x' }] }), { neighbors: { vanity: { url: VALID.vanity.url } }, warnings: ['links.vanity.install: a command without an id; left out'] })
  // since with a leading zero is no stable tag: left out, with a warning
  assert.deepEqual(one('install', { url: VALID.install.url, since: 'v01.6.2' }), { neighbors: { install: { url: VALID.install.url } }, warnings: ['links.install.since: not a valid since; left out'] })
  // a skill name over 64 characters: left out, with a warning
  assert.deepEqual(one('skills', { url: VALID.skills.url, skills: ['a'.repeat(70)] }), { neighbors: { skills: { url: VALID.skills.url } }, warnings: ['links.skills.skills: not a valid skills; left out'] })
})

// ------------------------------------------------------------------ history

// published is a tap with the published record of maintainer, its package
// file and the file of its version, as publish writes them.
function published() {
  const dir = tapWith({ formula: ['maintainer'], records: ['maintainer'] })
  const r = json(join(dir, 'catalog/maintainer/index.json'))
  const v = versionOf({ repositoryId: r.repository_id, tag: r.tag, sha: r.sha, publishedAt: r.published_at, slogan: r.slogan, release: r.links.release, listedAt: '2026-11-30T10:00:00Z', profile: r.profile, publisher: r.publisher, pkg: r.package, install: r.link.install })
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
  // (a) another publisher than the record's
  writeFileSync(file, canonical({ ...version, publisher: 'octomation/brew-action@v9.9.9' }))
  r = catalogCheck(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^history\/maintainer\/v0\.6\.2\.json: publisher "octomation\/brew-action@v9\.9\.9", the record's "octomation\/brew-action@v\d+\.\d+\.\d+"$/m)
  // (b) the record keeps a changelog neighbour, the file has no notes
  writeFileSync(file, canonical(version))
  const changelog = { url: 'https://changelog.octolab.org/maintainer/v0.6.2/', slogan: 'Keeps checkouts.' }
  const { package: pkg, service, ...head } = record
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical({ ...head, neighbors: { changelog }, package: pkg, service }))
  r = catalogCheck(dir)
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /^history\/maintainer\/v0\.6\.2\.json: notes undefined, the record's neighbors\.changelog \{"url":"https:\/\/changelog\.octolab\.org\/maintainer\/v0\.6\.2\/","slogan":"Keeps checkouts\."\}$/m)
  writeFileSync(file, canonical({ ...version, notes: changelog }))
  assert.deepEqual(await findings(), [])
  // notes without a changelog neighbour are a finding too
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical(record))
  assert.ok((await findings()).some((p) => p.startsWith('history/maintainer/v0.6.2.json: notes {')))
  writeFileSync(file, canonical(version))
  // the tag against the file name, another repository, a file that is no version
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.0', repository_id: 1 }))
  writeFileSync(join(dir, 'history/maintainer/notes.txt'), 'x')
  let p = await findings()
  assert.ok(p.includes('history/maintainer/v0.6.1.json: its tag is "v0.6.0", the file name v0.6.1.json'), p.join('\n'))
  assert.ok(p.includes("history/maintainer/v0.6.1.json: repository_id 1, the record's 325270885"), p.join('\n'))
  assert.ok(p.includes('history/maintainer/notes.txt: not a file of a version, <tag>.json'), p.join('\n'))
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  rmSync(join(dir, 'history/maintainer/notes.txt'))
  // a file that #Version refuses
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', listed_at: 'yesterday' }))
  assert.ok((await findings()).length, 'cue vet -d #Version')
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  // a history without its record
  mkdirSync(join(dir, 'history/gone'))
  writeFileSync(join(dir, 'history/gone/v1.0.0.json'), canonical({ ...version, tag: 'v1.0.0' }))
  assert.ok((await findings()).includes('history/gone/: no card catalog/gone/index.json of schema 1; a revocation removes both'))
  rmSync(join(dir, 'history/gone'), { recursive: true })
  // install: the card's for the version the tap holds, null for every other
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', install: record.link.install }))
  p = await findings()
  assert.ok(p.includes('history/maintainer/v0.6.1.json: install [{"id":"brew","command":"brew install --formula octolab/tap/maintainer"}], but the tap holds v0.6.2 and Homebrew installs only that: null'), p.join('\n'))
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', install: null }))
  writeFileSync(file, canonical({ ...version, install: null }))
  p = await findings()
  assert.ok(p.includes('history/maintainer/v0.6.2.json: install null, the card\'s [{"id":"brew","command":"brew install --formula octolab/tap/maintainer"}]: the tap installs v0.6.2'), p.join('\n'))
  writeFileSync(file, canonical(version))
  // install is always judged: null, or exactly the command of the rule of
  // addresses, whatever the version
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', install: [{ id: 'brew', command: 'brew install octolab/tap/maintainer' }] }))
  p = await findings()
  assert.ok(p.includes('history/maintainer/v0.6.1.json: install [{"id":"brew","command":"brew install octolab/tap/maintainer"}], neither null nor [{"id":"brew","command":"brew install --formula octolab/tap/maintainer"}], the command of the rule of addresses for maintainer'), p.join('\n'))
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  // a card without its package file, in a tap; the same without the file of
  // the history's version, install judged all the same
  const formulaText = readFileSync(join(dir, 'Formula/maintainer.rb'))
  rmSync(join(dir, 'Formula/maintainer.rb'))
  writeFileSync(file, canonical({ ...version, install: [{ id: 'brew', command: 'brew install --cask octolab/tap/maintainer' }] }))
  p = await findings()
  assert.ok(p.includes('catalog/maintainer/index.json: no Formula/maintainer.rb or Casks/maintainer.rb; a card goes with its package file, and a revocation keeps the file with the sign'), p.join('\n'))
  assert.ok(p.some((x) => x.startsWith('history/maintainer/v0.6.2.json: install [{"id":"brew","command":"brew install --cask octolab/tap/maintainer"}], neither null nor')), p.join('\n'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), formulaText)
  writeFileSync(file, canonical(version))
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
  // a card whose link names no tap this package knows: any install is named so
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical({ ...record, link: { ...record.link, url: 'https://elsewhere.example/maintainer/' } }))
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical({ ...version, tag: 'v0.6.1', install: record.link.install }))
  p = await findings()
  assert.ok(p.includes(`history/maintainer/v0.6.1.json: install ${JSON.stringify(record.link.install)}, but the card's link names no tap this package knows: null`), p.join('\n'))
  assert.ok(!p.some((x) => x.includes('neither null nor null')))
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical(record))
  rmSync(join(dir, 'history/maintainer/v0.6.1.json'))
  assert.deepEqual(await findings(), [])
  // the link and the facts: those of the rule of addresses and of the package file
  const card = join(dir, 'catalog/maintainer/index.json')
  writeFileSync(card, canonical({ ...record, link: { ...record.link, url: 'https://elsewhere.example/maintainer/' } }))
  assert.ok((await findings()).includes('catalog/maintainer/index.json: link.url "https://elsewhere.example/maintainer/" is not the card of maintainer in the catalog of a tap this package knows'))
  writeFileSync(card, canonical({ ...record, link: { ...record.link, life: record.link.life.slice(0, 2) } }))
  p = await findings()
  assert.ok(p.some((x) => x.startsWith('catalog/maintainer/index.json: the link is not the one the rule of addresses gives for maintainer in octolab/homebrew-tap: {"url":')), p.join('\n'))
  writeFileSync(card, canonical({ ...record, platforms: ['darwin/arm64'], version_command: null }))
  p = await findings()
  assert.ok(p.includes('catalog/maintainer/index.json: platforms ["darwin/arm64"], Formula/maintainer.rb says ["darwin/amd64","darwin/arm64","linux/amd64","linux/arm64"]'), p.join('\n'))
  assert.ok(p.includes('catalog/maintainer/index.json: version_command null, Formula/maintainer.rb says "maintainer version"'), p.join('\n'))
  writeFileSync(card, canonical(record))
  // a card of schema 2, which v0.2.0 to v0.2.2 wrote: refused with the fix, its history left to the fix
  writeFileSync(card, canonical({ ...record, schema: 2, publisher: 'octomation/brew-action@v0.2.2' }))
  p = await findings()
  assert.deepEqual(p.filter((x) => !x.startsWith('history/')), ['catalog/maintainer/index.json: a card of schema 2, which brew-action v0.2.0 to v0.2.2 wrote; the card is schema 1 now, with its link and the facts of its package file: publish maintainer again, or rewrite the cards and the files of the history: brew-action rewrite --hub .'])
  writeFileSync(card, canonical({ schema: 1, name: 'maintainer', repository: 'octomation/maintainer', publisher: 'maintainer' }))
  assert.deepEqual(await findings(), ['catalog/maintainer/index.json: a record of the form brew-action v0.1.0 wrote, which this version does not read: publish maintainer again, or describe writes a derived card in its place'])
  writeFileSync(card, canonical(record))
  // refusals: a package without a card, a card behind its package; a warning: a published card without its file
  rmSync(file)
  cpSync(join(TAP, 'Casks/sushi.rb'), join(dir, 'Casks/sushi.rb'))
  writeFileSync(join(dir, 'Formula/maintainer.rb'), readFileSync(join(dir, 'Formula/maintainer.rb'), 'utf8').replaceAll('0.6.2', '0.6.3'))
  r = catalogCheck(dir)
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /^warning: catalog\/maintainer\/index\.json: version v0\.6\.2 has no file history\/maintainer\/v0\.6\.2\.json; a publication on the new pin writes it$/m)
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

// a field absent on both sides
// agrees; on one side only, or with other values, it differs, derived too
test('the file of a derived record\'s tag agrees with it field by field; an older derived file needs only its minimum', async () => {
  const { dir, record } = published()
  const derived = { ...record, profile: 'derived' }
  writeFileSync(join(dir, 'catalog/maintainer/index.json'), canonical(derived))
  writeFileSync(join(dir, 'history/maintainer/v0.6.2.json'), canonical(versionOf({ repositoryId: record.repository_id, tag: 'v0.6.2', sha: record.sha, publishedAt: record.published_at, slogan: record.slogan, release: record.links.release, profile: 'derived', publisher: record.publisher, pkg: 'formula', install: record.link.install })))
  writeFileSync(join(dir, 'history/maintainer/v0.6.1.json'), canonical(versionOf({ repositoryId: record.repository_id, tag: 'v0.6.1', profile: 'derived', publisher: record.publisher, pkg: 'formula' })))
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
  writeFileSync(join(dir, 'history/maintainer/v0.6.2.json'), canonical(versionOf({ repositoryId: record.repository_id, tag: 'v0.6.2', profile: 'derived', publisher: record.publisher, pkg: 'formula', install: record.link.install })))
  const problems = (await checkCatalog(dir, { cue: () => cue })).problems
  assert.ok(problems.some((p) => p.startsWith('history/maintainer/v0.6.2.json: sha ')), problems.join('\n'))
})

test('check refuses a tap without a catalog site, and a package file whose platforms are not said', async () => {
  const cwd = scratch('working-copy-')
  const formula = readFileSync(join(TAP, 'Formula/maintainer.rb'), 'utf8')
  writeFileSync(join(cwd, 'maintainer.rb'), formula)
  const run = (o) => check({ cwd, repository: 'octomation/maintainer', name: 'maintainer', formula: 'maintainer.rb', ...o }, { sourceClient: replayClient(SNAPSHOTS) })
  let out = await run({ catalog: 'someone/homebrew-tap' })
  assert.ok(out.refusals.includes('catalog-repository someone/homebrew-tap: no catalog site this action knows, and the card carries its link to it; the taps with a site are octolab/homebrew-tap'), out.refusals.join('\n'))
  assert.equal(out.preview.link, null)
  out = await run({ catalog: 'octolab/homebrew-tap' })
  assert.ok(!out.refusals.some((r) => /platforms|catalog site/.test(r)), out.refusals.join('\n'))
  writeFileSync(join(cwd, 'maintainer.rb'), formula.replace(/^\s*url\s.*$/gm, ''))
  out = await run({ catalog: 'octolab/homebrew-tap' })
  assert.ok(out.refusals.some((r) => r.startsWith('the formula of maintainer: its platforms are not said clearly')), out.refusals.join('\n'))
})

test('describe refuses a tap without a catalog site this action knows, and writes nothing', async () => {
  const dir = scratch('tap-nosite-')
  await assert.rejects(
    describe({ dir, catalog: 'someone/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0' }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} }),
    (err) => /^catalog someone\/homebrew-tap: no catalog site this action knows, and a card carries its link to it; the taps with a site are octolab\/homebrew-tap$/.test(err.message),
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
  assert.deepEqual(Object.keys(v061).filter((k) => ['sha', 'listed_at'].includes(k)), [], 'what is not known is left out')
  assert.ok(existsSync(join(dir, 'history/maintainer/v0.5.0.json')))
  assert.ok(!existsSync(join(dir, 'history/pulse')))
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
  // a file already there stays; a second run writes nothing
  writeFileSync(join(dir, 'history/maintainer/v0.5.0.json'), readFileSync(join(dir, 'history/maintainer/v0.5.0.json'), 'utf8'))
  const again = await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0' }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} })
  assert.deepEqual(again.written, [])
  assert.equal(git(dir, 'status', '--porcelain').split('\n').filter((l) => l && !l.includes('catalog/') && !l.includes('history/')).length, 0, 'describe writes the working copy, never commits')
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
  const p = { name: 'hello', kind: 'formula', package: 'dist/homebrew/Formula/hello.rb' }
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
  assert.deepEqual(fromAreas(place(readFileSync(join(ROOT, 'skills/brew-action/workflows/cd.hub.yml'), 'utf8'), 'publish', 'publish', areas({ ...p, serviceOpen: 'hello open' }).publish).text), { name: 'hello', kind: 'formula', package: 'dist/homebrew/Formula/hello.rb', serviceUrl: undefined, serviceOpen: 'hello open' })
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
  const { files, notes } = connect(dir, { name: 'maintainer', serviceOpen: 'maintainer service open' })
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
  assert.equal(workflows(['--dir', dir, '--name', 'hello', '--check'], quiet), 1)
  assert.equal(workflows(['--dir', dir, '--name', 'hello'], quiet), 0)
  assert.deepEqual(readdirSync(join(dir, '.github/workflows')).sort(), ['cd.hub.yml', 'cd.yml', 'ci.hub.yml'])
  assert.equal(workflows(['--dir', dir, '--check'], quiet), 0)
  // a release workflow of its own, a step of brew-action with source-tag
  const other = project({
    '.github/workflows/release.yml': 'on:\n  push:\n    tags: [ "v*" ]\njobs:\n  release:\n    runs-on: x\n    steps:\n      - uses: goreleaser/goreleaser-action@v7\n  check:\n    runs-on: x\n    steps:\n      - uses: octomation/brew-action@v0.1.0\n        with:\n          source-tag: v1\n',
  })
  const r = connect(other, { name: 'hello' })
  const text = r.files.get('.github/workflows/release.yml')
  assert.match(text, /^ {10}tag: v1$/m)
  assert.match(text, /\n\n {2}hub:\n {4}needs: \[ release \]\n/)
  assert.ok(r.notes.some((n) => n.includes('the input source-tag of brew-action is tag since v0.2.0: rewritten')))
  assert.ok(r.notes.some((n) => n.includes('keeps no artifact homebrew')), 'the upload step is proposed')
  write(other, r.files)
  assert.equal(connect(other, {}).files.size, 0)
  // two jobs that release: nothing changed, the edit printed
  const two = project({ '.github/workflows/release.yml': 'on:\n  push:\n    tags: [ "v*" ]\njobs:\n  a:\n    steps:\n      - run: goreleaser release\n  b:\n    steps:\n      - run: gh release create x\n' })
  const t = connect(two, { name: 'hello' })
  assert.ok(!t.files.has('.github/workflows/release.yml'))
  assert.ok(t.notes.some((n) => n.startsWith('the job that releases is not found for sure')))
  // a broken pair of markers changes nothing and exits 2
  const broken = project({ '.github/workflows/cd.hub.yml': '# hub:cd.hub v1 x\njobs:\n  # hub:links begin\n' })
  assert.equal(workflows(['--dir', broken, '--name', 'hello'], quiet), 2)
  assert.throws(() => connect(project({}), {}), /--name/)
})

// ------------------------------------------------------------------ revoke

test('revoke: the names leave PUB_BREW; the sign goes under the class or cask line, once', () => {
  assert.deepEqual(withoutNames('{"a":1,"b":2}', ['a', 'c']), { value: '{"b":2}', gone: ['a'] })
  assert.deepEqual(withoutNames('{}', ['a']), { value: '{}', gone: [] })
  assert.throws(() => withoutNames('{', ['a']), /not JSON/)
  assert.throws(() => withoutNames('[]', ['a']), /not an object/)
  const formula = 'class A < Formula\n  desc "x"\n  disable! date: "2020-01-01", because: :unmaintained\nend\n'
  const once = revokedText(formula, { date: '2026-12-06', reason: 'the owner asked "why"' })
  assert.equal(once, 'class A < Formula\n  disable! date: "2026-12-06", because: "revoked: the owner asked \\"why\\""\n  desc "x"\nend\n')
  assert.ok(isRevoked(once))
  assert.equal(revokedText(once, { date: '2027-01-01', reason: 'again' }), once, 'a second run changes nothing')
  assert.equal(revokedText('cask "a" do\n  app "A.app"\nend\n', { date: '2026-12-06', reason: 'x' }), 'cask "a" do\n  disable! date: "2026-12-06", because: "revoked: x"\n  app "A.app"\nend\n')
  assert.throws(() => revokedText('# nothing\n', { date: 'd', reason: 'r' }), /no class/)
})

test('revoke: a trial run on a clone with a bare origin and a stand-in gh', () => {
  const base = scratch('revoke-')
  const origin = join(base, 'origin.git')
  const seed = join(base, 'seed')
  const hub = join(base, 'hub')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  mkdirSync(seed)
  git(seed, 'init', '-q', '-b', 'main')
  const { dir: tap } = published()
  for (const d of ['Formula', 'catalog', 'history']) cpSync(join(tap, d), join(seed, d), { recursive: true })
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
  writeFileSync(state, JSON.stringify({ name: 'PUB_BREW', value: JSON.stringify({ maintainer: 325270885, sushi: 1 }) }))
  const gh = join(base, 'gh')
  writeFileSync(gh, `#!${process.execPath}\nconst fs = require('node:fs')\nconst a = process.argv.slice(2)\nfs.appendFileSync(${JSON.stringify(join(base, 'gh.log'))}, a.join(' ') + '\\n')\nif (a[0] === 'api' && a[1] === '-X') { const s = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8')); s.value = a[a.indexOf('-f') + 1].slice(6); fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(s)) }\nelse if (a[0] === 'api') process.stdout.write(fs.readFileSync(${JSON.stringify(state)}, 'utf8'))\nelse process.exit(3)\n`)
  chmodSync(gh, 0o755)
  const gitconfig = join(base, 'gitconfig')
  writeFileSync(gitconfig, '[user]\n\tname = t\n\temail = t@t\n[commit]\n\tgpgsign = false\n')
  const env = { PATH: process.env.PATH, HOME: base, GIT_CONFIG_GLOBAL: gitconfig, GIT_CONFIG_NOSYSTEM: '1', BREW_REVOKE_GH: gh }
  const revoke = (...args) => spawnSync(process.execPath, [join(ROOT, 'skills/brew-action/scripts/revoke.mjs'), ...args], { env, encoding: 'utf8' })
  assert.equal(revoke('maintainer').status, 1, 'no reason: usage')
  assert.equal(revoke('--reason', 'x', 'Bad_Name').status, 1)

  // a dry run prints the plan and writes nothing: no variable, no file, no commit
  let r = revoke('maintainer', '--reason', 'the owner asked', '--hub', hub, '--package', ROOT, '--dry-run')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.match(r.stdout, /^PUB_BREW: would remove maintainer: \{"sushi":1\}$/m)
  assert.match(r.stdout, /^would commit:\nchore\(maintainer\): revoke\n\nReason: the owner asked\n\n- catalog\/maintainer\/ removed\n- history\/maintainer\/ removed\n- Formula\/maintainer\.rb: disable!$/m)
  assert.equal(JSON.parse(readFileSync(state, 'utf8')).value, JSON.stringify({ maintainer: 325270885, sushi: 1 }))
  assert.ok(existsSync(join(hub, 'catalog/maintainer')))
  assert.equal(git(hub, 'status', '--porcelain'), '')
  assert.equal(git(hub, 'rev-list', '--count', 'HEAD').trim(), '1')

  r = revoke('--reason', 'the owner asked', '--hub', hub, '--package', ROOT, '--no-push', 'maintainer')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.match(r.stdout, /^PUB_BREW: removed maintainer$/m)
  assert.equal(JSON.parse(readFileSync(state, 'utf8')).value, '{"sushi":1}')
  assert.match(r.stdout, /^OK 1 record\(s\)$/m, 'the check of the tap ran before the commit')
  assert.match(r.stdout, /^1 commit\(s\) not pushed \(--no-push\)$/m)
  assert.ok(!existsSync(join(hub, 'catalog/maintainer')) && !existsSync(join(hub, 'history/maintainer')))
  assert.ok(isRevoked(readFileSync(join(hub, 'Formula/maintainer.rb'), 'utf8')))
  const message = git(hub, 'log', '-1', '--format=%B')
  assert.match(message, /^chore\(maintainer\): revoke\n\nReason: the owner asked\n\n- catalog\/maintainer\/ removed\n- history\/maintainer\/ removed\n- Formula\/maintainer\.rb: disable!\n/)
  assert.equal(git(origin, 'rev-list', '--count', 'main').trim(), '1', 'nothing pushed')

  // the second run finishes it: nothing left to remove, the commit pushed
  r = revoke('--reason', 'the owner asked', '--hub', hub, '--package', ROOT, 'maintainer')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.match(r.stdout, /^PUB_BREW: none of the names is there; nothing to remove$/m)
  assert.match(r.stdout, /^the tap holds nothing of the names to remove$/m)
  assert.match(r.stdout, /^pushed 1 commit\(s\)$/m)
  assert.equal(git(origin, 'rev-list', '--count', 'main').trim(), '2')
  r = revoke('--reason', 'the owner asked', '--hub', hub, '--package', ROOT, 'maintainer')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^nothing to push$/m)
  // a working copy with changes outside the names is refused
  writeFileSync(join(hub, 'notes.txt'), 'x')
  r = revoke('--reason', 'x', '--hub', hub, '--package', ROOT, 'sushi')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /has uncommitted changes outside the names \(notes\.txt\)/)
  rmSync(join(hub, 'notes.txt'))
  // an interrupted run: its own changes are taken and the run goes on
  writeFileSync(join(hub, 'Casks/sushi.rb'), readFileSync(join(hub, 'Casks/sushi.rb'), 'utf8').replace(/^(cask .* do)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: x"'))
  r = revoke('--reason', 'x', '--hub', hub, '--package', ROOT, '--no-push', 'sushi')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /change\(s\) of an interrupted run are taken as they are/)
  assert.match(readFileSync(join(hub, 'Casks/sushi.rb'), 'utf8'), /disable! date: "\d{4}-\d\d-\d\d", because: "revoked: x"/)
  const calls = readFileSync(join(base, 'gh.log'), 'utf8').trim().split('\n')
  assert.ok(calls.every((c) => c.startsWith('api ') && c.includes('orgs/octolab/actions/variables/PUB_BREW')), calls.join('\n'))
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

test('revoke: without the check of the tap nothing changes, PUB_BREW included', async () => {
  const dir = scratch('revoke-nocheck-')
  const log = join(dir, 'gh.log')
  const gh = join(dir, 'gh')
  writeFileSync(gh, `#!/bin/sh\necho "$@" >> ${log}\necho '{"value":"{}"}'\n`)
  chmodSync(gh, 0o755)
  await assert.rejects(revokeMain(['--reason', 'r', '--hub', dir, '--package', join(dir, 'none'), 'x'], { BREW_REVOKE_GH: gh }, { log: () => {} }), /catalog-check\.mjs: not found; nothing changed/)
  assert.ok(!existsSync(log), 'gh was not called')
})

test('place: an area that holds another marker is a broken pair: refused', () => {
  const text = ['jobs:', '  links:', '    steps:', '      # hub:links begin', '      # hub:link:brew v1', '      - run: brew', '      # hub:link:skills v1', '      - run: skills', '      # /hub:link:brew', '      # hub:links end', ''].join('\n')
  assert.throws(() => place(text, 'links', 'link', areas({ name: 'x', kind: 'formula', package: 'dist/homebrew/Formula/x.rb' }).link), /holds the marker # hub:link:skills v1/)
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
  const { files, notes } = connect(dir, { name: 'maintainer' })
  assert.ok(!files.has('.github/workflows/brew.yml'), 'brew.yml stays')
  assert.ok(!files.has('.github/workflows/cd.yml'), 'cd.yml stays')
  assert.ok(notes.some((n) => n.includes('stay as they are until the job hub is in the release workflow')), notes.join('\n'))
})

test('the check of the tap passes over the history of a record of a newer schema', async () => {
  const { dir } = published()
  const rp = join(dir, 'catalog/maintainer/index.json')
  writeFileSync(rp, JSON.stringify({ schema: 3, anything: true }))
  assert.ok(!(await checkCatalog(dir, { cue: () => cue })).problems.some((p) => p.startsWith('history/maintainer/')))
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
  const { files } = connect(dir, { name: 'maintainer' })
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
  const links = join(dir, '..', `changelog-${Date.now()}.json`)
  writeFileSync(links, JSON.stringify({ 325270885: { repository: 'octomation/maintainer', url: 'https://changelog.octolab.org/maintainer/v0.6.2/', slogan: 'Room to breathe' } }))
  const out = await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0', links: [`changelog=${links}`] }, { sourceClient: replayClient(SNAPSHOTS), cue, log: () => {}, warning: () => {} })
  assert.ok(out.written.includes('history/maintainer/v0.6.2.json'))
  assert.deepEqual(json(join(dir, 'history/maintainer/v0.6.2.json')).notes, { url: 'https://changelog.octolab.org/maintainer/v0.6.2/', slogan: 'Room to breathe' })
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
  const links = join(dir, '..', `changelog-again-${Date.now()}.json`)
  writeFileSync(links, JSON.stringify({ 325270885: { repository: 'octomation/maintainer', url: 'https://changelog.octolab.org/maintainer/v0.6.2/', slogan: 'Room to breathe' } }))
  const out = await describe({ dir, catalog: 'octolab/homebrew-tap', publisher: 'octomation/brew-action@v0.2.0', links: [`changelog=${links}`] }, quietly)
  assert.ok(out.written.includes('history/maintainer/v0.6.2.json'))
  const v = json(hp)
  assert.equal(v.listed_at, '2020-01-01T00:00:00Z')
  assert.deepEqual(v.notes, { url: 'https://changelog.octolab.org/maintainer/v0.6.2/', slogan: 'Room to breathe' })
  assert.deepEqual((await checkCatalog(dir, { cue: () => cue })).problems, [])
})

test('connect in the action\'s own repository: its areas call it as uses: ./, elsewhere by the pin', () => {
  const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' })
  // action.yml at the root and the origin octomation/brew-action
  const own = project({ 'action.yml': 'name: brew-action\n', 'README.md': '# x\n' })
  git(own, 'init', '-q')
  git(own, 'remote', 'add', 'origin', 'git@github.com:octomation/brew-action.git')
  assert.equal(ownRepository(own), true)
  const r = connect(own, { name: 'hello' })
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
  const f = connect(fork, { name: 'hello', repository: 'someone/brew-action' })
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
    const r = connect(dir, { name: 'hello' })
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
    write(twin, connect(twin, { name: 'hello', sha: two }).files)
    assert.equal(readFileSync(join(twin, '.github/workflows/cd.hub.yml'), 'utf8'), hub)

    // no network: the tag, a note, and a later run with the network pins the sha
    process.env.BREW_ACTION_REMOTE = join(remote, 'missing')
    const off = project({ 'README.md': '# x\n' })
    const o = connect(off, { name: 'hello' })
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
    const s = connect(own, { name: 'hello', repository: 'octomation/brew-action' })
    write(own, s.files)
    assert.doesNotMatch(readFileSync(join(own, '.github/workflows/cd.hub.yml'), 'utf8'), /octomation\/brew-action@/)
    assert.equal(connect(own, { repository: 'octomation/brew-action' }).files.size, 0)
  } finally {
    process.env.BREW_ACTION_REMOTE = was
  }
})
