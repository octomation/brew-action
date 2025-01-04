// The publication against a fake GitHub over HTTP: the configuration of
// the tap and the gate, the source repository and release, the record of
// contract 1 (profile published) and its neighbours, the tap's main branch
// and tags, and every decision.

import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'

import { admitted, FORM_ERROR, FORM_GUARD } from '../scripts/gate.mjs'
import { RefusedError, UsageError } from '../scripts/package.mjs'
import { publish } from '../scripts/publish.mjs'
import { diff } from '../scripts/tap.mjs'
import { parseTrailers } from '../scripts/record.mjs'
import { ADMITTED, CATALOG, FakeGitHub, gate, ICON, read, REPO, REPOSITORY_ID, SHA, SHOWCASE, SOURCE, TAG, text } from './fake.mjs'

const FORMULA = text('dist/homebrew/Formula/hello.rb')
const CASK = text('dist/homebrew/Casks/hello-app.rb')
const RECORD = text('record/index.json')
const THUMB = read('record/thumb.png')
const PUBLISHER = 'octomation/brew-action@v0.2.0'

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
  repositoryId: String(REPOSITORY_ID),
  catalog: CATALOG,
  publisher: PUBLISHER,
  // what the link jobs of a release workflow give; empty, it is a warning
  links: '[]',
  ...o,
})
const clients = () => {
  const c = gh.clients()
  return { catalogClient: c.catalogClient, sourceClient: c.sourceClient }
}
const deps = (d = {}) => ({
  ...clients(),
  log: (m) => logs.push(m),
  notice: (m) => logs.push(`notice: ${m}`),
  warning: (m) => warnings.push(m),
  wait: async () => {},
  ...d,
})
const run = (o, d) => publish(opts(o), deps(d))
const record = () => JSON.parse(gh.file('catalog/hello/index.json'))
const bump = (t, v) => t.replaceAll('1.2.3', v)
const ASSETS_124 = ['hello_1.2.4_darwin-amd64.tar.gz', 'hello_1.2.4_darwin-arm64.tar.gz', 'hello_1.2.4_linux-amd64.tar.gz', 'hello_1.2.4_linux-arm64.tar.gz']
const tapReads = () => gh.requests.filter((r) => r.url.includes(CATALOG) || r.url === '/graphql')

beforeEach(() => {
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO })
  gh.releases.clear()
  gh.sources.clear()
  gh.release(SOURCE, TAG)
  gh.commits.splice(1)
  gh.commits[0].files = new Map([['README.md', Buffer.from('# tap\n')], ['hugs.json', Buffer.from(SHOWCASE)], ['ownership.yml', Buffer.from('')]])
  gh.tags.clear()
  gh.variables = [ADMITTED]
  gh.variablesStatus = 200
  gh.contentLimit = 1_000_000
  gh.moveBeforeCommit = 0
  gh.concurrentFiles = null
  gh.tagRace = false
  gh.requests.length = 0
  logs.length = 0
  warnings.length = 0
})

test('a new package: one commit with the Formula, its record and picture, then the release tag on it', async () => {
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
  assert.deepEqual(gh.head().files.get('catalog/hello/thumb.png'), THUMB)
  assert.equal(gh.file('catalog/hello/icon.svg'), ICON)
  assert.equal(gh.file('README.md'), '# tap\n', 'nothing else changes')
  assert.equal(gh.head().message, `chore(hello): publish v1.2.3\n\nSource: ${SOURCE}@${SHA}\nPublisher: ${PUBLISHER}`)
  assert.deepEqual(parseTrailers(gh.head().message), { repository: SOURCE, sha: SHA, publisher: PUBLISHER })
  assert.deepEqual(warnings, [])
})

test('ownership.yml: the first publication claims the name in its commit; the file decides, fails closed and is read after the gate', async () => {
  // claimed in the commit of the record, a notice
  await run()
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hello"}\n')
  assert.ok(gh.head().changed.has('ownership.yml'))
  assert.equal(gh.commits.length, 2, 'one commit')
  assert.ok(logs.includes('notice: hello: claimed in ownership.yml for octomation/hello (repository 4242)'), logs.join('\n'))
  // the next publication of its own name leaves the file
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  assert.equal((await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })).decision, 'publish')
  assert.ok(!gh.head().changed.has('ownership.yml'))
  // a line keeps the others sorted; a reservation of another repository refuses
  gh.commits.splice(1)
  gh.tags.clear()
  gh.push({ 'ownership.yml': 'aaa: {"1": "someone/aaa"}\nhello: {"7": "octomation/other"}\nzzz: {"2": "someone/zzz"}\n' }, 'chore: reserve hello')
  const commits = gh.commits.length
  await assert.rejects(run(), (err) => err instanceof RefusedError && err.message === 'hello is held by octomation/other (repository 7) in ownership.yml; choose another name, or a maintainer moves the line')
  gh.push({ 'ownership.yml': 'aaa: {"1": "someone/aaa"}\nzzz: {"2": "someone/zzz"}\n' }, 'chore: free hello')
  assert.equal((await run()).decision, 'publish')
  assert.equal(gh.file('ownership.yml'), 'aaa: {"1": "someone/aaa"}\nhello: {"4242": "octomation/hello"}\nzzz: {"2": "someone/zzz"}\n')
  // missing or broken: refused, nothing written
  gh.release(SOURCE, 'v1.2.5', { assets: ASSETS_124.map((x) => x.replace('1.2.4', '1.2.5')) })
  const next = { sourceTag: 'v1.2.5', text: bump(FORMULA, '1.2.5') }
  const before = gh.commits.length
  for (const [bytes, message] of [
    [null, 'octolab/homebrew-tap: ownership.yml is missing; every showcase holds its names in it'],
    ['hello: {"4242": "octomation/hello"}', 'octolab/homebrew-tap: ownership.yml:1: expected <name>: {"<repository id>": "owner/repo"}'],
    ['zzz: {"2": "someone/zzz"}\nhello: {"4242": "octomation/hello"}\n', 'octolab/homebrew-tap: ownership.yml:2: hello is out of order; lines are sorted by name'],
    ['hello: {"4242": "octomation/hello"}\nhello: {"4242": "octomation/hello"}\n', 'octolab/homebrew-tap: ownership.yml:2: hello appears twice'],
    ['hello: 4242\n', 'octolab/homebrew-tap: ownership.yml:1: expected <name>: {"<repository id>": "owner/repo"}'],
  ]) {
    gh.push({ 'ownership.yml': bytes }, 'by hand')
    await assert.rejects(run(next), (err) => err instanceof RefusedError && err.message === message, String(bytes))
  }
  assert.equal(gh.commits.length, before + 5, 'nothing written but the pushes by hand')
  assert.ok(commits < before)
  // the gate comes first: a repository it does not admit never reads the file
  gh.requests.length = 0
  gh.variables = [gate({ 1: 'octomation/other' })]
  await assert.rejects(run(next), /does not admit octomation\/hello/)
  assert.ok(!gh.requests.some((r) => r.url.includes('ownership.yml')), 'not read before the gate')
})

test('ownership.yml: an older tag claims a name without its line, in the commit of its file of the version', async () => {
  await run()
  gh.push({ 'ownership.yml': '' }, 'by hand: the line lost')
  gh.release(SOURCE, 'v1.2.2', { assets: ASSETS_124.map((x) => x.replace('1.2.4', '1.2.2')) })
  const out = await run({ sourceTag: 'v1.2.2', text: bump(FORMULA, '1.2.2') })
  assert.equal(out.decision, 'history')
  assert.deepEqual([...gh.head().changed].sort(), ['history/hello/v1.2.2.json', 'ownership.yml'])
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hello"}\n')
  // the file of that version there already: the line alone
  gh.push({ 'ownership.yml': 'hello: {"4242": "octomation/hello-old"}\n' }, 'by hand')
  assert.equal((await run({ sourceTag: 'v1.2.2', text: bump(FORMULA, '1.2.2') })).decision, 'history')
  assert.deepEqual([...gh.head().changed], ['ownership.yml'])
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hello"}\n')
  const historyCommits = gh.commits.length
  const secondHistory = await run({ sourceTag: 'v1.2.2', text: bump(FORMULA, '1.2.2') })
  assert.equal(secondHistory.decision, 'unchanged')
  assert.equal(secondHistory.changed, false)
  assert.equal(gh.commits.length, historyCommits, 'unchanged second history replay writes no commit')
  // foreign repository ID on the history-only path refuses clearly and writes nothing
  const other = 'octomation/other'
  gh.repos.set(other, { ...REPO, id: 7, full_name: other })
  gh.variables = [gate({ [REPOSITORY_ID]: SOURCE, 7: other })]
  gh.release(other, 'v1.2.2', { assets: ASSETS_124.map((x) => x.replace('1.2.4', '1.2.2')) })
  await assert.rejects(
    run({ callerRepository: other, repositoryId: '7', sourceTag: 'v1.2.2', text: bump(FORMULA, '1.2.2').replaceAll(SOURCE, other) }),
    (err) => err instanceof RefusedError && err.message === 'hello is held by octomation/hello (repository 4242) in ownership.yml; choose another name, or a maintainer moves the line',
  )
  assert.equal(gh.commits.length, historyCommits, 'foreign history replay writes no commit')
})

test('ownership.yml: replay auto-relabels a stale owner/repo without moving the tag and writes no commit on unchanged second replay', async () => {
  await run()
  const firstTagTarget = gh.tags.get('hello--v1.2.3')
  gh.push({ 'ownership.yml': 'hello: {"4242": "octomation/hello-old"}\n' }, 'by hand: stale label')
  const beforeReplay = gh.commits.length
  const relabelled = await run({ text: null })
  assert.equal(relabelled.decision, 'publish')
  assert.equal(relabelled.changed, true)
  assert.equal(gh.commits.length, beforeReplay + 1)
  assert.deepEqual([...gh.head().changed], ['ownership.yml'])
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hello"}\n')
  assert.equal(gh.tags.get('hello--v1.2.3'), firstTagTarget, 'tag never moves on replay relabel')
  assert.ok(logs.includes('notice: hello: the line of ownership.yml named octomation/hello-old, now octomation/hello (repository 4242); rewritten'))
  // second replay writes no commit
  const afterRelabel = gh.commits.length
  const secondReplay = await run({ text: null })
  assert.equal(secondReplay.decision, 'unchanged')
  assert.equal(secondReplay.changed, false)
  assert.equal(secondReplay['catalog-commit'], '')
  assert.equal(gh.commits.length, afterRelabel, 'unchanged second replay writes no commit')
})

test('the tokens: the tap token for the tap, the source token for the source', async () => {
  await run()
  const tap = tapReads()
  assert.ok(tap.length && tap.every((r) => r.authorization === 'Bearer tap-token'))
  const source = gh.requests.filter((r) => r.url.startsWith(`/repos/${SOURCE}`))
  assert.ok(source.length && source.every((r) => r.authorization === 'Bearer source-token'))
})

test('the configuration of the tap comes first: hugs.json of a tap of contract 1 and later, else nothing is read or written', async () => {
  const showcase = (value) => {
    gh.commits[0].files = new Map([['README.md', Buffer.from('# tap\n')], ['ownership.yml', Buffer.from('')], ...(value === null ? [] : [['hugs.json', Buffer.from(value)]])])
    gh.requests.length = 0
  }
  const refused = async (value, message) => {
    showcase(value)
    await assert.rejects(run(), (err) => err instanceof RefusedError && message.test(err.message), message.source)
    assert.deepEqual(gh.requests.map((r) => r.url.split('?')[0]), [`/repos/${CATALOG}/contents/hugs.json`], 'nothing read but hugs.json')
  }
  await refused(null, /^octolab\/homebrew-tap has no hugs\.json: it is not a showcase of Hugs; its owner adds the configuration of a tap, \{"schema": 1, "type": "brew", "site": "https:\/\/<host>"\}$/)
  await refused(JSON.stringify({ schema: 1, type: 'skills', site: 'https://skills.example.org', marketplace: 'example' }), /^octolab\/homebrew-tap is a showcase of type "skills", not brew: brew-action publishes into a tap; name the tap in catalog-repository$/)
  await refused(JSON.stringify({ schema: 0, type: 'brew', site: 'https://brew.example.org' }), /^octolab\/homebrew-tap accepts contract 0, and this action writes contract 1: the tap moves to a version of Hugs that accepts 1 first$/)
  await refused(JSON.stringify({ type: 'brew', site: 'https://brew.example.org' }), /hugs\.json names no contract number \(schema\)/)
  await refused('{', /hugs\.json is not JSON/)
  await refused('[]', /hugs\.json is not a JSON object/)
  assert.equal(gh.commits.length, 1)
  // a tap that accepts a newer contract takes this one too; the site is not read
  showcase(JSON.stringify({ schema: 2, type: 'brew', site: 'https://brew.acme.example' }))
  assert.equal((await run()).decision, 'publish')
})

test('the gate comes first: refused before the release is read and anything is written', async () => {
  const before = () => gh.requests.every((r) => r.url.includes('/organization-variables') || r.url === `/repos/${SOURCE}` || r.url.startsWith(`/repos/${CATALOG}/contents/hugs.json`))
  // no PUB_BREW at all: the owner starts it with this repository
  gh.variables = [{ name: 'PUB_HELLO', value: `hello=${SOURCE}` }]
  await assert.rejects(run(), (err) => err instanceof RefusedError && /octolab\/homebrew-tap has no PUB_BREW shared with it, so it admits no repository\. The owner of octolab shares the variable with the tap, if the organization has one: gh api -X PUT orgs\/octolab\/actions\/variables\/PUB_BREW\/repositories\/.*; or creates it with the first repository: gh api orgs\/octolab\/actions\/variables\/PUB_BREW .*'\{\(\$id\): \$r\}'.*gh variable set PUB_BREW --org octolab --visibility selected --repos homebrew-tap.*\. Then run the job again\.$/.test(err.message))
  assert.ok(before(), 'nothing but the repository and the gate was read')
  // another repository only: the owner adds this one, by its id
  gh.requests.length = 0
  gh.variables = [gate({ 1: 'octomation/other' })]
  await assert.rejects(run(), (err) => /^octolab\/homebrew-tap does not admit octomation\/hello \(repository 4242\)\. The owner admits it: id="\$\(gh api repos\/octomation\/hello -q \.id\)" && v="\$\(gh variable get PUB_BREW --org octolab\)".*then \. \+ \{\(\$id\): \$r\} else error.*'\.\[\$id\] != null'\. Then run the job again\.$/.test(err.message))
  assert.ok(before(), 'nothing but the repository and the gate was read')
  // the value names the caller, but the key is another id: the id decides
  gh.variables = [gate({ [REPOSITORY_ID + 1]: SOURCE })]
  await assert.rejects(run(), /does not admit octomation\/hello \(repository 4242\)/)
  // a gate of the earlier form, package name to id: a fixed message
  gh.variables = [gate({ hello: REPOSITORY_ID })]
  await assert.rejects(run(), (err) => err.message === 'octolab/homebrew-tap: PUB_BREW: a key is not a repository id; the gate is {"<repository id>": "owner/repo"}; the owner fixes the variable')
  // a registry that is not one
  for (const [value, message] of [
    ['{', 'PUB_BREW is not valid JSON'],
    ['[1]', 'PUB_BREW is not a JSON object; the gate is {"<repository id>": "owner/repo"}'],
    [`{"${REPOSITORY_ID}": ${REPOSITORY_ID}}`, 'PUB_BREW: a value is not an owner/repo string; the gate is {"<repository id>": "owner/repo"}'],
  ]) {
    gh.variables = [{ name: 'PUB_BREW', value }]
    await assert.rejects(run(), (err) => err.message === `octolab/homebrew-tap: ${message}; the owner fixes the variable`, value)
  }
  assert.equal(gh.commits.length, 1)
})

test('the gate admits by the id: a value that no longer names the repository brings a warning to the owner, not a refusal', async () => {
  gh.variables = [gate({ [REPOSITORY_ID]: 'octomation/old-hello' })]
  assert.equal((await run()).decision, 'publish')
  assert.ok(logs.includes('octolab/homebrew-tap admits octomation/hello'), logs.join('\n'))
  assert.ok(!logs.some((l) => l.startsWith('notice: ') && l.includes('PUB_BREW')), 'a warning, not a notice')
  assert.deepEqual(warnings.filter((l) => l.includes('PUB_BREW')), [
    'octolab/homebrew-tap admits octomation/hello by its id, but the value of its key in PUB_BREW does not name octomation/hello; the owner may bring it up to date: ' +
      `id="$(gh api repos/octomation/hello -q .id)" && v="$(gh variable get PUB_BREW --org octolab)" ` +
      `&& v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r octomation/hello 'if ${FORM_GUARD} then . + {($id): $r} else ${FORM_ERROR} end')" ` +
      `&& gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null && gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'`,
  ], 'once')
  // the case of the value is no difference
  logs.length = 0
  warnings.length = 0
  gh.variables = [gate({ [REPOSITORY_ID]: 'Octomation/Hello' })]
  await run()
  assert.ok(!warnings.some((l) => l.includes('PUB_BREW')), warnings.join('\n'))
})

test('one key admits every package of its repository: a Formula and a Cask', async () => {
  assert.deepEqual(JSON.parse(ADMITTED.value), { [REPOSITORY_ID]: SOURCE })
  assert.equal((await run()).decision, 'publish')
  assert.equal((await run({ kind: 'cask', text: CASK, name: 'hello-app', file: 'dist/homebrew/Casks/hello-app.rb' })).decision, 'publish')
  assert.equal(JSON.parse(gh.file('catalog/hello/index.json')).repository_id, REPOSITORY_ID)
  assert.equal(JSON.parse(gh.file('catalog/hello-app/index.json')).repository_id, REPOSITORY_ID)
})

test('a name of the tap belongs to one repository: another admitted repository is refused by the tap, not by the gate', async () => {
  await run()
  const other = 'octomation/other'
  gh.repos.set(other, { ...REPO, id: 7, full_name: other })
  gh.variables = [gate({ [REPOSITORY_ID]: SOURCE, 7: other })]
  gh.release(other, 'v1.2.4', { assets: ASSETS_124 })
  const formula = bump(FORMULA, '1.2.4').replaceAll(SOURCE, other)
  const theirs = { callerRepository: other, repositoryId: '7', sourceTag: 'v1.2.4', text: formula }
  const commits = gh.commits.length
  const byTheTap = (re) => (err) => err instanceof RefusedError && re.test(err.message) && !err.message.includes('PUB_BREW')
  // the first publication claimed the name in ownership.yml: its line decides
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hello"}\n')
  await assert.rejects(run(theirs), byTheTap(/^hello is held by octomation\/hello \(repository 4242\) in ownership\.yml; choose another name, or a maintainer moves the line$/))
  assert.ok(logs.includes('octolab/homebrew-tap admits octomation/other'), 'the gate admitted it')
  // a line removed by hand frees the name, but records of another
  // repository are never claimed over: the tap is inconsistent
  gh.push({ 'ownership.yml': '' }, 'by hand')
  await assert.rejects(run(theirs), byTheTap(/^octolab\/homebrew-tap: catalog\/hello\/index\.json is of repository 4242, and ownership\.yml has no line of hello; the tap is inconsistent, a maintainer fixes it$/))
  gh.push({ 'catalog/hello/index.json': null, 'catalog/hello/thumb.png': null, 'catalog/hello/icon.svg': null }, 'by hand')
  await assert.rejects(run(theirs), byTheTap(/history\/hello\/v1\.2\.3\.json is of repository 4242, and ownership\.yml has no line of hello/))
  // without the history too, the package file of another repository with
  // no line: nothing says whose the name is
  gh.push({ 'history/hello/v1.2.3.json': null }, 'by hand')
  await assert.rejects(run(theirs), byTheTap(/^octolab\/homebrew-tap: Formula\/hello\.rb is in the tap, and neither ownership\.yml nor a card of this repository says whose hello is; the tap is inconsistent, a maintainer fixes it$/))
  // a line of another repository moved there by a maintainer still meets the package file
  gh.push({ 'ownership.yml': 'hello: {"7": "octomation/other"}\n' }, 'by hand')
  await assert.rejects(run(theirs), byTheTap(/Formula\/hello\.rb installs from octomation\/hello/))
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  await assert.rejects(run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') }), byTheTap(/^hello is held by octomation\/other \(repository 7\) in ownership\.yml/))
  assert.equal(gh.commits.length, commits + 4, 'nothing written but the pushes by hand')
})

test('a revoked package stays revoked: its next release, admitted or not, does not bring it back', async () => {
  await run()
  const revoked = FORMULA.replace(/^(class Hello < Formula)$/m, '$1\n  disable! date: "2026-12-06", because: "revoked: the owner asked"')
  assert.notEqual(revoked, FORMULA)
  gh.push({ 'Formula/hello.rb': revoked, 'catalog/hello/index.json': null, 'catalog/hello/thumb.png': null, 'catalog/hello/icon.svg': null, 'history/hello/v1.2.3.json': null }, 'chore(hello): revoke')
  const commits = gh.commits.length
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  gh.release(SOURCE, 'v1.2.2', { assets: ASSETS_124.map((x) => x.replace('1.2.4', '1.2.2')) })
  for (const o of [{ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') }, {}, { sourceTag: 'v1.2.2', text: bump(FORMULA, '1.2.2') }]) {
    await assert.rejects(run(o), (err) => err instanceof RefusedError && err.message === 'hello is revoked in the tap; a maintainer lifts the revocation first', JSON.stringify(o))
  }
  // the sign in a deprecate! over lines is the same
  gh.push({ 'Formula/hello.rb': FORMULA.replace(/^(class Hello < Formula)$/m, '$1\n  deprecate! date: "2026-12-06",\n             because: "revoked: x"') }, 'by hand')
  await assert.rejects(run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') }), /^Error: hello is revoked in the tap/)
  assert.equal(gh.commits.length, commits + 1, 'nothing written')
})

test('a damaged record of the name never lets a publication through', async () => {
  await run()
  const card = gh.file('catalog/hello/index.json')
  const history = gh.file('history/hello/v1.2.3.json')
  const next = { sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') }
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  const commits = gh.commits.length
  // a card that is not JSON, or names no repository_id
  for (const bad of ['{', 'null', '[]', JSON.stringify({ ...JSON.parse(card), repository_id: '4242' }), JSON.stringify({ ...JSON.parse(card), repository_id: 0 })]) {
    gh.push({ 'catalog/hello/index.json': bad }, 'by hand')
    await assert.rejects(run(next), /octolab\/homebrew-tap: catalog\/hello\/index\.json (is not a JSON object|names no repository_id of a repository); a maintainer has to look at it/, bad.slice(0, 40))
  }
  // without a card, any file of the history that is not of this
  // repository, or not readable
  gh.push({ 'catalog/hello/index.json': null }, 'by hand')
  for (const [file, bytes, message] of [
    ['history/hello/v1.0.0.json', '{', /history\/hello\/v1\.0\.0\.json names no repository_id of a repository/],
    ['history/hello/v1.0.0.json', JSON.stringify({ ...JSON.parse(history), tag: 'v1.0.0', repository_id: 1 }), /^Error: octolab\/homebrew-tap: history\/hello\/v1\.0\.0\.json: repository 1 does not hold hello; ownership\.yml gives it to octomation\/hello \(4242\)$/],
    ['history/hello/notes.txt', 'x', /history\/hello\/notes\.txt is not a file of a version/],
  ]) {
    gh.push({ [file]: bytes }, 'by hand')
    await assert.rejects(run(next), message)
    gh.push({ [file]: null }, 'by hand')
  }
  gh.push({ 'catalog/hello/index.json': card }, 'by hand')
  // an older tag needs the card of the line's repository
  gh.push({ 'catalog/hello/index.json': JSON.stringify({ ...JSON.parse(card), repository_id: 1 }) }, 'by hand')
  gh.release(SOURCE, 'v1.2.2', { assets: ASSETS_124.map((x) => x.replace('1.2.4', '1.2.2')) })
  await assert.rejects(run({ sourceTag: 'v1.2.2', text: bump(FORMULA, '1.2.2') }), /catalog\/hello\/index\.json: repository 1 does not hold hello; ownership\.yml gives it to octomation\/hello \(4242\)/)
  assert.equal(gh.commits.length, commits + 14, 'nothing written but the pushes by hand')
})

test('a package file without a card is taken over only from its own releases', async () => {
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.2').replaceAll(SOURCE, 'someone/hello') }, 'by hand')
  // no line and no card: the tap is inconsistent
  await assert.rejects(run(), new RegExp('^Error: octolab/homebrew-tap: Formula/hello\\.rb is in the tap, and neither ownership\\.yml nor a card of this repository says whose hello is; the tap is inconsistent, a maintainer fixes it$'))
  // a line of this repository: the file still installs from another one
  gh.push({ 'ownership.yml': 'hello: {"4242": "octomation/hello"}\n' }, 'by hand')
  await assert.rejects(run(), /Formula\/hello\.rb installs from someone\/hello, not from the releases of octomation\/hello/)
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.2') }, 'by hand')
  assert.equal((await run()).decision, 'publish')
})

test('the gate fails closed: a token that cannot read it, or any failure to read it, refuses', async () => {
  for (const [status, message] of [
    [401, /the token cannot read the organization variables shared with it \(401\); grant the App the repository permission Variables: read/],
    [403, /\(403\); grant the App the repository permission Variables: read and mint the token without permission-\* inputs/],
    [404, /the organization variables are not readable \(404\); install the App on it/],
    [500, /the organization variables could not be read \(500\); run the job again/],
  ]) {
    gh.requests.length = 0
    gh.variablesStatus = status
    await assert.rejects(run(), (err) => err instanceof RefusedError && message.test(err.message), String(status))
    assert.ok(tapReads().every((r) => r.url.includes('/organization-variables') || r.url.startsWith(`/repos/${CATALOG}/contents/hugs.json`)), 'nothing of the tap but its configuration and the gate was read')
  }
  assert.equal(gh.commits.length, 1)
  // network error with no HTTP status fails closed
  const noResponse = await admitted({
    rest: async () => { throw new Error('ECONNRESET') },
    catalog: CATALOG,
    repository: SOURCE,
    repositoryId: REPOSITORY_ID,
  })
  assert.deepEqual(noResponse, {
    status: 'refused',
    reason: 'octolab/homebrew-tap: the organization variables could not be read (no response); run the job again',
  })
})

test('the repository is read by its id: another id than the workflow’s is refused', async () => {
  await assert.rejects(run({ repositoryId: '1' }), /octomation\/hello has id 4242, but the workflow runs in repository 1/)
  gh.repos.clear()
  await assert.rejects(run(), /octomation\/hello: the repository is not readable with the github-token/)
  assert.equal(gh.commits.length, 1)
})

test('a renamed repository keeps its id: it stays admitted and takes over its package', async () => {
  await run()
  const renamed = 'octomation/hi'
  gh.repos.set(renamed, { ...REPO, full_name: renamed })
  gh.release(renamed, 'v1.2.4', { assets: ASSETS_124 })
  const formula = bump(FORMULA, '1.2.4').replaceAll(SOURCE, renamed)
  const out = await run({ callerRepository: renamed, sourceTag: 'v1.2.4', text: formula })
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file('Formula/hello.rb'), formula)
  assert.equal(record().repository, renamed)
  assert.equal(record().repository_id, REPOSITORY_ID)
  // the label of the line follows the rename in the same commit, a notice
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hi"}\n')
  assert.ok(gh.head().changed.has('ownership.yml'))
  assert.ok(logs.includes('notice: hello: the line of ownership.yml named octomation/hello, now octomation/hi (repository 4242); rewritten'), logs.join('\n'))
  assert.ok(!warnings.some((w) => w.includes('ownership.yml')), 'a stale label is no warning: it fixes itself')
  // the release before the rename is still its own: a rerun keeps its tag
  gh.release(renamed, TAG)
  gh.tags.delete('hello--v1.2.4')
  const again = await run({ callerRepository: renamed, sourceTag: 'v1.2.4', text: formula })
  assert.equal(again.decision, 'unchanged')
  assert.equal(gh.tags.get('hello--v1.2.4'), gh.head().oid)
  // another repository under the old name is not the same one
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, id: REPOSITORY_ID + 1 })
  gh.variables = [gate({ [REPOSITORY_ID + 1]: SOURCE })]
  gh.release(SOURCE, 'v1.2.5', { assets: ASSETS_124.map((x) => x.replace('1.2.4', '1.2.5')) })
  const other = { sourceTag: 'v1.2.5', text: bump(FORMULA, '1.2.5'), repositoryId: String(REPOSITORY_ID + 1) }
  await assert.rejects(run(other), /^Error: hello is held by octomation\/hi \(repository 4242\) in ownership\.yml; choose another name, or a maintainer moves the line$/)
})

test('a repository renamed before its first record: GitHub’s redirect of the former name tells it is the same one', async () => {
  const former = 'octomation/old-hello'
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.2').replaceAll(SOURCE, former) }, 'Brew formula update for hello version v1.2.2')
  await assert.rejects(run(), /Formula\/hello\.rb is in the tap, and neither ownership\.yml nor a card of this repository says whose hello is/)
  gh.repos.set(former, REPO)
  assert.equal((await run()).decision, 'publish')
  assert.equal(gh.file('Formula/hello.rb'), FORMULA)
  gh.repos.set(former, { ...REPO, id: REPOSITORY_ID + 1 })
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.2').replaceAll(SOURCE, former) }, 'by hand')
  await assert.rejects(run(), /installs from octomation\/old-hello/, 'another repository under the former name, past the line of this one')
})

test('the gate reads every page of the organization variables', async () => {
  gh.variables = [...Array.from({ length: 35 }, (_, i) => ({ name: `OTHER_${i}`, value: 'x' })), ADMITTED]
  assert.equal((await run()).decision, 'publish')
  assert.ok(gh.requests.some((r) => /organization-variables\?per_page=30&page=2/.test(r.url)))
})

test('the commit of the release is the one its tag points to, through the tag', async () => {
  gh.release(SOURCE, TAG, { annotated: true })
  assert.equal((await run()).decision, 'publish')
  assert.equal(parseTrailers(gh.head().message).sha, SHA)
  gh.commits.splice(1)
  gh.tags.clear()
  await assert.rejects(run({ sourceSha: 'f'.repeat(40) }), new RegExp(`octomation/hello v1\\.2\\.3 points at ${SHA}, but the workflow runs on f{40}`))
  assert.equal(gh.commits.length, 1)
})

test('a rerun of the same release writes nothing and keeps the tag', async () => {
  await run()
  const commits = gh.commits.length
  const tagged = gh.tags.get('hello--v1.2.3')
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(out.changed, false)
  assert.equal(out['catalog-commit'], '', 'no commit, no catalog-commit')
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

test('a new description rewrites the record of the same release and never moves the tag', async () => {
  await run()
  const first = gh.head().oid
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, description: '👋 Prints its version, and more.' })
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed], ['catalog/hello/index.json'])
  assert.equal(record().project.about, 'Prints its version, and more.')
  assert.equal(gh.tags.get('hello--v1.2.3'), first)
  assert.ok(logs.some((l) => /hello--v1\.2\.3 already tags .*; a tag never moves/.test(l)))
})

test('a newer action’s record of an older release does not keep this one from being recorded', async () => {
  gh.push({ 'Formula/hello.rb': FORMULA, 'catalog/hello/index.json': RECORD.replaceAll('v1.2.3', 'v1.2.2').replace('@v0.2.0', '@v0.2.1') }, 'by hand')
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file('catalog/hello/index.json'), RECORD)
})

test('a later action rewrites the record; the same release from an older one keeps it', async () => {
  await run()
  const out = await run({ publisher: 'octomation/brew-action@v0.2.1' })
  assert.equal(out.decision, 'publish')
  assert.equal(record().written_by, 'octomation/brew-action@v0.2.1')
  const commits = gh.commits.length
  const again = await run()
  assert.equal(again.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.ok(logs.some((l) => /written by octomation\/brew-action@v0\.2\.1, newer than octomation\/brew-action@v0\.2\.0/.test(l)))
})

test('a newer release replaces the Formula and the record; an older one writes only its history file', async () => {
  await run()
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  const out = await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  assert.equal(out.decision, 'publish')
  assert.equal(out['catalog-tag'], 'hello--v1.2.4')
  assert.match(gh.file('Formula/hello.rb'), /version "1\.2\.4"/)
  assert.equal(record().tag, 'v1.2.4')
  assert.equal(record().links.release, 'https://github.com/octomation/hello/releases/tag/v1.2.4')
  assert.deepEqual([...gh.head().changed].sort(), ['Formula/hello.rb', 'catalog/hello/index.json', 'history/hello/v1.2.4.json'], 'the same picture stays, and the file of the replaced version too')
  assert.ok(gh.tags.has('hello--v1.2.3') && gh.tags.has('hello--v1.2.4'))
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.4.json')).tag, 'v1.2.4')
  // the older release: its file is there, nothing to do
  const commits = gh.commits.length
  const older = await run()
  assert.equal(older.decision, 'unchanged')
  assert.equal(older['catalog-tag'], '')
  assert.equal(gh.commits.length, commits)
  // without its file: that file only, in a commit of its own, no tag
  gh.push({ 'history/hello/v1.2.3.json': null }, 'by hand')
  const listedAt = JSON.parse(gh.commits.at(-2).files.get('history/hello/v1.2.3.json')).listed_at
  const tags = new Map(gh.tags)
  const again = await run()
  assert.equal(again.decision, 'history')
  assert.equal(again.changed, true)
  assert.deepEqual([...gh.head().changed], ['history/hello/v1.2.3.json'])
  assert.match(gh.head().message, /^chore\(hello\): record v1\.2\.3\n\nSource: octomation\/hello@c0ffee0{33}1\nPublisher: /)
  assert.match(gh.file('Formula/hello.rb'), /version "1\.2\.4"/)
  assert.equal(record().tag, 'v1.2.4')
  assert.deepEqual(gh.tags, tags, 'the tags stay')
  const file = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.equal(file.tag, 'v1.2.3')
  assert.equal(file.listed_at, '2026-02-03T04:05:06Z', 'written anew, listed_at is the date of the tap’s tag')
  assert.ok(listedAt)
  // a meanwhile newer package does not touch the record of an older tag either
  assert.equal((await run()).decision, 'unchanged')
})

test('the history file: listed_at stays as first written, a file of another repository or commit is refused', async () => {
  const now = () => new Date('2026-05-06T07:08:09.123Z')
  await run({}, { now })
  const first = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.deepEqual(first, {
    schema: 1, type: 'brew', profile: 'published', repository_id: REPOSITORY_ID, tag: TAG, sha: SHA, published_at: '2026-01-02T03:04:05Z', listed_at: '2026-05-06T07:08:09Z',
    slogan: 'Says hello', links: { release: 'https://github.com/octomation/hello/releases/tag/v1.2.3' }, notes: null, written_by: PUBLISHER, package: 'formula',
  })
  // a new description rewrites the record; the file of the version keeps its listed_at
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, description: '👋 Prints its version, politely.' })
  const changelog = { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: TAG, notes: 'https://hello.example.com/changelog/v1.2.3/', slogan: 'Says hello' }
  await run({ links: JSON.stringify([changelog]) }, { now: () => new Date('2027-01-01T00:00:00Z') })
  const second = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.equal(second.listed_at, first.listed_at)
  assert.deepEqual(second.notes, { url: 'https://hello.example.com/changelog/v1.2.3/', slogan: 'Says hello' })
  assert.deepEqual(record().neighbors, [changelog])
  const commits = gh.commits.length
  gh.push({ 'history/hello/v1.2.3.json': JSON.stringify({ ...first, repository_id: 1 }) })
  await assert.rejects(run(), /history\/hello\/v1\.2\.3\.json: repository 1 does not hold hello; ownership\.yml gives it to octomation\/hello \(4242\)/)
  gh.push({ 'history/hello/v1.2.3.json': JSON.stringify({ ...first, sha: 'f'.repeat(40) }) })
  await assert.rejects(run(), /history\/hello\/v1\.2\.3\.json names f{40}, but v1\.2\.3 points at c0ffee0{33}1; a version never changes its commit/)
  assert.equal(gh.commits.length, commits + 2, 'nothing written')
})

test('without the package file the tap’s of the same version is taken; another content of it is refused', async () => {
  await assert.rejects(run({ text: null }), /no Formula of v1\.2\.3: the artifact of the release run is not here and octolab\/homebrew-tap has no Formula\/hello\.rb; publish from the release run/)
  await run()
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, description: '👋 Prints its version, politely.' })
  const out = await run({ text: null })
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed], ['catalog/hello/index.json'])
  assert.equal(gh.file('Formula/hello.rb'), FORMULA)
  // a newer release without its artifact: the tap holds another version
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  await assert.rejects(run({ sourceTag: 'v1.2.4', text: null }), /no Formula of v1\.2\.4: the artifact of the release run is not here, and octolab\/homebrew-tap holds Formula\/hello\.rb of 1\.2\.3; publish from the release run/)
  const commits = gh.commits.length
  await assert.rejects(run({ text: FORMULA.replace('Prints', 'Says') }), /holds Formula\/hello\.rb of v1\.2\.3 with other content: the artifact of a version never changes/)
  assert.equal(gh.commits.length, commits)
})

test('an empty tag is the latest stable release of the repository, not the highest tag', async () => {
  gh.release(SOURCE, 'v1.2.2')
  gh.release(SOURCE, 'v1.4.0', { prerelease: true })
  gh.release(SOURCE, 'v1.5.0', { draft: true })
  // a tag whose release workflow failed: no release, so not the one
  gh.sourceTags.set(SOURCE.toLowerCase(), ['v1.3.0', 'v1.10.0-rc.1', 'v1.2.10-beta', 'nightly', 'v0.9.9'])
  const out = await run({ sourceTag: '' })
  assert.equal(out.version, TAG)
  assert.ok(logs.includes('tag: empty input, the latest stable release of octomation/hello is v1.2.3'))
  gh.releases.clear()
  gh.sourceTags.set(SOURCE.toLowerCase(), ['nightly', 'v2.0.0-rc.1', 'v3.0.0'])
  await assert.rejects(run({ sourceTag: '' }), (err) => err instanceof RefusedError && /octomation\/hello has no stable vX\.Y\.Z release to publish again/.test(err.message))
  gh.sourceTags.clear()
})

test('GoReleaser’s own push of the same release is adopted: only the record is written', async () => {
  gh.push({ 'Formula/hello.rb': FORMULA }, 'Brew formula update for hello version v1.2.3')
  const pushed = gh.head().oid
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed].sort(), ['catalog/hello/icon.svg', 'catalog/hello/index.json', 'catalog/hello/thumb.png', 'history/hello/v1.2.3.json', 'ownership.yml'])
  assert.match(gh.head().message, /^chore\(hello\): publish v1\.2\.3\n\nSource: /)
  assert.notEqual(gh.head().oid, pushed)
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid, 'the tag names the publication, not the push')
})

test('what another commit wrote already is not tagged: it tags publications only', async () => {
  await run()
  const files = Object.fromEntries([...gh.head().changed].map((p) => [p, gh.head().files.get(p)]))
  gh.commits.splice(1)
  gh.tags.clear()
  warnings.length = 0
  gh.push(files, 'docs(catalog): hello by hand')
  const commits = gh.commits.length
  const out = await run()
  assert.equal(out.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  assert.equal(gh.tags.size, 0)
  assert.equal(out['tagged-commit'], '')
  assert.match(warnings.join('\n'), /holds hello v1\.2\.3, but no publication commit of brew-action wrote it \(.*its headline is "docs\(catalog\): hello by hand", it has no Publisher trailer of octomation\/brew-action.*\); hello--v1\.2\.3 is not created: it tags publications only/)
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
  // an older version there: the same version with other content is refused before
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.2').replaceAll('octomation/hello', 'someone/hello') })
  await assert.rejects(run(), /Formula\/hello\.rb is in the tap, and neither ownership\.yml nor a card of this repository says whose hello is/)
  gh.push({ 'ownership.yml': 'hello: {"4242": "octomation/hello"}\n' })
  await assert.rejects(run(), /Formula\/hello\.rb installs from someone\/hello, not from the releases of octomation\/hello; set the name input/)
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.2').replace(/url "[^"]+"/, 'url "https://example.com/hello.tar.gz"') })
  await assert.rejects(run(), /installs from elsewhere/)
  gh.push({ 'ownership.yml': '' })
  // a record of another repository without a line: the first publication
  // does not claim over it
  gh.push({ 'Formula/hello.rb': null, 'catalog/hello/index.json': RECORD.replace('"repository_id": 4242', '"repository_id": 1').replaceAll('octomation/hello', 'someone/hello') })
  await assert.rejects(run(), /^Error: octolab\/homebrew-tap: catalog\/hello\/index\.json is of repository 1, and ownership\.yml has no line of hello; the tap is inconsistent, a maintainer fixes it$/)
  // a record of brew-action v0.1.0 names its repository by name only: no claim over it either
  gh.push({ 'catalog/hello/index.json': JSON.stringify({ schema: 1, name: 'hello', repository: 'someone/hello' }) })
  await assert.rejects(run(), /catalog\/hello\/index\.json is of a repository named only by name, and ownership\.yml has no line of hello/)
  // with the line of another repository, the line decides
  gh.push({ 'ownership.yml': 'hello: {"1": "someone/hello"}\n' })
  await assert.rejects(run(), /^Error: hello is held by someone\/hello \(repository 1\) in ownership\.yml/)
})

test('a name is either a Formula or a Cask', async () => {
  gh.push({ 'Casks/hello.rb': 'cask "hello" do\nend\n' })
  // no line: a Cask that installs from nowhere says nothing of whose it is
  await assert.rejects(run(), /Casks\/hello\.rb is in the tap, and neither ownership\.yml nor a card of this repository says whose hello is/)
  gh.push({ 'ownership.yml': 'hello: {"4242": "octomation/hello"}\n' })
  await assert.rejects(run(), /octolab\/homebrew-tap holds Casks\/hello\.rb: a name is either a Formula or a Cask/)
})

test('a directory where the Formula goes is refused', async () => {
  gh.push({ 'Formula/hello.rb/x': 'x' })
  await assert.rejects(run(), /Formula\/hello\.rb is not a file; a maintainer has to look at it/)
})

test('a Cask goes to Casks/<name>.rb with its record', async () => {
  const out = await run({ kind: 'cask', text: CASK, name: 'hello-app', file: 'dist/homebrew/Casks/hello-app.rb' })
  assert.equal(out.decision, 'publish')
  assert.equal(gh.file('Casks/hello-app.rb'), CASK)
  const r = JSON.parse(gh.file('catalog/hello-app/index.json'))
  assert.equal(r.project.name, 'hello-app')
  assert.equal(r.package, 'cask')
  assert.equal(r.service, null)
  assert.equal(gh.tags.get('hello-app--v1.2.3'), gh.head().oid)
})

test('what the package gets wrong is refused before anything is written', async () => {
  await assert.rejects(run({ name: 'hello-world' }), /dist\/homebrew\/Formula\/hello\.rb: class Hello does not match the name hello-world/)
  await assert.rejects(run({ text: bump(FORMULA, '1.2.4') }), /version "1\.2\.4" is not the release v1\.2\.3/)
  gh.release(SOURCE, TAG, { assets: ['checksums.txt'] })
  await assert.rejects(run(), /the release v1\.2\.3 has no asset hello_1\.2\.3_darwin-amd64\.tar\.gz/)
  gh.repos.set('octomation/other', { ...REPO, id: 7, full_name: 'octomation/other' })
  gh.variables = [gate({ 7: 'octomation/other' })]
  await assert.rejects(run({ callerRepository: 'octomation/other', repositoryId: '7' }), /no published release v1\.2\.3/)
  gh.release('octomation/other', TAG)
  await assert.rejects(run({ callerRepository: 'octomation/other', repositoryId: '7' }), /does not download from the releases of octomation\/other/)
  assert.equal(gh.commits.length, 1)
})

test('a prerelease tag is skipped, nothing read; a prerelease or a draft on GitHub is skipped after the gate; no release is refused', async () => {
  const skip = await run({ sourceTag: 'v1.2.3-rc.1' })
  assert.equal(skip.decision, 'skip')
  assert.equal(skip.changed, false)
  assert.equal(skip['catalog-tag'], '')
  assert.equal(skip['catalog-commit'], '')
  assert.ok(logs.includes('notice: v1.2.3-rc.1 is a prerelease: the tap publishes stable releases only; nothing to do'))
  assert.equal(gh.requests.length, 0, 'nothing is read')
  for (const mark of ['prerelease', 'draft']) {
    gh.release(SOURCE, TAG, { [mark]: true })
    logs.length = 0
    const out = await run()
    assert.deepEqual([out.decision, out.changed, out['catalog-commit'], out['catalog-tag']], ['skip', false, '', ''])
    assert.ok(logs.includes(`notice: the release v1.2.3 is marked a ${mark}: the tap publishes stable releases only; nothing to do`), logs.join('\n'))
  }
  gh.releases.clear()
  await assert.rejects(run(), /no published release/)
  assert.equal(gh.commits.length, 1)
})

test('usage errors', async () => {
  const usage = (o, message) => assert.rejects(run(o), (err) => err instanceof UsageError && message.test(err.message), message.source)
  await usage({ sourceTag: '1.2.3' }, /release tags look like vX\.Y\.Z/)
  await usage({ name: 'Hello' }, /kebab-case/)
  await usage({ name: 'a/b' }, /kebab-case/)
  await usage({ callerRepository: 'nope' }, /the caller repository nope is not owner\/name/)
  await usage({ catalog: 'nope' }, /catalog-repository nope is not owner\/name/)
  await usage({ catalog: '' }, /catalog-repository \(none\) is not owner\/name: name the tap, e\.g\. acme\/homebrew-tap/)
  await usage({ kind: 'bottle' }, /kind must be formula or cask/)
  await usage({ serviceUrl: 'https://hello.example.com/' }, /service-url https:\/\/hello\.example\.com\/ is not http:\/\/<name>\.localhost:<port>\//)
  await usage({ publisher: '' }, /the publisher is not known/)
  assert.equal(gh.commits.length, 1, 'nothing is written')
})

test('a service input the package can’t take is refused: it does not apply', async () => {
  const refused = (o, message) => assert.rejects(run(o), (err) => err instanceof RefusedError && message.test(err.message), message.source)
  await refused({ serviceOpen: 'hello open' }, /service-open: the Formula has no service block; the input does not apply/)
  await refused({ serviceUrl: 'http://hello.localhost:8080/' }, /service-url: the Formula has no service block/)
  await refused({ kind: 'cask', text: CASK, name: 'hello-app', serviceUrl: 'http://hello.localhost:8080/' }, /service-url: a Cask runs no service/)
  // the package file may be the tap's (a run by hand): it is read first, nothing is written
  assert.equal(gh.commits.length, 1, 'nothing is written')
})

test('the core comes from the repository, the release and the files at the tag', async () => {
  const core = async (repo, release = {}) => {
    gh.repos.set(SOURCE.toLowerCase(), { ...REPO, ...repo })
    gh.release(SOURCE, TAG, release)
    gh.commits.splice(1)
    gh.tags.clear()
    warnings.length = 0
    await run()
    return record()
  }
  let r = await core({ description: '  👋   Prints\n its version.  ' })
  assert.deepEqual([r.project.emoji, r.project.about, r.project.url], ['👋', 'Prints its version.', 'https://hello.example.com/'])
  assert.deepEqual([r.project.title, r.project.description], ['Hello', 'Prints its version, and nothing else.'])
  assert.deepEqual([r.project.kind, r.project.theme, r.project.family, r.project.status, r.project.license], ['cli', 'dev-workflow', 'octolab', 'active', 'MIT'])
  assert.deepEqual([r.slogan, r.published_at, r.links.release], ['Says hello', '2026-01-02T03:04:05Z', 'https://github.com/octomation/hello/releases/tag/v1.2.3'])
  assert.deepEqual(warnings, [])
  // what the project gets wrong is a null and a warning, never a refusal
  r = await core({ description: 'Prints its version.', homepage: 'http://hello.example.com/', topics: ['kind--cli', 'kind--app', 'status--archived'] }, { name: 'Hello 1.2.3' })
  assert.deepEqual([r.project.emoji, r.project.url, r.project.kind, r.project.theme, r.project.status, r.slogan], [null, null, null, null, null, null])
  for (const field of ['project.emoji', 'project.url', 'project.kind', 'project.theme', 'project.status', 'slogan']) assert.match(warnings.join('\n'), new RegExp(`hello: ${field.replace('.', '\\.')}: `))
  assert.match(warnings.join('\n'), /project\.kind: form error/)
  r = await core({ description: null, homepage: null })
  assert.deepEqual([r.project.emoji, r.project.about], [null, null])
  assert.match(warnings.join('\n'), /project\.about: warning, the repository has no description/)
})

test('a fork names its upstream; the service comes from the service block, the caveats and the inputs', async () => {
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, fork: true, parent: { full_name: 'upstream/hello' }, topics: ['kind--service'] })
  const service = FORMULA.replace(/\nend\n$/, '\n\n  def caveats\n    <<~EOS\n      Then open http://hello.localhost:17999/ in the browser.\n    EOS\n  end\n\n  service do\n    run [opt_bin/"hello"]\n  end\nend\n')
  await run({ text: service })
  let r = record()
  assert.equal(r.project.upstream, 'upstream/hello')
  assert.equal(r.project.fork, true)
  assert.deepEqual(r.service, { url: 'http://hello.localhost:17999/', open: null })
  await run({ text: service, serviceUrl: 'http://hello.localhost:8080/', serviceOpen: 'hello service open' })
  r = record()
  assert.deepEqual(r.service, { url: 'http://hello.localhost:8080/', open: 'hello service open' })
  // the declared kind against the package: a warning, the declared value stays
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, topics: ['kind--cli'] })
  warnings.length = 0
  await run({ text: service })
  assert.equal(record().project.kind, 'cli')
  assert.match(warnings.join('\n'), /the Formula runs a service \(service do\), but the topics declare kind--cli; the record keeps the declared kind/)
  // the license of the Formula against the repository's, on a tap without
  // the Formula: the same version with other content would be refused
  gh.commits.splice(1)
  gh.tags.clear()
  warnings.length = 0
  await run({ text: service.replace('  homepage', '  license "Apache-2.0"\n  homepage') })
  assert.match(warnings.join('\n'), /the Formula's license Apache-2\.0 is not the repository's MIT/)
})

test('a picture or an icon that is missing or fails its check is left out, and an old one goes with it', async () => {
  await run()
  assert.equal(record().thumb, 'thumb.png')
  assert.equal(record().icon, 'icon.svg')
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124, files: { 'docs/public/thumb.png': read('dist/checksums.txt'), 'docs/public/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>' } })
  await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  assert.equal(record().thumb, null)
  assert.equal(record().icon, null)
  assert.equal(gh.file('catalog/hello/thumb.png'), null)
  assert.equal(gh.file('catalog/hello/icon.svg'), null)
  assert.ok(gh.head().changed.has('catalog/hello/thumb.png') && gh.head().changed.has('catalog/hello/icon.svg'), 'removed in the same commit')
  assert.match(warnings.join('\n'), /hello: thumb: form error/)
  assert.match(warnings.join('\n'), /hello: icon: form error/)
  warnings.length = 0
  gh.release(SOURCE, 'v1.2.5', { assets: ASSETS_124.map((a) => a.replace('1.2.4', '1.2.5')), files: {} })
  await run({ sourceTag: 'v1.2.5', text: bump(FORMULA, '1.2.5') })
  assert.match(warnings.join('\n'), /hello: thumb: warning, no docs\/public\/thumb\.png/)
  assert.match(warnings.join('\n'), /hello: project\.title: warning, no README\.md/)
})

test('the files are read at the released commit, and the picture checked for its size', async () => {
  const wide = Buffer.from(THUMB)
  wide.writeUInt32BE(1733, 16)
  gh.release(SOURCE, TAG, { files: { 'docs/public/thumb.png': wide } })
  await run()
  assert.equal(record().thumb, null)
  assert.match(warnings.join('\n'), /thumb: form error/)
  for (const path of ['README.md', 'docs/public/thumb.png', 'docs/public/icon.svg']) {
    assert.ok(gh.requests.some((r) => r.url.startsWith(`/repos/${SOURCE}/contents/${path}?ref=${SHA}`)), path)
  }
})

test('a record of brew-action v0.1.0 is replaced, and its icon and preview go', async () => {
  gh.push({
    // the tap holds the name for the repository: a record by name alone is no claim
    'ownership.yml': 'hello: {"4242": "octomation/hello"}\n',
    'Formula/hello.rb': FORMULA,
    'catalog/hello/index.json': JSON.stringify({ schema: 1, name: 'hello', repository: SOURCE, icon: 'icon.svg', og: 'og.png', publisher: 'octomation/brew-action@v0.1.0' }),
    'catalog/hello/icon.svg': '<svg/>',
    'catalog/hello/og.png': THUMB,
  }, `chore(hello): publish v1.2.3\n\nSource: ${SOURCE}@${SHA}\nPublisher: octomation/brew-action@v0.1.0`)
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.deepEqual([...gh.head().changed].sort(), ['catalog/hello/icon.svg', 'catalog/hello/index.json', 'catalog/hello/og.png', 'catalog/hello/thumb.png', 'history/hello/v1.2.3.json'])
  assert.equal(gh.file('catalog/hello/index.json'), RECORD)
  assert.equal(gh.file('catalog/hello/icon.svg'), ICON, 'the icon of the tag replaces the old one')
  assert.equal(gh.file('catalog/hello/og.png'), null)
  // anything else next to the record goes too
  gh.push({ 'catalog/hello/notes.md': 'x' }, 'by hand')
  assert.equal((await run()).decision, 'publish')
  assert.equal(gh.file('catalog/hello/notes.md'), null)
})

test('a record the schema refuses stops the run before anything is written', async () => {
  let vetted = null
  const vet = (cue, bytes, definition) => {
    vetted = { cue, bytes, definition }
    return ['project.about: invalid value']
  }
  await assert.rejects(run({}, { cue: '/fake/cue', vet }), (err) => err instanceof RefusedError && /the record of hello does not pass the contract \(#BrewRecord\):\nproject\.about: invalid value/.test(err.message))
  assert.deepEqual(vetted, { cue: '/fake/cue', bytes: RECORD, definition: '#BrewRecord' })
  assert.equal(gh.commits.length, 1)
})

test('a file above the content limit of the contents API is read as a blob', async () => {
  gh.contentLimit = 100
  await run()
  assert.ok(gh.requests.some((r) => /\/git\/blobs\//.test(r.url)))
  assert.deepEqual(gh.head().files.get('catalog/hello/thumb.png'), THUMB)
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
  assert.ok(logs.some((l) => l.startsWith('catalog/hello/index.json:\n+ {')))
  assert.ok(logs.some((l) => l.startsWith('catalog/hello/thumb.png: added, ')))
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

// edge cases: what a concurrent run wrote meanwhile counts
test('a run that published the version meanwhile: other bytes are refused, its listed_at stays', async () => {
  gh.moveBeforeCommit = 1
  gh.concurrentFiles = { 'Formula/hello.rb': FORMULA + '# another build\n' }
  await assert.rejects(run(), /holds Formula\/hello\.rb of v1\.2\.3 with other content/)
  gh.commits.splice(1)
  gh.moveBeforeCommit = 1
  const first = { schema: 1, type: 'brew', profile: 'published', repository_id: REPOSITORY_ID, tag: TAG, sha: SHA, published_at: '2026-01-02T03:04:05Z', listed_at: '2020-01-01T00:00:00Z', slogan: 'Says hello', links: { release: `https://github.com/${SOURCE}/releases/tag/${TAG}` }, notes: null, written_by: PUBLISHER, package: 'formula' }
  gh.concurrentFiles = { 'history/hello/v1.2.3.json': JSON.stringify(first) }
  const out = await run()
  assert.equal(out.decision, 'publish')
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.3.json')).listed_at, '2020-01-01T00:00:00Z')
  gh.commits.splice(1)
  gh.tags.clear()
  gh.moveBeforeCommit = 1
  gh.concurrentFiles = { 'history/hello/v1.2.3.json': JSON.stringify({ ...first, sha: 'f'.repeat(40) }) }
  await assert.rejects(run(), /a version never changes its commit/)
  // main moves twice, each time with the file: every attempt keeps its listed_at
  gh.commits.splice(1)
  gh.tags.clear()
  gh.moveBeforeCommit = 2
  gh.concurrentFiles = { 'history/hello/v1.2.3.json': JSON.stringify({ ...first, slogan: null }) }
  const twice = await run()
  assert.equal(twice.decision, 'publish')
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.3.json')).listed_at, '2020-01-01T00:00:00Z')
})

test('a renamed repository publishes again by hand: the tap\'s file names its former name', async () => {
  await run()
  const renamed = 'octomation/hi'
  gh.repos.set(renamed, { ...REPO, full_name: renamed })
  gh.release(renamed, TAG)
  const out = await run({ callerRepository: renamed, sourceTag: TAG, text: null })
  assert.equal(out.decision, 'publish')
  assert.equal(out.changed, true)
  assert.equal(record().repository, renamed)
  assert.equal(gh.file('ownership.yml'), 'hello: {"4242": "octomation/hi"}\n')
  assert.equal(gh.file('Formula/hello.rb'), FORMULA, 'the package stays byte for byte')
  // and again: the tag of the first publication names the former name, no new commit
  const commitsAfterReplay = gh.commits.length
  const again = await run({ callerRepository: renamed, sourceTag: TAG, text: null })
  assert.equal(again.decision, 'unchanged')
  assert.equal(again.changed, false)
  assert.equal(gh.commits.length, commitsAfterReplay)
})

test('a tag older than the tap\'s without a card of contract 1 is refused: the current version goes first', async () => {
  gh.release(SOURCE, 'v1.2.4', { assets: ASSETS_124 })
  await run({ sourceTag: 'v1.2.4', text: bump(FORMULA, '1.2.4') })
  gh.push({ 'catalog/hello/index.json': null, 'catalog/hello/thumb.png': null, 'catalog/hello/icon.svg': null, 'history/hello/v1.2.4.json': null })
  await assert.rejects(run(), /has no card of contract 1 for hello; publish its current version first/)
})

// edge cases: the sha of a record without a file of its version
test('a record of the tag names its commit: another one is refused, even without the file of the version', async () => {
  await run()
  gh.push({ 'history/hello/v1.2.3.json': null })
  gh.release(SOURCE, TAG, { sha: 'e'.repeat(40) })
  await assert.rejects(run(), /names c0ffee0+1 for v1\.2\.3, but it points at e{40}; a version never changes its commit/)
})

test('an older tag that is the tag of a record behind its package: the file follows the record', async () => {
  await run()
  // the package moved on without a publication (an old pin): the record stays at v1.2.3
  gh.push({ 'Formula/hello.rb': bump(FORMULA, '1.2.4') })
  gh.release(SOURCE, TAG, { name: `${TAG} — Another slogan.` })
  // its file is the record's already: nothing to write
  assert.equal((await run()).decision, 'unchanged')
  // without it, the file is written anew from the record, not the release
  gh.push({ 'history/hello/v1.2.3.json': null }, 'by hand')
  const out = await run()
  assert.equal(out.decision, 'history')
  assert.deepEqual([...gh.head().changed], ['history/hello/v1.2.3.json'])
  const v = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.equal(v.slogan, record().slogan)
  assert.equal((await run()).decision, 'unchanged')
})

// the neighbours: the input links is the list of the links of the release
test('links: the link into the tap itself goes; the others stay, in the order of the types, checked by the contract', async () => {
  const own = { type: 'brew', showcase: CATALOG, name: 'hello', tag: TAG, package: 'formula', service: false }
  const elsewhere = { type: 'brew', showcase: 'acme/homebrew-tap', name: 'hello', tag: TAG, package: 'formula', service: false }
  const skills = { type: 'skills', showcase: 'example/skills', name: 'hello', tag: TAG, skills: ['hello'] }
  const install = { type: 'install', showcase: 'example/install', name: 'hello', tag: TAG, since: null, platforms: ['darwin/arm64', 'linux/amd64'] }
  await run({ links: JSON.stringify([skills, own, elsewhere, install]) })
  assert.deepEqual(record().neighbors, [install, elsewhere, skills])
  // the same tap named in another case is the tap all the same
  gh.commits.splice(1)
  gh.tags.clear()
  await run({ links: JSON.stringify([{ ...own, showcase: 'Octolab/Homebrew-Tap' }]) })
  assert.deepEqual(record().neighbors, [])
})

test('links: a second link of one type into one showcase, a link of no form of the contract and an input that is no list are refused', async () => {
  const skills = { type: 'skills', showcase: 'example/skills', name: 'hello', tag: TAG, skills: ['hello'] }
  const refused = (links, message) => assert.rejects(run({ links }), (err) => err instanceof RefusedError && message.test(err.message), message.source)
  await refused(JSON.stringify([skills, { ...skills, skills: ['other'] }]), /^hello: links\[1\]: a second link of skills into example\/skills \(the first is links\[0\]\); a record keeps one link of a type into a showcase$/)
  await refused(JSON.stringify([{ ...skills, url: 'https://skills.example.org/hello/' }]), /^hello: links: a link of no form of the contract \(#Neighbor\):\n/)
  await refused(JSON.stringify([{ type: 'bottle', showcase: 'example/bottles', name: 'hello', tag: TAG }]), /a link of no form of the contract/)
  await refused(JSON.stringify([{ ...skills, showcase: undefined }]), /a link of no form of the contract/)
  await refused(JSON.stringify(['skills']), /^hello: links\[0\]: not an object, a link of the contract$/)
  await refused(JSON.stringify({ skills }), /^hello: links: the input is not a JSON list; it is the list of the links of the release, jq -s \. \.hub-links\/\*\.json$/)
  await refused('{', /^hello: links: the input is not JSON/)
  assert.equal(gh.commits.length, 1, 'nothing written')
  // empty: no neighbours, a warning
  await run({ links: '' })
  assert.deepEqual(record().neighbors, [])
  assert.deepEqual(warnings, ['hello: links: none given; the record has no neighbours'])
})
