// The pieces of the commands on their own: the gate's registry, the facts
// of a package file, the record's bytes and trailers, the link and the
// neighbours, the configuration of the tap, and the contract through cue.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readme } from '../scripts/core.mjs'
import { diagnosticText } from '../scripts/log.mjs'
import { caveatsAddress, factsOf, inapplicable, kindAgainstFact, serviceOf } from '../scripts/channel.mjs'
import { occupancy } from '../scripts/check.mjs'
import { releaseSource } from '../scripts/describe.mjs'
import { historyPath, notesOf, utc, versionOf } from '../scripts/history.mjs'
import { CUE_VERSION, CueError, ensureCue } from '@octolab/hugs/cue'
import { decide, FORM_ERROR, FORM_GUARD, registration, registryOf, sharing, VARIABLE } from '../scripts/gate.mjs'
import { RefusedError } from '../scripts/package.mjs'
import { neighborsOf, refOf } from '../scripts/link.mjs'
import { asciiJSON, canonical, isCard, isFormer, isNewer, parseTrailers, recordOf, recordPath, releaseTag, sameRecord, trailers } from '../scripts/record.mjs'
import { CONTRACT, PACKAGE, requireCue, SCHEMA, vet } from '../scripts/schema.mjs'
import { acceptsOf, CONFIG } from '../scripts/showcase.mjs'
import { ghCommand, HAS_JQ, scratch, text } from './fake.mjs'

const RECORD = text('record/index.json')
const cue = await ensureCue()

test('PUB_BREW: the form {"<repository id>": "owner/repo"}, fail closed', () => {
  assert.equal(VARIABLE, 'PUB_BREW')
  assert.deepEqual(registryOf('{"325270885": "octomation/maintainer"}'), { registry: { 325270885: 'octomation/maintainer' } })
  assert.deepEqual(registryOf('{}'), { registry: {} })
  for (const value of ['', '{', 'secret=1']) assert.equal(registryOf(value).error, 'PUB_BREW is not valid JSON', value)
  for (const value of ['null', '[]', '1', '"x"']) assert.equal(registryOf(value).error, 'PUB_BREW is not a JSON object; the gate is {"<repository id>": "owner/repo"}', value)
  // the earlier form, package name to id, gets a fixed message
  const key = 'PUB_BREW: a key is not a repository id; the gate is {"<repository id>": "owner/repo"}'
  assert.equal(registryOf('{"maintainer": 325270885}').error, key)
  for (const k of ['0', '01', '-1', '1.5', ' 1', '9007199254740993', 'o/r', 'constructor']) assert.equal(registryOf(JSON.stringify({ [k]: 'o/r' })).error, key, k)
  const value = 'PUB_BREW: a value is not an owner/repo string; the gate is {"<repository id>": "owner/repo"}'
  for (const v of [325270885, null, true, ['o/r'], { o: 'r' }, '', 'o', 'o/r/x', 'o/ r', 'https://github.com/o/r']) {
    assert.equal(registryOf(JSON.stringify({ 1: v })).error, value, JSON.stringify(v))
  }
  // no key or value of the registry reaches a message
  for (const v of ['{"secret": 1}', '{"1": "secret"}', '{"1": 7, "secret": "x"}']) assert.ok(!registryOf(v).error.includes('secret'), v)
})

test('PUB_BREW admits by the id alone; the value only brings a warning', () => {
  const registry = { 325270885: 'octomation/maintainer' }
  assert.deepEqual(decide(registry, { repositoryId: 325270885, repository: 'octomation/maintainer' }), { admitted: true, stale: false })
  assert.deepEqual(decide(registry, { repositoryId: 325270885, repository: 'Octomation/Maintainer' }), { admitted: true, stale: false })
  assert.deepEqual(decide(registry, { repositoryId: 325270885, repository: 'octolab/maintainer' }), { admitted: true, stale: true })
  // the value names the caller, but another id is not admitted
  assert.deepEqual(decide(registry, { repositoryId: 7, repository: 'octomation/maintainer' }), { admitted: false })
  assert.deepEqual(decide({}, { repositoryId: 325270885, repository: 'octomation/maintainer' }), { admitted: false })
})

test('the command that admits a repository reads, writes and reads the registry back', () => {
  const add = registration({ catalog: 'octolab/homebrew-tap', repository: 'octomation/hello' })
  assert.equal(
    add,
    `id="$(gh api repos/octomation/hello -q .id)" && v="$(gh variable get PUB_BREW --org octolab)" ` +
      `&& v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r octomation/hello 'if ${FORM_GUARD} then . + {($id): $r} else ${FORM_ERROR} end')" ` +
      `&& gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null ` +
      `&& gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'`,
  )
  assert.equal(FORM_GUARD, 'type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string")')
  assert.equal(FORM_ERROR, 'error("PUB_BREW is not in the form {\\"<repository id>\\": \\"owner/repo\\"}")')
  assert.doesNotMatch(add, /--visibility|--repos/, 'adding a repository keeps the taps the variable is shared with')
  assert.equal(
    registration({ catalog: 'octolab/homebrew-tap', repository: 'octomation/hello', first: true }),
    `gh api orgs/octolab/actions/variables/PUB_BREW 2>&1 >/dev/null | grep -q 'HTTP 404' && id="$(gh api repos/octomation/hello -q .id)" ` +
      `&& v="$(jq -cn --arg id "$id" --arg r octomation/hello '{($id): $r}')" ` +
      `&& gh variable set PUB_BREW --org octolab --visibility selected --repos homebrew-tap --body "$v" ` +
      `&& gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'`,
    'created only when the organization has none',
  )
  assert.equal(sharing({ catalog: 'octolab/homebrew-tap' }), 'gh api -X PUT orgs/octolab/actions/variables/PUB_BREW/repositories/$(gh api repos/octolab/homebrew-tap -q .id)')
})

test('the command that admits a repository runs: it edits only a gate of the form, null and the earlier form stop it', { skip: !HAS_JQ && 'no jq' }, () => {
  const add = registration({ catalog: 'octolab/homebrew-tap', repository: 'octomation/hello' })
  // a good value: the pair is added, the others stay
  let r = ghCommand(add, { value: '{"1": "octopot/sushi"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.value), { 1: 'octopot/sushi', 4242: 'octomation/hello' })
  // again: the value is brought up to date, nothing else changes
  r = ghCommand(add, { value: '{"4242": "octomation/old-hello"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.value), { 4242: 'octomation/hello' })
  // the earlier form, null, other values: stopped before the write
  for (const value of ['{"hello": 4242}', 'null', '[]', '{"4242": 1}', '{"01": "o/r"}']) {
    r = ghCommand(add, { value })
    assert.notEqual(r.status, 0, value)
    assert.equal(r.value, value, `${value}: not written`)
    assert.match(r.stderr, /PUB_BREW is not in the form \{"<repository id>": "owner\/repo"\}/, value)
  }
  // the first one: created only when there is none
  const first = registration({ catalog: 'octolab/homebrew-tap', repository: 'octomation/hello', first: true })
  r = ghCommand(first)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.value), { 4242: 'octomation/hello' })
  r = ghCommand(first, { value: '{"1": "octopot/sushi"}' })
  assert.notEqual(r.status, 0)
  assert.equal(r.value, '{"1": "octopot/sushi"}', 'never overwritten')
})

test('the docs print the commands of the gate as the action does, word for word', () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const c = { catalog: 'octolab/homebrew-tap', repository: 'owner/tool' }
  const add = registration(c)
  // a block of the docs: the line that starts the command and its
  // continuation lines, joined back into one
  const blockOf = (file) => {
    const lines = readFileSync(join(root, file), 'utf8').split('\n')
    const at = lines.findIndex((l) => l.startsWith('id="$(gh api repos/owner/tool -q .id)"'))
    assert.ok(at >= 0, file)
    const out = []
    for (let i = at; ; i++) {
      out.push(lines[i].replace(/^\s+/, '').replace(/ \\$/, ''))
      if (!lines[i].endsWith(' \\')) break
    }
    return out.join(' ')
  }
  for (const file of ['README.md', 'docs/content/docs/index.md']) assert.equal(blockOf(file), add, file)
  const troubleshooting = readFileSync(join(root, 'docs/content/docs/troubleshooting.md'), 'utf8').split('\n')
  assert.ok(troubleshooting.includes(`octolab/homebrew-tap does not admit owner/tool (repository 123456789). The owner admits it: ${add}. Then run the job again.`))
  assert.ok(troubleshooting.includes(
    `octolab/homebrew-tap has no PUB_BREW shared with it, so it admits no repository. The owner of octolab shares the variable with the tap, if the organization has one: ${sharing(c)}; ` +
      `or creates it with the first repository: ${registration({ ...c, first: true })}. Then run the job again.`,
  ))
})

const MAINTAINER = text('tap/maintainer.rb')
const SUSHI = text('tap/sushi.rb')

test('the facts of a package file: the service block, the app, the license, the address in the caveats', () => {
  assert.deepEqual(factsOf(MAINTAINER, 'formula', 'maintainer'), { package: 'formula', service: true, app: false, license: 'MIT', address: null })
  assert.deepEqual(factsOf(SUSHI, 'cask', 'sushi'), { package: 'cask', service: false, app: true, license: null, address: null })
  const formula = 'class Hello < Formula\n  license "MIT"\n  def caveats\n    <<~EOS\n      Open http://other.localhost:1/ or http://hello.localhost:17840/ or http://hello.localhost:2/\n    EOS\n  end\n  # service do\nend\n'
  assert.equal(caveatsAddress(formula, 'hello'), 'http://hello.localhost:17840/', 'the first address of the name')
  assert.equal(factsOf(formula, 'formula', 'hello').service, false, 'a comment is no block')
  assert.equal(caveatsAddress('class A < Formula\n  desc "http://a.localhost:1/"\nend\n', 'a'), null, 'only the caveats count')
  assert.equal(caveatsAddress('class A < Formula\n  def caveats\n    "http://a.localhost:0/"\n  end\nend\n', 'a'), null, 'port 0 is no port')
})

test('the service field and the inputs that do not apply', () => {
  const service = { package: 'formula', service: true, app: false, license: null, address: 'http://a.localhost:1/' }
  assert.equal(serviceOf({ ...service, service: false }), null)
  assert.deepEqual(serviceOf(service), { url: 'http://a.localhost:1/', open: null })
  assert.deepEqual(serviceOf(service, { serviceUrl: 'http://a.localhost:2/', serviceOpen: 'a open' }), { url: 'http://a.localhost:2/', open: 'a open' })
  assert.equal(inapplicable(service, { serviceOpen: 'a open' }), null)
  assert.match(inapplicable({ ...service, service: false }, { serviceOpen: 'a open' }), /^service-open: the Formula has no service block; the input does not apply$/)
  assert.match(inapplicable({ package: 'cask', service: false }, { serviceUrl: 'http://a.localhost:1/' }), /a Cask runs no service/)
})

test('the declared kind against the package, both ways; template and no declaration are not compared', () => {
  const formula = (service) => ({ package: 'formula', service, app: false })
  const cask = (app) => ({ package: 'cask', service: false, app })
  assert.equal(kindAgainstFact('service', formula(true)), null)
  assert.equal(kindAgainstFact('cli', formula(false)), null)
  assert.equal(kindAgainstFact('app', cask(true)), null)
  assert.match(kindAgainstFact('cli', formula(true)), /runs a service/)
  assert.match(kindAgainstFact('service', formula(false)), /has no service block/)
  assert.match(kindAgainstFact('cli', cask(true)), /installs an app/)
  assert.match(kindAgainstFact('app', cask(false)), /installs no app/)
  assert.match(kindAgainstFact('app', formula(false)), /installs no app/)
  for (const kind of [null, undefined, 'template']) assert.equal(kindAgainstFact(kind, formula(true)), null, String(kind))
  assert.equal(kindAgainstFact('cli', null), null, 'no package file')
})

test('describe: one release behind the downloads', () => {
  assert.deepEqual(releaseSource(SUSHI, '0.3.1'), { repository: 'octopot/sushi', tag: 'v0.3.1' })
  assert.deepEqual(releaseSource(MAINTAINER, '0.6.2'), { repository: 'octomation/maintainer', tag: 'v0.6.2' })
  assert.throws(() => releaseSource(MAINTAINER.replace('octomation/maintainer/releases/download/v0.6.2/maintainer_0.6.2_linux-arm64', 'octomation/other/releases/download/v0.6.2/maintainer_0.6.2_linux-arm64'), '0.6.2'), /several releases/)
  assert.throws(() => releaseSource(MAINTAINER.replace(/url "[^"]+"/, 'url "https://example.com/x.tar.gz"'), '0.6.2'), /not one of a GitHub release/)
})

test('check: how full the topics are before a refusal for them', () => {
  assert.deepEqual(occupancy(['go', 'cli'], false), { used: 2, free: 18, short: 0, text: 'topics: 2 of 20 places taken; room for the axes' })
  const full = Array.from({ length: 19 }, (_, i) => `t${i}`)
  assert.equal(occupancy(full, false).short, 1, 'kind and theme need two places, one is free')
  assert.equal(occupancy(full, true).short, 0, 'a template needs no kind')
  assert.equal(occupancy([...full.slice(0, 17), 'kind--cli', 'kind--app', 'theme--x'], false).short, 0, 'a second value gives its place back')
  assert.equal(occupancy([...full.slice(0, 18), 'kind-cli'], false).short, 1, 'kind-cli is no axis since v0.2.0: kind--cli is')
})

test('the record: the card of contract 1 in the order of the contract, one byte form, compared by value', () => {
  const r = JSON.parse(RECORD)
  const { schema, type, profile, written_by: writtenBy, project: { name, ...project }, neighbors, package: pkg, service, platforms, binaries, apps, version_command, macos, ...rest } = r
  const core = { ...rest, project }
  const built = recordOf({ profile, writtenBy, name, core, pkg, service, facts: { platforms, binaries, apps, version_command, macos }, neighbors })
  assert.equal(canonical(built), RECORD)
  assert.deepEqual(Object.keys(built), ['schema', 'type', 'profile', 'repository_id', 'repository', 'tag', 'sha', 'published_at', 'slogan', 'links', 'written_by', 'project', 'neighbors', 'package', 'service', 'platforms', 'binaries', 'apps', 'version_command', 'macos', 'icon', 'thumb'])
  assert.deepEqual([schema, type], [1, 'brew'])
  // the cards of v0.2.0 to v0.2.3 and the record of v0.1.0 are of the former contract; a newer contract is not
  assert.ok(isCard(r) && !isFormer(r) && !isNewer(r))
  const { type: _t, written_by: _w, neighbors: _n, ...former } = r
  for (const old of [
    { ...former, publisher: 'octomation/brew-action@v0.2.3', link: { url: 'https://brew.example.org/hello/' } },
    { ...former, schema: 2, publisher: 'octomation/brew-action@v0.2.1' },
    { schema: 1, name: 'harness', repository: 'lifeosm/harness', publisher: 'octomation/brew-action@v0.1.0' },
  ]) assert.ok(isFormer(old) && !isCard(old) && !isNewer(old), JSON.stringify(old).slice(0, 80))
  assert.ok(isNewer({ ...r, schema: 2 }), 'contract 2 is newer')
  assert.ok(!isCard({ ...r, type: 'skills' }), 'a record of another type is no card of the tap')
  assert.equal(canonical(JSON.parse(RECORD)), RECORD, 'the bytes survive a round trip')
  assert.match(asciiJSON({ about: 'naïve — “quoted” 🪢\u007f' }), /"na\\u00efve \\u2014 \\u201cquoted\\u201d \\ud83e\\udea2\u007f"/, 'ASCII as Python escapes it: DEL stays')
  assert.ok(sameRecord(JSON.parse(RECORD), Object.fromEntries(Object.entries(r).reverse())), 'key order does not count')
  assert.ok(!sameRecord(null, r))
  assert.equal(recordPath('hello'), 'catalog/hello/index.json')
  assert.equal(releaseTag('hello', 'v1.2.3'), 'hello--v1.2.3')
})

test('the trailers of a publication', () => {
  const message = `chore(hello): publish v1.2.3\n\n${trailers({ repository: 'octomation/hello', sha: 'c0ffee0', publisher: 'octomation/brew-action@v0.2.0' }).join('\n')}`
  assert.deepEqual(parseTrailers(message), { repository: 'octomation/hello', sha: 'c0ffee0', publisher: 'octomation/brew-action@v0.2.0' })
  assert.deepEqual(parseTrailers('Brew formula update'), { repository: null, sha: null, publisher: null })
  assert.deepEqual(parseTrailers(null), { repository: null, sha: null, publisher: null })
})

test('the contract (#BrewRecord) takes the record and refuses what breaks it', () => {
  assert.deepEqual(vet(cue, RECORD), [])
  const r = JSON.parse(RECORD)
  const refused = (change, why) => {
    const problems = vet(cue, canonical(change(structuredClone(r))))
    assert.ok(problems.length, why)
    return problems.join('\n')
  }
  assert.deepEqual(vet(cue, canonical({ ...r, profile: 'derived', tag: 'v1.2.3-rc1', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3-rc1' } })), [], 'a derived record on a pre-release')
  assert.deepEqual(vet(cue, canonical({ ...r, service: { url: 'http://hello.localhost:8080/', open: 'hello service open' } })), [])
  assert.deepEqual(vet(cue, canonical({ ...r, service: { url: null, open: null } })), [], 'a service without an address')
  // what the contract before number 1 wrote is refused
  assert.match(refused((x) => ({ ...x, link: { url: 'https://brew.example.org/hello/' } }), 'no link: Hugs makes the page and the commands'), /link: field not allowed/)
  assert.match(refused((x) => ({ ...x, publisher: x.written_by }), 'written_by, not publisher'), /publisher: field not allowed/)
  refused((x) => { delete x.written_by; return x }, 'the writer is named')
  refused((x) => { delete x.type; return x }, 'the type is named')
  refused((x) => ({ ...x, type: 'skills' }), 'a card of the tap is of type brew')
  refused((x) => ({ ...x, schema: 2 }), 'contract 1')
  refused((x) => ({ ...x, written_by: 'someone' }), 'the writer is owner/repo@vX.Y.Z')
  refused((x) => ({ ...x, platforms: ['linux/amd64', 'darwin/arm64'] }), 'the platforms sorted')
  refused((x) => ({ ...x, platforms: [] }), 'at least one platform')
  refused((x) => ({ ...x, binaries: ['bin/hello'] }), 'a binary is a name')
  refused((x) => ({ ...x, version_command: 'other --version' }), 'the version command runs a binary of the package')
  refused((x) => ({ ...x, version_command: 'hello; rm -rf ~' }), 'plain arguments')
  refused((x) => ({ ...x, apps: ['Hello.app'] }), 'a Formula has no app')
  refused((x) => ({ ...x, macos: 'Tahoe' }), 'macos is the symbol of Homebrew')
  assert.match(refused((x) => ({ ...x, package: 'cask', apps: [], version_command: null, service: { url: 'http://hello.localhost:8080/', open: null } }), 'a Cask has no service'), /service/)
  assert.match(refused((x) => ({ ...x, extra: 1 }), 'a closed struct'), /extra: field not allowed/)
  refused((x) => ({ ...x, project: { ...x.project, name: 'Hello' } }), 'a kebab-case name')
  refused((x) => ({ ...x, project: { ...x.project, about: 'two  spaces' } }), 'one line with single spaces')
  refused((x) => ({ ...x, service: { url: 'http://localhost:8080/', open: null } }), 'a service at <name>.localhost')
  refused((x) => ({ ...x, thumb: 'og.png' }), 'the picture is thumb.png')
  refused((x) => ({ ...x, tag: 'v1.2.3-rc1', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3-rc1' } }), 'a published record is stable')
})

test('the contract: the neighbours of the card, the open values of the axes', () => {
  const r = JSON.parse(RECORD)
  const ok = (x, why) => assert.deepEqual(vet(cue, canonical(x)), [], why)
  const bad = (x, why) => assert.ok(vet(cue, canonical(x)).length, why)
  const neighbors = [
    { type: 'install', showcase: 'example/install', name: 'hello', tag: 'v1.2.3', since: 'v1.2.0', platforms: ['darwin/arm64'] },
    { type: 'vanity', showcase: 'example/vanity', name: 'hello', tag: 'v1.2.3', module: 'go.example.org/hello', main_packages: ['go.example.org/hello'] },
    { type: 'skills', showcase: 'example/skills', name: 'hello', tag: 'v1.2.3', skills: ['hello'] },
    { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: 'v1.2.3', notes: null, slogan: 'Says hello' },
  ]
  const with_ = (n) => ({ ...r, neighbors: n })
  ok(with_(neighbors), 'a link of every other type')
  ok(with_([{ type: 'brew', showcase: 'acme/homebrew-tap', name: 'hello', tag: 'v1.2.3', package: 'formula', service: false }]), 'another tap is a neighbour')
  bad(with_([neighbors[2], { ...neighbors[2], skills: ['other'] }]), 'one link of a type into a showcase')
  bad(with_({ skills: { url: 'https://skills.example.org/hello/' } }), 'the neighbours of the former contract')
  bad(with_([{ ...neighbors[2], url: 'https://skills.example.org/hello/' }]), 'no address in a link')
  bad(with_([{ ...neighbors[3], slogan: 'x'.repeat(49) }]), 'a slogan of 49 runes')
  // values outside the dictionaries are valid; archived is the flag
  ok({ ...r, project: { ...r.project, kind: 'game', theme: 'fun-stuff', family: 'mine' } }, 'open values')
  bad({ ...r, project: { ...r.project, status: 'archived' } }, 'archived is the flag')
  bad({ ...r, project: { ...r.project, kind: 'Cli' } }, 'kebab-case')
})

test('the link of the tap: #BrewRef, its service a fact, no address and no command', () => {
  const ref = refOf({ catalog: 'example/homebrew-tap', name: 'hello', tag: 'v1.2.3', kind: 'formula', service: true })
  assert.deepEqual(ref, { type: 'brew', showcase: 'example/homebrew-tap', name: 'hello', tag: 'v1.2.3', package: 'formula', service: true })
  assert.deepEqual(vet(cue, canonical(ref), '#BrewRef'), [])
  assert.deepEqual(refOf({ catalog: 'acme/homebrew-tap', name: 'app', tag: 'v1.0.0', kind: 'cask', service: true }).service, false, 'a Cask runs no service')
  const refused = (x, why) => assert.ok(vet(cue, canonical(x), '#BrewRef').length, why)
  refused({ ...ref, service: null }, 'service is a boolean')
  refused({ ...ref, url: 'https://brew.example.org/hello/' }, 'no address')
  refused({ ...ref, package: 'bottle' }, 'formula or cask')
  refused({ ...ref, showcase: 'homebrew-tap' }, 'owner/repo')
})

test('the neighbours from the input links: the tap itself goes, a pair repeats never, the order of the types', () => {
  const ref = (type, showcase, more = {}) => ({ type, showcase, name: 'hello', tag: 'v1.2.3', ...more })
  const skills = ref('skills', 'example/skills', { skills: ['hello'] })
  const install = ref('install', 'example/install', { since: null, platforms: ['darwin/arm64'] })
  const own = ref('brew', 'example/homebrew-tap', { package: 'formula', service: false })
  const other = ref('brew', 'acme/homebrew-tap', { package: 'formula', service: false })
  const of = (links) => neighborsOf(JSON.stringify(links), { catalog: 'Example/Homebrew-Tap' })
  assert.deepEqual(of([skills, own, other, install]), { neighbors: [install, other, skills], warnings: [], errors: [] })
  assert.deepEqual(of([]), { neighbors: [], warnings: [], errors: [] })
  assert.deepEqual(neighborsOf('', { catalog: 'example/homebrew-tap' }), { neighbors: [], warnings: ['links: none given; the record has no neighbours'], errors: [] })
  assert.deepEqual(neighborsOf('  \n', { catalog: 'example/homebrew-tap' }).neighbors, [])
  assert.deepEqual(of([skills, { ...skills, skills: ['x'] }]).errors, ['links[1]: a second link of skills into example/skills (the first is links[0]); a record keeps one link of a type into a showcase'])
  assert.deepEqual(of([own, { ...own, package: 'cask' }]).errors, [], 'the tap itself goes before pairs are counted')
  assert.deepEqual(of(['x', null]).errors, ['links[0]: not an object, a link of the contract', 'links[1]: not an object, a link of the contract'])
  assert.match(neighborsOf('{"skills": {}}', { catalog: 'example/homebrew-tap' }).errors[0], /not a JSON list/)
  assert.match(neighborsOf('[', { catalog: 'example/homebrew-tap' }).errors[0], /not JSON/)
  // the form is the contract's (#Neighbors), checked by publish and describe with cue
  assert.deepEqual(vet(cue, canonical(of([skills, install]).neighbors), '#Neighbors'), [])
  assert.ok(vet(cue, canonical([{ ...skills, url: 'https://skills.example.org/' }]), '#Neighbors').length, 'an unknown field is no form of the contract')
})

test('the configuration of the tap: hugs.json of type brew and contract 1 or later', () => {
  const of = (value) => acceptsOf(value === null ? null : JSON.stringify(value), { catalog: 'example/homebrew-tap' })
  assert.equal(of({ schema: 1, type: 'brew', site: 'https://brew.example.org' }), null)
  assert.equal(of({ schema: 2, type: 'brew', site: 'https://brew.example.org' }), null, 'a later contract takes this one too')
  assert.match(of(null), /^example\/homebrew-tap has no hugs\.json: it is not a showcase of Hugs/)
  assert.match(of({ schema: 1, type: 'skills', site: 'https://skills.example.org', marketplace: 'x' }), /is a showcase of type "skills", not brew/)
  assert.match(of({ schema: 1, site: 'https://brew.example.org' }), /is a showcase of type null, not brew/)
  assert.match(of({ schema: 0, type: 'brew' }), /accepts contract 0, and this action writes contract 1/)
  assert.match(of({ schema: '1', type: 'brew' }), /names no contract number/)
  assert.match(of([]), /is not a JSON object/)
  assert.match(acceptsOf('{', { catalog: 'example/homebrew-tap' }), /is not JSON/)
  assert.equal(CONFIG, 'hugs.json')
  // the made-up taps of the contract pass the action's own check
  for (const tap of ['example', 'acme']) assert.equal(acceptsOf(text(`hugs/${tap}/homebrew-tap/hugs.json`), { catalog: `${tap}/homebrew-tap` }), null, tap)
})

test('the file of a version: history/<name>/<tag>.json, #BrewVersion', () => {
  assert.equal(historyPath('hello', 'v1.2.3'), 'history/hello/v1.2.3.json')
  assert.equal(utc('2026-05-06T07:08:09.123Z'), '2026-05-06T07:08:09Z')
  assert.equal(utc('2026-05-06T10:08:09+03:00'), '2026-05-06T07:08:09Z')
  const changelog = { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: 'v1.2.3', notes: 'https://hello.example.com/changelog/v1.2.3/', slogan: 'Says hello' }
  assert.deepEqual(notesOf([changelog]), { url: changelog.notes, slogan: 'Says hello' })
  assert.equal(notesOf([{ ...changelog, notes: null }]), null, 'no notes, no url')
  assert.equal(notesOf([{ type: 'skills', showcase: 'example/skills', name: 'hello', tag: 'v1.2.3', skills: ['hello'] }]), null)
  assert.equal(notesOf(null), null)
  const published = versionOf({
    repositoryId: 4242, tag: 'v1.2.3', sha: 'c'.repeat(40), publishedAt: '2026-01-02T03:04:05Z', slogan: 'Says hello', release: 'https://github.com/octomation/hello/releases/tag/v1.2.3',
    listedAt: '2026-02-03T04:05:06Z', notes: notesOf([changelog]), profile: 'published', writtenBy: 'octomation/brew-action@v0.2.4', pkg: 'formula',
  })
  assert.deepEqual(Object.keys(published), ['schema', 'type', 'profile', 'repository_id', 'tag', 'sha', 'published_at', 'listed_at', 'slogan', 'links', 'notes', 'written_by', 'package'])
  assert.deepEqual(vet(cue, canonical(published), '#BrewVersion'), [])
  // derived: what is not known is null
  const derived = versionOf({ repositoryId: 4242, tag: 'v0.1.0-rc.1', listedAt: null, profile: 'derived', writtenBy: 'octomation/brew-action@v0.2.4', pkg: 'cask' })
  assert.deepEqual(derived, { schema: 1, type: 'brew', profile: 'derived', repository_id: 4242, tag: 'v0.1.0-rc.1', sha: null, published_at: null, listed_at: null, slogan: null, links: { release: null }, notes: null, written_by: 'octomation/brew-action@v0.2.4', package: 'cask' })
  assert.deepEqual(vet(cue, canonical(derived), '#BrewVersion'), [])
  const noRelease = versionOf({ repositoryId: 4242, tag: 'v0.1.0', sha: 'c'.repeat(40), profile: 'derived', writtenBy: 'octomation/brew-action@v0.2.4', pkg: 'formula' })
  assert.deepEqual(vet(cue, canonical(noRelease), '#BrewVersion'), [])
  const refused = (x, why) => assert.ok(vet(cue, canonical(x), '#BrewVersion').length, why)
  refused({ ...published, tag: 'v1.2.3-rc.1' }, 'a published file is of a stable tag')
  refused({ ...published, sha: null }, 'a published file names its commit')
  refused({ ...noRelease, slogan: 'Says hello' }, 'no release, no slogan')
  refused({ ...published, extra: 1 }, 'a closed struct')
  refused({ ...published, install: [{ id: 'brew', command: 'brew install --formula octolab/tap/hello' }] }, 'no command in the file of a version')
  refused({ ...published, notes: { slogan: 'x' } }, 'notes need a url')
  refused({ ...published, listed_at: '2026-02-03' }, 'a time')
  const { type, ...noType } = published
  refused(noType, 'the type is named')
})

test('cue: an override, or a download checked by its sha256, and a failure is a refusal', async () => {
  assert.equal(CUE_VERSION, 'v0.18.0')
  assert.equal(await requireCue({ env: { CUE_BIN: '/opt/cue' } }), '/opt/cue')
  const env = { RUNNER_TEMP: `/nonexistent-${process.pid}`, PATH: '' }
  await assert.rejects(requireCue({ env, fetcher: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) }), (err) => err instanceof RefusedError && /sha256 [0-9a-f]{64} is not the pinned/.test(err.message))
  await assert.rejects(requireCue({ env, fetcher: async () => ({ ok: false, status: 404 }) }), (err) => err instanceof RefusedError && /^downloading cue_v0\.18\.0_.*: 404$/.test(err.message))
})

test('vet: what cue reports, line by line, the package named schema/hugs/; a cue that cannot run is a CueError', () => {
  // a fake cue that fails the record the way cue vet does, naming the
  // package by a path relative to its working directory
  const fake = join(scratch('fake-cue-'), 'cue')
  writeFileSync(fake, '#!/bin/sh\nprintf \'project.about: invalid value:\\n    ../../../a/b/schema/hugs/brew.cue:10:3\\n\\n\' >&2\nexit 1\n')
  chmodSync(fake, 0o755)
  assert.deepEqual(vet(fake, RECORD), ['project.about: invalid value:', '    schema/hugs/brew.cue:10:3'])
  assert.throws(() => vet(join(scratch('no-cue-'), 'cue'), RECORD), CueError)
})

test('schema/hugs/ is the package of the contract: its files, package hugs, no file of the action', () => {
  for (const f of PACKAGE) {
    const name = f.slice(SCHEMA.length + 1)
    assert.match(readFileSync(f, 'utf8'), /^package hugs$/m, f)
    assert.deepEqual(readFileSync(new URL('../dist/schema/hugs/' + name, import.meta.url)), readFileSync(f), name)
  }
  assert.equal(CONTRACT, 1)
})

test('the npm package ships the contract, the check command and its scripts, and nothing else', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  const files = pack.files.map((f) => f.path).sort()
  for (const f of ['dist/schema/hugs/brew.cue', 'dist/schema/hugs/core.cue', 'bin/brew-action.mjs', 'dist/bin/brew-action.mjs', 'scripts/catalog-check.mjs', 'dist/scripts/catalog-check.mjs', 'dist/scripts/action.mjs', 'package.json']) assert.ok(files.includes(f), f)
  assert.deepEqual(files.filter((f) => !f.startsWith('dist/') && !['bin/brew-action.mjs', 'scripts/catalog-check.mjs'].includes(f)).sort(), ['LICENSE', 'README.md', 'package.json'])
  assert.ok(!files.includes('scripts/address.mjs') && !files.includes('schema/brew.cue'), 'no table of addresses, no schema of its own')
})

test('a README heading reduced to an empty title explains the Hugs warning', () => {
  const { diagnostics } = readme('# 🎉\n\nA tool.')
  assert.equal(diagnosticText(diagnostics[0]), 'project.title: warning, the heading of README.md is empty after cleaning; the field is null')
})
