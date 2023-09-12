// End to end: the action's entry point and the check command as the runner
// and a maintainer start them, against the fake GitHub served over HTTP; and
// a real GoReleaser run whose Formula and Cask the action publishes.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { escape, VERSION } from '../scripts/action.mjs'
import { parseRecord, parseTrailers } from '../scripts/hub-kit.mjs'
import { ADMITTED, ASSETS, buildFixture, CASK, CATALOG, DIST, FakeGitHub, FORMULA, HAS, scratch, SOURCE, TAG, text } from './fake.mjs'

const ACTION = fileURLToPath(new URL('../scripts/action.mjs', import.meta.url))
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
  gh.releases.clear()
  gh.release(SOURCE, TAG)
  gh.commits.splice(1)
  gh.tags.clear()
  gh.variables = [ADMITTED, { name: 'PUB_HELLO_APP', value: `hello-app=${SOURCE}` }]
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
    GITHUB_WORKSPACE: HERE,
    GITHUB_ACTION_REPOSITORY: 'octomation/brew-action',
    GITHUB_ACTION_REF: 'main',
    RUNNER_TEMP: tmp,
    INPUT_TOKEN: 'tap-token',
    'INPUT_SOURCE-TAG': TAG,
    'INPUT_CATALOG-REPOSITORY': CATALOG,
    'INPUT_GITHUB-TOKEN': 'source-token',
    'INPUT_DRY-RUN': 'false',
    ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])),
    ...env,
  }
  const r = await spawnNode([ACTION], vars, tmp)
  const outputs = Object.fromEntries(
    readFileSync(files.GITHUB_OUTPUT, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
  return { ...r, outputs, summary: readFileSync(files.GITHUB_STEP_SUMMARY, 'utf8') }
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
  assert.equal(r.summary, `### ${CATALOG}\n\n| Package | Release | Decision | Tag | Install |\n|:--|:--|:--|:--|:--|\n| Formula/hello.rb | v1.2.3 | publish | hello--v1.2.3 | brew install octolab/tap/hello |\n`)
  // the Publisher is the action's own version, whatever ref the workflow pins
  const publisher = `octomation/brew-action@v${VERSION}`
  assert.equal(parseTrailers(gh.head().message).publisher, publisher)
  const record = parseRecord(gh.file('catalog/hello/index.json'), { hub: 'tap' })
  assert.deepEqual(record.errors, [])
  assert.equal(record.record.publisher, publisher)
  assert.equal(gh.tags.get('hello--v1.2.3'), gh.head().oid)

  const again = await action({ formula: 'fixtures/dist/homebrew/Formula/hello.rb' })
  assert.equal(again.status, 0)
  assert.equal(again.outputs.decision, 'unchanged')
  assert.equal(again.outputs.changed, 'false')
})

test('a Cask, a name of its own and a dry run', async () => {
  const r = await action({ cask: CASK, 'dry-run': 'true' })
  assert.equal(r.status, 0, r.stdout)
  assert.equal(r.outputs.decision, 'publish')
  assert.equal(r.outputs.changed, 'false')
  assert.equal(r.outputs['catalog-commit'], '')
  assert.equal(r.outputs.name, 'hello-app')
  assert.match(r.summary, /\| Casks\/hello-app\.rb \| v1\.2\.3 \| publish \(dry run\) \| hello-app--v1\.2\.3 \| brew install --cask octolab\/tap\/hello-app \|/)
  assert.equal(gh.commits.length, 1)
})

test('warnings reach the log as workflow commands', async () => {
  gh.variablesStatus = 404
  gh.release(SOURCE, TAG, { files: {} })
  const r = await action({ formula: FORMULA })
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /^::warning::the admission of hello=octomation\/hello to octolab\/homebrew-tap is unverified: .*\(404\); publishing anyway$/m)
  assert.match(r.stdout, /^::warning::octomation\/hello v1\.2\.3 has no \.github\/card\.json/m)
})

test('a refusal exits 1, a usage error 2, both as one ::error:: line', async () => {
  gh.variables = []
  let r = await action({ formula: FORMULA })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::octolab\/homebrew-tap does not admit hello=octomation\/hello\. .*gh api -X PUT orgs\/octolab\/actions\/variables\/PUB_HELLO\/repositories/m)
  assert.deepEqual(r.outputs, {})
  gh.variables = [ADMITTED]
  gh.variablesStatus = 403
  r = await action({ formula: FORMULA })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^::error::octolab\/homebrew-tap: the token cannot read the organization variables shared with the hub \(403\)\. Grant the App the repository permission Variables: read, .* mint the hub token without permission-\* inputs\.$/m)
  gh.variablesStatus = 200
  r = await action({ formula: FORMULA, 'source-tag': 'v1.2.3-rc.1' })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /::error::v1\.2\.3-rc\.1 is a prerelease/)
  for (const [inputs, message] of [
    [{ formula: FORMULA, token: '' }, /the action needs the input\(s\): token/],
    [{}, /one of the inputs formula or cask is required/],
    [{ formula: FORMULA, cask: CASK }, /formula and cask exclude each other/],
    [{ formula: 'fixtures/dist/homebrew/Formula/nope.rb' }, /no such file; download the artifact of the release job first/],
    [{ formula: 'fixtures/card/card.json' }, /a Ruby file, <name>\.rb/],
    [{ formula: FORMULA, 'dry-run': 'yes' }, /dry-run must be true or false, not yes/],
    [{ formula: FORMULA, 'source-tag': 'main' }, /source-tag main: release tags look like vX\.Y\.Z/],
  ]) {
    r = await action(inputs)
    assert.equal(r.status, 2, JSON.stringify(inputs))
    assert.match(r.stdout, message)
  }
  assert.equal(escape('a%b\nc'), 'a%25b%0Ac')
})

test('check validates a Formula offline, against the release, and prints the record', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  let r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE], env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, 'Formula/hello.rb: Formula hello v1.2.3, 4 download(s) from octomation/hello\n')
  assert.equal(r.stdout, '')
  r = await spawnNode([BIN, 'check', '--cask', CASK, '--repository', SOURCE, '--tag', TAG, '--release'], env)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /every one an asset of the release with its checksum/)
  // a project's card, its icon and preview relative to the current directory
  const project = scratch('card-')
  mkdirSync(join(project, '.github'))
  mkdirSync(join(project, 'docs/public'), { recursive: true })
  cpSync(join(HERE, 'fixtures/card/card.json'), join(project, '.github/card.json'))
  cpSync(join(HERE, 'fixtures/card/icon.svg'), join(project, 'docs/public/icon.svg'))
  cpSync(join(HERE, 'fixtures/card/og.png'), join(project, 'docs/public/og.png'))
  r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--card', '.github/card.json'], env, project)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, text('card/record.json').replace('@v0.1.0', `@v${VERSION}`))
})

test('check refuses with 1 and misuse exits 2', async () => {
  const env = { PATH: process.env.PATH, GITHUB_API_URL: api, GITHUB_GRAPHQL_URL: `${api}/graphql` }
  let r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', 'someone/else'], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /does not download from the releases of someone\/else/)
  r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--tag', 'v1.2.4', '--release'], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no published release v1\.2\.4/)
  r = await spawnNode([BIN, 'check', '--formula', FORMULA, '--repository', SOURCE, '--card', join(HERE, 'fixtures/hub-kit/record-tap.json')], env)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /schema is not a field|is not a field/)
  for (const args of [['check'], ['check', '--formula', FORMULA, '--cask', CASK], ['check', '--bogus'], ['check', '--formula', '/nonexistent.rb'], ['check', '--formula', FORMULA, '--repository', 'nope'], ['nope'], []]) {
    r = await spawnNode([BIN, ...args], env)
    assert.equal(r.status, 2, args.join(' '))
  }
  r = await spawnNode([BIN, '--help'], env)
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^usage: brew-action check/)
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
