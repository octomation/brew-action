// publish (CONTRACT.md 4): a project's Formula or Cask into a tap,
// Formula/<name>.rb or Casks/<name>.rb, with the package's record
// catalog/<name>/index.json (profile published) and the picture and icon
// that pass their checks, in one GitHub-signed commit on main of the tap,
// then the tag <name>--vX.Y.Z on that commit. The tap's PUB_BREW admits
// the package first; the record is checked against schema/brew.cue before
// anything is written. What the project gets wrong in its card is a null
// and a warning, never a refusal: publish refuses on the identity,
// the admission and the artifact only.

import { installOf, linkOf, siteOf, SITES, versionInstallOf } from './address.mjs'
import { cardFacts, factsOf, inapplicable, kindAgainstFact, channelWarnings, serviceOf, SERVICE_URL } from './channel.mjs'
import { admitted } from './gate.mjs'
import { historyPath, notesOf, utc, versionOf, withInstall } from './history.mjs'
import { neighborsOf } from './link.mjs'
import { diagnosticText, logger } from './log.mjs'
import {
  checkName, checkPackage, compareVersions, isPrerelease, KINDS, otherKind, packagePath, packageVersion, parseVersion, RefusedError,
  REPOSITORY, sourcesOf, UsageError,
} from './package.mjs'
import { canonical, isCard, isOldCard, MEDIA, parseRecord, PUBLISHER, recordDir, recordOf, recordPath, releaseTag, sameRecord, trailers } from './record.mjs'
import { requireCue, vet } from './schema.mjs'
import { checksumsOf, coreAt, latestStable, releaseMark, releaseOf, tagCommit } from './source.mjs'
import { ATTEMPTS, backoff, commitOn, createTag, diff, existingTag, headOf, tagHeld, tapFile, tapList } from './tap.mjs'

// a tag as #Tag of the schema takes one: a path of history/ is made of it
const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const refuse = (message) => {
  throw new RefusedError(message)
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
// serviceOpen, links (the input), dryRun, publisher. deps: catalogClient and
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
  if (!REPOSITORY.test(catalog || '')) throw new UsageError(`catalog-repository ${catalog || '(none)'} is not owner/name: name the tap, e.g. octolab/homebrew-tap`)
  if (!opts.publisher) throw new UsageError('the publisher is not known')
  const name = checkName(opts.name)
  // the card carries its link: a tap without a known catalog site has none
  if (!siteOf(catalog)) throw new UsageError(`catalog-repository ${catalog}: no catalog site this action knows, and the card carries its link to it; the taps with a site are ${Object.keys(SITES).join(', ')}`)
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
  const base = { name, version: tag, 'catalog-tag': ctag, kind, path, install: installOf(kind, name, catalog)[0].command }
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

  // the gate: who may publish is decided in GitHub, by the id of the
  // repository, before the release is read and anything is written
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId)
  const gate = await admitted({ rest: cat.rest, catalog, name, repository: caller, repositoryId: repo.id })
  if (gate.status !== 'admitted') refuse(gate.reason)
  log(`${catalog} admits ${name} from ${caller}`)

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
  const heldVersion = held === null ? null : packageVersion(held)
  // a tag older than the tap's: only the file of its version
  if (heldVersion && parseVersion(`v${heldVersion}`) && compareVersions(`v${heldVersion}`, tag) > 0) {
    return olderTag({ opts, deps, name, tag, kind, path, repo, release, base, done, log, warn, now })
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
  const accepted = neighborsOf(opts.links)
  for (const w of accepted.warnings) warn(`${name}: ${w}`)
  const link = linkOf({ catalog, name, kind, service: service !== null })
  const record = recordOf({ profile: 'published', publisher: opts.publisher, name, core: built.core, pkg: kind, service, facts: cardFacts(text, kind), link, neighbors: accepted.neighbors })
  const bytes = Buffer.from(canonical(record))
  const cue = deps.cue || (await requireCue())
  const invalid = (deps.vet || vet)(cue, bytes.toString('utf8'), '#Record')
  if (invalid.length) refuse(`the record of ${name} does not pass schema/brew.cue:\n${invalid.join('\n')}`)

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
  if (hbefore && hbefore.repository_id !== repo.id) refuse(`${catalog}: ${hpath} is of repository ${hbefore.repository_id}, not ${repo.id}; a maintainer has to look at it`)
  if (hbefore?.sha && hbefore.sha !== release.sha) refuse(`${catalog}: ${hpath} names ${hbefore.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`)
  const listedAt = hbefore?.listed_at ?? (tagged ? await tagDate(cat.rest, catalog, tagged) : null) ?? utc(now())
  const version = versionOf({
    repositoryId: repo.id, tag, sha: release.sha, publishedAt: record.published_at, slogan: record.slogan, release: record.links.release,
    listedAt, notes: notesOf(accepted.neighbors), profile: 'published', publisher: opts.publisher, pkg: kind,
    install: versionInstallOf({ catalog, name, kind, current: true }),
  })
  const vinvalid = (deps.vet || vet)(cue, canonical(version), '#Version')
  if (vinvalid.length) refuse(`the file of version ${tag} of ${name} does not pass schema/brew.cue:\n${vinvalid.join('\n')}`)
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

    const other = packagePath(otherKind(kind), name)
    if (await read(other)) refuse(`${catalog} holds ${other}: a name is either a Formula or a Cask; a maintainer moves it first`)
    const current = (await read(path))?.toString('utf8') ?? null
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
    if (hnow && hnow.repository_id !== repo.id) refuse(`${catalog}: ${hpath} is of repository ${hnow.repository_id}, not ${repo.id}; a maintainer has to look at it`)
    const rnow = parseRecord(await read(recordPath(name)))
    if ((isCard(rnow) || isOldCard(rnow)) && rnow.tag === tag && rnow.sha && rnow.sha !== release.sha) refuse(`${catalog}: ${recordPath(name)} names ${rnow.sha} for ${tag}, but it points at ${release.sha}; a version never changes its commit`)
    if (hnow?.sha && hnow.sha !== release.sha) refuse(`${catalog}: ${hpath} names ${hnow.sha}, but ${tag} points at ${release.sha}; a version never changes its commit`)
    // version stays as built; each attempt takes the listed_at it reads
    if (hnow?.listed_at && hnow.listed_at !== version.listed_at) want.set(hpath, Buffer.from(canonical({ ...version, listed_at: hnow.listed_at })))
    // the file of the version this one replaces in the tap: Homebrew no
    // longer installs it, so its install turns to null in the same commit
    const heldNow = current === null ? null : packageVersion(current)
    const replaced = new Set([rnow?.tag, heldNow && `v${heldNow}`].filter((t) => typeof t === 'string' && TAG.test(t) && t !== tag))
    for (const t of replaced) {
      const p = historyPath(name, t)
      want.delete(p)
      const was = parseRecord(await read(p))
      if (was && was.repository_id === repo.id && Array.isArray(was.install)) want.set(p, Buffer.from(canonical(withInstall(was, null))))
    }
    const recordBytes = await read(recordPath(name))
    const recorded = parseRecord(recordBytes)
    // a record names its repository by id; one of brew-action v0.1.0, which
    // this version does not read as a card, still by name: the guard keeps
    // a publication from replacing the record of another project
    const elsewhere = Number.isSafeInteger(recorded?.repository_id)
      ? recorded.repository_id !== repo.id
      : typeof recorded?.repository === 'string' && !who.sources.some((s) => s.toLowerCase() === recorded.repository.toLowerCase())
    if (elsewhere) refuse(`${catalog}: ${recordPath(name)} describes ${recorded.repository}, not ${caller}; set the name input, or a maintainer moves it`)
    // the same release, published by a newer action: keep what it wrote
    const ours = publisherVersion(opts.publisher, publishers)
    const theirs = publisherVersion(recorded?.publisher, publishers)
    if (
      current !== null && packageVersion(current) === tag.slice(1) && recorded?.profile === 'published' && recorded?.tag === tag &&
      ours && theirs && compareVersions(theirs, ours) > 0
    ) {
      notice(`${recordPath(name)} of ${tag} was written by ${recorded.publisher}, newer than ${opts.publisher}; nothing to do`)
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
// needed: Homebrew installs the current one, and the history names the kind.
async function olderTag({ opts, deps, name, tag, kind, path, repo, release, base, done, log, warn, now }) {
  const cat = deps.catalogClient
  const src = deps.sourceClient
  const catalog = opts.catalog
  const caller = opts.callerRepository
  const wait = deps.wait || sleep
  log(`${catalog} holds a newer ${name} than ${tag}: only ${historyPath(name, tag)} is written; the record, ${path} and the tags stay`)
  const built = await coreAt(src.rest, repo, { tag, sha: release.sha, release: release.release })
  const accepted = neighborsOf(opts.links)
  for (const w of accepted.warnings) warn(`${name}: ${w}`)
  const hpath = historyPath(name, tag)
  const cue = deps.cue || (await requireCue())
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog)
    const before = parseRecord(await tapFile(cat.rest, catalog, hpath, head))
    const recorded = parseRecord(await tapFile(cat.rest, catalog, recordPath(name), head))
    // the file of a version stands next to a card of schema 1: without
    // one the current version is published first
    if (!isCard(recorded)) refuse(`${catalog} has no card of schema 1 for ${name}; publish its current version first, then ${tag} writes its file of the version`)
    if (Number.isSafeInteger(recorded?.repository_id) && recorded.repository_id !== repo.id) refuse(`${catalog}: ${recordPath(name)} describes ${recorded.repository}, not ${caller}; set the name input, or a maintainer moves it`)
    if (before && before.repository_id !== repo.id) refuse(`${catalog}: ${hpath} is of repository ${before.repository_id}, not ${repo.id}; a maintainer has to look at it`)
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
        listedAt, notes: notesOf(recorded.neighbors), profile: recorded.profile, publisher: recorded.publisher, pkg: recorded.package, install: null,
      })
      : versionOf({
        repositoryId: repo.id, tag, sha: release.sha, publishedAt: built.core.published_at, slogan: built.core.slogan, release: built.core.links.release,
        listedAt, notes: notesOf(accepted.neighbors), profile: 'published', publisher: opts.publisher, pkg: kind, install: null,
      })
    const bytes = Buffer.from(canonical(version))
    const invalid = (deps.vet || vet)(cue, bytes.toString('utf8'), '#Version')
    if (invalid.length) refuse(`the file of version ${tag} of ${name} does not pass schema/brew.cue:\n${invalid.join('\n')}`)
    if (before && sameRecord(before, version)) {
      log(`${catalog} already holds ${hpath}`)
      return done('unchanged', { 'catalog-tag': '' })
    }
    log(`${hpath}:\n${diff(before ? canonical(before) : '', bytes.toString('utf8'))}`)
    if (opts.dryRun) return done('history', { 'catalog-tag': '' })
    const created = await commitOn(cat.graphql, catalog, {
      head,
      headline: `chore(${name}): record ${tag}`,
      body: trailers({ repository: caller, sha: release.sha, publisher: opts.publisher }).join('\n'),
      additions: [{ path: hpath, contents: bytes.toString('base64') }],
      deletions: [],
    })
    if (!created) {
      if (attempt >= ATTEMPTS) refuse(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`)
      await wait(backoff(attempt))
      continue
    }
    log(`published ${created.url}`)
    return done('history', { changed: true, 'catalog-commit': created.oid, 'catalog-tag': '' })
  }
}
