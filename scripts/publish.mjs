// Publishes a project's Formula or Cask into the tap: Formula/<name>.rb or
// Casks/<name>.rb, with the package's catalog record catalog/<name>/, in one
// GitHub-signed commit on main of octolab/homebrew-tap, then the tag
// <name>--vX.Y.Z on that commit. No clone, no branch. README.md states the
// contract, the hub contract (scripts/hub-kit.mjs) the record and the gate.

import {
  admitted, canonical, checkManifest, checkPng, checkRecord, checkSvg, ICON_FILE, MANIFEST_PATH, OG_FILE, parseTrailers, recordDir, recordFor, recordPath, releaseTag,
  trailers,
} from './hub-kit.mjs'
import { client, encodePath } from './github.mjs'
import {
  checkName, checkPackage, compareVersions, installCommand, isPrerelease, KINDS, otherKind, packagePath, packageVersion, parseChecksums, parseVersion, RefusedError,
  REPOSITORY, sourcesOf, UsageError,
} from './package.mjs'

export const ATTEMPTS = 5
export const HUB = 'tap'
export const CATALOG = 'octolab/homebrew-tap'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const refuse = (message) => {
  throw new RefusedError(message)
}
const backoff = (attempt) => 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500)
const escape = (m) => String(m).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

const isStale = (err) =>
  (err.graphql || []).some((e) => e.type === 'STALE_DATA' || /expected branch to point to/i.test(e.message || ''))

const CREATE_COMMIT = `
mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit { oid url }
  }
}`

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

// --- files through the API ------------------------------------------------------------

// fileAt reads one path at a ref: { type: 'file', bytes }, { type } of what
// else is there (dir, symlink, submodule), or null.
export async function fileAt(rest, repository, path, ref) {
  const res = await rest('GET', `/repos/${repository}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
  if (!res) return null
  if (Array.isArray(res)) return { type: 'dir' }
  if (res.type !== 'file') return { type: res.type }
  let { content, encoding } = res
  // above 1 MB the contents API leaves the content out: read the blob
  if (encoding !== 'base64') {
    const blob = await rest('GET', `/repos/${repository}/git/blobs/${res.sha}`)
    if (!blob) refuse(`${repository}: blob ${res.sha} of ${path} not found`)
    content = blob.content
    encoding = blob.encoding
  }
  return { type: 'file', bytes: Buffer.from(content, encoding === 'utf-8' ? 'utf8' : 'base64') }
}

// --- the source: the caller's release -------------------------------------------------

// CHECKSUMS names the combined checksums files GoReleaser uploads:
// checksums.txt, or <project>_<version>_checksums.txt by default.
export const CHECKSUMS = /checksums\.txt$/i

// sourceRelease reads the published release of the tag, the commit it was
// made from (the Source trailer names it) and the sha256 of each file its
// checksums files list: null when it has none.
export async function sourceRelease(src, repository, tag) {
  const rest = src.rest
  const release = await rest('GET', `/repos/${repository}/releases/tags/${encodePath(tag)}`)
  if (!release) refuse(`${repository}: no published release ${tag}; run the brew job after GoReleaser has published it`)
  if (release.draft) refuse(`${repository} ${tag}: the release is a draft; publish it first`)
  if (release.prerelease) refuse(`${repository} ${tag}: GitHub marks the release as a prerelease; the tap takes stable releases only`)
  const commit = await rest('GET', `/repos/${repository}/commits/${encodePath(tag)}`)
  if (!commit?.sha) refuse(`${repository}: the tag ${tag} names no commit`)
  let checksums = null
  for (const a of (release.assets || []).filter((x) => CHECKSUMS.test(x.name))) {
    const bytes = await src.asset(`/repos/${repository}/releases/assets/${a.id}`)
    if (!bytes) refuse(`${repository} ${tag}: ${a.name} could not be downloaded`)
    checksums ??= new Map()
    for (const [file, sum] of parseChecksums(bytes.toString('utf8'))) {
      if (checksums.has(file) && checksums.get(file) !== sum) refuse(`${repository} ${tag}: the checksums files of the release disagree on ${file}`)
      checksums.set(file, sum)
    }
  }
  return { assets: new Set((release.assets || []).map((a) => a.name)), sha: commit.sha, checksums }
}

// sourceRecord reads the project's manifest at the tag and builds the record
// of the package with its icon and preview, as the hub contract says. A
// missing or invalid manifest publishes the package without a record; an
// icon or a preview that fails its check is left out. Both with a warning.
export async function sourceRecord(rest, { repository, tag, name, publisher }, warn) {
  const at = `${repository} ${tag}`
  const read = async (path) => {
    const f = await fileAt(rest, repository, path, tag)
    return f?.type === 'file' ? f.bytes : null
  }
  const raw = await read(MANIFEST_PATH)
  if (!raw) {
    warn(`${at} has no ${MANIFEST_PATH}: the package is published without a catalog record, and the tap shows it from the package alone`)
    return null
  }
  let manifest
  try {
    manifest = JSON.parse(raw.toString('utf8'))
  } catch (err) {
    warn(`${at}: ${MANIFEST_PATH} is not JSON (${err.message}); the catalog record is not written`)
    return null
  }
  const problems = checkManifest(manifest)
  if (problems.length) {
    warn(`${at}: ${problems.join('; ')}; the catalog record is not written`)
    return null
  }
  const dir = recordDir(name)
  const files = new Map()
  for (const [key, file, check] of [
    ['icon', ICON_FILE, (b) => checkSvg(b.toString('utf8'))],
    ['og', OG_FILE, (b) => checkPng(b)],
  ]) {
    if (manifest[key] == null) continue
    const bytes = await read(manifest[key])
    const errors = bytes ? check(bytes) : [`${key}: ${manifest[key]} is not a file at ${tag}`]
    if (errors.length) warn(`${at}: ${errors.join('; ')}; ${dir}/${file} is left out`)
    else files.set(`${dir}/${file}`, bytes)
  }
  const record = recordFor({
    manifest, hub: HUB, name, repository, publisher, icon: files.has(`${dir}/${ICON_FILE}`), og: files.has(`${dir}/${OG_FILE}`),
  })
  const errors = checkRecord(record, { hub: HUB })
  if (errors.length) {
    warn(`${at}: ${errors.join('; ')}; the catalog record is not written`)
    return null
  }
  files.set(recordPath(name), Buffer.from(canonical(record)))
  return { record, files }
}

// --- the tap ----------------------------------------------------------------------------

async function headOf(rest, catalog) {
  const ref = await rest('GET', `/repos/${catalog}/git/ref/heads/main`)
  if (!ref) refuse(`${catalog}: no main branch, or the token can't read it`)
  return ref.object.sha
}

// tapFile reads a file of the tap at a commit: its bytes, or null; anything
// else than a file there stops the publication.
async function tapFile(rest, catalog, path, ref) {
  const f = await fileAt(rest, catalog, path, ref)
  if (f && f.type !== 'file') refuse(`${catalog}: ${path} is not a file; a maintainer has to look at it`)
  return f?.bytes ?? null
}

// publisherVersion reads vX.Y.Z of an octomation/brew-action publisher.
const publisherVersion = (publisher) => /^octomation\/brew-action@(v\d+\.\d+\.\d+)$/.exec(publisher || '')?.[1] ?? null

// lastCommit is the newest commit at or before head that changed path, or null.
async function lastCommit(rest, catalog, path, head) {
  const commits = await rest('GET', `/repos/${catalog}/commits?sha=${head}&path=${encodeURIComponent(path)}&per_page=1`)
  return commits?.[0]?.sha ?? null
}

// notPublication says why a commit of the tap is not a publication of this
// package and version by brew-action, or returns null when it is one:
// verified by GitHub, the headline chore(<name>): publish vX.Y.Z, a
// Publisher trailer of octomation/brew-action and the Source of the caller.
// Only such a commit gets the release tag.
export async function notPublication(rest, catalog, sha, { name, tag, caller }) {
  const c = await rest('GET', `/repos/${catalog}/commits/${sha}`)
  if (!c) return `${sha} is not a commit of ${catalog}`
  const message = c.commit?.message ?? ''
  const headline = message.split('\n')[0]
  const t = parseTrailers(message)
  const why = []
  if (headline !== `chore(${name}): publish ${tag}`) why.push(`its headline is "${headline}"`)
  if (!t.publisher?.startsWith('octomation/brew-action@')) why.push('it has no Publisher trailer of octomation/brew-action')
  if (t.repository?.toLowerCase() !== caller.toLowerCase()) why.push(`its Source is ${t.repository ?? 'missing'}, not ${caller}`)
  if (!c.commit?.verification?.verified) why.push('GitHub does not verify it')
  return why.length ? `${sha.slice(0, 12)}: ${why.join(', ')}` : null
}

// existingTag reads the release tag of the tap: null when there is none, or
// the commit it names, which must be a publication of this package and
// version; a tag on anything else stops the run before it writes.
async function existingTag(rest, catalog, ctag, who) {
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
async function createTag(rest, catalog, ctag, sha, who, log) {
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
async function tagHeld(rest, catalog, ctag, paths, head, who, { log, warn }) {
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

// --- publish ------------------------------------------------------------------------------

// publish runs one publication. opts: kind (formula or cask), file (its
// path, for messages), text (its content), name, sourceTag,
// callerRepository, catalog, token, githubToken, dryRun, publisher. deps
// replace the API clients, logging and waiting in tests.
export async function publish(opts, deps = {}) {
  const log = deps.log || console.log
  const notice = deps.notice || ((m) => log(`::notice::${escape(m)}`))
  const warn = deps.warning || ((m) => log(`::warning::${escape(m)}`))
  const wait = deps.wait || sleep
  const catalog = opts.catalog || CATALOG
  const caller = opts.callerRepository
  const tag = opts.sourceTag
  const kind = opts.kind
  if (!KINDS[kind]) throw new UsageError(`kind must be formula or cask, not ${kind}`)
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`)
  const name = checkName(opts.name)
  if (isPrerelease(tag)) refuse(`${tag} is a prerelease: the tap takes stable releases only; run the brew job on vX.Y.Z tags only`)
  if (!parseVersion(tag)) throw new UsageError(`source-tag ${tag}: release tags look like vX.Y.Z`)
  const label = KINDS[kind].label
  const path = packagePath(kind, name)
  const ctag = releaseTag(name, tag)
  const base = { name, version: tag, 'catalog-tag': ctag, kind, path, install: installCommand(kind, name, catalog) }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', ...fields }
  }

  const cat = deps.catalogClient || client(opts.token)
  const src = deps.sourceClient || client(opts.githubToken)

  // the gate: who may publish is decided in GitHub, before anything is read or written
  const gate = await admitted({ rest: cat.rest, hub: catalog, name, repository: caller })
  if (gate.status === 'refused' || gate.status === 'forbidden') refuse(gate.reason)
  if (gate.status === 'unverified') warn(`the admission of ${name}=${caller} to ${catalog} is unverified: ${gate.reason}; publishing anyway`)
  else log(`${catalog} admits ${name}=${caller} (${gate.variable})`)

  const release = await sourceRelease(src, caller, tag)
  if (!release.checksums) log(`${caller} ${tag} has no checksums file: the sums of the ${label} are not compared with it`)
  const problems = checkPackage(opts.text, { kind, name, tag, repository: caller, assets: release.assets, checksums: release.checksums })
  if (problems.length) refuse(`${opts.file || path}: ${problems.join('; ')}`)
  log(`${caller} ${tag} (${release.sha.slice(0, 12)}) → ${catalog} ${path}`)
  const described = await sourceRecord(src.rest, { repository: caller, tag, name, publisher: opts.publisher }, warn)

  const want = new Map([[path, Buffer.from(opts.text)], ...(described?.files ?? [])])
  const who = { name, tag, caller }
  // a tag that exists must already be a publication of this release
  const tagged = await existingTag(cat.rest, catalog, ctag, who)
  const keepTag = () => {
    log(`${ctag} already tags ${tagged}; a tag never moves`)
    return tagged
  }
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const read = (p) => tapFile(cat.rest, catalog, p, head)

    const other = packagePath(otherKind(kind), name)
    if (await read(other)) refuse(`${catalog} holds ${other}: a name is either a Formula or a Cask; a maintainer moves it first`)
    const current = (await read(path))?.toString('utf8') ?? null
    if (current !== null) {
      const sources = sourcesOf(current)
      if (sources.size !== 1 || !sources.has(caller.toLowerCase())) {
        const from = [...sources].filter((s) => s !== caller.toLowerCase()).join(', ')
        refuse(`${catalog}: ${path} installs from ${from}, not from the releases of ${caller}; set the name input, or a maintainer moves it`)
      }
      const have = packageVersion(current)
      if (have && parseVersion(`v${have}`) && compareVersions(`v${have}`, tag) > 0) {
        refuse(`${catalog} holds ${name} ${have}, newer than ${tag}; refusing to downgrade it`)
      }
    }
    const currentRecord = await read(recordPath(name))
    let recorded = null
    try {
      recorded = currentRecord && JSON.parse(currentRecord.toString('utf8'))
    } catch {
      // a broken record is replaced by the one of this publication
    }
    if (typeof recorded?.repository === 'string' && recorded.repository.toLowerCase() !== caller.toLowerCase()) {
      refuse(`${catalog}: ${recordPath(name)} describes ${recorded.repository}, not ${caller}; set the name input, or a maintainer moves it`)
    }
    // the same release, published by a newer action: keep what it wrote
    const ours = publisherVersion(opts.publisher)
    const theirs = publisherVersion(recorded?.publisher)
    if (current !== null && packageVersion(current) === tag.slice(1) && ours && theirs && compareVersions(theirs, ours) > 0) {
      notice(`${recordPath(name)} of ${tag} was written by ${recorded.publisher}, newer than ${opts.publisher}; nothing to do`)
      const sha = tagged ? keepTag() : opts.dryRun ? '' : await tagHeld(cat.rest, catalog, ctag, [recordPath(name), path], head, who, { log, warn })
      return done('unchanged', { 'catalog-commit': head, 'tagged-commit': sha })
    }

    const additions = []
    for (const [p, bytes] of want) {
      const now = p === path ? (current === null ? null : Buffer.from(current)) : await read(p)
      if (now && now.equals(bytes)) continue
      additions.push({ path: p, contents: bytes.toString('base64') })
      if (p.endsWith('.png')) log(`${p}: ${now ? 'replaced' : 'added'}, ${bytes.length} bytes`)
      else log(`${p}:\n${diff(now?.toString('utf8') ?? '', bytes.toString('utf8'))}`)
    }
    // a record without its icon or preview takes the old file away with it
    const deletions = []
    if (described) {
      for (const file of [ICON_FILE, OG_FILE]) {
        const p = `${recordDir(name)}/${file}`
        if (!want.has(p) && (await read(p))) {
          deletions.push({ path: p })
          log(`${p}: removed, the record names none`)
        }
      }
    }

    if (!additions.length && !deletions.length) {
      log(`${catalog} already holds this ${label}${described ? ' and its record' : ''}`)
      if (tagged) return done('unchanged', { 'catalog-commit': head, 'tagged-commit': keepTag() })
      if (opts.dryRun) return done('unchanged', { 'catalog-commit': head })
      const paths = described ? [recordPath(name), path] : [path]
      const sha = await tagHeld(cat.rest, catalog, ctag, paths, head, who, { log, warn })
      return done('unchanged', { 'catalog-commit': head, 'tagged-commit': sha })
    }
    if (opts.dryRun) {
      log(`would commit ${additions.length + deletions.length} change(s)${tagged ? `; ${ctag} stays at ${tagged}` : ` and tag ${ctag}`}`)
      return done('publish')
    }

    let created
    try {
      const data = await cat.graphql(CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: catalog, branchName: 'main' },
          message: {
            headline: `chore(${name}): publish ${tag}`,
            body: trailers({ repository: caller, sha: release.sha, publisher: opts.publisher }).join('\n'),
          },
          expectedHeadOid: head,
          fileChanges: { additions, deletions },
        },
      })
      created = data.createCommitOnBranch.commit
    } catch (err) {
      if (!isStale(err)) throw err
      if (attempt >= ATTEMPTS) refuse(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`)
      log(`main moved while publishing (attempt ${attempt}); retrying`)
      await wait(backoff(attempt))
      continue
    }
    log(`published ${created.url}`)
    // the commit this run wrote is a publication of this release by construction
    const sha = tagged ? keepTag() : await createTag(cat.rest, catalog, ctag, created.oid, who, log)
    return done('publish', { changed: true, 'catalog-commit': created.oid, 'tagged-commit': sha })
  }
}
