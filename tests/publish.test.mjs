// The publication against a fake GitHub over HTTP: the gate, the source
// release with its manifest, the tap's main branch and tags, and every
// decision.

import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'

import { parseRecord, parseTrailers } from '../scripts/hub-kit.mjs'
import { RefusedError, UsageError } from '../scripts/package.mjs'
import { diff, publish } from '../scripts/publish.mjs'
import { ADMITTED, CATALOG, FakeGitHub, read, SHA, SOURCE, TAG, text } from './fake.mjs'

const FORMULA = text('dist/homebrew/Formula/hello.rb')
const CASK = text('dist/homebrew/Casks/hello-app.rb')
const RECORD = text('card/record.json')
const PUBLISHER = 'octomation/brew-action@v0.1.0'

const gh = new FakeGitHub()
await gh.listen()
after(() => gh.close())

const logs = []
const warnings = []
const opts = (o = {}) => ({
  kind: 'formula',
  file: 'dist/homebrew/Formula/hello.rb',
  text: FORMULA,
  name: 'hello',
  sourceTag: TAG,
  callerRepository: SOURCE,
  catalog: CATALOG,
  publisher: PUBLISHER,
  ...o,
})
const deps = () => ({
  ...gh.clients(),
  log: (m) => logs.push(m),
  notice: (m) => logs.push(`notice: ${m}`),
  warning: (m) => warnings.push(m),
  wait: async () => {},
})
const run = (o) => publish(opts(o), deps())
const bump = (t, v) => t.replaceAll('1.2.3', v)
const ASSETS_124 = ['hello_1.2.4_darwin-amd64.tar.gz', 'hello_1.2.4_darwin-arm64.tar.gz', 'hello_1.2.4_linux-amd64.tar.gz', 'hello_1.2.4_linux-arm64.tar.gz']

beforeEach(() => {
  gh.releases.clear()
  gh.sources.clear()
  gh.release(SOURCE, TAG)
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['README.md', Buffer.from('# tap\n')]])
  gh.tags.clear()
  gh.variables = [ADMITTED]
  gh.variablesStatus = 200
  gh.contentLimit = 1_000_000
  gh.moveBeforeCommit = 0
  gh.tagRace = false
  gh.requests.length = 0
  logs.length = 0
  warnings.length = 0
})

test('a new package: one commit with the Formula and its record, then the release tag on it', async () => {
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, true)
  assert.equal(out.name, 'hello')
  assert.equal(out.version, TAG)
  assert.equal(out['catalog-tag'], 'hello--v1.2.3')
  assert.equal(out['catalog-commit'], gh.head().oid)
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid)
  assert.equal(gh.commits.length, 2, 'one commit')
  assert.equal(gh.file('Formula/hello.rb'), FORMULA)
  assert.equal(gh.file('catalog/hello/index.json'), RECORD)
  assert.deepEqual(parseRecord(gh.file('catalog/hello/index.json'), { hub: 'tap' }).errors, [])
  assert.deepEqual(gh.head().files.get('catalog/hello/icon.svg'), read('card/icon.svg'))
  assert.deepEqual(gh.head().files.get('catalog/hello/og.png'), read('card/og.png'))
  assert.equal(gh.file('README.md'), '# tap\n', 'nothing else changes')
  assert.equal(gh.head().message, `chore(hello): publish v1.2.3\n\nSource: ${SOURCE}@${SHA}\nPublisher: ${PUBLISHER}`)
  assert.deepEqual(parseTrailers(gh.head().message), { repository: SOURCE, sha: SHA, publisher: PUBLISHER })
  assert.deepEqual(warnings, [])
})

test('the tokens: the tap token for the tap, the source token for the source', async () => {
  await run()
  const tap = gh.requests.filter((r) => r.url.includes(CATALOG) || r.url === '/graphql')
  assert.ok(tap.length && tap.every((r) => r.authorization === 'Bearer tap-token'))
  const source = gh.requests.filter((r) => r.url.includes(`/repos/${SOURCE}/`))
  assert.ok(source.length && source.every((r) => r.authorization === 'Bearer source-token'))
})

test('the gate comes first: refused before anything is read or written', async () => {
  gh.variables = [{ name: 'PUB_OTHER', value: 'other=o/r' }]
  await assert.rejects(run(), (err) => err instanceof RefusedError && /octolab\/homebrew-tap does not admit hello=octomation\/hello/.test(err.message) && /PUB_HELLO/.test(err.message))
  assert.equal(gh.commits.length, 1)
  assert.ok(gh.requests.every((r) => r.url.includes('/organization-variables')), 'nothing but the gate was read')
  // the value decides, not the name of the variable
  gh.variables = [{ name: 'PUB_HELLO', value: 'hello=someone/else' }]
  await assert.rejects(run(), /does not admit/)
})

test('a token that cannot read the gate fails before anything else is read', async () => {
  for (const status of [401, 403]) {
    gh.requests.length = 0
    gh.variablesStatus = status
    await assert.rejects(run(), (err) => err instanceof RefusedError && new RegExp(`cannot read the organization variables shared with the hub \\(${status}\\)\\. Grant the App the repository permission Variables: read`).test(err.message), String(status))
    assert.ok(gh.requests.every((r) => r.url.includes('/organization-variables')), 'nothing but the gate was read')
  }
  assert.equal(gh.commits.length, 1)
})

test('an unverified gate warns and goes on: another API failure is never a refusal', async () => {
  for (const status of [404, 500]) {
    gh.commits.splice(1)
    gh.tags.clear()
    warnings.length = 0
    gh.variablesStatus = status
    const out = await run()
    assert.equal(out.decision, 'publish', String(status))
    assert.match(warnings[0], /the admission of hello=octomation\/hello to octolab\/homebrew-tap is unverified: .*publishing anyway/)
  }
})

test('a rerun of the same release writes nothing and keeps the tag', async () => {
  await run()
  const commits = gh.commits.length
  const tagged = gh.tags.get('hello--v1.2.3')
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(out.changed, false)
  assert.equal(out['catalog-commit'], gh.head().oid)
  assert.equal(gh.commits.length, commits)
  assert.equal(gh.tags.get('hello--v1.2.3'), tagged)
  assert.ok(logs.some((l) => /already holds this Formula and its record/.test(l)))
})

test('a commit whose tag was lost gets it on the rerun, on the publication commit', async () => {
  await run()
  const published = gh.head().oid
  gh.tags.clear()
  gh.push({ 'Formula/other.rb': 'class Other < Formula\nend\n' }, 'another publisher')
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.tags.get('hello--v1.2.3'), published)
  assert.equal(out['tagged-commit'], published)
})

test('a later render of the same version rewrites the record and never moves the tag', async () => {
  await run()
  const first = gh.head().oid
  const out = await run({ publisher: 'octomation/brew-action@v0.1.1' })
  assert.equal(out.decision, 'publish')
  assert.notEqual(gh.head().oid, first)
  assert.match(gh.file('catalog/hello/index.json'), /"publisher": "octomation\/brew-action@v0\.1\.1"/)
  assert.equal(gh.tags.get('hello--v1.2.3'), first)
  assert.ok(logs.some((l) => /hello--v1\.2\.3 already tags .*; a tag never moves/.test(l)))
})

test('the same release from an older action keeps what the newer one wrote', async () => {
  await run({ publisher: 'octomation/brew-action@v0.2.0' })
  const commits = gh.commits.length
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.ok(logs.some((l) => /written by octomation\/brew-action@v0\.2\.0, newer than octomation\/brew-action@v0\.1\.0/.test(l)))
})

test('a newer release replaces the Formula; an older one is refused as a downgrade', async () => {
  await run()
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  const out = await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  assert.equal(out.decision, 'publish')
  assert.equal(out['catalog-tag'], 'hello--v1.2.4')
  assert.match(gh.file('Formula/hello.rb'), /version "1\.2\.4"/)
  assert.ok(gh.tags.has('hello--v1.2.3') && gh.tags.has('hello--v1.2.4'))
  const commits = gh.commits.length
  await assert.rejects(run(), (err) => err instanceof RefusedError && /holds hello 1\.2\.4, newer than v1\.2\.3; refusing to downgrade it/.test(err.message))
  assert.equal(gh.commits.length, commits)
})

test('GoReleaser’s own push of the same release is adopted: only the record is written', async () => {
  gh.push({ 'Formula/hello.rb': FORMULA }, 'Brew formula update for hello version v1.2.3')
  const pushed = gh.head().oid
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed].sort(), ['catalog/hello/icon.svg', 'catalog/hello/index.json', 'catalog/hello/og.png'])
  assert.match(gh.head().message, /^chore\(hello\): publish v1\.2\.3\n\nSource: /)
  assert.notEqual(gh.head().oid, pushed)
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid, 'the tag names the publication, not the push')
})

test('GoReleaser’s push and no manifest: nothing to write, and its commit is not tagged', async () => {
  gh.release(SOURCE, TAG, { files: {} })
  gh.push({ 'Formula/hello.rb': FORMULA }, 'Brew formula update for hello version v1.2.3')
  const commits = gh.commits.length
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.equal(gh.tags.size, 0)
  assert.equal(out['tagged-commit'], '')
  assert.match(warnings.join('\n'), /holds hello v1\.2\.3, but no publication commit of brew-action wrote it \(.*its headline is "Brew formula update for hello version v1\.2\.3", it has no Publisher trailer of octomation\/brew-action.*\); hello--v1\.2\.3 is not created: it tags publications only/)
})

test('a commit that only looks like a publication is not tagged: GitHub must verify it', async () => {
  await run()
  const files = Object.fromEntries([...gh.head().changed].map((p) => [p, gh.head().files.get(p)]))
  gh.commits.splice(1)
  gh.tags.clear()
  gh.push(files, `chore(hello): publish v1.2.3\n\nSource: ${SOURCE}@${SHA}\nPublisher: ${PUBLISHER}`, { verified: false })
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.tags.size, 0)
  assert.match(warnings.join('\n'), /GitHub does not verify it/)
})

test('an existing tag must name a publication of the same package and version', async () => {
  gh.push({ 'README.md': '# a maintainer’s commit\n' }, 'docs: fix')
  gh.tags.set('hello--v1.2.3', gh.head().oid)
  const commits = gh.commits.length
  await assert.rejects(run(), /hello--v1\.2\.3 already tags a commit that is not a publication of hello v1\.2\.3 by brew-action \([0-9a-f]{12}: its headline is "docs: fix", .*\); a tag never moves, a maintainer has to look at it/)
  assert.equal(gh.commits.length, commits, 'refused before anything is written')
  // the tag of another version names another publication
  gh.tags.clear()
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  gh.tags.set('hello--v1.2.5', gh.tags.get('hello--v1.2.4'))
  gh.release(SOURCE, 'v1.2.5', { assets: ASSETS_124.map((a) => a.replace('1.2.4', '1.2.5')) })
  await assert.rejects(run({ sourceTag: 'v1.2.5', text: bump(FORMULA, '1.2.5') }), /its headline is "chore\(hello\): publish v1\.2\.4"/)
})

test('a package of another repository, or a record of one, is refused', async () => {
  gh.push({ 'Formula/hello.rb': FORMULA.replaceAll('octomation/hello', 'someone/hello') })
  await assert.rejects(run(), /Formula\/hello\.rb installs from someone\/hello, not from the releases of octomation\/hello; set the name input/)
  gh.push({ 'Formula/hello.rb': FORMULA.replace(/url "[^"]+"/, 'url "https://example.com/hello.tar.gz"') })
  await assert.rejects(run(), /installs from elsewhere/)
  gh.push({ 'Formula/hello.rb': null, 'catalog/hello/index.json': RECORD.replace('octomation/hello', 'someone/hello') })
  await assert.rejects(run(), /catalog\/hello\/index\.json describes someone\/hello, not octomation\/hello/)
})

test('a name is either a Formula or a Cask', async () => {
  gh.push({ 'Casks/hello.rb': 'cask "hello" do\nend\n' })
  await assert.rejects(run(), /octolab\/homebrew-tap holds Casks\/hello\.rb: a name is either a Formula or a Cask/)
})

test('a directory where the Formula goes is refused', async () => {
  gh.push({ 'Formula/hello.rb/x': 'x' })
  await assert.rejects(run(), /Formula\/hello\.rb is not a file; a maintainer has to look at it/)
})

test('a Cask goes to Casks/<name>.rb with its record', async () => {
  gh.variables.push({ name: 'PUB_HELLO_APP', value: `hello-app=${SOURCE}` })
  const out = await run({ kind: 'cask', text: CASK, name: 'hello-app', file: 'dist/homebrew/Casks/hello-app.rb' })
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file('Casks/hello-app.rb'), CASK)
  assert.match(gh.file('catalog/hello-app/index.json'), /"name": "hello-app"/)
  assert.equal(gh.tags.get('hello-app--v1.2.3'), gh.head().oid)
})

test('what the package gets wrong is refused before anything is written', async () => {
  gh.variables.push({ name: 'PUB_HELLO_WORLD', value: `hello-world=${SOURCE}` }, { name: 'PUB_HELLO_2', value: 'hello=octomation/other' })
  await assert.rejects(run({ name: 'hello-world' }), /dist\/homebrew\/Formula\/hello\.rb: class Hello does not match the name hello-world/)
  await assert.rejects(run({ text: bump(FORMULA, '1.2.4') }), /version "1\.2\.4" is not the release v1\.2\.3/)
  await assert.rejects(run({ callerRepository: 'octomation/other' }), /no published release v1\.2\.3/)
  gh.release('octomation/other', TAG)
  await assert.rejects(run({ callerRepository: 'octomation/other' }), /does not download from the releases of octomation\/other/)
  gh.release(SOURCE, TAG, { assets: ['checksums.txt'] })
  await assert.rejects(run(), /the release v1\.2\.3 has no asset hello_1\.2\.3_darwin-amd64\.tar\.gz/)
  assert.equal(gh.commits.length, 1)
})

test('a prerelease is refused, by its tag or on GitHub; a draft or no release too', async () => {
  await assert.rejects(run({ sourceTag: 'v1.2.3-rc.1' }), (err) => err instanceof RefusedError && /v1\.2\.3-rc\.1 is a prerelease: the tap takes stable releases only/.test(err.message))
  gh.release(SOURCE, TAG, { prerelease: true })
  await assert.rejects(run(), /GitHub marks the release as a prerelease/)
  gh.release(SOURCE, TAG, { draft: true })
  await assert.rejects(run(), /no published release v1\.2\.3; run the brew job after GoReleaser/)
  gh.releases.clear()
  await assert.rejects(run(), /no published release/)
  assert.equal(gh.commits.length, 1)
})

test('usage errors', async () => {
  await assert.rejects(run({ sourceTag: '1.2.3' }), (err) => err instanceof UsageError && /release tags look like vX\.Y\.Z/.test(err.message))
  await assert.rejects(run({ name: 'Hello' }), UsageError)
  await assert.rejects(run({ callerRepository: 'nope' }), /the caller repository nope is not owner\/name/)
  await assert.rejects(run({ catalog: 'nope' }), /catalog-repository nope is not owner\/name/)
  await assert.rejects(run({ kind: 'bottle' }), /kind must be formula or cask/)
})

test('no manifest: the Formula alone, with a warning', async () => {
  gh.release(SOURCE, TAG, { files: {} })
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed], ['Formula/hello.rb'])
  assert.match(warnings.join('\n'), /octomation\/hello v1\.2\.3 has no \.github\/card\.json: the package is published without a catalog record/)
})

test('an invalid manifest: the Formula alone, a record already there stays', async () => {
  await run()
  const record = gh.file('catalog/hello/index.json')
  gh.release(SOURCE, 'v1.2.4', {
    assets: ASSETS_124,
    files: { '.github/card.json': JSON.stringify({ ...JSON.parse(text('card/card.json')), colour: 'red' }) },
  })
  const out = await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed], ['Formula/hello.rb'])
  assert.equal(gh.file('catalog/hello/index.json'), record)
  assert.match(warnings.join('\n'), /colour is not a field.*the catalog record is not written/)
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124, files: { '.github/card.json': '{' } })
  warnings.length = 0
  await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  assert.match(warnings.join('\n'), /card\.json is not JSON/)
})

test('an icon or a preview that fails its check is left out; the record says so', async () => {
  gh.release(SOURCE, TAG, { files: { ...Object.fromEntries(Object.entries({ '.github/card.json': read('card/card.json') })), 'docs/public/icon.svg': '<svg onload="x()"></svg>' } })
  const out = await run()
  assert.equal(out.decision, 'publish')
  const record = JSON.parse(gh.file('catalog/hello/index.json'))
  assert.equal(record.icon, null)
  assert.equal(record.og, null)
  assert.equal(gh.file('catalog/hello/icon.svg'), null)
  assert.match(warnings.join('\n'), /icon: no event handler attributes; catalog\/hello\/icon\.svg is left out/)
  assert.match(warnings.join('\n'), /og: docs\/public\/og\.png is not a file at v1\.2\.3; catalog\/hello\/og\.png is left out/)
})

test('a record without its icon takes the old icon away in the same commit', async () => {
  await run()
  const card = JSON.parse(text('card/card.json'))
  delete card.icon
  gh.release(SOURCE, 'v1.2.4', {
    assets: ASSETS_124,
    files: { '.github/card.json': JSON.stringify(card), 'docs/public/og.png': read('card/og.png') },
  })
  await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  assert.deepEqual([...gh.head().changed].sort(), ['Formula/hello.rb', 'catalog/hello/icon.svg', 'catalog/hello/index.json'], 'og.png is unchanged')
  assert.equal(gh.file('catalog/hello/icon.svg'), null)
  assert.equal(JSON.parse(gh.file('catalog/hello/index.json')).icon, null)
})

test('a file above the content limit of the contents API is read as a blob', async () => {
  gh.contentLimit = 100
  await run()
  assert.ok(gh.requests.some((r) => /\/git\/blobs\//.test(r.url)))
  assert.deepEqual(gh.head().files.get('catalog/hello/og.png'), read('card/og.png'))
  assert.equal((await run()).decision, 'unchanged')
})

test('a dry run decides and logs the diff, and writes nothing', async () => {
  const out = await run({ dryRun: true })
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, false)
  assert.equal(out['catalog-commit'], '')
  assert.equal(out['catalog-tag'], 'hello--v1.2.3')
  assert.equal(gh.commits.length, 1)
  assert.equal(gh.tags.size, 0)
  assert.ok(logs.some((l) => l.startsWith('Formula/hello.rb:\n+ # typed: false')))
  assert.ok(logs.some((l) => l.startsWith('catalog/hello/og.png: added, ')))
  assert.ok(logs.includes('decision: publish (dry run, nothing written)'))
  await run()
  gh.tags.clear()
  const again = await run({ dryRun: true })
  assert.equal(again.decision, 'unchanged')
  assert.equal(gh.tags.size, 0, 'a dry run tags nothing')
})

test('main moving meanwhile is retried, up to five attempts', async () => {
  gh.moveBeforeCommit = 2
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file('Formula/other.rb'), 'class Other < Formula\nend\n', 'the concurrent commits stay')
  assert.ok(logs.some((l) => /main moved while publishing \(attempt 2\)/.test(l)))
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid)
  gh.commits.splice(1)
  gh.tags.clear()
  gh.moveBeforeCommit = 5
  await assert.rejects(run(), /main of octolab\/homebrew-tap kept moving; 5 attempts failed/)
})

test('a tag another run created meanwhile is kept when it names a publication of the release', async () => {
  gh.tagRace = 'head'
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid)
  assert.ok(logs.some((l) => /hello--v1\.2\.3 was created meanwhile/.test(l)))
  // and fails clearly when it names anything else
  gh.commits.splice(1)
  gh.tags.clear()
  gh.tagRace = 'root'
  await assert.rejects(run(), /hello--v1\.2\.3 already tags a commit that is not a publication of hello v1\.2\.3 by brew-action/)
})

test('diff shows the lines that change', () => {
  assert.equal(diff('a\nb\n', 'a\nc\n'), '  a\n+ c\n- b\n  ')
  assert.equal(diff('', 'x'), '+ x')
})
