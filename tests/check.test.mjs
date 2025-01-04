// Pure, zero-network check tests (issue #11):
// - module-graph purity (no network, tap, gate, ownership or offline imports)
// - zero HTTP requests against a refuse-all local server
// - determinism across repeated runs
// - all 6 GitHub event payload fixtures (push, pull_request, pull_request_fork,
//   schedule, workflow_dispatch, workflow_call)
// - event-file & repository-file parsing, stdin '-', mutual exclusion, no
//   implicit GITHUB_EVENT_PATH fallback, strict field validation
// - identity cross-checks & field precedence
// - package-checked output, wrong-kind package refusals, service inputs
// - verify-release subcommand and check --release UsageError
// - skill workflows.mjs migration of older # hub:check:brew v1 regions

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { check, loadRepository, validateRepository } from '../scripts/check.mjs'
import { cli } from '../scripts/cli.mjs'
import { UsageError } from '../scripts/package.mjs'
import { asciiJSON } from '../scripts/record.mjs'
import { connect } from '../skills/brew-action/scripts/workflows.mjs'
import { CASK, CATALOG, FORMULA, ICON, README, REPO, REPOSITORY_ID, scratch, SOURCE } from './fake.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const ACTION = join(ROOT, 'dist/scripts/action.mjs')
const BIN = join(ROOT, 'bin/brew-action.mjs')
const DIST_BIN = join(ROOT, 'dist/bin/brew-action.mjs')
const EVENTS = join(ROOT, 'tests/fixtures/events')
const THUMB = readFileSync(join(ROOT, 'tests/fixtures/record/thumb.png'))

function workspace(files = { 'README.md': README, 'docs/public/thumb.png': THUMB, 'docs/public/icon.svg': ICON }) {
  const dir = scratch('check-ws-')
  for (const [p, b] of Object.entries(files)) {
    mkdirSync(join(dir, p, '..'), { recursive: true })
    writeFileSync(join(dir, p), b)
  }
  return dir
}

function spawnNode(args, env, { cwd, input } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, args, { cwd, env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolvePromise({ status, stdout, stderr }))
    if (input !== undefined) {
      child.stdin.write(input)
      child.stdin.end()
    }
  })
}

function parseOutputs(text) {
  const out = {}
  for (const line of text.split('\n')) {
    if (!line) continue
    const eq = line.indexOf('=')
    out[line.slice(0, eq)] = line.slice(eq + 1)
  }
  return out
}

// ------------------------------------------------------------------ purity

test('purity: scripts/check.mjs and its transitive local imports contain zero network, tap, gate, ownership or offline modules', () => {
  const forbidden = new Set(['github.mjs', 'source.mjs', 'tap.mjs', 'gate.mjs', 'ownership.mjs', 'offline.mjs'])
  const visited = new Set()
  const walk = (file) => {
    const abs = resolve(file)
    if (visited.has(abs)) return
    visited.add(abs)
    const src = readFileSync(abs, 'utf8')
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${abs} must not call fetch`)
    for (const m of src.matchAll(/(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(abs), m[1])
      const base = target.split('/').at(-1)
      assert.ok(!forbidden.has(base), `${abs} must not import ${base}`)
      assert.ok(existsSync(target), `missing local import ${target}`)
      walk(target)
    }
  }
  walk(join(ROOT, 'scripts/check.mjs'))
  assert.ok(visited.has(resolve(ROOT, 'scripts/check.mjs')))
  assert.equal(check.constructor.name, 'Function', 'check is synchronous, not async')
})

test('purity: action command: check makes zero HTTP requests against a refuse-all server even when github-token is set', async () => {
  let requests = 0
  const server = createServer((req, res) => {
    requests++
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ message: 'unexpected network request' }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const api = `http://127.0.0.1:${port}`
  try {
    const cwd = workspace()
    const tmp = scratch('pure-action-')
    const outFile = join(tmp, 'output')
    const sumFile = join(tmp, 'summary')
    writeFileSync(outFile, '')
    writeFileSync(sumFile, '')
    const eventPath = join(EVENTS, 'push.json')
    const env = {
      PATH: process.env.PATH,
      GITHUB_API_URL: api,
      GITHUB_GRAPHQL_URL: `${api}/graphql`,
      GITHUB_REPOSITORY: 'acme/tool',
      GITHUB_REPOSITORY_ID: '700000001',
      GITHUB_WORKSPACE: cwd,
      GITHUB_OUTPUT: outFile,
      GITHUB_STEP_SUMMARY: sumFile,
      INPUT_COMMAND: 'check',
      'INPUT_EVENT-FILE': eventPath,
      INPUT_NAME: 'tool',
      'INPUT_GITHUB-TOKEN': 'ghs_default_workflow_token',
      'INPUT_DRY-RUN': 'false',
    }
    const r = await spawnNode([ACTION], env, { cwd: tmp })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(requests, 0, 'check must make zero HTTP requests')
    assert.deepEqual(parseOutputs(readFileSync(outFile, 'utf8')), {
      decision: 'pass',
      changed: 'false',
      name: 'tool',
      'package-checked': 'false',
    })
  } finally {
    server.close()
  }
})

// ------------------------------------------------------------------ determinism

test('determinism: repeated runs produce byte-identical preview, notes, warnings and refusals', () => {
  const cwd = workspace()
  const opts = { cwd, eventFile: join(EVENTS, 'pull_request.json'), name: 'tool' }
  const first = check(opts)
  const second = check(opts)
  assert.deepEqual(second, first)
  assert.equal(asciiJSON(second.preview), asciiJSON(first.preview))
})

// ------------------------------------------------------------------ 6 GitHub event fixtures

for (const name of ['push', 'pull_request', 'pull_request_fork', 'schedule', 'workflow_dispatch', 'workflow_call']) {
  test(`event fixture ${name}.json works with event-file`, () => {
    const cwd = workspace()
    const file = join(EVENTS, `${name}.json`)
    const payload = JSON.parse(readFileSync(file, 'utf8'))
    const result = check({
      cwd,
      eventFile: file,
      name: 'tool',
      repository: payload.repository.full_name,
      repositoryId: String(payload.repository.id),
    })
    assert.deepEqual(result.refusals, [])
    assert.deepEqual(result.warnings, [])
    assert.equal(result.packageChecked, false)
    assert.equal(result.preview.repository, 'acme/tool')
    assert.equal(result.preview.repository_id, payload.repository.id)
    assert.equal(result.preview.project.kind, 'cli')
    assert.equal(result.preview.project.theme, 'dev-workflow')
    assert.equal(result.preview.project.family, 'acme')
    assert.equal(result.preview.package, null)
    assert.ok(result.notes.some((n) => n.startsWith('package not checked:')))
    if (name === 'pull_request_fork') {
      assert.equal(result.preview.project.fork, true)
      assert.equal(result.preview.project.upstream, null)
      assert.ok(result.notes.some((n) => n.includes('project.upstream is null')))
    } else {
      assert.equal(result.preview.project.fork, false)
      assert.equal(result.preview.project.upstream, null)
      assert.ok(!result.notes.some((n) => n.includes('project.upstream is null')))
    }
  })
}

test('fork repository with parent.full_name sets project.upstream without a fork note; empty parent.full_name sets null with note', () => {
  const cwd = workspace()
  const withParent = check({
    cwd,
    repo: { ...REPO, fork: true, parent: { full_name: 'upstream/hello' } },
    name: 'hello',
  })
  assert.equal(withParent.preview.project.fork, true)
  assert.equal(withParent.preview.project.upstream, 'upstream/hello')
  assert.ok(!withParent.notes.some((n) => n.includes('project.upstream is null')))

  const emptyParent = check({
    cwd,
    repo: { ...REPO, fork: true, parent: { full_name: '' } },
    name: 'hello',
  })
  assert.equal(emptyParent.preview.project.fork, true)
  assert.equal(emptyParent.preview.project.upstream, null)
  assert.ok(emptyParent.notes.some((n) => n.includes('project.upstream is null')))
})

// ------------------------------------------------------------------ input loading, stdin, strict validation

test('event-file and repository-file: mutual exclusion, no implicit GITHUB_EVENT_PATH fallback, stdin "-" in CLI', async () => {
  const cwd = workspace()
  const eventPath = join(EVENTS, 'push.json')
  const repoPath = join(cwd, 'repo.json')
  writeFileSync(repoPath, JSON.stringify(REPO))

  // neither provided — even with GITHUB_EVENT_PATH set, never silently fall back
  assert.throws(() => loadRepository({ cwd }), UsageError)
  const rNoInput = await spawnNode([BIN, 'check', '--name', 'tool', '--dir', cwd], { PATH: process.env.PATH, GITHUB_EVENT_PATH: eventPath })
  assert.equal(rNoInput.status, 2)
  assert.match(rNoInput.stderr, /one of event-file or repository-file is required/)

  // both provided -> UsageError
  assert.throws(() => loadRepository({ eventFile: eventPath, repositoryFile: repoPath, cwd }), /exclude each other/)
  const rBoth = await spawnNode([BIN, 'check', '--event-file', eventPath, '--repository-file', repoPath, '--name', 'hello', '--dir', cwd], { PATH: process.env.PATH })
  assert.equal(rBoth.status, 2)
  assert.match(rBoth.stderr, /exclude each other/)

  // CLI stdin '-' for --repository-file
  const rRepoStdin = await spawnNode([BIN, 'check', '--repository-file', '-', '--name', 'hello', '--dir', cwd], { PATH: process.env.PATH }, { input: JSON.stringify(REPO) })
  assert.equal(rRepoStdin.status, 0, rRepoStdin.stderr)
  assert.equal(JSON.parse(rRepoStdin.stdout).repository, SOURCE)

  // CLI stdin '-' for --event-file
  const rEventStdin = await spawnNode([BIN, 'check', '--event-file', '-', '--name', 'tool', '--dir', cwd], { PATH: process.env.PATH }, { input: readFileSync(eventPath, 'utf8') })
  assert.equal(rEventStdin.status, 0, rEventStdin.stderr)
  assert.equal(JSON.parse(rEventStdin.stdout).repository, 'acme/tool')

  // in-process cli() with io.stdin
  let out = ''
  let err = ''
  const code = await cli(['check', '--repository-file', '-', '--name', 'hello', '--dir', cwd], {
    env: { PATH: process.env.PATH },
    stdin: JSON.stringify(REPO),
    stdout: { write: (s) => (out += s) },
    stderr: { write: (s) => (err += s) },
  })
  assert.equal(code, 0, err)
  assert.equal(JSON.parse(out).repository_id, REPOSITORY_ID)
})

test('strict file and repository schema validation rejects missing, malformed or wrong-typed fields as UsageError', () => {
  const cwd = workspace()
  const write = (name, content) => {
    const p = join(cwd, name)
    writeFileSync(p, content)
    return p
  }

  // file errors
  assert.throws(() => loadRepository({ repositoryFile: join(cwd, 'missing.json'), cwd }), /no such file/)
  assert.throws(() => loadRepository({ repositoryFile: cwd, cwd }), /not a file/)
  assert.throws(() => loadRepository({ repositoryFile: write('bad.json', '{'), cwd }), /not valid JSON/)
  for (const scalar of ['null', '[]', '123', '"str"']) {
    assert.throws(() => loadRepository({ repositoryFile: write('scalar.json', scalar), cwd }), /expected a JSON object/)
  }
  assert.throws(() => loadRepository({ eventFile: write('no-repo.json', '{}'), cwd }), /event payload has no repository object \(events such as schedule omit \.repository; pass repository-file instead\)/)
  assert.throws(() => loadRepository({ eventFile: write('null-repo.json', '{"repository":null}'), cwd }), /event payload has no repository object \(events such as schedule omit \.repository; pass repository-file instead\)/)
  assert.throws(() => loadRepository({ eventFile: write('arr-repo.json', '{"repository":[]}'), cwd }), /event payload has no repository object \(events such as schedule omit \.repository; pass repository-file instead\)/)

  // incomplete schedule event (no .repository) directs callers to repository-file
  const incompleteSchedule = write('schedule-incomplete.json', JSON.stringify({ schedule: '0 7 1 * *' }))
  assert.throws(
    () => check({ cwd, eventFile: incompleteSchedule, name: 'tool' }),
    (err) => err instanceof UsageError && /events such as schedule omit \.repository; pass repository-file instead/.test(err.message),
  )

  // missing topics vs wrong-typed topics vs empty topics []
  assert.throws(
    () => validateRepository({ ...REPO, topics: undefined }),
    (err) => err instanceof UsageError && /topics is required and must be an array of strings/.test(err.message),
  )
  for (const wrongTopics of ['kind--cli', ['kind--cli', 42], null, {}]) {
    assert.throws(
      () => validateRepository({ ...REPO, topics: wrongTopics }),
      (err) => err instanceof UsageError && /topics must be an array of strings/.test(err.message) && !/is required/.test(err.message),
      JSON.stringify(wrongTopics),
    )
  }
  const emptyTopicsOut = check({ cwd, repo: { ...REPO, topics: [] }, name: 'hello' })
  assert.deepEqual(emptyTopicsOut.refusals, [])
  assert.ok(emptyTopicsOut.warnings.some((w) => w.includes('project.kind')))
  assert.ok(emptyTopicsOut.warnings.some((w) => w.includes('project.theme')))

  // valid optional private, visibility, default_branch
  for (const valid of [
    { ...REPO, private: false, visibility: 'public', default_branch: 'main' },
    { ...REPO, private: true, visibility: 'private', default_branch: null },
    { ...REPO, visibility: 'internal' },
  ]) {
    assert.equal(validateRepository(valid), valid)
  }

  // required and optional fields
  const badRepos = [
    [{ ...REPO, id: undefined }, /id must be a positive safe integer/],
    [{ ...REPO, id: '4242' }, /id must be a positive safe integer/],
    [{ ...REPO, id: 0 }, /id must be a positive safe integer/],
    [{ ...REPO, id: -5 }, /id must be a positive safe integer/],
    [{ ...REPO, id: 1.5 }, /id must be a positive safe integer/],
    [{ ...REPO, id: Number.MAX_SAFE_INTEGER + 1 }, /id must be a positive safe integer/],
    [{ ...REPO, full_name: undefined }, /full_name must be owner\/name/],
    [{ ...REPO, full_name: 'not-a-repo' }, /full_name must be owner\/name/],
    [{ ...REPO, topics: undefined }, /topics is required and must be an array of strings/],
    [{ ...REPO, topics: 'kind--cli' }, /topics must be an array of strings/],
    [{ ...REPO, topics: ['kind--cli', 42] }, /topics must be an array of strings/],
    [{ ...REPO, is_template: undefined }, /is_template must be a boolean/],
    [{ ...REPO, is_template: 'false' }, /is_template must be a boolean/],
    [{ ...REPO, archived: undefined }, /archived must be a boolean/],
    [{ ...REPO, archived: 0 }, /archived must be a boolean/],
    [{ ...REPO, fork: undefined }, /fork must be a boolean/],
    [{ ...REPO, fork: null }, /fork must be a boolean/],
    // optional fields with wrong types
    [{ ...REPO, description: 123 }, /description must be a string or null/],
    [{ ...REPO, homepage: ['https://example.com'] }, /homepage must be a string or null/],
    [{ ...REPO, default_branch: 42 }, /default_branch must be a string or null/],
    [{ ...REPO, private: 'false' }, /private must be a boolean/],
    [{ ...REPO, visibility: 'secret' }, /visibility must be one of public, private, internal/],
    [{ ...REPO, visibility: 123 }, /visibility must be one of public, private, internal/],
    [{ ...REPO, license: 'MIT' }, /license must be an object or null/],
    [{ ...REPO, license: { spdx_id: 123 } }, /license\.spdx_id must be a string or null/],
    [{ ...REPO, parent: 'upstream/hello' }, /parent must be an object or null/],
    [{ ...REPO, parent: { full_name: 123 } }, /parent\.full_name must be a string or null/],
  ]
  for (const [bad, pattern] of badRepos) {
    assert.throws(() => validateRepository(bad), (err) => err instanceof UsageError && pattern.test(err.message), JSON.stringify(bad))
  }
})

test('purity: bundled action and CLI subprocesses make zero outbound network requests on valid and malformed inputs', async () => {
  const cwd = workspace()
  const tmp = scratch('net-block-')
  const blocker = join(tmp, 'block-network.mjs')
  writeFileSync(
    blocker,
    [
      "import dns from 'node:dns'",
      "import dnsPromises from 'node:dns/promises'",
      "import http from 'node:http'",
      "import https from 'node:https'",
      "import module from 'node:module'",
      "import net from 'node:net'",
      "import tls from 'node:tls'",
      'const fail = (api) => () => {',
      '  process.stderr.write(`NETWORK_BLOCKED:${api}\\n`)',
      '  throw new Error(`NETWORK_BLOCKED:${api}`)',
      '}',
      "globalThis.fetch = fail('fetch')",
      "http.request = fail('http.request')",
      "http.get = fail('http.get')",
      "https.request = fail('https.request')",
      "https.get = fail('https.get')",
      "net.connect = fail('net.connect')",
      "net.createConnection = fail('net.createConnection')",
      "net.Socket.prototype.connect = fail('net.Socket.connect')",
      "tls.connect = fail('tls.connect')",
      "dns.lookup = fail('dns.lookup')",
      "dns.resolve = fail('dns.resolve')",
      "dns.resolve4 = fail('dns.resolve4')",
      "dns.resolve6 = fail('dns.resolve6')",
      "dnsPromises.lookup = fail('dns.promises.lookup')",
      "dnsPromises.resolve = fail('dns.promises.resolve')",
      'module.syncBuiltinESMExports()',
      '',
    ].join('\n'),
  )
  const importUrl = pathToFileURL(blocker).href

  const incompleteSchedule = join(tmp, 'schedule-incomplete.json')
  writeFileSync(incompleteSchedule, JSON.stringify({ schedule: '0 7 1 * *' }))
  const missingTopics = join(tmp, 'missing-topics.json')
  const { topics: _omitted, ...repoNoTopics } = REPO
  writeFileSync(missingTopics, JSON.stringify(repoNoTopics))
  const emptyTopics = join(tmp, 'empty-topics.json')
  writeFileSync(emptyTopics, JSON.stringify({ ...REPO, topics: [] }))
  const badJson = join(tmp, 'bad.json')
  writeFileSync(badJson, '{not json')

  const forkEvent = join(EVENTS, 'pull_request_fork.json')
  const pushEvent = join(EVENTS, 'push.json')

  const runAction = (extraEnv) => {
    const outFile = join(tmp, `out-${Math.random().toString(36).slice(2)}`)
    const sumFile = join(tmp, `sum-${Math.random().toString(36).slice(2)}`)
    writeFileSync(outFile, '')
    writeFileSync(sumFile, '')
    return spawnNode(
      ['--import', importUrl, ACTION],
      {
        PATH: process.env.PATH,
        GITHUB_WORKSPACE: cwd,
        GITHUB_OUTPUT: outFile,
        GITHUB_STEP_SUMMARY: sumFile,
        INPUT_COMMAND: 'check',
        INPUT_NAME: 'tool',
        'INPUT_GITHUB-TOKEN': 'ghs_should_never_be_used',
        'INPUT_DRY-RUN': 'false',
        ...extraEnv,
      },
      { cwd: tmp },
    )
  }

  const runCli = (args, extraEnv = {}) =>
    spawnNode(['--import', importUrl, DIST_BIN, ...args], { PATH: process.env.PATH, ...extraEnv }, { cwd: tmp })

  // Valid inputs: push event, fork event without parent, repository-file with topics: []
  for (const [label, extraEnv] of [
    ['action push event', { 'INPUT_EVENT-FILE': pushEvent, GITHUB_REPOSITORY: 'acme/tool', GITHUB_REPOSITORY_ID: '700000001' }],
    ['action fork event without parent', { 'INPUT_EVENT-FILE': forkEvent, GITHUB_REPOSITORY: 'acme/tool', GITHUB_REPOSITORY_ID: '700000002' }],
    ['action repository-file empty topics', { 'INPUT_REPOSITORY-FILE': emptyTopics, INPUT_NAME: 'hello', GITHUB_REPOSITORY: SOURCE, GITHUB_REPOSITORY_ID: String(REPOSITORY_ID) }],
  ]) {
    const r = await runAction(extraEnv)
    assert.equal(r.status, 0, `${label}: ${r.stdout}${r.stderr}`)
    assert.doesNotMatch(r.stdout + r.stderr, /NETWORK_BLOCKED/, label)
    if (label.includes('fork')) {
      assert.match(r.stdout, /project\.upstream is null/)
    }
  }

  for (const [label, args] of [
    ['cli push event', ['check', '--event-file', pushEvent, '--name', 'tool', '--dir', cwd]],
    ['cli fork event without parent', ['check', '--event-file', forkEvent, '--name', 'tool', '--dir', cwd]],
    ['cli repository-file empty topics', ['check', '--repository-file', emptyTopics, '--name', 'hello', '--dir', cwd]],
  ]) {
    const r = await runCli(args)
    assert.equal(r.status, 0, `${label}: ${r.stdout}${r.stderr}`)
    assert.doesNotMatch(r.stdout + r.stderr, /NETWORK_BLOCKED/, label)
    if (label.includes('fork')) {
      const preview = JSON.parse(r.stdout)
      assert.equal(preview.project.fork, true)
      assert.equal(preview.project.upstream, null)
      assert.match(r.stderr, /project\.upstream is null/)
    }
  }

  // Malformed and refused inputs: incomplete schedule, missing topics, broken JSON, identity mismatch
  for (const [label, extraEnv, expectedStatus, expectedPattern] of [
    ['action incomplete schedule', { 'INPUT_EVENT-FILE': incompleteSchedule }, 2, /events such as schedule omit \.repository; pass repository-file instead/],
    ['action missing topics', { 'INPUT_REPOSITORY-FILE': missingTopics, INPUT_NAME: 'hello' }, 2, /topics is required and must be an array of strings/],
    ['action bad JSON', { 'INPUT_REPOSITORY-FILE': badJson, INPUT_NAME: 'hello' }, 2, /not valid JSON/],
    ['action identity mismatch', { 'INPUT_EVENT-FILE': pushEvent, GITHUB_REPOSITORY_ID: '999999' }, 1, /workflow runs in repository 999999/],
  ]) {
    const r = await runAction(extraEnv)
    assert.equal(r.status, expectedStatus, `${label}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, expectedPattern, label)
    assert.doesNotMatch(r.stdout + r.stderr, /NETWORK_BLOCKED/, label)
  }

  for (const [label, args, extraEnv, expectedStatus, expectedPattern] of [
    ['cli incomplete schedule', ['check', '--event-file', incompleteSchedule, '--name', 'tool', '--dir', cwd], {}, 2, /events such as schedule omit \.repository; pass repository-file instead/],
    ['cli missing topics', ['check', '--repository-file', missingTopics, '--name', 'hello', '--dir', cwd], {}, 2, /topics is required and must be an array of strings/],
    ['cli bad JSON', ['check', '--repository-file', badJson, '--name', 'hello', '--dir', cwd], {}, 2, /not valid JSON/],
    ['cli identity mismatch', ['check', '--event-file', pushEvent, '--name', 'tool', '--dir', cwd], { GITHUB_REPOSITORY_ID: '999999' }, 1, /workflow runs in repository 999999/],
  ]) {
    const r = await runCli(args, extraEnv)
    assert.equal(r.status, expectedStatus, `${label}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, expectedPattern, label)
    assert.doesNotMatch(r.stdout + r.stderr, /NETWORK_BLOCKED/, label)
  }
})

// ------------------------------------------------------------------ identity cross-checks & precedence

test('identity cross-checks: GITHUB_REPOSITORY (case-insensitive) and GITHUB_REPOSITORY_ID', () => {
  const cwd = workspace()
  const okCase = check({ cwd, repo: REPO, name: 'hello', repository: 'Octomation/Hello', repositoryId: String(REPOSITORY_ID) })
  assert.deepEqual(okCase.refusals, [])

  const badName = check({ cwd, repo: REPO, name: 'hello', repository: 'someone/else' })
  assert.deepEqual(badName.refusals, ['octomation/hello does not match repository someone/else'])

  const badId = check({ cwd, repo: REPO, name: 'hello', repositoryId: '9999' })
  assert.deepEqual(badId.refusals, ['octomation/hello has id 4242, but the workflow runs in repository 9999'])
})

test('name precedence: explicit name overrides basename of formula/cask; neither is UsageError', () => {
  const cwd = workspace()
  assert.equal(check({ cwd, repo: REPO, formula: FORMULA }).name, 'hello')
  assert.equal(check({ cwd, repo: REPO, formula: FORMULA, name: 'hello-cli' }).name, 'hello-cli')
  assert.throws(() => check({ cwd, repo: REPO }), UsageError)
})

// ------------------------------------------------------------------ package-checked & service inputs

test('package-checked, missing package file UsageError, wrong-kind package refusal, service inputs', () => {
  const cwd = workspace()
  // missing formula/cask file -> UsageError
  assert.throws(() => check({ cwd, repo: REPO, formula: 'does-not-exist.rb' }), (err) => err instanceof UsageError && /no such file/.test(err.message))
  assert.throws(() => check({ cwd, repo: REPO, formula: cwd, name: 'hello' }), (err) => err instanceof UsageError && /not a file/.test(err.message))

  // Cask passed as formula -> refusal
  const caskAsFormula = check({ cwd, repo: REPO, formula: CASK, name: 'hello-app' })
  assert.equal(caskAsFormula.packageChecked, true)
  assert.ok(caskAsFormula.refusals.some((r) => r === 'it is a Cask, not a Formula; pass it as cask'), caskAsFormula.refusals.join('\n'))

  // Formula passed as cask -> refusal
  const formulaAsCask = check({ cwd, repo: REPO, cask: FORMULA, name: 'hello' })
  assert.equal(formulaAsCask.packageChecked, true)
  assert.ok(formulaAsCask.refusals.some((r) => r === 'it is a Formula, not a Cask; pass it as formula'), formulaAsCask.refusals.join('\n'))

  // invalid non-Formula file -> refusal
  const bogus = join(cwd, 'bogus.rb')
  writeFileSync(bogus, '# just a comment\n')
  const bogusOut = check({ cwd, repo: REPO, formula: bogus, name: 'bogus' })
  assert.ok(bogusOut.refusals.some((r) => r === 'no "class <Name> < Formula" line: not a Formula'), bogusOut.refusals.join('\n'))

  // service-url / service-open without package file -> warning, packageChecked: false
  const noPkgService = check({ cwd, repo: REPO, name: 'hello', serviceUrl: 'http://hello.localhost:18080/', serviceOpen: 'hello open' })
  assert.equal(noPkgService.packageChecked, false)
  assert.deepEqual(noPkgService.refusals, [])
  assert.ok(noPkgService.warnings.includes('service-url and service-open are not checked against a package file: there is none'))

  // invalid service-open -> UsageError
  assert.throws(() => check({ cwd, repo: REPO, name: 'hello', serviceOpen: 'hello  open' }), (err) => err instanceof UsageError && /service-open: one line of text with single spaces/.test(err.message))
})

// ------------------------------------------------------------------ foreign inputs on publish / link / describe / verify-release

test('foreign inputs: event-file and repository-file are rejected on publish, link, describe and verify-release', async () => {
  const cwd = workspace()
  const eventPath = join(EVENTS, 'push.json')
  for (const args of [
    ['verify-release', '--formula', FORMULA, '--event-file', eventPath],
    ['verify-release', '--formula', FORMULA, '--repository-file', eventPath],
    ['link', '--catalog', CATALOG, '--formula', FORMULA, '--event-file', eventPath],
    ['describe', '--hub', cwd, '--catalog', CATALOG, '--repository-file', eventPath],
  ]) {
    let err = ''
    const code = await cli(args, { env: { PATH: process.env.PATH }, stdout: { write: () => {} }, stderr: { write: (s) => (err += s) } })
    assert.equal(code, 2, args.join(' '))
    assert.match(err, /not with/)
  }
})

// ------------------------------------------------------------------ skill migration of older # hub:check:brew v1

test('skill workflows.mjs upgrades an older # hub:check:brew v1 region and discovers catalog from cd.hub.yml', () => {
  const dir = scratch('skill-upgrade-')
  mkdirSync(join(dir, '.github/workflows'), { recursive: true })
  // first connect fresh project to get valid cd.hub.yml & ci.hub.yml
  const initial = connect(dir, { catalog: 'acme/homebrew-tap', name: 'tool', sha: 'a'.repeat(40) })
  for (const [p, t] of initial.files) {
    mkdirSync(join(dir, p, '..'), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
  // simulate older v0.4.0 # hub:check:brew v1 region with catalog-repository and no event-file
  const ciPath = join(dir, '.github/workflows/ci.hub.yml')
  const oldCi = readFileSync(ciPath, 'utf8').replace(
    '          event-file: ${{ github.event_path }}',
    '          catalog-repository: acme/homebrew-tap',
  )
  writeFileSync(ciPath, oldCi)
  assert.match(readFileSync(ciPath, 'utf8'), /catalog-repository: acme\/homebrew-tap/)

  // re-run connect WITHOUT passing --catalog or --name (discovered from cd.hub.yml!)
  const upgraded = connect(dir, { sha: 'a'.repeat(40) })
  assert.deepEqual([...upgraded.files.keys()], ['.github/workflows/ci.hub.yml'])
  const nextCi = upgraded.files.get('.github/workflows/ci.hub.yml')
  assert.match(nextCi, /# hub:check:brew v1/)
  assert.match(nextCi, /event-file: \$\{\{ github\.event_path \}\}/)
  assert.doesNotMatch(nextCi, /catalog-repository/)
  assert.ok(upgraded.notes.some((n) => n.includes('hub:check:brew replaced:')), upgraded.notes.join('\n'))
})
