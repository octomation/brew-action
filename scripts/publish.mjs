// publish (CONTRACT.md 4): a project's Formula or Cask into a tap,
// Formula/<name>.rb or Casks/<name>.rb, with the package's record
// catalog/<name>/index.json (profile published) and the picture and icon
// that pass their checks, in one GitHub-signed commit on main of the tap,
// then the tag <name>--vX.Y.Z on that commit. The tap's hugs.json must take
// the records of this contract and its PUB_BREW must admit the repository
// first; the name must be free or this repository's in the tap's
// ownership.yml, which the first publication of a name claims in the same
// commit; the record and the file of the version are checked against the
// contract (schema/hugs) before anything is written. What the project gets wrong in its card is a null
// and a warning, never a refusal: publish refuses on the identity,
// the admission and the artifact only.

import { cardFacts, factsOf, inapplicable, kindAgainstFact, channelWarnings, serviceOf, SERVICE_URL } from './channel.mjs'
import { admitted, VARIABLE } from './gate.mjs'
import { historyDir, historyPath, notesOf, utc, versionOf } from './history.mjs'
import { isRevoked, neighborsOf } from './link.mjs'
import { diagnosticText, logger } from './log.mjs'
import { claim, FILE as OWNERSHIP, formatOwnership, heldBy, notHolder, OwnershipError, readOwnership } from './ownership.mjs'
import {
  checkName, checkPackage, compareVersions, isPackageName, isPrerelease, KINDS, otherKind, packagePath, packageVersion, parseVersion, RefusedError,
  REPOSITORY, sourcesOf, UsageError,
} from './package.mjs'
import { canonical, isCard, isFormer, MEDIA, parseRecord, PUBLISHER, recordDir, recordOf, recordPath, releaseTag, sameRecord, trailers } from './record.mjs'
import { requireCue, vet } from './schema.mjs'
import { checkShowcase } from './showcase.mjs'
import { checksumsOf, coreAt, latestStable, releaseMark, releaseOf, tagCommit } from './source.mjs'
import { ATTEMPTS, backoff, commitOn, createTag, diff, existingTag, headOf, tagHeld, tapFile, tapList } from './tap.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const refuse = (message) => {
  throw new RefusedError(message)
}

// REVOKED_IN_TAP is the refusal of a package the tap holds revoked: the
// revocation is the tap's rule, and it holds whether the repository is
// still admitted or not.
const revokedInTap = (name) => `${name} is revoked in the tap; a maintainer lifts the revocation first`

const isId = (id) => Number.isSafeInteger(id) && id > 0

// recordId reads the repository a record of the tap names: its
// repository_id, or undefined for a record of brew-action v0.1.0, which
// names its repository only by name. A record that is not JSON, or names no
// repository at all, is refused: a damaged record never passes.
export function recordId(catalog, path, bytes) {
  const r = parseRecord(bytes)
  if (r === null || typeof r !== 'object' || Array.isArray(r)) refuse(`${catalog}: ${path} is not a JSON object; a maintainer has to look at it`)
  if (isId(r.repository_id)) return r.repository_id
  if (isFormer(r) && r.repository_id === undefined && typeof r.repository === 'string') return undefined
  refuse(`${catalog}: ${path} names no repository_id of a repository; a maintainer has to look at it`)
}

// recordsOf reads the records of a name at ref, fail closed: [{ path, id }]
// of its card and of every file under history/<name>/. Anything there that
// is not a readable record of a repository is refused.
async function recordsOf(rest, catalog, name, ref) {
  const out = []
  const card = await tapFile(rest, catalog, recordPath(name), ref)
  if (card) out.push({ path: recordPath(name), id: recordId(catalog, recordPath(name), card) })
  const dir = historyDir(name)
  for (const e of await tapList(rest, catalog, dir, ref)) {
    const at = `${dir}/${e.name}`
    if (e.type !== 'file' || !e.name.endsWith('.json')) refuse(`${catalog}: ${at} is not a file of a version; a maintainer has to look at it`)
    const v = parseRecord(await tapFile(rest, catalog, at, ref))
    if (v === null || typeof v !== 'object' || !isId(v.repository_id)) refuse(`${catalog}: ${at} names no repository_id of a repository; a maintainer has to look at it`)
    out.push({ path: at, id: v.repository_id })
  }
  return out
}

// owning decides the name by the tap's ownership.yml at head: a missing or
// unreadable file and a line of another repository refuse; so do records
// of the name that its line, or the claim, would not cover, and a package
// file of a name with no line and no card of this repository (the tap is
// inconsistent: a maintainer fixes it). Returns null when the line is this
// repository's as it stands, else { bytes, notice }: the file with the line
// claimed or its label rewritten, written in the same commit as the record.
export async function owning(rest, catalog, name, head, repo, src = null) {
  let entries
  try {
    entries = readOwnership(await tapFile(rest, catalog, OWNERSHIP, head), { isName: isPackageName })
  } catch (err) {
    if (err instanceof OwnershipError) refuse(`${catalog}: ${err.message}`)
    throw err
  }
  const c = claim(entries, name, repo.id, repo.full_name)
  if (c.status === 'held') refuse(heldBy(name, c.entry))
  const line = entries.get(name)
  const records = await recordsOf(rest, catalog, name, head)
  for (const r of records) {
    if (line && r.id !== undefined && String(r.id) !== line.id) refuse(`${catalog}: ${notHolder(r.path, r.id, name, line)}`)
    if (!line && r.id !== repo.id) {
      refuse(`${catalog}: ${r.path} is of ${r.id === undefined ? 'a repository named only by name' : `repository ${r.id}`}, and ${OWNERSHIP} has no line of ${name}; the tap is inconsistent, a maintainer fixes it`)
    }
  }
  // no line, and a package file of the name without a card of this
  // repository: the claim stands only on a file that installs from this
  // repository's releases (GoReleaser's push of the same release, a file
  // from before the records, the former name of a renamed repository);
  // any other is the tap's inconsistency
  if (!line && !records.some((r) => r.path === recordPath(name))) {
    for (const k of Object.values(KINDS)) {
      const p = `${k.dir}/${name}.rb`
      const b = await tapFile(rest, catalog, p, head)
      if (b && !(await installsFrom(b.toString('utf8'), repo, src))) refuse(`${catalog}: ${p} is in the tap, and neither ${OWNERSHIP} nor a card of this repository says whose ${name} is; the tap is inconsistent, a maintainer fixes it`)
    }
  }
  return c.status === 'yours' ? null : { bytes: Buffer.from(formatOwnership(c.entries)), notice: c.notice }
}

// installsFrom tells whether a package file downloads from the releases of
// the repository: by its name, or by a former name GitHub answers with its
// id (src, the source client's rest).
async function installsFrom(text, repo, src) {
  const sources = sourcesOf(text)
  if (sources.size !== 1) return false
  const [only] = sources
  if (only === repo.full_name.toLowerCase()) return true
  const found = src ? await src('GET', `/repos/${only}`).catch(() => null) : null
  return found?.id === repo.id
}

const publisherRepository = (publisher) => /^([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)@v\d+\.\d+\.\d+$/.exec(publisher || '')?.[1] ?? null
// publisherVersion reads vX.Y.Z of a publisher of brew-action.
const publisherVersion = (publisher, publishers = [PUBLISHER]) => {
  const m = /^([^@\s]+)@(v\d+\.\d+\.\d+)$/.exec(publisher || '')
  return m && publishers.includes(m[1]) ? m[2] : null
}

// sourceRepository reads the caller's repository and checks its id against
// the workflow's.
export async function sourceRepository(rest, repository, repositoryId) {
  const repo = await rest('GET', `/repos/${repository}`)
  if (!repo) refuse(`${repository}: the repository is not readable with the github-token`)
  if (repositoryId && Number(repositoryId) !== repo.id) refuse(`${repository} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`)
  return repo
}

// sourceRelease reads the published release of the tag, the commit of the
// tag and the sums of its checksums files. sha, when given, is the commit
// the workflow runs on, which must be the tag's.
export async function sourceRelease(src, repository, tag, sha = '') {
  const release = await releaseOf(src.rest, repository, tag)
  if (!release) refuse(`${repository}: no published release ${tag}; run the brew job after the release is published`)
  if (release.prerelease) refuse(`${repository} ${tag}: GitHub marks the release as a prerelease; the tap takes stable releases only`)
  const commit = await tagCommit(src.rest, repository, tag)
  if (!commit) refuse(`${repository}: no tag ${tag}, or it names no commit`)
  if (sha && sha !== commit) refuse(`${repository} ${tag} points at ${commit}, but the workflow runs on ${sha}`)
  const checksums = await checksumsOf(src, repository, release)
  return { release, assets: new Set((release.assets || []).map((a) => a.name)), sha: commit, checksums }
}

// acceptedNeighbors reads the input links (neighborsOf of link.mjs) and
// checks what stays against #Neighbors of the contract: an error refuses the
// run, a warning goes to the log. Returns the neighbours.
export function acceptedNeighbors(input, { catalog, name, cue, check = vet, warn }) {
  const accepted = neighborsOf(input, { catalog })
  for (const w of accepted.warnings) warn(`${name}: ${w}`)
  if (accepted.errors.length) refuse(`${name}: ${accepted.errors.join('; ')}`)
  if (accepted.neighbors.length) {
    const invalid = check(cue, JSON.stringify(accepted.neighbors), '#Neighbors')
    if (invalid.length) refuse(`${name}: links: a link of no form of the contract (#Neighbor):\n${invalid.join('\n')}`)
  }
  return accepted.neighbors
}

// checkServiceInputs refuses a service input the package can't take.
export function checkServiceInputs(facts, { serviceUrl = '', serviceOpen = '' }) {
  if (serviceUrl && !SERVICE_URL.test(serviceUrl)) throw new UsageError(`service-url ${serviceUrl} is not http://<name>.localhost:<port>/`)
  if (serviceOpen && (serviceOpen !== serviceOpen.trim() || /\s{2}|[\p{Cc}]/u.test(serviceOpen))) throw new UsageError('service-open: one line of text with single spaces')
  const why = inapplicable(facts, { serviceUrl, serviceOpen })
  if (why) refuse(why)
}

// publish runs one publication. opts: kind (formula or cask), file (its
// path, for messages), text (its content; null when the artifact of the
// release run is not there, a run by hand: the tap's file of the same
// version is taken), name, sourceTag (empty: the latest stable vX.Y.Z),
// sourceSha, callerRepository, repositoryId, catalog, serviceUrl,
// serviceOpen, links (the input), dryRun, publisher (written_by). deps: catalogClient and
// sourceClient ({ rest, graphql, asset }), cue, vet, log, notice, warning,
// wait, now.
export async function publish(opts, deps = {}) {
  const { log, notice, warn, count } = logger(deps)
  const wait = deps.wait || sleep
  const catalog = opts.catalog
  const caller = opts.callerRepository
  let tag = opts.sourceTag
  const kind = opts.kind
  if (!KINDS[kind]) throw new UsageError(`kind must be formula or cask, not ${kind}`)
  if (!REPOSITORY.test(caller || '')) throw new UsageError(`the caller repository ${caller} is not owner/name`)
  if (!REPOSITORY.test(catalog || '')) throw new UsageError(`catalog-repository ${catalog || '(none)'} is not owner/name: name the tap, e.g. acme/homebrew-tap`)
  if (!opts.publisher) throw new UsageError('the publisher is not known')
  const name = checkName(opts.name)
  const cat = deps.catalogClient
  const src = deps.sourceClient
  if (!tag) {
    tag = await latestStable(src.rest, caller)
    if (!tag) refuse(`${caller} has no stable vX.Y.Z release to publish again`)
    log(`tag: empty input, the latest stable release of ${caller} is ${tag}`)
  }
  if (!parseVersion(tag) && !isPrerelease(tag)) throw new UsageError(`tag ${tag}: release tags look like vX.Y.Z`)
  const label = KINDS[kind].label
  const path = packagePath(kind, name)
  const ctag = releaseTag(name, tag)
  const base = { name, version: tag, 'catalog-tag': ctag, kind, path }
  const done = (decision, fields) => {
    log(`decision: ${decision}${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return { ...base, decision, changed: false, 'catalog-commit': '', warnings: count(), ...fields }
  }
  // the tap publishes stable releases only: a prerelease is no refusal but a
  // skip, so the hub job of a release workflow stays green on vX.Y.Z-rcN
  if (isPrerelease(tag)) {
    notice(`${tag} is a prerelease: the tap publishes stable releases only; nothing to do`)
    return done('skip', { 'catalog-tag': '' })
  }

  // the showcase: the tap takes records of this contract (hugs.json)
  await checkShowcase(cat.rest, catalog)
  log(`${catalog} is a tap of contract 1 and later`)

  // the gate: who may publish is decided in GitHub, by the id of the
  // repository, before the release is read and anything is written. It
  // admits the repository, not the name: which repository a name belongs to
  // is the tap's rule, kept by ownership.yml below
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId)
  const gate = await admitted({ rest: cat.rest, catalog, repository: caller, repositoryId: repo.id })
  if (gate.status !== 'admitted') refuse(gate.reason)
  log(`${catalog} admits ${caller}`)
  // the owner's to do: a warning under the variable's name
  if (gate.warning) warn(gate.warning, { title: VARIABLE, command: gate.command })

  // a GitHub release marked a draft or a prerelease is no stable release
  // either: the same skip, with nothing written
  const mark = await releaseMark(src.rest, caller, tag)
  if (mark) {
    notice(`the release ${tag} is marked a ${mark}: the tap publishes stable releases only; nothing to do`)
    return done('skip', { 'catalog-tag': '' })
  }

  // the artifact: the release, its commit and its sums, and the package file
  const release = await sourceRelease(src, caller, tag, opts.sourceSha)
  if (!release.checksums) log(`${caller} ${tag} has no checksums file: the sums of the ${label} are not compared with it`)
  const now = deps.now || (() => new Date())
  const startHead = await headOf(cat.rest, catalog)
  const held = (await tapFile(cat.rest, catalog, path, startHead))?.toString('utf8') ?? null
  // a revoked package stays revoked: its next release does not bring it back
  if (held !== null && isRevoked(held)) refuse(revokedInTap(name))
  // the name belongs to one repository: its line of ownership.yml, read
  // before anything else of the package and again on every attempt
  await owning(cat.rest, catalog, name, startHead, repo, src.rest)
  const heldVersion = held === null ? null : packageVersion(held)
  // a tag older than the tap's: only the file of its version
  if (heldVersion && parseVersion(`v${heldVersion}`) && compareVersions(`v${heldVersion}`, tag) > 0) {
    return olderTag({ opts, deps, name, tag, kind, path, repo, release, base, done, log, notice, warn, now })
  }
  let text = opts.text
  if (text === null || text === undefined) {
    // a run by hand has no artifact of the release run (live check, fact 8):
    // the tap's file of the same version is the package
    if (heldVersion !== tag.slice(1)) refuse(`no ${label} of ${tag}: the artifact of the release run is not here${held === null ? ` and ${catalog} has no ${path}` : `, and ${catalog} holds ${path} of ${heldVersion ?? 'an unknown version'}`}; publish from the release run`)
    log(`${opts.file || path}: not in the workspace; the ${label} of ${tag} is the tap's ${path}`)
    text = held
  } else if (held !== null && heldVersion === tag.slice(1) && held !== text) {
    refuse(`${catalog} holds ${path} of ${tag} with other content: the artifact of a version never changes; a maintainer has to look at it`)
  }
  const facts = factsOf(text, kind, name)
  checkServiceInputs(facts, opts)
  // a package written before a rename downloads from the former name;
  // GitHub redirects it, and the id tells it is this repository
  let fileRepository = caller
  const named = sourcesOf(text)
  if (named.size === 1 && !named.has(caller.toLowerCase())) {
    const [former] = named
    const found = await src.rest('GET', `/repos/${former}`).catch(() => null)
    if (found?.id === repo.id) fileRepository = former
  }
  const problems = checkPackage(text, { kind, name, tag, repository: fileRepository, assets: release.assets, checksums: release.checksums })
  if (problems.length) refuse(`${opts.file || path}: ${problems.join('; ')}`)
  log(`${caller} ${tag} (${release.sha.slice(0, 12)}) → ${catalog} ${path}`)

  // the record: the core at the tag, the fields of the channel
  const built = await coreAt(src.rest, repo, { tag, sha: release.sha, release: release.release })
  for (const d of built.diagnostics) warn(`${name}: ${diagnosticText(d)}`)
  const service = serviceOf(facts, opts)
  const mismatch = kindAgainstFact(built.core.project.kind, facts)
  if (mismatch) warn(`${name}: ${mismatch}; the record keeps the declared kind`)
  for (const w of channelWarnings(built.core.project, facts, service)) warn(`${name}: ${w}`)
  const cue = deps.cue || (await requireCue())
  const neighbors = acceptedNeighbors(opts.links, { catalog, name, cue, check: deps.vet || vet, warn })
  const record = recordOf({ profile: 'published', writtenBy: opts.publisher, name, core: built.core, pkg: kind, service, facts: cardFacts(text, kind), neighbors })
  const bytes = Buffer.from(canonical(record))
  const invalid = (deps.vet || vet)(cue, bytes.toString('utf8'), '#BrewRecord')
  if (invalid.length) refuse(`the record of ${name} does not pass the contract (#BrewRecord):\n${invalid.join('\n')}`)

  const dir = recordDir(name)
  // the files of every attempt; each attempt builds its own want from them,
  // so what one attempt read of the tap never stays in the next
  const files = new Map([[path, Buffer.from(text)], [recordPath(name), bytes]])
  if (built.files.thumb) files.set(`${dir}/thumb.png`, built.files.thumb)
  if (built.files.icon) files.set(`${dir}/icon.svg`, built.files.icon)
  // the names the source had: its record keeps the one of the last
  // publication, and a renamed repository keeps its id
  const before = parseRecord(await tapFile(cat.rest, catalog, recordPath(name), await headOf(cat.rest, catalog)))
  const formerly = before?.repository_id === repo.id && typeof before.repository === 'string' ? before.repository : null
  const publishers = [...new Set([PUBLISHER, publisherRepository(opts.publisher)].filter(Boolean))]
  // the former name the package file names, confirmed by the id, is one of
  // the source's names too: the tag of the first publication carries it
  const who = { name, tag, caller, sources: [...new Set([caller, ...(formerly ? [formerly] : []), ...(fileRepository !== caller ? [fileRepository] : [])])], publishers }
  // a tag that exists must already be a publication of this release
  const tagged = await existingTag(cat.rest, catalog, ctag, who)
  // the file of this version: listed_at stays as first written; without a
  // file, the date of the tap's tag, else the moment of this publication
  const hpath = historyPath(name, tag)
  const hbefore = parseRecord(await tapFile(cat.rest, catalog, hpath, startHead))
  if (hbefore?.sha && hbefore.sha !== release.sha) refuse(`${catalog}: ${hpath} names ${hbefore.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`)
  const listedAt = hbefore?.listed_at ?? (tagged ? await tagDate(cat.rest, catalog, tagged) : null) ?? utc(now())
  const version = versionOf({
    repositoryId: repo.id, tag, sha: release.sha, publishedAt: record.published_at, slogan: record.slogan, release: record.links.release,
    listedAt, notes: notesOf(neighbors), profile: 'published', writtenBy: opts.publisher, pkg: kind,
  })
  const vinvalid = (deps.vet || vet)(cue, canonical(version), '#BrewVersion')
  if (vinvalid.length) refuse(`the file of version ${tag} of ${name} does not pass the contract (#BrewVersion):\n${vinvalid.join('\n')}`)
  files.set(hpath, Buffer.from(canonical(version)))
  const textBytes = Buffer.from(text)
  const keepTag = () => {
    log(`${ctag} already tags ${tagged}; a tag never moves`)
    return tagged
  }
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const read = (p) => tapFile(cat.rest, catalog, p, head)
    const want = new Map(files)
    // the name: free (claimed in this commit) or this repository's
    const owned = await owning(cat.rest, catalog, name, head, repo, src.rest)
    if (owned) want.set(OWNERSHIP, owned.bytes)

    const other = packagePath(otherKind(kind), name)
    if (await read(other)) refuse(`${catalog} holds ${other}: a name is either a Formula or a Cask; a maintainer moves it first`)
    const current = (await read(path))?.toString('utf8') ?? null
    if (current !== null && isRevoked(current)) refuse(revokedInTap(name))
    if (current !== null) {
      const sources = sourcesOf(current)
      // a package from before any record with the id: GitHub redirects the
      // former name of a renamed repository, and its id tells it is this one
      if (sources.size === 1 && !who.sources.some((x) => sources.has(x.toLowerCase()))) {
        const [former] = sources
        const found = await src.rest('GET', `/repos/${former}`).catch(() => null)
        if (found?.id === repo.id) who.sources.push(former)
      }
      const ours = who.sources.map((x) => x.toLowerCase())
      if (sources.size !== 1 || !ours.some((x) => sources.has(x))) {
        const from = [...sources].filter((x) => !ours.includes(x)).join(', ')
        refuse(`${catalog}: ${path} installs from ${from}, not from the releases of ${caller}; set the name input, or a maintainer moves it`)
      }
      const have = packageVersion(current)
      if (have && parseVersion(`v${have}`) && compareVersions(`v${have}`, tag) > 0) {
        refuse(`${catalog}: ${name} ${have} was published meanwhile, newer than ${tag}; run it again to write the file of ${tag} only`)
      }
      // the artifact of a version never changes, also against a run
      // that published it meanwhile
      if (have === tag.slice(1) && !Buffer.from(current).equals(textBytes)) refuse(`${catalog} holds ${path} of ${tag} with other content: the artifact of a version never changes; a maintainer has to look at it`)
    }
    // the file of this version as it is now: its commit never changes and
    // its listed_at stays as first written
    const hnow = parseRecord(await read(hpath))
    const rnow = parseRecord(await read(recordPath(name)))
    if ((isCard(rnow) || isFormer(rnow)) && rnow.tag === tag && rnow.sha && rnow.sha !== release.sha) refuse(`${catalog}: ${recordPath(name)} names ${rnow.sha} for ${tag}, but it points at ${release.sha}; a version never changes its commit`)
    if (hnow?.sha && hnow.sha !== release.sha) refuse(`${catalog}: ${hpath} names ${hnow.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`)
    // version stays as built; each attempt takes the listed_at it reads
    if (hnow?.listed_at && hnow.listed_at !== version.listed_at) want.set(hpath, Buffer.from(canonical({ ...version, listed_at: hnow.listed_at })))
    const recordBytes = await read(recordPath(name))
    const recorded = parseRecord(recordBytes)
    // the same release, published by a newer action: keep what it wrote
    const ours = publisherVersion(opts.publisher, publishers)
    const theirs = publisherVersion(recorded?.written_by, publishers)
    if (
      current !== null && packageVersion(current) === tag.slice(1) && recorded?.profile === 'published' && recorded?.tag === tag &&
      ours && theirs && compareVersions(theirs, ours) > 0
    ) {
      notice(`${recordPath(name)} of ${tag} was written by ${recorded.written_by}, newer than ${opts.publisher}; nothing to do`)
      const sha = tagged ? keepTag() : opts.dryRun ? '' : await tagHeld(cat.rest, catalog, ctag, [recordPath(name), path], head, who, { log, warn })
      return done('unchanged', { 'tagged-commit': sha })
    }

    const additions = []
    for (const [p, b] of want) {
      const was = p === path ? (current === null ? null : Buffer.from(current)) : p === recordPath(name) ? recordBytes : await read(p)
      // a record is the same when its values are: key order and escapes aside
      if (was && (was.equals(b) || (p.endsWith('.json') && sameRecord(parseRecord(was), parseRecord(b))))) continue
      additions.push({ path: p, contents: b.toString('base64') })
      if (p.endsWith('.png') || p.endsWith('.svg')) log(`${p}: ${was ? 'replaced' : 'added'}, ${b.length} bytes`)
      else log(`${p}:\n${diff(was?.toString('utf8') ?? '', b.toString('utf8'))}`)
    }
    // everything else in the record's directory goes: a picture or an icon
    // that no longer passes, the og.png of a record of brew-action v0.1.0
    const deletions = []
    for (const e of await tapList(cat.rest, catalog, dir, head)) {
      if (want.has(e.path)) continue
      if (e.type !== 'file') refuse(`${catalog}: ${e.path} is not a file; a maintainer has to look at it`)
      deletions.push({ path: e.path })
      log(`${e.path}: removed, the record names ${MEDIA.includes(e.name) ? 'none' : 'only index.json, thumb.png and icon.svg'}`)
    }

    if (!additions.length && !deletions.length) {
      log(`${catalog} already holds this ${label} and its record`)
      if (tagged) return done('unchanged', { 'tagged-commit': keepTag() })
      if (opts.dryRun) return done('unchanged')
      const sha = await tagHeld(cat.rest, catalog, ctag, [recordPath(name), path], head, who, { log, warn })
      return done('unchanged', { 'tagged-commit': sha })
    }
    if (opts.dryRun) {
      if (owned) log(`would write ${OWNERSHIP}: ${owned.notice}`)
      log(`would commit ${additions.length + deletions.length} change(s)${tagged ? `; ${ctag} stays at ${tagged}` : ` and tag ${ctag}`}`)
      return done('publish', { record })
    }

    const created = await commitOn(cat.graphql, catalog, {
      head,
      headline: `chore(${name}): publish ${tag}`,
      body: trailers({ repository: caller, sha: release.sha, publisher: opts.publisher }).join('\n'),
      additions,
      deletions,
    })
    if (!created) {
      if (attempt >= ATTEMPTS) refuse(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`)
      log(`main moved while publishing (attempt ${attempt}); retrying`)
      await wait(backoff(attempt))
      continue
    }
    log(`published ${created.url}`)
    if (owned) notice(owned.notice)
    // the commit this run wrote is a publication of this release by construction
    const sha = tagged ? keepTag() : await createTag(cat.rest, catalog, ctag, created.oid, who, log)
    return done('publish', { changed: true, 'catalog-commit': created.oid, 'tagged-commit': sha, record })
  }
}

// tagDate is when a commit of the tap was written: the date of a tap's tag.
async function tagDate(rest, catalog, sha) {
  const c = await rest('GET', `/repos/${catalog}/commits/${sha}`).catch(() => null)
  const d = c?.commit?.committer?.date ?? c?.commit?.author?.date
  return d ? utc(d) : null
}

// olderTag publishes a tag older than the tap's package: it
// writes or updates the file of that version only; the record, the package
// and the tap's tags stay. The file of the package of that version is not
// needed: the tap serves only the current one, and the history names the kind.
async function olderTag({ opts, deps, name, tag, kind, path, repo, release, base, done, log, notice, warn, now }) {
  const cat = deps.catalogClient
  const src = deps.sourceClient
  const catalog = opts.catalog
  const caller = opts.callerRepository
  const wait = deps.wait || sleep
  log(`${catalog} holds a newer ${name} than ${tag}: only ${historyPath(name, tag)} is written; the record, ${path} and the tags stay`)
  const built = await coreAt(src.rest, repo, { tag, sha: release.sha, release: release.release })
  const hpath = historyPath(name, tag)
  const cue = deps.cue || (await requireCue())
  const neighbors = acceptedNeighbors(opts.links, { catalog, name, cue, check: deps.vet || vet, warn })
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const before = parseRecord(await tapFile(cat.rest, catalog, hpath, head))
    const recorded = parseRecord(await tapFile(cat.rest, catalog, recordPath(name), head))
    // the file of a version stands next to a card of this contract: without
    // one the current version is published first
    if (!isCard(recorded)) refuse(`${catalog} has no card of contract 1 for ${name}; publish its current version first, then ${tag} writes its file of the version`)
    // the name: this repository's line of ownership.yml, or claimed now
    const owned = await owning(cat.rest, catalog, name, head, repo, src.rest)
    if (before?.sha && before.sha !== release.sha) refuse(`${catalog}: ${hpath} names ${before.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`)
    const ctag = releaseTag(name, tag)
    const tref = await cat.rest('GET', `/repos/${catalog}/git/ref/tags/${ctag}`)
    const listedAt = before?.listed_at ?? (tref?.object?.type === 'commit' ? await tagDate(cat.rest, catalog, tref.object.sha) : null)
    if (recorded.tag === tag && recorded.sha !== release.sha) refuse(`${catalog}: ${recordPath(name)} names ${recorded.sha} for ${tag}, but it points at ${release.sha}; a version never changes its commit`)
    // a record behind its package (a warning of the check) is of this very
    // tag: its file follows the record; the next publication of the
    // current version brings both up to date
    const of = recorded.tag === tag
    if (of) log(`${recordPath(name)} is of ${tag}: its file of the version follows the record`)
    const version = of
      ? versionOf({
        repositoryId: repo.id, tag, sha: recorded.sha, publishedAt: recorded.published_at, slogan: recorded.slogan, release: recorded.links?.release ?? null,
        listedAt, notes: notesOf(recorded.neighbors), profile: recorded.profile, writtenBy: recorded.written_by, pkg: recorded.package,
      })
      : versionOf({
        repositoryId: repo.id, tag, sha: release.sha, publishedAt: built.core.published_at, slogan: built.core.slogan, release: built.core.links.release,
        listedAt, notes: notesOf(neighbors), profile: 'published', writtenBy: opts.publisher, pkg: kind,
      })
    const bytes = Buffer.from(canonical(version))
    const invalid = (deps.vet || vet)(cue, bytes.toString('utf8'), '#BrewVersion')
    if (invalid.length) refuse(`the file of version ${tag} of ${name} does not pass the contract (#BrewVersion):\n${invalid.join('\n')}`)
    if (before && sameRecord(before, version) && !owned) {
      log(`${catalog} already holds ${hpath}`)
      return done('unchanged', { 'catalog-tag': '' })
    }
    const additions = []
    if (!(before && sameRecord(before, version))) {
      log(`${hpath}:\n${diff(before ? canonical(before) : '', bytes.toString('utf8'))}`)
      additions.push({ path: hpath, contents: bytes.toString('base64') })
    }
    if (owned) {
      log(`${opts.dryRun ? 'would write ' : ''}${OWNERSHIP}: ${owned.notice}`)
      additions.push({ path: OWNERSHIP, contents: owned.bytes.toString('base64') })
    }
    if (opts.dryRun) return done('history', { 'catalog-tag': '' })
    const created = await commitOn(cat.graphql, catalog, {
      head,
      headline: `chore(${name}): record ${tag}`,
      body: trailers({ repository: caller, sha: release.sha, publisher: opts.publisher }).join('\n'),
      additions,
      deletions: [],
    })
    if (!created) {
      if (attempt >= ATTEMPTS) refuse(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`)
      await wait(backoff(attempt))
      continue
    }
    log(`published ${created.url}`)
    if (owned) notice(owned.notice)
    return done('history', { changed: true, 'catalog-commit': created.oid, 'catalog-tag': '' })
  }
}
