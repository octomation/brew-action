// End to end: the action's entry point (check, publish, link) and the
// check command as the runner and a maintainer start them, against the fake
// GitHub served over HTTP; and a real GoReleaser run whose Formula and Cask
// the action publishes.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { escape, VERSION } from '../scripts/action.mjs'
import { annotation, attention } from '../scripts/log.mjs'
import { parseTrailers } from '../scripts/record.mjs'
import { ADMITTED, ASSETS, buildFixture, CASK, CATALOG, DIST, FakeGitHub, FORMULA, gate, HAS, ICON, README, REPO, REPOSITORY_ID, scratch, SOURCE, TAG, text } from './fake.mjs'

const ACTION = fileURLToPath(new URL('../dist/scripts/action.mjs', import.meta.url))
const BIN = fileURLToPath(new URL('../bin/brew-action.mjs', import.meta.url))
const HERE = fileURLToPath(new URL('.', import.meta.url))
let gh
let api

before(async () => {
  gh = new FakeGitHub()
  api = await gh.listen()
})
after(() => gh.close())
beforeEach(() => {
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO })
  gh.releases.clear()
  gh.release(SOURCE, TAG)
  gh.commits.splice(1)
  gh.tags.clear()
  gh.variables = [ADMITTED]
  gh.variablesStatus = 200
})

function spawnNode(args, env, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

// action runs scripts/action.mjs with the inputs and the runner's variables.
async function action(inputs, env = {}) {
  const tmp = scratch('run-')
  const files = { GITHUB_OUTPUT: join(tmp, 'output'), GITHUB_STEP_SUMMARY: join(tmp, 'summary') }
  for (const f of Object.values(files)) writeFileSync(f, '')
  const vars = {
    PATH: process.env.PATH,
    ...files,
    GITHUB_API_URL: api,
    GITHUB_GRAPHQL_URL: `${api}/graphql`,
    GITHUB_REPOSITORY: SOURCE,
    GITHUB_REPOSITORY_ID: String(REPOSITORY_ID),
    GITHUB_WORKSPACE: HERE,
    GITHUB_ACTION_REPOSITORY: 'octomation/brew-action',
    GITHUB_ACTION_REF: 'main',
    RUNNER_TEMP: tmp,
    INPUT_TOKEN: 'tap-token',
    INPUT_TAG: TAG,
    'INPUT_CATALOG-REPOSITORY': CATALOG,
    'INPUT_GITHUB-TOKEN': 'source-token',
    'INPUT_DRY-RUN': 'false',
    ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])),
    ...env,
  }
  const r = await spawnNode([ACTION], vars, tmp)
  return { ...r, outputs: parseOutputs(readFileSync(files.GITHUB_OUTPUT, 'utf8')), summary: readFileSync(files.GITHUB_STEP_SUMMARY, 'utf8') }
}

// parseOutputs reads GITHUB_OUTPUT: name=value lines and name<<EOF blocks.
function parseOutputs(text) {
  const out = {}
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l) continue
    const heredoc = /^([^=<]+)<<(\S+)$/.exec(l)
    if (heredoc) {
      const end = lines.indexOf(heredoc[2], i + 1)
      out[heredoc[1]] = lines.slice(i + 1, end).join('\n')
      i = end
    } else out[l.slice(0, l.indexOf('='))] = l.slice(l.indexOf('=') + 1)
  }
  return out
}

test('the action publishes the Formula with its record, writes the outputs and the summary', async () => {
  const r = await action({ formula: 'fixtures/dist/homebrew/Formula/hello.rb' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(r.outputs, {
    decision: 'publish',
    changed: 'true',
    'catalog-commit': gh.head().oid,
    'catalog-tag': 'hello--v1.2.3',
    name: 'hello',
    version: TAG,
  })
  assert.match(r.stdout, /^::warning title=Brew::hello: links: none given; the record has no neighbours$/m, 'no links is one warning')
  // the warning opens the summary too, before the usual table
  assert.equal(
    r.summary,
    '### Needs attention\n\n- **Brew**: hello: links: none given; the record has no neighbours\n\n' +
      `### ${CATALOG} · publish\n\n| Package | Release | Decision | Tag |\n|:--|:--|:--|:--|\n| Formula/hello.rb | v1.2.3 | publish | hello--v1.2.3 |\n`,
  )
  // the Publisher is the action's own version, whatever ref the workflow pins
  const publisher = `octomation/brew-action@v${VERSION}`
  assert.equal(parseTrailers(gh.head().message).publisher, publisher)
  assert.equal(gh.file('catalog/hello/index.json'), text('record/index.json').replace('@v0.2.0', `@v${VERSION}`))
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid)

  const again = await action({ formula: 'fixtures/dist/homebrew/Formula/hello.rb' })
  assert.equal(again.status, 0)
  assert.equal(again.outputs.decision, 'unchanged')
  assert.equal(again.outputs.changed, 'false')
  assert.equal(again.outputs['catalog-commit'], '', 'no commit, no catalog-commit')
})

test('a Cask, a name of its own and a dry run', async () => {
  const r = await action({ cask: CASK, 'dry-run': 'true' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'publish')
  assert.equal(r.outputs.changed, 'false')
  assert.equal(r.outputs['catalog-commit'], '')
  assert.equal(r.outputs.name, 'hello-app')
  assert.match(r.summary, /\| Casks\/hello-app\.rb \| v1\.2\.3 \| publish \(dry run\) \| hello-app--v1\.2\.3 \|\n/)
  assert.equal(gh.commits.length, 1)
})

test('warnings reach the log as workflow commands', async () => {
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, description: '' })
  gh.release(SOURCE, TAG, { files: {} })
  const r = await action({ formula: FORMULA })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /^::warning title=Brew::hello: project\.about: warning, the repository has no description; the field is null$/m)
  assert.match(r.stdout, /^::warning title=Brew::hello: thumb: warning, no docs\/public\/thumb\.png; the field is null$/m)
  // each warning is one bullet of the summary's first block
  const block = r.summary.slice(0, r.summary.indexOf(`### ${CATALOG}`))
  assert.ok(block.startsWith('### Needs attention\n\n'), r.summary)
  assert.equal(block.match(/^- \*\*Brew\*\*: /gm).length, r.stdout.match(/^::warning title=Brew::/gm).length)
  assert.match(block, /^- \*\*Brew\*\*: hello: thumb: warning, no docs\/public\/thumb\.png; the field is null$/m)
  assert.ok(!('warnings' in r.outputs), 'the warnings are log lines, not an output')
})

test('a refusal exits 1, a usage error 2, both as one ::error:: line', async () => {
  gh.variables = []
  let r = await action({ formula: FORMULA })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::octolab\/homebrew-tap has no PUB_BREW shared with it, so it admits no repository\. .*gh variable set PUB_BREW --org octolab --visibility selected --repos homebrew-tap/m)
  assert.deepEqual(r.outputs, {})
  gh.variables = [ADMITTED]
  gh.variablesStatus = 403
  r = await action({ formula: FORMULA })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::octolab\/homebrew-tap: the token cannot read the organization variables shared with it \(403\); grant the App the repository permission Variables: read and mint the token without permission-\* inputs, .*$/m)
  gh.variablesStatus = 200
  r = await action({ formula: FORMULA }, { GITHUB_REF: `refs/tags/${TAG}`, GITHUB_SHA: 'f'.repeat(40) })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::octomation\/hello v1\.2\.3 points at c0ffee0{33}1, but the workflow runs on f{40}$/m)
  r = await action({ formula: FORMULA }, { GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'f'.repeat(40), 'INPUT_DRY-RUN': 'true' })
  assert.equal(r.status, 0, 'a run from a branch publishes the tag as it is')
  r = await action({ formula: FORMULA }, { GITHUB_REPOSITORY_ID: '1' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::octomation\/hello has id 4242, but the workflow runs in repository 1$/m)
  gh.variablesStatus = 200
  // a prerelease is no refusal: the hub job stays green and does nothing
  r = await action({ formula: FORMULA, tag: 'v1.2.3-rc.1' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'skip')
  assert.equal(r.outputs.changed, 'false')
  assert.equal(r.outputs['catalog-tag'], '')
  assert.match(r.stdout, /^::notice::v1\.2\.3-rc\.1 is a prerelease: the tap publishes stable releases only; nothing to do$/m)
  // information stays out of the block of the summary
  assert.match(r.summary, /^### octolab\/homebrew-tap · publish\n/)
  assert.doesNotMatch(r.summary, /Needs attention|prerelease/)
  for (const [inputs, message] of [
    [{ formula: FORMULA, token: '' }, /publish needs the input token/],
    [{ formula: FORMULA, 'catalog-repository': '' }, /the action needs the input catalog-repository/],
    [{ command: 'describe' }, /describe is no command of the action any more: it fills a tap once, locally/],
    [{ command: 'bogus' }, /command must be one of check, publish, link, vet, not bogus/],
    [{ formula: FORMULA, 'link-file': 'link.json' }, /publish does not take the input\(s\): link-file/],
    [{ command: 'link', formula: FORMULA, links: '[]' }, /link does not take the input\(s\): links/],
    [{ command: 'link', formula: FORMULA, 'service-url': 'http://hello.localhost:17999/' }, /link does not take the input\(s\): service-url/],
    [{ command: 'link', formula: FORMULA, 'catalog-repository': '' }, /the action needs the input catalog-repository/],
    [{ command: 'check', formula: FORMULA, tag: TAG }, /check does not take the input\(s\): tag/],
    [{ formula: FORMULA, 'service-url': 'http://hello.localhost/' }, /service-url http:\/\/hello\.localhost\/ is not http:\/\/<name>\.localhost:<port>\//],
    [{}, /one of the inputs formula or cask is required/],
    [{ formula: FORMULA, cask: CASK }, /formula and cask exclude each other/],
    [{ formula: 'fixtures/record/index.json' }, /a Ruby file, <name>\.rb/],
    [{ formula: FORMULA, 'dry-run': 'yes' }, /dry-run must be true or false, not yes/],
    [{ formula: FORMULA, tag: 'main' }, /tag main: release tags look like vX\.Y\.Z/],
  ]) {
    r = await action(inputs)
    assert.equal(r.status, 2, JSON.stringify(inputs))
    assert.match(r.stdout, message)
  }
  assert.equal(escape('a%b\nc'), 'a%25b%0Ac')
})

test('a warning reaches the annotation and the summary, also when the step then fails', async () => {
  gh.variables = [gate({ [REPOSITORY_ID]: 'octomation/old-hello' })]
  const r = await action({ formula: FORMULA }, { GITHUB_REF: `refs/tags/${TAG}`, GITHUB_SHA: 'f'.repeat(40) })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::warning title=PUB_BREW::octolab\/homebrew-tap admits octomation\/hello by its id, but the value of its key in PUB_BREW does not name octomation\/hello; /m)
  assert.match(r.stdout, /^::error::octomation\/hello v1\.2\.3 points at /m)
  // the refusal leaves no usual summary: the block is the whole of it
  assert.match(r.summary, /^### Needs attention\n\n- \*\*PUB_BREW\*\*: octolab\/homebrew-tap admits octomation\/hello by its id, [^\n]*: `id="[^`]+`\n\n$/)
})

test('annotations escape the title and the message; the summary sets the command in a code span', () => {
  assert.equal(annotation('warning', 'a%b\r\nc: d, e', 'T:1,2%\n'), '::warning title=T%3A1%2C2%25%0A::a%25b%0D%0Ac: d, e')
  assert.equal(annotation('notice', 'x: y'), '::notice::x: y')
  assert.equal(attention([]), '', 'no warning, no block')
  assert.equal(
    attention([
      { message: 'run it: gh x | jq `y`; then again', title: 'PUB_BREW', command: 'gh x | jq `y`' },
      { message: '<b>*bold*</b> [a]\nnext' },
    ]),
    '### Needs attention\n\n- **PUB_BREW**: run it: `` gh x | jq `y` ``; then again\n- **Brew**: \\<b\\>\\*bold\\*\\</b\\> \\[a\\] next\n\n',
  )
})

// project is a working copy: README.md and docs/public/ as given.
function project(files = { 'README.md': README, 'docs/public/thumb.png': readFileSync(join(HERE, 'fixtures/record/thumb.png')), 'docs/public/icon.svg': ICON }) {
  const dir = scratch('project-')
  for (const [p, b] of Object.entries(files)) {
    mkdirSync(join(dir, p, '..'), { recursive: true })
    writeFileSync(join(dir, p), b)
  }
  return dir
}

test('check reads local guides and publish reads the release commit, with a series scoped to the family', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  const path = '.github/hugs.json'
  const cwd = project({ [path]: JSON.stringify({ guides: { human: 'draft/' } }) })
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, topics: [...REPO.topics, 'series--examples'] })
  const check = () => spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--dir', cwd], env)
  const preview = await check()
  assert.equal(preview.status, 0, preview.stderr)
  assert.deepEqual(JSON.parse(preview.stdout).project.guides, { human: 'draft/' })
  assert.equal(JSON.parse(preview.stdout).project.series, 'examples')
  writeFileSync(join(cwd, path), '{"guides":{"human":"../outside"}}')
  const bad = await check()
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /project\.guides: form error/)

  const guides = { human: 'docs/', agent: 'docs/agents/' }
  gh.sources.get(`${SOURCE.toLowerCase()}@${TAG}`).set(path, Buffer.from(JSON.stringify({ guides })))
  const published = await action({ formula: FORMULA })
  assert.equal(published.status, 0, published.stdout + published.stderr)
  const card = () => JSON.parse(gh.file('catalog/hello/index.json')).project
  assert.deepEqual(card().guides, guides)
  assert.equal(card().series, 'examples')
  const history = gh.file(`history/hello/${TAG}.json`)
  assert.ok(history)
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO })
  const refreshed = await action({ formula: FORMULA })
  assert.equal(refreshed.status, 0, refreshed.stdout + refreshed.stderr)
  assert.equal(Object.hasOwn(card(), 'series'), false)
  assert.deepEqual(card().guides, guides)
  assert.equal(gh.file(`history/hello/${TAG}.json`), history)
})

test('check prints the preliminary view, the warnings and the refusals', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  const cwd = project()
  let r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--dir', cwd], env)
  assert.equal(r.status, 0, r.stderr)
  const record = JSON.parse(text('record/index.json'))
  const preview = JSON.parse(r.stdout)
  for (const k of ['profile', 'written_by', 'tag', 'sha', 'published_at', 'slogan', 'links', 'schema', 'type', 'neighbors']) assert.ok(!(k in preview), k)
  const { platforms, binaries, apps, version_command, macos } = record
  assert.deepEqual(preview, { repository_id: record.repository_id, repository: record.repository, project: record.project, thumb: 'thumb.png', icon: 'icon.svg', package: 'formula', service: null, platforms, binaries, apps, version_command, macos })
  // without the tap named, the name is not checked, and a plain line says so
  assert.equal(r.stderr, 'note: axes: kind cli, theme dev-workflow, family octolab, status active\nnote: ownership.yml is not checked: no catalog-repository\npassed: 0 refusal(s), 0 warning(s)\n')
  // without a file the tap's of the name, when --catalog names the tap; without that, a warning
  r = await spawnNode([BIN, 'check', '--name', 'hello', '--repository', SOURCE, '--dir', project({}), '--catalog', CATALOG], env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).package, null)
  assert.match(r.stderr, /warning: no package file: neither the formula or cask input nor octolab\/homebrew-tap has hello/)
  assert.match(r.stderr, /warning: project\.title: warning, no README\.md/)
  r = await spawnNode([BIN, 'check', '--name', 'hello', '--repository', SOURCE, '--dir', project({})], env)
  assert.match(r.stderr, /warning: no package file: neither the formula or cask input nor the tap has hello/, 'no tap named, none read')
  gh.push({ 'Casks/hello.rb': 'cask "hello" do\n  app "Hello.app"\nend\n' })
  r = await spawnNode([BIN, 'check', '--name', 'hello', '--repository', SOURCE, '--dir', cwd, '--catalog', CATALOG], env)
  assert.equal(r.status, 1, 'kind--cli against a Cask with an app')
  assert.equal(JSON.parse(r.stdout).package, 'cask')
  assert.match(r.stderr, /refused: the Cask installs an app, but the topics declare kind--cli/)
  // a form error refuses, with the occupancy of the topics first
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, topics: ['kind--cli', 'kind--app'] })
  r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--dir', cwd, '--service-open', 'hello open'], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /refused: topics: 2 of 20 places taken; room for the axes\nrefused: project\.kind: form error/)
  assert.match(r.stderr, /refused: service-open: the Formula has no service block; the input does not apply/)
})

test('check --release checks the package file against the published release', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  let r = await spawnNode([BIN, 'check', '--release', '--formula', FORMULA, '--repository', SOURCE], env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, 'Formula/hello.rb: Formula hello v1.2.3, 4 download(s) from octomation/hello, every one an asset of the release with its checksum\n')
  r = await spawnNode([BIN, 'check', '--cask', CASK, '--repository', SOURCE, '--tag', TAG, '--release'], env)
  assert.equal(r.status, 0, r.stderr)
  r = await spawnNode([BIN, 'check', '--release', '--formula', FORMULA, '--repository', 'someone/else'], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /someone\/else: no published release v1\.2\.3/)
  r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--tag', 'v1.2.4', '--release'], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no published release v1\.2\.4/)
})

test('check misuse exits 2', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  for (const args of [
    ['check'], ['check', '--formula', FORMULA, '--cask', CASK], ['check', '--bogus'], ['check', '--release', '--formula', '/nonexistent.rb'],
    ['check', '--formula', FORMULA, '--repository', 'nope'], ['check', '--formula', FORMULA, '--repository', SOURCE, '--tag', TAG],
    ['check', '--release', '--formula', FORMULA, '--catalog', CATALOG], ['nope'], [],
  ]) {
    const r = await spawnNode([BIN, ...args], env)
    assert.equal(r.status, 2, args.join(' '))
  }
  const r = await spawnNode([BIN, '--help'], env)
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^usage: brew-action check/)
})

test('the action runs check: outputs pass, a refusal fails the step with refuse', async () => {
  const cwd = project()
  let r = await action({ command: 'check', tag: '', formula: FORMULA, token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.deepEqual(r.outputs, { decision: 'pass', changed: 'false', name: 'hello' })
  assert.match(r.stdout, /the record the catalog would get, before the release/)
  // with the tap's token the gate is checked too
  gh.variables = []
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 1)
  assert.deepEqual(r.outputs, { decision: 'refuse', changed: 'false', name: 'hello' })
  assert.match(r.stdout, /^::error::hello: octolab\/homebrew-tap has no PUB_BREW shared with it/m)
  // the publisher's own question is the gate's, by the id: would the tap admit me?
  gh.variables = [gate({ 1: 'octomation/other' })]
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::hello: octolab\/homebrew-tap does not admit octomation\/hello \(repository 4242\)\. The owner admits it: /m)
  // admitted by the id; a value that no longer names the repository is the
  // owner's to fix: a warning under the variable's name, also in the summary
  gh.variables = [gate({ [REPOSITORY_ID]: 'octomation/old-hello' })]
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'pass')
  assert.match(r.stdout, /^::warning title=PUB_BREW::hello: octolab\/homebrew-tap admits octomation\/hello by its id, but the value of its key in PUB_BREW does not name octomation\/hello; the owner may bring it up to date: id="\$\(gh api /m)
  assert.match(r.summary, /^### Needs attention\n\n- \*\*PUB_BREW\*\*: hello: octolab\/homebrew-tap admits octomation\/hello by its id, .*; the owner may bring it up to date: `id="\$\(gh api repos\/octomation\/hello -q \.id\)" && .*'\.\[\$id\] != null'`\n\n### /)
  // the axes are information: they stay in the log, out of the block
  assert.match(r.stdout, /^hello: axes: kind cli/m)
  assert.doesNotMatch(r.summary, /axes/)
  // the name in the tap's ownership.yml: free, yours, held by another
  // repository (a refusal), a broken file (a refusal), not readable (a warning)
  gh.variables = [ADMITTED]
  assert.match(r.stdout, /^hello: free, claimed by the first publication; a maintainer can reserve it now$/m)
  gh.push({ 'ownership.yml': 'hello: {"4242": "octomation/hello"}\n' }, 'by hand')
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /^hello: yours$/m)
  gh.push({ 'ownership.yml': 'hello: {"7": "octomation/other"}\n' }, 'by hand')
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::hello: held by octomation\/other \(repository 7\)$/m)
  gh.push({ 'ownership.yml': '# names\n' }, 'by hand')
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::hello: octolab\/homebrew-tap: ownership\.yml:1: expected <name>: \{"<repository id>": "owner\/repo"\}$/m)
  gh.push({ 'ownership.yml': null }, 'by hand')
  r = await action({ command: 'check', tag: '', formula: FORMULA }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /^::warning title=Brew::hello: not checked: ownership\.yml of octolab\/homebrew-tap is not readable$/m)
})

// published is a first publication: the tap holds the Formula of v1.2.3
// with its record and its history file.
async function published() {
  const r = await action({ formula: FORMULA })
  assert.equal(r.status, 0, r.stdout)
  return r
}

test('the action runs link: the output and the link file, nothing read from the tap', async () => {
  const cwd = project({ '.goreleaser.yml': 'project_name: hello\nbrews:\n  - name: hello\n    service: |\n      run [opt_bin/"hello", "serve"]\n    caveats: "Open http://hello.localhost:17999/ in a browser."\n' })
  const before = gh.requests.length
  let r = await action({ command: 'link', formula: FORMULA, token: '', 'link-file': '.hub-links/brew.json' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  // the link of contract 1: no address, no command; Hugs makes them
  const want = { type: 'brew', showcase: CATALOG, name: 'hello', tag: TAG, package: 'formula', service: true }
  assert.deepEqual(JSON.parse(r.outputs.link), want)
  assert.equal(r.outputs.decision, 'link')
  assert.equal(r.outputs.changed, 'false')
  assert.equal(readFileSync(join(cwd, '.hub-links/brew.json'), 'utf8'), `${JSON.stringify(want)}\n`)
  assert.ok(gh.requests.slice(before).every((q) => !q.url.includes('homebrew-tap')), 'link never reads the tap')
  // the showcase is the tap the input names, whatever tap it is
  r = await action({ command: 'link', formula: FORMULA, token: '', 'catalog-repository': 'acme/homebrew-tap' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(JSON.parse(r.outputs.link).showcase, 'acme/homebrew-tap')
  // a Cask has no service; a prerelease gives no link and stays green
  r = await action({ command: 'link', cask: CASK, token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.deepEqual(JSON.parse(r.outputs.link), { type: 'brew', showcase: CATALOG, name: 'hello-app', tag: TAG, package: 'cask', service: false })
  r = await action({ command: 'link', formula: FORMULA, tag: 'v1.2.4-rc.1', token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.link, '')
  assert.equal(r.outputs.decision, 'none')
  assert.match(r.stdout, /no link: v1\.2\.4-rc\.1 is a prerelease/)
  // a stable tag whose release is marked a prerelease or a draft: no link either
  gh.release(SOURCE, 'v1.2.5', { prerelease: true })
  r = await action({ command: 'link', formula: FORMULA, tag: 'v1.2.5', token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.deepEqual([r.outputs.decision, r.outputs.link], ['none', ''])
  assert.match(r.stdout, /no link: the release v1\.2\.5 is marked a prerelease/)
  gh.release(SOURCE, 'v1.2.6', { draft: true })
  r = await action({ command: 'link', formula: FORMULA, tag: 'v1.2.6', token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.deepEqual([r.outputs.decision, r.outputs.link], ['none', ''])
  assert.match(r.stdout, /no link: the release v1\.2\.6 is marked a draft/)
  // an empty tag: the latest stable release
  r = await action({ command: 'link', formula: FORMULA, tag: '', token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'link')
  // a private source gives no link
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, private: true })
  r = await action({ command: 'link', formula: FORMULA, token: '' }, { GITHUB_WORKSPACE: cwd })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.link, '')
  assert.match(r.stdout, /no link: octomation\/hello is not public/)
})

test('publish keeps the links input as the neighbors and writes the history file in the same commit', async () => {
  // what the job of cd.hub.yml merges: jq -s . .hub-links/*.json
  const changelog = { type: 'changelog', showcase: 'example/changelog', name: 'hello', tag: TAG, notes: 'https://hello.example.com/changelog/v1.2.3/', slogan: 'Says hello' }
  const vanity = { type: 'vanity', showcase: 'example/vanity', name: 'hello', tag: TAG, module: 'go.example.org/hello', main_packages: ['go.example.org/hello'] }
  const own = { type: 'brew', showcase: CATALOG, name: 'hello', tag: TAG, package: 'formula', service: false }
  const r = await action({ formula: FORMULA, links: JSON.stringify([changelog, own, vanity]) })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'publish')
  const record = JSON.parse(gh.file('catalog/hello/index.json'))
  assert.deepEqual(record.neighbors, [vanity, changelog], 'the link into the tap itself goes')
  assert.doesNotMatch(r.stdout, /::warning/)
  assert.doesNotMatch(r.summary, /Needs attention/, 'no warning, no block')
  const history = JSON.parse(gh.file('history/hello/v1.2.3.json'))
  assert.equal(history.tag, TAG)
  assert.equal(history.repository_id, REPOSITORY_ID)
  assert.deepEqual(history.notes, { url: 'https://hello.example.com/changelog/v1.2.3/', slogan: 'Says hello' })
  assert.ok(gh.head().changed.has('history/hello/v1.2.3.json') && gh.head().changed.has('catalog/hello/index.json'), 'one commit')
})

test('a run by hand: the latest stable release, the tap’s file when the artifact is not there, an older tag writes its history only', async () => {
  // nothing published yet, no artifact: refused, nothing written
  let r = await action({ formula: 'dist/homebrew/Formula/hello.rb', tag: '' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /::error::no Formula of v1\.2\.3: the artifact of the release run is not here and octolab\/homebrew-tap has no Formula\/hello\.rb; publish from the release run/)
  assert.equal(gh.commits.length, 1)
  await published()
  const commits = gh.commits.length
  // by hand, an empty tag: the latest stable one, the tap's own Formula
  gh.sourceTags.set(SOURCE.toLowerCase(), ['v1.2.4-rc.1', 'v0.9.0', 'nightly'])
  r = await action({ formula: 'dist/homebrew/Formula/hello.rb', tag: '' })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /tag: empty input, the latest stable release of octomation\/hello is v1\.2\.3/)
  assert.match(r.stdout, /not in the workspace; the Formula of v1\.2\.3 is the tap's Formula\/hello\.rb/)
  assert.equal(r.outputs.decision, 'unchanged')
  assert.equal(gh.commits.length, commits)
  // new topics change the record, not the Formula
  gh.repos.set(SOURCE.toLowerCase(), { ...REPO, description: '👋 Prints its version, politely.' })
  r = await action({ formula: 'dist/homebrew/Formula/hello.rb', tag: TAG })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'publish')
  assert.deepEqual([...gh.head().changed], ['catalog/hello/index.json'], 'the history file has no description')
  assert.equal(gh.file('Formula/hello.rb'), text('dist/homebrew/Formula/hello.rb'))
  // the same version with other content is refused
  gh.push({ 'Formula/hello.rb': text('dist/homebrew/Formula/hello.rb').replace('Prints', 'Says') })
  r = await action({ formula: 'fixtures/dist/homebrew/Formula/hello.rb', tag: TAG })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /holds Formula\/hello\.rb of v1\.2\.3 with other content: the artifact of a version never changes/)
  gh.push({ 'Formula/hello.rb': text('dist/homebrew/Formula/hello.rb') })
  // an older release: its history file only, in a commit of its own, no tag
  gh.release(SOURCE, 'v1.2.2')
  const head = gh.head().oid
  r = await action({ formula: 'dist/homebrew/Formula/hello.rb', tag: 'v1.2.2' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'history')
  assert.equal(r.outputs['catalog-tag'], '')
  assert.notEqual(gh.head().oid, head)
  assert.deepEqual([...gh.head().changed], ['history/hello/v1.2.2.json'])
  assert.match(gh.head().message, /^chore\(hello\): record v1\.2\.2\n/)
  assert.equal(gh.tags.has('hello--v1.2.2'), false)
  assert.equal(JSON.parse(gh.file('history/hello/v1.2.2.json')).tag, 'v1.2.2')
  assert.equal(gh.file('Formula/hello.rb'), text('dist/homebrew/Formula/hello.rb'))
  r = await action({ formula: 'dist/homebrew/Formula/hello.rb', tag: 'v1.2.2' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'unchanged')
})

// GoReleaser itself: what a fresh run of the fixture project leaves in
// dist/homebrew is what the fixtures hold, the checksums of the archives
// aside, and the action publishes both files from there.
test('a real GoReleaser run: its Formula and Cask are the fixtures, and publish', { skip: !(HAS.goreleaser && HAS.go && HAS.git) && !process.env.CI && 'needs goreleaser, go and git' }, async () => {
  const dist = buildFixture()
  assert.ok(dist, 'CI needs goreleaser, go and git')
  const sums = (t) => t.replace(/sha256 "[0-9a-f]{64}"/g, 'sha256 "…"')
  for (const f of ['Formula/hello.rb', 'Casks/hello-app.rb']) {
    assert.equal(sums(readFileSync(join(dist, 'homebrew', f), 'utf8')), sums(readFileSync(join(DIST, 'homebrew', f), 'utf8')), `${f}: refresh tests/fixtures/dist from this run`)
  }
  const artifacts = JSON.parse(readFileSync(join(dist, 'artifacts.json'), 'utf8'))
  const names = artifacts.filter((a) => a.type === 'Archive' || a.type === 'Checksum').map((a) => a.name)
  assert.deepEqual([...names].sort(), [...ASSETS].sort())
  // the archives of this run are not the fixture's: their sums differ
  let r = await action({ formula: join(dist, 'homebrew/Formula/hello.rb') })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /sha256 [0-9a-f]{64} is not the checksum of hello_1\.2\.3_darwin-amd64\.tar\.gz in the release v1\.2\.3 \([0-9a-f]{64}\); the Formula was written for other archives/)
  gh.release(SOURCE, TAG, { assets: Object.fromEntries(names.map((n) => [n, readFileSync(join(dist, n))])) })
  r = await action({ formula: join(dist, 'homebrew/Formula/hello.rb') })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'publish')
  r = await action({ cask: join(dist, 'homebrew/Casks/hello-app.rb') })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(gh.file('Casks/hello-app.rb'), readFileSync(join(dist, 'homebrew/Casks/hello-app.rb'), 'utf8'))
})
