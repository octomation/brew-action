// The pieces of the commands on their own: the gate's registry, the facts
// of a package file, the record's bytes and trailers, and the schema
// through cue.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { caveatsAddress, factsOf, inapplicable, kindAgainstFact, serviceOf } from '../scripts/channel.mjs'
import { occupancy } from '../scripts/check.mjs'
import { releaseSource } from '../scripts/describe.mjs'
import { historyPath, notesOf, utc, versionOf } from '../scripts/history.mjs'
import { installOf } from '../scripts/address.mjs'
import { CUE_VERSION, CueError, ensureCue } from '../scripts/cue.mjs'
import { decide, registration, registryOf, sharing, VARIABLE } from '../scripts/gate.mjs'
import { RefusedError } from '../scripts/package.mjs'
import { asciiJSON, canonical, isCard, isNewer, isOldCard, parseTrailers, recordOf, recordPath, releaseTag, sameRecord, trailers } from '../scripts/record.mjs'
import { requireCue, vet } from '../scripts/schema.mjs'
import { scratch, text } from './fake.mjs'

const RECORD = text('record/index.json')
const cue = await ensureCue()

test('PUB_BREW: a JSON object of package name to repository id', () => {
  assert.equal(VARIABLE, 'PUB_BREW')
  assert.deepEqual(registryOf('{"hello": 42}'), { registry: { hello: 42 } })
  assert.deepEqual(registryOf('{}'), { registry: {} })
  for (const value of ['', '{', 'null', '[]', '"x"']) assert.ok(registryOf(value).error, value)
  for (const value of ['{"a": "42"}', '{"a": 0}', '{"a": -1}', '{"a": 1.5}', '{"a": null}']) assert.match(registryOf(value).error, /not a repository id/, value)
  assert.deepEqual(decide({ hello: 42 }, { name: 'hello', repositoryId: 42 }), { admitted: true })
  assert.deepEqual(decide({ hello: 42 }, { name: 'hello', repositoryId: 43 }), { admitted: false, why: 'taken' })
  assert.deepEqual(decide({ hello: 42 }, { name: 'other', repositoryId: 42 }), { admitted: false, why: 'unknown' })
  assert.deepEqual(decide({}, { name: 'constructor', repositoryId: 42 }), { admitted: false, why: 'unknown' }, 'own keys only')
})

test('the command that admits a package reads, writes and reads the registry back', () => {
  const add = registration({ catalog: 'octolab/homebrew-tap', name: 'hello', repository: 'octomation/hello' })
  assert.equal(
    add,
    `id="$(gh api repos/octomation/hello -q .id)" && v="$(gh variable get PUB_BREW --org octolab)" ` +
      `&& v="$(printf '%s' "$v" | jq -ce --arg p hello --argjson id "$id" '. + {($p): $id}')" ` +
      `&& gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null ` +
      `&& gh variable get PUB_BREW --org octolab | jq -e --arg p hello --argjson id "$id" '.[$p] == $id'`,
  )
  assert.doesNotMatch(add, /--visibility|--repos/, 'adding a package keeps the taps the variable is shared with')
  const first = registration({ catalog: 'octolab/homebrew-tap', name: 'hello', repository: 'octomation/hello', first: true })
  assert.match(first, /^gh api orgs\/octolab\/actions\/variables\/PUB_BREW 2>&1 >\/dev\/null \| grep -q 'HTTP 404' && .* v='\{\}' && .*gh variable set PUB_BREW --org octolab --visibility selected --repos homebrew-tap --body "\$v"/, 'created only when the organization has none')
  assert.equal(sharing({ catalog: 'octolab/homebrew-tap' }), 'gh api -X PUT orgs/octolab/actions/variables/PUB_BREW/repositories/$(gh api repos/octolab/homebrew-tap -q .id)')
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

test('the record: the card of schema 1 in the order of the schema, one byte form, compared by value', () => {
  const r = JSON.parse(RECORD)
  const { schema, profile, publisher, project: { name, ...project }, package: pkg, service, platforms, binaries, apps, version_command, macos, link, ...rest } = r
  const core = { ...rest, project }
  const built = recordOf({ profile, publisher, name, core, pkg, service, facts: { platforms, binaries, apps, version_command, macos }, link })
  assert.equal(canonical(built), RECORD)
  assert.deepEqual(Object.keys(built), ['schema', 'profile', 'publisher', 'repository_id', 'repository', 'tag', 'sha', 'published_at', 'slogan', 'links', 'project', 'thumb', 'icon', 'package', 'service', 'platforms', 'binaries', 'apps', 'version_command', 'macos', 'link'])
  assert.equal(schema, 1)
  // the card of v0.2.0 to v0.2.2, the card of v0.1.0, a newer schema
  assert.ok(isCard(r) && !isOldCard(r) && !isNewer(r))
  assert.ok(isOldCard({ ...r, schema: 2, publisher: 'octomation/brew-action@v0.2.1' }) && !isNewer({ ...r, schema: 2, publisher: 'octomation/brew-action@v0.2.1' }))
  assert.ok(isNewer({ schema: 2, publisher: 'octomation/brew-action@v0.3.0' }), 'schema 2 by a later action is a newer schema')
  assert.ok(isNewer({ schema: 3 }))
  assert.ok(!isCard({ schema: 1, name: 'harness', publisher: 'maintainer' }), 'the record of v0.1.0 is no card')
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

test('schema/brew.cue takes the record and refuses what breaks it', () => {
  assert.deepEqual(vet(cue, RECORD), [])
  const r = JSON.parse(RECORD)
  const refused = (change, why) => {
    const problems = vet(cue, canonical(change(structuredClone(r))))
    assert.ok(problems.length, why)
    return problems.join('\n')
  }
  assert.deepEqual(vet(cue, canonical({ ...r, profile: 'derived', tag: 'v1.2.3-rc1', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3-rc1' } })), [], 'a derived record on a pre-release')
  const services = { ...r.link, life: [...r.link.life, { role: 'start', command: 'brew services start octolab/tap/hello' }, { role: 'stop', command: 'brew services stop octolab/tap/hello' }] }
  assert.deepEqual(vet(cue, canonical({ ...r, service: { url: 'http://hello.localhost:8080/', open: 'hello service open' }, link: services })), [])
  assert.deepEqual(vet(cue, canonical({ schema: 3, anything: true })), [], 'a newer schema passes')
  assert.deepEqual(vet(cue, canonical({ schema: 2, publisher: 'octomation/brew-action@v0.3.0' })), [], 'so does schema 2 of a later action')
  assert.match(refused((x) => ({ ...x, schema: 2, publisher: 'octomation/brew-action@v0.2.2' }), 'the card of v0.2.0 to v0.2.2 is no newer schema'), /publisher/)
  assert.match(refused((x) => ({ schema: 1, name: 'hello', publisher: 'maintainer' }), 'the record of v0.1.0 is no card'), /field not allowed|incomplete|required/)
  // the facts and the link, each command of its one form
  const tap = 'octolab/tap/hello'
  assert.deepEqual(vet(cue, canonical({ ...r, service: { url: null, open: null }, link: { ...r.link, life: [...r.link.life, { role: 'start', command: `brew services start ${tap}` }, { role: 'stop', command: `brew services stop ${tap}` }] } })), [], 'a service starts and stops')
  refused((x) => ({ ...x, service: { url: null, open: null } }), 'a service without start and stop')
  refused((x) => ({ ...x, link: { ...x.link, life: [...x.link.life, { role: 'start', command: `brew services start ${tap}` }] } }), 'start without a service')
  refused((x) => ({ ...x, link: { ...x.link, install: [{ id: 'brew', command: `brew install ${tap}` }] } }), 'the kind is explicit')
  refused((x) => ({ ...x, link: { ...x.link, install: [{ id: 'brew', command: `brew install --formula ${tap}; rm -rf ~` }] } }), 'one command and nothing else')
  refused((x) => ({ ...x, link: { ...x.link, install: [{ id: 'brew', command: 'brew install --formula octolab/tap/other' }] } }), 'the card\'s own name')
  refused((x) => ({ ...x, link: { ...x.link, install: [{ id: 'brew', command: `brew install --cask ${tap}` }] } }), 'the card\'s own kind')
  refused((x) => ({ ...x, link: { ...x.link, url: 'https://brew.octolab.org/other/' } }), 'the card\'s own page')
  refused((x) => ({ ...x, link: { ...x.link, life: x.link.life.slice(1) } }), 'upgrade and remove, in this order')
  refused((x) => { delete x.link; return x }, 'a card carries its link')
  refused((x) => ({ ...x, platforms: ['linux/amd64', 'darwin/arm64'] }), 'the platforms sorted')
  refused((x) => ({ ...x, platforms: [] }), 'at least one platform')
  refused((x) => ({ ...x, binaries: ['bin/hello'] }), 'a binary is a name')
  refused((x) => ({ ...x, version_command: 'other --version' }), 'the version command runs a binary of the package')
  refused((x) => ({ ...x, version_command: 'hello; rm -rf ~' }), 'plain arguments')
  refused((x) => ({ ...x, apps: ['Hello.app'] }), 'a Formula has no app')
  refused((x) => ({ ...x, macos: 'Tahoe' }), 'macos is the symbol of Homebrew')
  assert.match(refused((x) => ({ ...x, package: 'cask', apps: [], version_command: null, service: { url: 'http://hello.localhost:8080/', open: null } }), 'a Cask has no service'), /service/)
  assert.match(refused((x) => ({ ...x, extra: 1 }), 'a closed struct'), /extra: field not allowed/)
  assert.match(refused((x) => ({ ...x, tag: 'v1.2.4' }), 'the release link follows the tag'), /links\.release: conflicting values/)
  refused((x) => ({ ...x, project: { ...x.project, name: 'Hello' } }), 'a kebab-case name')
  refused((x) => ({ ...x, project: { ...x.project, about: 'two  spaces' } }), 'one line with single spaces')
  refused((x) => ({ ...x, project: { ...x.project, emoji: 'ab' } }), 'an emoji is no letters')
  refused((x) => ({ ...x, service: { url: 'http://localhost:8080/', open: null } }), 'a service at <name>.localhost')
  refused((x) => ({ ...x, thumb: 'og.png' }), 'the picture is thumb.png')
  refused((x) => ({ ...x, publisher: 'acme/brew-action@v0.2.0' }), 'the publisher is octomation/brew-action')
  refused((x) => ({ ...x, published_at: null, slogan: null, links: { release: null } }), 'a published record has a release')
  refused((x) => ({ ...x, tag: 'v1.2.3-rc1', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3-rc1' } }), 'a published record is stable')
})

test('schema/brew.cue: the neighbours, the open values of the axes', () => {
  const r = JSON.parse(RECORD)
  const ok = (x, why) => assert.deepEqual(vet(cue, canonical(x)), [], why)
  const bad = (x, why) => assert.ok(vet(cue, canonical(x)).length, why)
  const neighbors = {
    install: { url: 'https://install.octolab.org/hello/', install: [{ id: 'curl', command: 'curl -fsSL https://install.octolab.org/hello | sh' }], since: 'v1.2.0' },
    skills: { url: 'https://skills.octolab.org/hello/', skills: ['hello'] },
    vanity: { url: 'https://go.octolab.org/hello', install: [{ id: 'go', command: 'go install go.octolab.org/hello@latest' }] },
    changelog: { url: 'https://changelog.octolab.org/hello/', slogan: 'Says hello.' },
  }
  const with_ = (n) => ({ ...r, neighbors: n })
  ok(with_(neighbors), 'every declared neighbour')
  ok(with_({ skills: { url: 'https://skills.octolab.org/hello/' } }), 'a url alone')
  bad(with_({ brew: { url: 'https://brew.octolab.org/hello/' } }), 'the tap is no neighbour of itself')
  bad(with_({ skills: { skills: ['hello'] } }), 'no url')
  bad(with_({ skills: { url: 'http://skills.octolab.org/hello/' } }), 'not https')
  bad(with_({ skills: { url: 'https://s.example/', skills: [] } }), 'an empty list')
  bad(with_({ changelog: { url: 'https://c.example/', slogan: 'x'.repeat(49) } }), 'a slogan of 49 runes')
  bad(with_({ install: { url: 'https://i.example/', install: [{ id: 'Curl', command: 'x' }] } }), 'a command id is kebab-case')
  // values outside the dictionaries are valid; archived is the flag
  ok({ ...r, project: { ...r.project, kind: 'game', theme: 'fun-stuff', family: 'mine' } }, 'open values')
  bad({ ...r, project: { ...r.project, status: 'archived' } }, 'archived is the flag')
  bad({ ...r, project: { ...r.project, kind: 'Cli' } }, 'kebab-case')
})

test('the file of a version: history/<name>/<tag>.json, schema #Version', () => {
  assert.equal(historyPath('hello', 'v1.2.3'), 'history/hello/v1.2.3.json')
  assert.equal(utc('2026-05-06T07:08:09.123Z'), '2026-05-06T07:08:09Z')
  assert.equal(utc('2026-05-06T10:08:09+03:00'), '2026-05-06T07:08:09Z')
  const neighbors = { changelog: { url: 'https://changelog.octolab.org/hello/', slogan: 'Says hello.' } }
  assert.deepEqual(notesOf(neighbors), neighbors.changelog)
  assert.equal(notesOf({ skills: { url: 'https://s.example/' } }), null)
  assert.equal(notesOf(null), null)
  const published = versionOf({
    repositoryId: 4242, tag: 'v1.2.3', sha: 'c'.repeat(40), publishedAt: '2026-01-02T03:04:05Z', slogan: 'Says hello', release: 'https://github.com/octomation/hello/releases/tag/v1.2.3',
    listedAt: '2026-02-03T04:05:06Z', notes: notesOf(neighbors), profile: 'published', publisher: 'octomation/brew-action@v0.2.0', pkg: 'formula',
    install: installOf('formula', 'hello', 'octolab/homebrew-tap'),
  })
  assert.deepEqual(Object.keys(published), ['schema', 'repository_id', 'tag', 'sha', 'published_at', 'listed_at', 'slogan', 'links', 'notes', 'profile', 'publisher', 'package', 'install'])
  assert.deepEqual(vet(cue, canonical(published), '#Version'), [])
  // derived: what is not known is left out; a version the tap no longer
  // holds installs with nothing
  const derived = versionOf({ repositoryId: 4242, tag: 'v0.1.0-rc.1', listedAt: null, profile: 'derived', publisher: 'octomation/brew-action@v0.2.0', pkg: 'cask' })
  assert.deepEqual(derived, { schema: 1, repository_id: 4242, tag: 'v0.1.0-rc.1', profile: 'derived', publisher: 'octomation/brew-action@v0.2.0', package: 'cask', install: null })
  assert.deepEqual(vet(cue, canonical(derived), '#Version'), [])
  const noRelease = versionOf({ repositoryId: 4242, tag: 'v0.1.0', sha: 'c'.repeat(40), publishedAt: null, slogan: null, release: null, profile: 'derived', publisher: 'octomation/brew-action@v0.2.0', pkg: 'formula' })
  assert.deepEqual(vet(cue, canonical(noRelease), '#Version'), [])
  const refused = (x, why) => assert.ok(vet(cue, canonical(x), '#Version').length, why)
  refused({ ...published, tag: 'v1.2.3-rc.1' }, 'a published file is of a stable tag')
  const { sha, ...noSha } = published
  refused(noSha, 'a published file names its commit')
  refused({ ...noRelease, slogan: 'Says hello' }, 'no release, no slogan')
  refused({ ...published, extra: 1 }, 'a closed struct')
  refused({ ...published, notes: { slogan: 'x' } }, 'notes need a url')
  refused({ ...published, listed_at: '2026-02-03' }, 'a time')
  const { install, ...noInstall } = published
  refused(noInstall, 'install is there, null when the tap cannot install the version')
  refused({ ...published, install: [{ id: 'brew', command: 'brew install --cask octolab/tap/hello' }] }, 'the kind of the file')
  refused({ ...published, install: [{ id: 'brew', command: 'brew install --formula octolab/tap/hello && x' }] }, 'one command')
  refused({ ...published, install: [] }, 'one command or null')
})

test('cue: an override, or a download checked by its sha256, and a failure is a refusal', async () => {
  assert.equal(CUE_VERSION, 'v0.18.0')
  assert.equal(await requireCue({ env: { CUE_BIN: '/opt/cue' } }), '/opt/cue')
  const env = { RUNNER_TEMP: `/nonexistent-${process.pid}`, PATH: '' }
  await assert.rejects(requireCue({ env, fetcher: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) }), (err) => err instanceof RefusedError && /sha256 [0-9a-f]{64} is not the pinned/.test(err.message))
  await assert.rejects(requireCue({ env, fetcher: async () => ({ ok: false, status: 404 }) }), (err) => err instanceof RefusedError && /^downloading cue_v0\.18\.0_.*: 404$/.test(err.message))
})

test('vet: what cue reports, line by line, the schema named schema/brew.cue; a cue that cannot run is a CueError', () => {
  // a fake cue that fails the record the way cue vet does, naming the
  // schema by a path relative to its working directory
  const fake = join(scratch('fake-cue-'), 'cue')
  writeFileSync(fake, '#!/bin/sh\nprintf \'project.about: invalid value:\\n    ../../../a/b/schema/brew.cue:10:3\\n\\n\' >&2\nexit 1\n')
  chmodSync(fake, 0o755)
  assert.deepEqual(vet(fake, RECORD), ['project.about: invalid value:', '    schema/brew.cue:10:3'])
  assert.throws(() => vet(join(scratch('no-cue-'), 'cue'), RECORD), CueError)
})

test('the npm package ships the schema, the check command and its scripts, and nothing else', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  const files = pack.files.map((f) => f.path).sort()
  for (const f of ['schema/brew.cue', 'bin/brew-action.mjs', 'scripts/cli.mjs', 'scripts/cue.mjs', 'package.json']) assert.ok(files.includes(f), f)
  assert.deepEqual(files.filter((f) => !/^(bin|scripts|schema)\//.test(f)).sort(), ['LICENSE', 'README.md', 'package.json'])
})
