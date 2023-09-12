// Test doubles: the fixture release built by a real GoReleaser, and a fake
// GitHub served over HTTP with the API endpoints the action uses: the
// source repository's release, tag commit and files, and the tap's main
// branch, files, commits, tags and organization variables.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
export const ADMITTED = { name: 'PUB_HELLO', value: `hello=${SOURCE}` }

export const read = (p) => readFileSync(fixture(p))
export const text = (p) => readFileSync(fixture(p), 'utf8')

// card is the files of the source repository the record comes from:
// .github/card.json with its icon and preview.
export const card = () => ({
  '.github/card.json': read('card/card.json'),
  'docs/public/icon.svg': read('card/icon.svg'),
  'docs/public/og.png': read('card/og.png'),
})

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
    GOFLAGS: '-modcacherw',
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
  run('goreleaser', 'release', '--clean', '--skip=publish,validate')
  built = join(dir, 'dist')
  return built
}

export const sha1 = (s) => createHash('sha1').update(s).digest('hex')
const bytes = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v))

// FakeGitHub holds releases and files of source repositories and the main
// branch of the tap. Every commit of the tap is { oid, files: Map<path,
// Buffer>, message, changed: Set<path>, verified }: GitHub verifies what an
// App writes, a publication of the action and another push alike.
export class FakeGitHub {
  constructor({ tapFiles = {} } = {}) {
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
    this.tagRace = null // 'head' or 'root': the commit another run tags first
  }

  head() {
    return this.commits.at(-1)
  }

  // release adds a published release of a repository with its assets, a
  // list of names (checksums.txt is the fixture's, the rest empty) or
  // { name: bytes }, and its files at the tag.
  release(repo, tag, { assets = ASSETS, files = card(), draft = false, prerelease = false, sha = SHA } = {}) {
    const key = `${repo.toLowerCase()}@${tag}`
    const named = Array.isArray(assets) ? Object.fromEntries(assets.map((n) => [n, n === 'checksums.txt' ? read('dist/checksums.txt') : ''])) : assets
    const list = Object.entries(named).map(([name, b]) => {
      const id = this.nextAsset++
      this.assets.set(id, bytes(b))
      return { id, name }
    })
    this.releases.set(key, { draft, prerelease, assets: list, sha })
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
      if ([...files.keys()].some((k) => k.startsWith(`${path}/`))) return json(200, [{ type: 'file', path: `${path}/x` }])
      return notFound
    }
    let m

    // --- GraphQL: createCommitOnBranch on the tap ---
    if (req.method === 'POST' && p === '/graphql') {
      const { variables } = JSON.parse(body)
      const input = variables.input
      if (this.moveBeforeCommit > 0) {
        this.moveBeforeCommit--
        this.push({ 'Formula/other.rb': 'class Other < Formula\nend\n' }, 'concurrent')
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
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/releases\/tags\/(.+)$/))) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      if (!r || r.draft) return notFound
      return json(200, { tag_name: m[2], draft: r.draft, prerelease: r.prerelease, assets: r.assets })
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
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/commits\/(v[^/]+)$/))) {
      const r = this.releases.get(`${m[1].toLowerCase()}@${m[2]}`)
      return r ? json(200, { sha: r.sha }) : json(422, { message: `No commit found for SHA: ${m[2]}` })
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
      return c ? json(200, { sha: c.oid, commit: { message: c.message, verification: { verified: c.verified, reason: c.verified ? 'valid' : 'unsigned' } } }) : notFound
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
      const ref = url.searchParams.get('ref')
      const c = this.commits.find((x) => x.oid === ref)
      return c ? contents(c.files, m[1]) : notFound
    }

    // --- the source repository's files at a tag ---
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/))) {
      const files = this.sources.get(`${m[1].toLowerCase()}@${url.searchParams.get('ref')}`)
      return files ? contents(files, m[2]) : notFound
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
