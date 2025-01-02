import { workingGuide } from '@octolab/hugs/project'
// The mode without network: the same commands on API clients that answer
// from files. Two clients with the { rest, graphql, asset } shape of
// github.mjs's client:
//
// - replayClient(dir) answers the GET requests the commands send about a
//   source repository from snapshots in the layout of the hub package's
//   fixtures/snapshots (see tests/fixtures/hub/snapshots/README.md): the
//   repository, by name and by id, the release of a tag, the ref of a tag,
//   README.md and docs/public/ at a ref, and the release assets of a fixture
//   of checksums;
// - localTapClient(dir) is the tap: its files are a local directory, a
//   commit writes the files and appends a line (message, trailers, paths)
//   to a journal outside catalog/, a tag goes to the journal of tags, and
//   PUB_BREW is a value given to it.
//
// clientsFromEnv picks them by environment variables, never by inputs:
//
//   BREW_ACTION_SNAPSHOTS=<dir>   source repositories from snapshots
//   BREW_ACTION_ASSETS=<dir>      release assets: <owner>__<name>/<tag>/checksums.txt
//   BREW_ACTION_OVERLAY=<dir>     overlay-target.json and media/<block>/thumb.png
//   BREW_ACTION_TAP_DIR=<dir>     the tap is this directory
//   BREW_ACTION_TAP_JOURNAL=<dir> its journal, <tap>/.brew-action by default
//   BREW_ACTION_PUB_BREW=<json>   the value of PUB_BREW the local tap shares

import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

import { APIError, client } from './github.mjs'
import { rawOwnership } from './ownership.mjs'

const sha1 = (s) => createHash('sha1').update(s).digest('hex')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const maybe = (p) => (existsSync(p) ? readFileSync(p) : null)
const fileAnswer = (path, bytes) => ({ type: 'file', name: path.split('/').at(-1), path, sha: sha1(bytes), size: bytes.length, encoding: 'base64', content: bytes.toString('base64') })
const refuseMethod = (method, path) => {
  throw new APIError(`${method} ${path}: the snapshots answer GET requests only`, 405)
}

// The files of a snapshot by the path they have in the repository.
const SNAPSHOT_FILES = { 'README.md': 'README.md', 'docs/public/thumb.png': 'thumb.png', 'docs/public/icon.svg': 'icon.svg' }

// loadSnapshots indexes a snapshots directory: one entry per repository with
// its variants (main, head, tags/<tag>), each { block, dir, repo, release,
// files }; block is the name of its core block in stubs/core/.
export function loadSnapshots(dir, { overlay = null } = {}) {
  const over = overlay && existsSync(join(overlay, 'overlay-target.json')) ? json(join(overlay, 'overlay-target.json')).projects ?? {} : {}
  const repos = new Map()
  for (const entry of readdirSync(dir).sort()) {
    const base = join(dir, entry)
    if (!statSync(base).isDirectory() || !existsSync(join(base, 'repo.json'))) continue
    const variants = []
    const add = (path, kind, block) => {
      if (!existsSync(join(path, 'repo.json'))) return
      const repo = json(join(path, 'repo.json'))
      const o = over[repo.full_name]
      if (o?.add_topics) repo.topics = [...(repo.topics ?? []), ...o.add_topics]
      const media = o?.thumb && overlay ? join(overlay, 'media', block, 'thumb.png') : null
      variants.push({
        kind, block, dir: path, repo,
        release: existsSync(join(path, 'release.json')) ? json(join(path, 'release.json')) : null,
        files: existsSync(join(path, 'files.json')) ? json(join(path, 'files.json')) : {},
        thumb: media && existsSync(media) ? media : null,
      })
    }
    add(base, 'main', entry)
    add(join(base, 'head'), 'head', `${entry}--head`)
    const tags = join(base, 'tags')
    if (existsSync(tags)) for (const t of readdirSync(tags).sort()) add(join(tags, t), 'tag', `${entry}--${t}`)
    const main = variants[0]
    repos.set(main.repo.full_name.toLowerCase(), { entry, repo: main.repo, variants })
  }
  return repos
}

// readVariantFile reads a file of a variant by its path in the repository.
function readVariantFile(v, path) {
  if (path === 'docs/public/thumb.png' && v.thumb) return readFileSync(v.thumb)
  const name = SNAPSHOT_FILES[path]
  return name ? maybe(join(v.dir, name)) : null
}

// replayClient answers from snapshots. variant names the variant that
// answers for the default branch ('main' or 'head'); without it the main
// snapshot answers when it was taken on the default branch, head/ otherwise.
export function replayClient(dir, { assets = null, overlay = null, variant = null } = {}) {
  const repos = loadSnapshots(dir, { overlay })
  const byId = new Map([...repos.values()].map((r) => [r.repo.id, r]))
  const requests = []
  // asset ids: one per file of a fixture, in a stable order
  const assetFiles = new Map()
  const releaseAssets = (r, tag) => {
    const sums = assets ? join(assets, r.entry, tag, 'checksums.txt') : null
    if (!sums || !existsSync(sums)) return []
    const names = [...readFileSync(sums, 'utf8').matchAll(/^[0-9a-fA-F]{64} [ *](\S.*?)\s*$/gm)].map((m) => m[1])
    return [...names, 'checksums.txt'].map((name) => {
      const id = Number.parseInt(sha1(`${r.entry}/${tag}/${name}`).slice(0, 12), 16)
      assetFiles.set(id, name === 'checksums.txt' ? sums : null)
      return { id, name }
    })
  }
  const tagged = (r, tag) => r.variants.find((v) => v.kind !== 'head' && v.release?.tag_name === tag)
  const atRef = (r, ref) => {
    if (ref && ref !== r.repo.default_branch) {
      return (
        r.variants.find((v) => v.kind !== 'head' && (v.release?.tag_name === ref || v.release?.sha === ref)) ??
        r.variants.find((v) => v.files.ref_sha === ref) ??
        null
      )
    }
    if (variant) return r.variants.find((v) => v.kind === variant) ?? null
    return r.variants.find((v) => v.kind === 'main' && v.files.ref_kind === 'default_branch') ?? r.variants.find((v) => v.kind === 'head') ?? null
  }
  const tagObject = (sha) => sha1(`tag object ${sha}`)

  const rest = async (method, path) => {
    requests.push({ method, path })
    if (method !== 'GET') refuseMethod(method, path)
    const url = new URL(path, 'http://replay')
    const p = decodeURIComponent(url.pathname)
    let m
    if ((m = /^\/repositories\/(\d+)$/.exec(p))) {
      const r = byId.get(Number(m[1]))
      return r ? structuredClone(r.repo) : null
    }
    if (!(m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(p))) return null
    const r = repos.get(`${m[1]}/${m[2]}`.toLowerCase())
    if (!r) return null
    const rest = m[3] ?? ''
    if (rest === '') return structuredClone(r.repo)
    // A fixture of an untagged default branch can predate ref_sha.
    const commitOf = (v) => v.files.ref_sha ?? v.release?.sha ?? sha1(v.block)
    if (rest.startsWith('/commits/')) {
      const v = atRef(r, rest.slice('/commits/'.length))
      return v ? { sha: commitOf(v) } : null
    }
    if (rest.startsWith('/git/trees/')) {
      const ref = rest.slice('/git/trees/'.length)
      const v = r.variants.find((v) => commitOf(v) === ref)
      if (v) {
        const guide = workingGuide(v.dir)
        return { truncated: false, tree: guide ? [{ path: '.github', type: 'tree', mode: '040000', sha: sha1(v.dir) }] : [] }
      }
      const parent = r.variants.find((v) => sha1(v.dir) === ref)
      if (!parent) return null
      const bytes = workingGuide(parent.dir)
      return { truncated: false, tree: [{ path: 'hugs.json', type: 'blob', mode: '100644', sha: sha1(bytes), size: bytes.length }] }
    }
    if (rest.startsWith('/git/blobs/')) {
      for (const v of r.variants) {
        const bytes = workingGuide(v.dir)
        if (bytes && rest === `/git/blobs/${sha1(bytes)}`) return fileAnswer('.github/hugs.json', bytes)
      }
    }
    if (rest === '/tags') {
      // the names of tags.json, one page: what a snapshot recorded
      const f = join(dir, r.entry, 'tags.json')
      if ((url.searchParams.get('page') ?? '1') !== '1' || !existsSync(f)) return []
      return (json(f).names ?? []).map((name) => ({ name }))
    }
    if (rest === '/releases') {
      // the published releases the snapshots recorded, one page
      if ((url.searchParams.get('page') ?? '1') !== '1') return []
      return r.variants.filter((v) => v.kind !== 'head' && v.release?.published_at).map((v) => ({ tag_name: v.release.tag_name, draft: false, prerelease: v.release.prerelease === true }))
    }
    if ((m = /^\/releases\/tags\/(.+)$/.exec(rest))) {
      const v = tagged(r, m[1])
      if (!v || !v.release.published_at) return null
      const { tag_name, name, published_at, prerelease } = v.release
      return { tag_name, name, published_at, prerelease: prerelease === true, draft: false, assets: releaseAssets(r, tag_name) }
    }
    if ((m = /^\/git\/ref\/tags\/(.+)$/.exec(rest))) {
      const v = tagged(r, m[1])
      if (!v) return null
      const annotated = v.release.tag_object === 'annotated'
      return { ref: `refs/tags/${m[1]}`, object: annotated ? { type: 'tag', sha: tagObject(v.release.sha) } : { type: 'commit', sha: v.release.sha } }
    }
    if ((m = /^\/git\/tags\/([0-9a-f]{40})$/.exec(rest))) {
      const v = r.variants.find((x) => x.release?.sha && tagObject(x.release.sha) === m[1])
      return v ? { sha: m[1], object: { type: 'commit', sha: v.release.sha } } : null
    }
    if ((m = /^\/contents\/(.+)$/.exec(rest))) {
      const v = atRef(r, url.searchParams.get('ref'))
      if (!v) return null
      const bytes = readVariantFile(v, m[1])
      return bytes ? fileAnswer(m[1], bytes) : null
    }
    return null
  }
  const graphql = async () => {
    throw new APIError('graphql: the snapshots are read-only', 405)
  }
  const asset = async (path) => {
    requests.push({ method: 'GET', path })
    const m = /\/releases\/assets\/(\d+)$/.exec(path)
    if (!m || !assetFiles.has(Number(m[1]))) return null
    const file = assetFiles.get(Number(m[1]))
    return file ? readFileSync(file) : Buffer.alloc(0)
  }
  return { rest, graphql, asset, requests, repos }
}

// --- the tap as a local directory ------------------------------------------------------

export const ROOT_COMMIT = sha1('brew-action local tap root')

// localTapClient is the tap catalog as the directory dir: main is its files,
// the journal holds commits.jsonl (one commit a line: oid, parent, message,
// the paths it wrote and deleted) and tags.json. gate is the value of
// PUB_BREW shared with the tap, or undefined for none.
export function localTapClient(dir, { catalog, gate, journal = join(dir, '.brew-action') } = {}) {
  const root = resolve(dir)
  const jdir = resolve(journal)
  const commitsFile = join(jdir, 'commits.jsonl')
  const tagsFile = join(jdir, 'tags.json')
  const commits = () => (existsSync(commitsFile) ? readFileSync(commitsFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const head = () => commits().at(-1)?.oid ?? ROOT_COMMIT
  const tags = () => (existsSync(tagsFile) ? json(tagsFile) : {})
  const known = (sha) => sha === ROOT_COMMIT || commits().some((c) => c.oid === sha)
  const inside = (path) => {
    const abs = resolve(root, path)
    if (abs !== root && !abs.startsWith(root + sep)) throw new APIError(`${path}: outside the tap`, 422)
    if (abs === jdir || abs.startsWith(jdir + sep)) throw new APIError(`${path}: the journal is not a file of the tap`, 422)
    return abs
  }
  const prefix = `/repos/${catalog}`

  const rest = async (method, path, body) => {
    const url = new URL(path, 'http://local')
    const p = decodeURIComponent(url.pathname)
    if (!p.startsWith(`${prefix}/`)) return null
    const sub = p.slice(prefix.length)
    let m
    if (method === 'GET' && sub === '/git/ref/heads/main') return { ref: 'refs/heads/main', object: { sha: head(), type: 'commit' } }
    if (method === 'GET' && sub === '/actions/organization-variables') {
      const variables = gate === undefined ? [] : [{ name: 'PUB_BREW', value: gate }]
      return { total_count: variables.length, variables }
    }
    if (method === 'GET' && (m = /^\/contents\/(.+)$/.exec(sub))) {
      const ref = url.searchParams.get('ref')
      if (ref && !known(ref) && ref !== 'main') return null
      if (ref && ref !== 'main' && ref !== head()) throw new APIError(`GET ${path}: the local tap keeps main only, not ${ref}`, 422)
      const abs = inside(m[1])
      if (!existsSync(abs)) return null
      if (statSync(abs).isDirectory()) {
        return readdirSync(abs).sort().filter((n) => resolve(abs, n) !== jdir).map((n) => ({
          type: statSync(join(abs, n)).isDirectory() ? 'dir' : 'file', name: n, path: `${m[1]}/${n}`,
        }))
      }
      return fileAnswer(m[1], readFileSync(abs))
    }
    if (method === 'GET' && (m = /^\/git\/ref\/tags\/(.+)$/.exec(sub))) {
      const sha = tags()[m[1]]
      return sha ? { ref: `refs/tags/${m[1]}`, object: { sha, type: 'commit' } } : null
    }
    if (method === 'POST' && sub === '/git/refs') {
      const tag = String(body?.ref ?? '').replace(/^refs\/tags\//, '')
      const all = tags()
      if (all[tag]) throw new APIError(`POST ${path}: 422 Reference already exists`, 422)
      if (!known(body.sha)) throw new APIError(`POST ${path}: 422 Object does not exist`, 422)
      all[tag] = body.sha
      mkdirSync(jdir, { recursive: true })
      writeFileSync(tagsFile, `${JSON.stringify(all, null, 2)}\n`)
      return { ref: body.ref, object: { sha: body.sha, type: 'commit' } }
    }
    if (method === 'GET' && (m = /^\/commits\/([0-9a-f]{40})$/.exec(sub))) {
      const c = commits().find((x) => x.oid === m[1])
      if (!c) return m[1] === ROOT_COMMIT ? { sha: m[1], commit: { message: 'root', verification: { verified: false, reason: 'unsigned' } } } : null
      return { sha: c.oid, commit: { message: c.message, verification: { verified: true, reason: 'valid' } } }
    }
    if (method === 'GET' && sub === '/commits') {
      const all = commits()
      const at = all.findIndex((c) => c.oid === url.searchParams.get('sha'))
      const file = url.searchParams.get('path')
      const hit = all.slice(0, at + 1).reverse().find((c) => c.additions.includes(file) || c.deletions.includes(file))
      return hit ? [{ sha: hit.oid }] : []
    }
    if (method === 'GET') return null
    throw new APIError(`${method} ${path}: the local tap does not answer it`, 405)
  }

  // createCommitOnBranch, the one mutation the commands send.
  const graphql = async (query, variables) => {
    const input = variables?.input
    if (!/createCommitOnBranch/.test(query) || !input) throw new APIError('graphql: the local tap answers createCommitOnBranch only', 405)
    const now = head()
    if (input.expectedHeadOid !== now) {
      const err = new APIError(`graphql: Expected branch to point to "${input.expectedHeadOid}" but it did not`, 200)
      err.graphql = [{ type: 'STALE_DATA', message: err.message }]
      throw err
    }
    const additions = input.fileChanges?.additions ?? []
    const deletions = input.fileChanges?.deletions ?? []
    for (const d of deletions) {
      if (!existsSync(inside(d.path))) {
        const err = new APIError(`graphql: A path was requested for deletion which does not exist as of commit oid \`${now}\``, 200)
        err.graphql = [{ type: 'UNPROCESSABLE', message: err.message }]
        throw err
      }
    }
    for (const a of additions) {
      const abs = inside(a.path)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, Buffer.from(a.contents, 'base64'))
    }
    for (const d of deletions) {
      const abs = inside(d.path)
      rmSync(abs)
      // git keeps no empty directories
      for (let up = dirname(abs); up !== root && readdirSync(up).length === 0; up = dirname(up)) rmSync(up, { recursive: true })
    }
    const message = input.message.body ? `${input.message.headline}\n\n${input.message.body}` : input.message.headline
    const oid = sha1(`${now}\n${message}\n${JSON.stringify(additions.map((a) => [a.path, sha1(a.contents)]))}\n${JSON.stringify(deletions)}`)
    mkdirSync(jdir, { recursive: true })
    appendFileSync(commitsFile, `${JSON.stringify({ oid, parent: now, message, additions: additions.map((a) => a.path), deletions: deletions.map((d) => d.path) })}\n`)
    return { createCommitOnBranch: { commit: { oid, url: `file://${root}#${oid}` } } }
  }

  const asset = async () => null
  return { rest, graphql, asset, dir: root, journal: jdir, head, commits, tags }
}

// clientsFromEnv returns the clients of a run: { source, tap, offline, raw },
// each the GitHub API or its local stand-in, by the variables above; raw
// reads ownership.yml of a public tap without a token, and is null off
// github.com (GITHUB_API_URL elsewhere) or without the network.
export function clientsFromEnv(env, { token = '', githubToken = '', catalog = '' } = {}) {
  const source = env.BREW_ACTION_SNAPSHOTS
    ? replayClient(env.BREW_ACTION_SNAPSHOTS, { assets: env.BREW_ACTION_ASSETS || null, overlay: env.BREW_ACTION_OVERLAY || null })
    : client(githubToken)
  const tap = env.BREW_ACTION_TAP_DIR
    ? localTapClient(env.BREW_ACTION_TAP_DIR, { catalog, gate: env.BREW_ACTION_PUB_BREW, journal: env.BREW_ACTION_TAP_JOURNAL || undefined })
    : client(token)
  const offline = Boolean(env.BREW_ACTION_SNAPSHOTS || env.BREW_ACTION_TAP_DIR)
  const github = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '') === 'https://api.github.com'
  return { source, tap, offline, raw: offline || !github ? null : rawOwnership }
}

// tree lists the files of a directory, relative and sorted, the journal and
// .git left out: a local tap as a reader sees it.
export function tree(dir, { skip = ['.git', '.brew-action'] } = {}) {
  const out = []
  const walk = (d) => {
    for (const n of readdirSync(d).sort()) {
      if (skip.includes(n)) continue
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else out.push(relative(dir, p).split(sep).join('/'))
    }
  }
  if (existsSync(dir)) walk(dir)
  return out
}
