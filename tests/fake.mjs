// Test doubles: the fixture release built by a real GoReleaser, and a fake
// GitHub served over HTTP with the API endpoints the action uses: the
// source repository, its release, tag commit and files, and the tap's main
// branch, files, commits, tags and organization variables.

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { client } from '../scripts/github.mjs'

// SCRATCH holds everything a test process writes, the Go caches of the
// fixture build included, and goes with the process
const SCRATCH = mkdtempSync(join(tmpdir(), 'brew-action-test-'))
process.on('exit', () => {
  // the module cache is read-only
  try {
    execFileSync('chmod', ['-R', 'u+w', SCRATCH], { stdio: 'ignore' })
  } catch {}
  rmSync(SCRATCH, { recursive: true, force: true })
})
export const scratch = (prefix) => mkdtempSync(join(SCRATCH, prefix))

const fixture = (p) => fileURLToPath(new URL(`./fixtures/${p}`, import.meta.url))
export const PROJECT = fixture('project')
// the Formula and the Cask GoReleaser v2.20.3 wrote for the fixture project
export const DIST = fixture('dist')
export const FORMULA = join(DIST, 'homebrew/Formula/hello.rb')
export const CASK = join(DIST, 'homebrew/Casks/hello-app.rb')
export const SOURCE = 'octomation/hello'
export const CATALOG = 'octolab/homebrew-tap'
export const TAG = 'v1.2.3'
export const SHA = 'c0ffee0000000000000000000000000000000001'
export const ASSETS = ['hello_1.2.3_darwin-amd64.tar.gz', 'hello_1.2.3_darwin-arm64.tar.gz', 'hello_1.2.3_linux-amd64.tar.gz', 'hello_1.2.3_linux-arm64.tar.gz', 'checksums.txt']
export const REPOSITORY_ID = 4242
// the source repository as the API describes it: the core reads its
// description, homepage, topics, flags and license
export const REPO = {
  id: REPOSITORY_ID, full_name: SOURCE, description: '👋 Prints its version.', homepage: 'https://hello.example.com/',
  topics: ['go', 'kind--cli', 'theme--dev-workflow', 'family--octolab'], is_template: false, archived: false, fork: false, parent: null,
  license: { spdx_id: 'MIT' }, default_branch: 'main', private: false,
}
// the gate: PUB_BREW admits the source repository by its id, whatever it
// publishes (hello and hello-app)
export const gate = (registry = { [REPOSITORY_ID]: SOURCE }) => ({ name: 'PUB_BREW', value: JSON.stringify(registry) })
export const ADMITTED = gate()

// SHOWCASE is the hugs.json of the made-up tap of the contract: the fake tap
// takes the records of contract 1.
export const SHOWCASE = readFileSync(fixture('hugs/example/homebrew-tap/hugs.json'), 'utf8')

export const read = (p) => readFileSync(fixture(p))
export const text = (p) => readFileSync(fixture(p), 'utf8')

// ICON is a valid icon.svg.
export const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7"/></svg>\n'
export const README = '# Hello\n\nPrints its version, and nothing else.\n'
// picture is the files of the source repository the record takes at the
// tag: README.md, the picture and the icon of the project.
export const picture = () => ({ 'README.md': README, 'docs/public/thumb.png': read('record/thumb.png'), 'docs/public/icon.svg': ICON })

const has = (cmd) => {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
export const HAS = Object.fromEntries(['goreleaser', 'go', 'git'].map((c) => [c, has(c)]))

let built = null
// buildFixture runs GoReleaser on a copy of the fixture project tagged TAG,
// once per process, with no publishing and no user configuration, and
// returns its dist directory. null without goreleaser, go and git.
export function buildFixture() {
  if (built !== null) return built || null
  if (!HAS.goreleaser || !HAS.go || !HAS.git) {
    built = false
    return null
  }
  const dir = scratch('project-')
  cpSync(PROJECT, dir, { recursive: true })
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    TMPDIR: SCRATCH,
    GOCACHE: process.env.GOCACHE || join(SCRATCH, 'gocache'),
    GOMODCACHE: process.env.GOMODCACHE || join(SCRATCH, 'gomodcache'),
    // one go build at a time, with two jobs: the machine runs other work too
    GOFLAGS: '-modcacherw -p=2',
    GOMAXPROCS: '2',
    GOTOOLCHAIN: 'local',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  run('git', 'init', '-q', '-b', 'main')
  run('git', 'add', '-A')
  run('git', 'commit', '-q', '-m', 'fixture')
  run('git', 'tag', TAG)
  run('git', 'remote', 'add', 'origin', `https://github.com/${SOURCE}.git`)
  run('goreleaser', 'release', '--clean', '--skip=publish,validate', '--parallelism=1')
  built = join(dir, 'dist')
  return built
}

export const sha1 = (s) => createHash('sha1').update(s).digest('hex')
const bytes = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v))

// FakeGitHub holds releases and files of source repositories and the main
// branch of the tap. Every commit of the tap is { oid, files: Map<path,
// Buffer>, message, changed: Set<path>, verified }: GitHub verifies what an
// App writes, a publication of the action and another push alike. A tap
// starts with its hugs.json and an empty ownership.yml, which holds no names.
export class FakeGitHub {
  constructor({ tapFiles = {}, showcase = SHOWCASE, ownership = '' } = {}) {
    if (ownership !== null) tapFiles = { 'ownership.yml': ownership, ...tapFiles }
    if (showcase !== null) tapFiles = { 'hugs.json': showcase, ...tapFiles }
    this.repos = new Map([[SOURCE.toLowerCase(), { ...REPO }]]) // repo -> what GET /repos/{repo} answers
    this.releases = new Map() // `${repo}@${tag}` -> { draft, prerelease, assets: [{ id, name }], sha }
    this.assets = new Map() // id -> Buffer
    this.nextAsset = 1
    this.sources = new Map() // `${repo}@${tag}` -> Map<path, Buffer>
    this.commits = [{ oid: sha1('root'), files: new Map(Object.entries(tapFiles).map(([k, v]) => [k, bytes(v)])), message: 'root', changed: new Set(), verified: true }]
    this.tags = new Map() // tag -> oid
    this.variables = [ADMITTED]
    this.variablesStatus = 200 // 401, 403, 404, 500: what reading the variables answers
    this.contentLimit = 1_000_000 // above it, the contents API leaves the content out
    this.requests = []
    this.moveBeforeCommit = 0 // the next N commits find main moved
    this.concurrentFiles = null // what the concurrent run writes, Formula/other.rb by default
    this.tagRace = null // 'head' or 'root': the commit another run tags first
    this.sourceTags = new Map() // repo -> tags without a release
  }

  head() {
    return this.commits.at(-1)
  }

  // release adds a published release of a repository with its assets, a
  // list of names (checksums.txt is the fixture's, the rest empty) or
  // { name: bytes }, and its files at the tag.
  release(repo, tag, { assets = ASSETS, files = picture(), draft = false, prerelease = false, sha = tag === TAG ? SHA : sha1(`${repo}@${tag}`), annotated = false, name = `${tag} — Says hello.`, published_at = '2026-01-02T03:04:05Z' } = {}) {
    const key = `${repo.toLowerCase()}@${tag}`
    const named = Array.isArray(assets) ? Object.fromEntries(assets.map((n) => [n, n === 'checksums.txt' ? read('dist/checksums.txt') : ''])) : assets
    const list = Object.entries(named).map(([name, b]) => {
      const id = this.nextAsset++
      this.assets.set(id, bytes(b))
      return { id, name }
    })
    this.releases.set(key, { draft, prerelease, assets: list, sha, annotated, name, published_at })
    this.sources.set(key, new Map(Object.entries(files).map(([k, v]) => [k, bytes(v)])))
  }

  // push writes (or, with null, deletes) files on main, as another publisher would.
  push(files, message = 'push', { verified = true } = {}) {
    const next = new Map(this.head().files)
    for (const [k, v] of Object.entries(files)) {
      if (v === null) next.delete(k)
      else next.set(k, bytes(v))
    }
    this.commits.push({ oid: sha1(`${this.commits.length}${message}`), files: next, message, changed: new Set(Object.keys(files)), verified })
  }

  file(path) {
    return this.head().files.get(path)?.toString('utf8') ?? null
  }

  handle(req, body) {
    const url = new URL(req.url, 'http://x')
    const p = decodeURIComponent(url.pathname)
    const json = (status, obj) => ({ status, headers: { 'Content-Type': 'application/json' }, body: obj === undefined ? '' : JSON.stringify(obj) })
    const notFound = json(404, { message: 'Not Found' })
    const contents = (files, path) => {
      if (files.has(path)) {
        const b = files.get(path)
        const sha = sha1(b)
        this.blobs ??= new Map()
        this.blobs.set(sha, b)
        if (b.length > this.contentLimit) return json(200, { type: 'file', encoding: 'none', content: '', sha, path })
        return json(200, { type: 'file', encoding: 'base64', content: b.toString('base64'), sha, path })
      }
      const under = [...files.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => k.slice(path.length + 1))
      if (under.length) {
        const names = [...new Set(under.map((k) => k.split('/')[0]))].sort()
        return json(200, names.map((n) => ({ type: under.includes(n) ? 'file' : 'dir', name: n, path: `${path}/${n}` })))
      }
      return notFound
    }
    let m

    // --- GraphQL: createCommitOnBranch on the tap ---
    if (req.method === 'POST' && p === '/graphql') {
      const { variables } = JSON.parse(body)
      const input = variables.input
      if (this.moveBeforeCommit > 0) {
        this.moveBeforeCommit--
        this.push(this.concurrentFiles ?? { 'Formula/other.rb': 'class Other < Formula\nend\n' }, 'concurrent')
      }
      if (input.expectedHeadOid !== this.head().oid) {
        return json(200, { errors: [{ type: 'STALE_DATA', message: `Expected branch to point to "${input.expectedHeadOid}" but it did not` }] })
      }
      const files = {}
      for (const a of input.fileChanges.additions || []) files[a.path] = Buffer.from(a.contents, 'base64')
      for (const d of input.fileChanges.deletions || []) {
        if (!this.head().files.has(d.path)) return json(200, { errors: [{ type: 'UNPROCESSABLE', message: `A path was requested for deletion which does not exist as of commit oid \`${this.head().oid}\`` }] })
        files[d.path] = null
      }
      this.push(files, `${input.message.headline}\n\n${input.message.body}`)
      const c = this.head()
      return json(200, { data: { createCommitOnBranch: { commit: { oid: c.oid, url: `https://github.com/${CATALOG}/commit/${c.oid}` } } } })
    }

    // --- the source repository ---
    // The two trees on the path to the tagged guide declaration.
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/git\/trees\/([a-f0-9]{40})$/))) {
      for (const [key, { sha }] of this.releases) {
        if (!key.startsWith(`${m[1].toLowerCase()}@`)) continue
        const directory = sha1(`${sha}:.github`)
        const file = this.sources.get(key)?.get('.github/hugs.json')
        if (m[2] === sha) {
          const tree = file ? [{ path: '.github', type: 'tree', mode: '040000', sha: directory }] : []
          return json(200, { tree, truncated: false })
        }
        if (file && m[2] === directory) {
          const blob = sha1(file)
          this.blobs ??= new Map()
          this.blobs.set(blob, file)
          return json(200, { truncated: false, tree: [{ path: 'hugs.json', type: 'blob', mode: '100644', sha: blob, size: file.length }] })
        }
      }
      return notFound
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases\/tags\/(.+)$/))) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      if (!r || r.draft) return notFound
      return json(200, { tag_name: m[2], name: r.name, published_at: r.published_at, draft: r.draft, prerelease: r.prerelease, assets: r.assets })
    }
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/releases\/assets\/(\d+)$/))) {
      if (!this.assets.has(Number(m[1]))) return notFound
      if (req.headers.accept !== 'application/octet-stream') return json(200, { id: Number(m[1]) })
      // the API redirects to storage
      return { status: 302, headers: { Location: `/storage/${m[1]}` }, body: '' }
    }
    if ((m = p.match(/^\/storage\/(\d+)$/))) {
      // storage must never see the token
      if (req.headers.authorization) return json(400, { message: 'authorization sent to storage' })
      return { status: 200, headers: { 'Content-Type': 'application/octet-stream' }, body: this.assets.get(Number(m[1])) }
    }
    // the releases of a source repository, newest first as the API gives them
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases$/)) && m[1] !== CATALOG) {
      const repo = m[1].toLowerCase()
      const all = [...this.releases.entries()].filter(([k]) => k.startsWith(`${repo}@`)).map(([k, r]) => ({ tag_name: k.slice(repo.length + 1), draft: r.draft, prerelease: r.prerelease, published_at: r.published_at })).reverse()
      const page = Number(url.searchParams.get('page') || 1)
      const per = Number(url.searchParams.get('per_page') || 30)
      return json(200, all.slice((page - 1) * per, page * per))
    }
    // the tags of a source repository: those of its releases, and extra ones
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/tags$/)) && m[1] !== CATALOG) {
      const repo = m[1].toLowerCase()
      const names = [...this.releases.keys()].filter((k) => k.startsWith(`${repo}@`)).map((k) => k.slice(repo.length + 1))
      for (const t of this.sourceTags.get(repo) ?? []) if (!names.includes(t)) names.push(t)
      const page = Number(url.searchParams.get('page') || 1)
      const per = Number(url.searchParams.get('per_page') || 30)
      return json(200, names.slice((page - 1) * per, page * per).map((name) => ({ name })))
    }
    // the tag of a release: lightweight, or annotated with a tag object
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/git\/ref\/tags\/(v[^/]+)$/)) && m[1] !== CATALOG) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      if (!r) return notFound
      return json(200, { ref: `refs/tags/${m[2]}`, object: r.annotated ? { type: 'tag', sha: sha1(`tag ${r.sha}`) } : { type: 'commit', sha: r.sha } })
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/git\/tags\/([0-9a-f]{40})$/)) && m[1] !== CATALOG) {
      const r = [...this.releases].find(([k, x]) => k.startsWith(`${m[1].toLowerCase()}@`) && x.annotated && sha1(`tag ${x.sha}`) === m[2])?.[1]
      return r ? json(200, { sha: m[2], object: { type: 'commit', sha: r.sha } }) : notFound
    }

    // --- the tap ---
    const tap = `/repos/${CATALOG}`
    if (p === `${tap}/actions/organization-variables`) {
      if (this.variablesStatus === 404) return notFound
      if (this.variablesStatus !== 200) return json(this.variablesStatus, { message: 'Resource not accessible by integration' })
      const page = Number(url.searchParams.get('page') || 1)
      const per = Number(url.searchParams.get('per_page') || 10)
      return json(200, { total_count: this.variables.length, variables: this.variables.slice((page - 1) * per, page * per) })
    }
    if (p === `${tap}/git/ref/heads/main`) return json(200, { object: { sha: this.head().oid, type: 'commit' } })
    if ((m = p.match(new RegExp(`^${tap}/git/ref/tags/(.+)$`)))) {
      return this.tags.has(m[1]) ? json(200, { ref: `refs/tags/${m[1]}`, object: { sha: this.tags.get(m[1]), type: 'commit' } }) : notFound
    }
    if (req.method === 'POST' && p === `${tap}/git/refs`) {
      const { ref, sha } = JSON.parse(body)
      const tag = ref.replace(/^refs\/tags\//, '')
      if (this.tagRace) {
        this.tags.set(tag, this.tagRace === 'root' ? this.commits[0].oid : this.head().oid)
        this.tagRace = null
      }
      if (this.tags.has(tag)) return json(422, { message: 'Reference already exists' })
      if (!this.commits.some((c) => c.oid === sha)) return json(422, { message: 'Object does not exist' })
      this.tags.set(tag, sha)
      return json(201, { ref, object: { sha, type: 'commit' } })
    }
    if ((m = p.match(new RegExp(`^${tap}/commits/([0-9a-f]{40})$`)))) {
      const c = this.commits.find((x) => x.oid === m[1])
      return c ? json(200, { sha: c.oid, commit: { message: c.message, committer: { date: c.date ?? '2026-02-03T04:05:06Z' }, verification: { verified: c.verified, reason: c.verified ? 'valid' : 'unsigned' } } }) : notFound
    }
    if (p === `${tap}/commits`) {
      const at = this.commits.findIndex((c) => c.oid === url.searchParams.get('sha'))
      const path = url.searchParams.get('path')
      const hits = this.commits.slice(0, at + 1).filter((c) => c.changed.has(path)).reverse()
      return json(200, hits.slice(0, 1).map((c) => ({ sha: c.oid })))
    }
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/git\/blobs\/([0-9a-f]+)$/))) {
      const b = this.blobs?.get(m[1])
      return b ? json(200, { sha: m[1], encoding: 'base64', content: b.toString('base64') }) : notFound
    }
    if ((m = p.match(new RegExp(`^${tap}/contents/(.+)$`)))) {
      // without a ref, the default branch
      const ref = url.searchParams.get('ref')
      const c = ref === null ? this.head() : this.commits.find((x) => x.oid === ref)
      return c ? contents(c.files, m[1]) : notFound
    }

    // --- the source repository's files at a tag or its commit ---
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/))) {
      const repo = m[1].toLowerCase()
      const ref = url.searchParams.get('ref')
      const tag = [...this.releases].find(([k, r]) => k.startsWith(`${repo}@`) && r.sha === ref)?.[0]
      const files = this.sources.get(`${repo}@${ref}`) ?? (tag && this.sources.get(tag))
      return files ? contents(files, m[2]) : notFound
    }
    if ((m = p.match(/^\/repositories\/(\d+)$/))) {
      const r = [...this.repos.values()].find((x) => x.id === Number(m[1]))
      return r ? json(200, r) : notFound
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)$/))) {
      const r = this.repos.get(m[1].toLowerCase())
      return r ? json(200, r) : notFound
    }
    return notFound
  }

  async listen() {
    this.server = createServer((req, res) => {
      const chunks = []
      req.on('data', (d) => chunks.push(d))
      req.on('end', () => {
        this.requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization || '' })
        const r = this.handle(req, Buffer.concat(chunks).toString('utf8'))
        res.writeHead(r.status, r.headers)
        res.end(r.body)
      })
    })
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve))
    this.url = `http://127.0.0.1:${this.server.address().port}`
    return this.url
  }

  // clients returns API clients on this server.
  clients(token = 'tap-token') {
    const env = { GITHUB_API_URL: this.url, GITHUB_GRAPHQL_URL: `${this.url}/graphql` }
    const wait = async () => {}
    return { catalogClient: client(token, { env, wait }), sourceClient: client('source-token', { env, wait }) }
  }

  close() {
    this.server?.close()
  }
}

// HAS_JQ tells whether jq is on PATH: the commands the action prints for the
// owner run through it.
export const HAS_JQ = spawnSync('jq', ['--version']).status === 0

// ghCommand runs a command the action prints for the owner of a gate, under
// sh with a stand-in gh: the organization variable is a file (no file, no
// variable), gh api repos/<owner/repo> -q .id prints id, and every write
// replaces the file. Returns { status, stderr, value } with the value after
// the run, or undefined for none.
export function ghCommand(command, { value, id = 4242 } = {}) {
  const dir = scratch('gh-')
  const state = join(dir, 'value')
  if (value !== undefined) writeFileSync(state, value)
  const gh = join(dir, 'gh')
  writeFileSync(gh, `#!${process.execPath}
const fs = require('node:fs')
const a = process.argv.slice(2)
const state = ${JSON.stringify(state)}
const has = fs.existsSync(state)
if (a[0] === 'api' && a[1].startsWith('repos/')) { process.stdout.write('${id}\\n'); process.exit(0) }
if (a[0] === 'variable' && a[1] === 'get') { if (!has) { process.stderr.write('HTTP 404\\n'); process.exit(1) } process.stdout.write(fs.readFileSync(state, 'utf8') + '\\n'); process.exit(0) }
if (a[0] === 'variable' && a[1] === 'set') { fs.writeFileSync(state, a[a.indexOf('--body') + 1]); process.exit(0) }
if (a[0] === 'api' && a[1] === '-X' && a[2] === 'PATCH') { fs.writeFileSync(state, a[a.indexOf('-f') + 1].replace(/^value=/, '')); process.exit(0) }
if (a[0] === 'api' && a[1].startsWith('orgs/')) { if (!has) { process.stderr.write('gh: Not Found (HTTP 404)\\n'); process.exit(1) } process.stdout.write('{}'); process.exit(0) }
process.stderr.write('unexpected: ' + a.join(' ') + '\\n'); process.exit(3)
`)
  chmodSync(gh, 0o755)
  const r = spawnSync('sh', ['-c', command], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: 'utf8' })
  return { status: r.status, stderr: r.stderr, value: existsSync(state) ? readFileSync(state, 'utf8') : undefined }
}
