// The tap through the API (or its local stand-in, offline.mjs): main, its
// files and directories, one commit on main with createCommitOnBranch, the
// tags of publications and what makes a commit one.

import { encodePath } from './github.mjs'
import { RefusedError } from './package.mjs'
import { parseTrailers, PUBLISHER } from './record.mjs'
import { fileAt } from './source.mjs'

export const ATTEMPTS = 5

const refuse = (message) => {
  throw new RefusedError(message)
}

export const isStale = (err) =>
  (err.graphql || []).some((e) => e.type === 'STALE_DATA' || /expected branch to point to/i.test(e.message || ''))

export const backoff = (attempt) => 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500)

const CREATE_COMMIT = `
mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit { oid url }
  }
}`

export async function headOf(rest, catalog) {
  const ref = await rest('GET', `/repos/${catalog}/git/ref/heads/main`)
  if (!ref) refuse(`${catalog}: no main branch, or the token can't read it`)
  return ref.object.sha
}

// tapFile reads a file of the tap at a commit: its bytes, or null; anything
// else than a file there stops the run.
export async function tapFile(rest, catalog, path, ref) {
  const f = await fileAt(rest, catalog, path, ref)
  if (f && f.type !== 'file') refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
  return f?.bytes ?? null
}

// tapList lists a directory of the tap at a commit: [{ type, name, path }],
// empty when there is none.
export async function tapList(rest, catalog, path, ref) {
  const f = await fileAt(rest, catalog, path, ref)
  if (!f) return []
  if (f.type !== 'dir') refuse(`${catalog}: ${path} is not a directory; a maintainer has to look at it`)
  return f.entries.map((e) => ({ type: e.type, name: e.name ?? e.path.split('/').at(-1), path: e.path }))
}

// commitOn writes one commit on main at head: { oid, url }, or null when
// main moved meanwhile (the caller reads again and retries).
export async function commitOn(graphql, catalog, { head, headline, body, additions, deletions }) {
  try {
    const data = await graphql(CREATE_COMMIT, {
      input: {
        branch: { repositoryNameWithOwner: catalog, branchName: 'main' },
        message: { headline, body },
        expectedHeadOid: head,
        fileChanges: { additions, deletions },
      },
    })
    return data.createCommitOnBranch.commit
  } catch (err) {
    if (isStale(err)) return null
    throw err
  }
}

// lastCommit is the newest commit at or before head that changed path, or null.
export async function lastCommit(rest, catalog, path, head) {
  const commits = await rest('GET', `/repos/${catalog}/commits?sha=${head}&path=${encodeURIComponent(path)}&per_page=1`)
  return commits?.[0]?.sha ?? null
}

// notPublication says why a commit of the tap is not a publication of this
// package and version by brew-action, or returns null when it is one:
// verified by GitHub, the headline chore(<name>): publish vX.Y.Z, a
// Publisher trailer of brew-action (octomation's, or the repository the
// running action comes from) and the Source of the caller, under its name
// or the one its record had before a rename. Only such a commit gets the
// release tag.
export async function notPublication(rest, catalog, sha, { name, tag, caller, sources = [caller], publishers = [PUBLISHER] }) {
  const c = await rest('GET', `/repos/${catalog}/commits/${sha}`)
  if (!c) return `${sha} is not a commit of ${catalog}`
  const message = c.commit?.message ?? ''
  const headline = message.split('\n')[0]
  const t = parseTrailers(message)
  const why = []
  if (headline !== `chore(${name}): publish ${tag}`) why.push(`its headline is "${headline}"`)
  if (!publishers.some((p) => t.publisher?.startsWith(`${p}@`))) why.push(`it has no Publisher trailer of ${publishers.join(' or ')}`)
  if (!sources.some((s) => t.repository?.toLowerCase() === s.toLowerCase())) why.push(`its Source is ${t.repository ?? 'missing'}, not ${caller}`)
  if (!c.commit?.verification?.verified) why.push('GitHub does not verify it')
  return why.length ? `${sha.slice(0, 12)}: ${why.join(', ')}` : null
}

// existingTag reads the release tag of the tap: null when there is none, or
// the commit it names, which must be a publication of this package and
// version; a tag on anything else stops the run before it writes.
export async function existingTag(rest, catalog, ctag, who) {
  const ref = await rest('GET', `/repos/${catalog}/git/ref/tags/${encodePath(ctag)}`)
  if (!ref) return null
  let sha = ref.object.sha
  if (ref.object.type === 'tag') sha = (await rest('GET', `/repos/${catalog}/git/tags/${sha}`))?.object?.sha ?? sha
  const why = await notPublication(rest, catalog, sha, who)
  if (why) {
    refuse(`${catalog}: ${ctag} already tags a commit that is not a publication of ${who.name} ${who.tag} by brew-action (${why}); a tag never moves, a maintainer has to look at it`)
  }
  return sha
}

// createTag puts the release tag on a publication commit, once. When a
// concurrent run of the same release created it first, it is kept if it
// names a publication of this package and version too.
export async function createTag(rest, catalog, ctag, sha, who, log) {
  try {
    await rest('POST', `/repos/${catalog}/git/refs`, { ref: `refs/tags/${ctag}`, sha })
  } catch (err) {
    if (err.status !== 422) throw err
    const again = await existingTag(rest, catalog, ctag, who)
    if (!again) throw err
    log(`${ctag} was created meanwhile at ${again}`)
    return again
  }
  log(`tagged ${sha} ${ctag}`)
  return sha
}

// tagHeld tags the publication that already holds the files a run would
// write: the last commit that wrote the record or the package, when it is a
// publication of this release. A commit the action did not write is never
// tagged: the run warns instead.
export async function tagHeld(rest, catalog, ctag, paths, head, who, { log, warn }) {
  const reasons = []
  for (const sha of new Set(await Promise.all(paths.map((p) => lastCommit(rest, catalog, p, head))))) {
    if (!sha) continue
    const why = await notPublication(rest, catalog, sha, who)
    if (!why) return createTag(rest, catalog, ctag, sha, who, log)
    reasons.push(why)
  }
  warn(`${catalog} holds ${who.name} ${who.tag}, but no publication commit of brew-action wrote it (${reasons.join('; ') || 'no commit found'}); ${ctag} is not created: it tags publications only`)
  return ''
}

// diff is a line diff of two small texts, for the log.
export function diff(before, after) {
  const a = before ? before.split('\n') : []
  const b = after.split('\n')
  if (a.length * b.length > 4e6) return [...a.map((l) => `- ${l}`), ...b.map((l) => `+ ${l}`)].join('\n')
  const n = a.length
  const m = b.length
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i]}`)
      i++
      j++
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) out.push(`+ ${b[j++]}`)
    else out.push(`- ${a[i++]}`)
  }
  return out.join('\n')
}
