// describe (CONTRACT.md 4): the initial filling of a
// tap, run once, locally, on a working copy of it; the result is committed
// as an ordinary change of the tap. Never in a workflow, never at a
// publisher. Per package of Formula/*.rb and Casks/*.rb:
//
// - a published card of contract 1: left as it is; a tag behind the
//   package file is a warning, the next publication fixes it;
// - a record of a contract newer than this package knows: skipped (case 2);
// - a revoked package (CONTRACT.md 13): skipped, no derived record;
// - anything else (no record, a derived card, a record of the contract
//   before number 1, a published one with a warning): a derived card is written anew on the tag of
//   the package file (case 3), with its facts, and the neighbours from the
//   other showcases' link files (--links), matched by repository_id, else
//   by repository without ASCII case.
//
// Then the history: a derived file history/<name>/<tag>.json for every
// version the tap has held (the versions of the package file in the git
// history of the tap, and the tap's tags <name>--vX.Y.Z), with the facts of
// the publisher's tag; what is not known is null. A file of contract 1
// already there stays; a file of the contract before number 1 is written
// anew, its listed_at, its release note and what the tag no longer gives
// kept; the file of the card's tag follows the card. A package that fails
// keeps what it has and is listed; the others go on. Before anything is
// written, the records the working copy would hold pass the check of the
// tap and every new file of a version passes #BrewVersion; a package left
// without a card, or behind it, is named as a warning, which the check of
// the tap refuses.
//
// ownership.yml: the line of every package it describes, or keeps, is
// claimed for the repository of its record when the name has none; a line
// of another repository leaves the package untouched. A working copy with
// no file gets one, seeded from its cards and files of versions first. A
// revoked package keeps the line it has. A package left without a line is
// named as a warning, which the check of the tap refuses.

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { checkCatalog } from './catalog.mjs'
import { cardFacts, channelWarnings, factsOf, kindAgainstFact, serviceOf } from './channel.mjs'
import { coreOf, forChannel } from './core.mjs'
import { APIError } from './github.mjs'
import { HISTORY, historyPath, notesOf, utc, versionOf } from './history.mjs'
import { isRevoked, neighborsOf } from './link.mjs'
import { diagnosticText, logger } from './log.mjs'
import { claim, FILE as OWNERSHIP, formatOwnership, heldBy, OwnershipError, readOwnership } from './ownership.mjs'
import { isPackageName, KINDS, NAME, packagePath, packageVersion, readPackage, RefusedError, releaseURL, REPOSITORY, UsageError } from './package.mjs'
import { canonical, isCard, isFormer, isNewer, MEDIA, parseRecord, recordDir, recordOf, recordPath, ROOT, SCHEMA_VERSION, sameRecord } from './record.mjs'
import { requireCue, vet } from './schema.mjs'
import { CHANNEL, coreAt, EntityError, releaseOf, tagCommit } from './source.mjs'

const entity = (message, code) => {
  throw new EntityError(message, code)
}

// releaseSource names the one repository and tag the downloads of a package
// file come from, #{version} filled in: { repository, tag }, or an entity
// refusal when there are none, several, or a download from elsewhere.
export function releaseSource(text, version) {
  const { urls } = readPackage(text)
  const found = new Map()
  for (const u of urls) {
    const url = u.value.replaceAll('#{version}', version)
    const r = u.literal && !url.includes('#{') ? releaseURL(url) : null
    if (!r) entity(`the download ${u.value} is not one of a GitHub release`, 'elsewhere')
    found.set(`${r.repository.toLowerCase()}@${r.tag}`, { repository: r.repository, tag: r.tag })
  }
  if (found.size === 0) entity('the package file downloads nothing', 'no-download')
  if (found.size > 1) entity(`the downloads come from several releases: ${[...found.keys()].join(', ')}`, 'several-sources')
  return [...found.values()][0]
}

// sameRepository checks that the repository the package downloads from is
// the record's: the same name, or another name GitHub resolves to the same
// id (a rename, a warning). Another repository, or one the token can't see,
// refuses the package.
async function sameRepository(src, downloads, repo, warnings) {
  if (downloads.toLowerCase() === repo.full_name.toLowerCase()) return
  const other = await src.rest('GET', `/repos/${downloads}`)
  if (!other || other.id !== repo.id) {
    entity(`the package downloads from ${downloads}${other ? ` (repository ${other.id})` : ''}, not from repository ${repo.id} (${repo.full_name})`, 'other-repository')
  }
  warnings.push(`the package downloads from ${downloads}, the repository ${repo.id} is now ${repo.full_name}: renamed`)
}

// linkFiles reads the link files of --links, each the output of link --hub
// of another showcase's action: an object keyed by repository_id, every
// value a link of the contract with the repository beside it. Returns the
// list of the files' objects.
export function linkFiles(files = []) {
  const out = []
  for (const file of files) {
    let value
    try {
      value = JSON.parse(readFileSync(file, 'utf8'))
    } catch (err) {
      throw new UsageError(`--links ${file}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`)
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new UsageError(`--links ${file}: not an object keyed by repository_id`)
    out.push(value)
  }
  return out
}

// neighborsFor finds the links of one repository in the link files, by its
// id, else by its name without ASCII case, and keeps them as neighbours of
// a card in catalog (the link into catalog itself goes): { neighbors,
// warnings }. Two links of one type into one showcase refuse the package.
export function neighborsFor(files, repo, catalog) {
  const links = []
  for (const all of files) {
    const hit = all[String(repo.id)] ?? Object.values(all).find((l) => typeof l?.repository === 'string' && l.repository.toLowerCase() === repo.full_name.toLowerCase())
    if (hit === null || typeof hit !== 'object' || Array.isArray(hit)) continue
    const { repository: _, ...ref } = hit
    links.push(ref)
  }
  if (!links.length) return { neighbors: [], warnings: [] }
  const { neighbors, warnings, errors } = neighborsOf(JSON.stringify(links), { catalog })
  if (errors.length) entity(`--links: ${errors.join('; ')}`, 'links')
  return { neighbors, warnings }
}

// describeOne decides about one package: { action, record, media, warnings }
// or throws an EntityError. media maps thumb.png and icon.svg to the bytes
// the record names.
export async function describeOne({ name, kind, text, previous }, { src, publisher, catalog, links = [] }) {
  const warnings = []
  if (isNewer(previous)) {
    return { action: 'skipped', reason: `contract ${previous.schema} is newer than ${SCHEMA_VERSION}, which this action writes`, record: previous, media: null, warnings }
  }
  // a published record of the contract before number 1 is of a form no
  // reader takes: a derived card of this contract takes its place, and the
  // next publication writes the published one
  if (isFormer(previous) && previous?.profile === 'published') {
    warnings.push('a published record of the contract before number 1: a derived card takes its place; the project publishes again with brew-action v0.2.4 or later for the published one')
  }
  // a published record of this contract, even one without its fields:
  // describe never touches it
  if (previous !== null && typeof previous === 'object' && !isFormer(previous) && previous.profile === 'published') {
    const v = packageVersion(text)
    if (v && previous.tag !== `v${v}`) warnings.push(`stale record: the published record is of ${previous.tag}, the package file of ${v}; the next publication fixes it`)
    return { action: 'kept', reason: null, record: previous, media: null, warnings }
  }
  if (isRevoked(text)) return { action: 'skipped', reason: 'revoked: the package file carries the sign of a revocation', record: previous, media: null, warnings }
  const version = packageVersion(text)
  if (!version) entity(`${packagePath(kind, name)} has no version line`, 'no-version')
  const fileTag = `v${version}`
  const from = releaseSource(text, version)
  if (from.tag !== fileTag) entity(`the downloads come from the release ${from.tag}, not v${version} of the version line`, 'tag-not-version')
  const facts = factsOf(text, kind, name)

  let repo
  if ((isCard(previous) || isFormer(previous)) && Number.isSafeInteger(previous?.repository_id)) {
    repo = await src.rest('GET', `/repositories/${previous.repository_id}`)
    if (!repo) entity(`repository ${previous.repository_id} is not visible to the token`, 'repository-not-visible')
  } else {
    repo = await src.rest('GET', `/repos/${from.repository}`)
    if (!repo) entity(`${from.repository} is not visible to the token`, 'repository-not-visible')
  }
  await sameRepository(src, from.repository, repo, warnings)
  const sha = await tagCommit(src.rest, repo.full_name, fileTag)
  if (!sha) entity(`${repo.full_name} has no tag ${fileTag}`, 'no-tag')
  const release = await releaseOf(src.rest, repo.full_name, fileTag)
  const built = await coreAt(src.rest, repo, { tag: fileTag, sha, release })
  for (const d of built.diagnostics) warnings.push(diagnosticText(d))
  const service = serviceOf(facts)
  const mismatch = kindAgainstFact(built.core.project.kind, facts)
  if (mismatch) warnings.push(`${mismatch}; the record keeps the declared kind`)
  for (const w of channelWarnings(built.core.project, facts, service)) warnings.push(w)
  const nb = neighborsFor(links, repo, catalog)
  warnings.push(...nb.warnings)
  const record = recordOf({ profile: 'derived', writtenBy: publisher, name, core: built.core, pkg: kind, service, facts: cardFacts(text, kind), neighbors: nb.neighbors })
  const media = { 'thumb.png': built.files.thumb, 'icon.svg': built.files.icon }
  return { action: previous ? 'replaced-by-derived' : 'written', record, media, warnings }
}

const git = (dir, args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })

// versionsHeld lists the versions the tap has held of a package: the
// versions of its file in the git history of the working copy and the
// tap's tags <name>--vX.Y.Z, each with the date of that tag when there is
// one: Map<tag, listedAt | null>.
export function versionsHeld(dir, name, kind) {
  const out = new Map()
  const path = packagePath(kind, name)
  let shas = []
  try {
    shas = git(dir, ['log', '--format=%H', '--', path]).split('\n').filter(Boolean)
  } catch {
    return out
  }
  for (const sha of shas) {
    let text = ''
    try {
      text = git(dir, ['show', `${sha}:${path}`])
    } catch {
      continue
    }
    const v = packageVersion(text)
    if (v) out.set(`v${v}`, null)
  }
  const prefix = `${name}--v`
  for (const line of git(dir, ['for-each-ref', '--format=%(refname:short) %(creatordate:iso-strict)', `refs/tags/${prefix}*`]).split('\n').filter(Boolean)) {
    const [ref, date] = line.split(' ')
    const tag = `v${ref.slice(prefix.length)}`
    if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag)) continue
    out.set(tag, date ? utc(date) : null)
  }
  return out
}

// historyOf builds the derived files of the versions a tap held that have
// no file of this contract yet: Map<path, bytes>. A file of the contract
// before number 1 is written anew, its listed_at kept.
async function historyOf(dir, { name, kind, repo, publisher, src, skip, record, warnings = [] }) {
  const out = new Map()
  // the versions held, and every version whose file is of the contract
  // before number 1: it is written anew even when the tap no longer shows
  // that version in its history
  const held = versionsHeld(dir, name, kind)
  const hdir = join(dir, dirname(historyPath(name, 'v0.0.0')))
  for (const f of existsSync(hdir) ? readdirSync(hdir).sort() : []) {
    const tag = f.replace(/\.json$/, '')
    if (f === tag || held.has(tag) || !/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag)) continue
    const v = parseRecord(readFileSync(join(hdir, f)))
    if (v && isFormer(v)) held.set(tag, null)
  }
  for (let [tag, listedAt] of held) {
    const path = historyPath(name, tag)
    // the version of a published record is its publisher's to write: a
    // derived file of it would contradict the record
    if (tag === skip) continue
    const there = existsSync(join(dir, path))
    // the file of the record's tag is the record's: the same facts, and its
    // changelog neighbour as the notes
    // (a file there already follows a record rewritten, its listed_at kept)
    if (record && tag === record.tag) {
      const held = there ? parseRecord(readFileSync(join(dir, path))) : null
      const v = versionOf({ repositoryId: repo.id, tag, sha: record.sha, publishedAt: record.published_at, slogan: record.slogan, release: record.links?.release ?? null, listedAt: held?.listed_at ?? listedAt, notes: notesOf(record.neighbors), profile: 'derived', writtenBy: publisher, pkg: kind })
      if (!held || !sameRecord(held, v)) out.set(path, Buffer.from(canonical(v)))
      continue
    }
    const former = there ? parseRecord(readFileSync(join(dir, path))) : null
    if (there && former && !isFormer(former)) continue
    if (former?.listed_at) listedAt = former.listed_at
    const sha = await tagCommit(src.rest, repo.full_name, tag)
    let facts = {}
    if (sha) {
      const release = await releaseOf(src.rest, repo.full_name, tag)
      const { core } = forChannel(coreOf({ repo, release: { tag_name: tag, sha, published_at: release?.published_at ?? null, name: release?.name ?? null } }), CHANNEL)
      facts = { sha, publishedAt: core.published_at, slogan: core.slogan, release: core.links.release }
    }
    // a file of the former contract keeps what it said: what the tag no
    // longer gives comes from it, and its release note too
    const was = former && isFormer(former) ? former : null
    if (was?.sha && facts.sha && was.sha !== facts.sha) warnings.push(`${path}: the tag ${tag} is at ${facts.sha} now, the file said ${was.sha}; written with the commit of the tag`)
    const notes = was && typeof was.notes?.url === 'string' ? { url: was.notes.url, slogan: typeof was.notes.slogan === 'string' ? was.notes.slogan : null } : null
    const v = versionOf({
      repositoryId: repo.id,
      tag,
      sha: facts.sha ?? was?.sha,
      publishedAt: facts.publishedAt ?? was?.published_at,
      slogan: facts.slogan ?? was?.slogan,
      release: facts.release ?? was?.links?.release,
      listedAt,
      notes,
      profile: 'derived',
      writtenBy: publisher,
      pkg: kind,
    })
    out.set(path, Buffer.from(canonical(v)))
  }
  return out
}

// packagesIn lists the packages of a working copy: [{ name, kind, path }].
function packagesIn(dir) {
  const out = []
  for (const kind of Object.keys(KINDS)) {
    const d = join(dir, KINDS[kind].dir)
    if (!existsSync(d)) continue
    for (const f of readdirSync(d).sort()) if (f.endsWith('.rb')) out.push({ name: f.slice(0, -3), kind, path: `${KINDS[kind].dir}/${f}` })
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.kind < b.kind ? -1 : 1))
}

// describe fills a working copy of a tap. opts: dir, catalog, links (the
// --links specs), only (one name, optional), dryRun, publisher. deps:
// sourceClient, cue, vet, log, warning. Returns { results, written,
// deleted, warnings }.
// seedOwnership gives the lines the records of a working copy without
// ownership.yml hold: the repository_id of each card and file of a
// version, labelled by the card's repository. A name whose records name two
// repositories refuses: a maintainer decides whose it is. A name without a
// card of a repository gets no line here; describing it claims one.
export function seedOwnership(dir) {
  const ids = new Map()
  const labels = new Map()
  const add = (name, id) => {
    if (!Number.isSafeInteger(id) || id <= 0) return
    if (!ids.has(name)) ids.set(name, new Set())
    ids.get(name).add(id)
  }
  const root = join(dir, ROOT)
  for (const name of existsSync(root) ? readdirSync(root).sort() : []) {
    const p = join(root, name, 'index.json')
    const r = existsSync(p) ? parseRecord(readFileSync(p)) : null
    if (!r || typeof r !== 'object') continue
    add(name, r.repository_id)
    if (typeof r.repository === 'string') labels.set(name, r.repository)
  }
  const hroot = join(dir, HISTORY)
  for (const name of existsSync(hroot) ? readdirSync(hroot).sort() : []) {
    const hdir = join(hroot, name)
    if (!lstatSync(hdir).isDirectory()) continue
    for (const f of readdirSync(hdir).filter((x) => x.endsWith('.json'))) add(name, parseRecord(readFileSync(join(hdir, f)))?.repository_id)
  }
  const out = new Map()
  for (const [name, set] of ids) {
    if (set.size > 1) throw new OwnershipError(`${OWNERSHIP} is missing, and the records of ${name} name the repositories ${[...set].join(', ')}: a maintainer writes the line of ${name}`)
    if (labels.has(name) && isPackageName(name)) out.set(name, { id: String([...set][0]), label: labels.get(name) })
  }
  return out
}

export async function describe(opts, deps = {}) {
  const { log, warn, count } = logger(deps)
  const dir = opts.dir
  if (!dir || !existsSync(dir)) throw new UsageError(`--hub ${dir || '(none)'}: no such directory; describe runs on a working copy of the tap`)
  if (!REPOSITORY.test(opts.catalog || '')) throw new UsageError(`--catalog ${opts.catalog || '(none)'}: name the tap the working copy is of, owner/name`)
  if (!opts.publisher) throw new UsageError('the publisher is not known')
  if (opts.only && !NAME.test(opts.only)) throw new UsageError(`name ${JSON.stringify(opts.only)}: kebab-case, e.g. maintainer`)
  const src = deps.sourceClient
  const cueBin = deps.cue ? () => deps.cue : () => requireCue()
  const links = linkFiles(opts.links)

  const packages = packagesIn(dir).filter((p) => !opts.only || p.name === opts.only)
  const byName = new Map()
  for (const p of packages) byName.set(p.name, [...(byName.get(p.name) ?? []), p])
  const changes = new Map()
  const results = []
  // the names the working copy holds: claimed for what is described
  const opath = join(dir, OWNERSHIP)
  const ownedBefore = existsSync(opath) ? readFileSync(opath, 'utf8') : null
  let owners = new Map()
  try {
    owners = ownedBefore !== null ? readOwnership(ownedBefore, { isName: isPackageName }) : seedOwnership(dir)
  } catch (err) {
    if (err instanceof OwnershipError) throw new RefusedError(`${err.message}; nothing is written`)
    throw err
  }
  for (const [name, list] of byName) {
    const r = { name, kind: list[0].kind, action: 'untouched', reason: null, warnings: [], files: 0 }
    results.push(r)
    try {
      if (!NAME.test(name)) entity(`${name} is not a name the schema takes`, 'bad-name')
      if (list.length > 1) entity(`the tap holds both Formula/${name}.rb and Casks/${name}.rb`, 'both-kinds')
      const text = readFileSync(join(dir, list[0].path), 'utf8')
      const rp = join(dir, recordPath(name))
      const previousBytes = existsSync(rp) ? readFileSync(rp) : null
      const previous = parseRecord(previousBytes)
      if (previousBytes && !previous) r.warnings.push(`${recordPath(name)} is not JSON; it is replaced`)
      const d = await describeOne({ name, kind: r.kind, text, previous }, { src, publisher: opts.publisher, catalog: opts.catalog, links })
      r.action = d.action
      r.reason = d.reason ?? null
      r.warnings.push(...d.warnings)
      if (d.action === 'skipped') continue
      const mine = new Map()
      if (d.media) {
        if (!sameRecord(previous, d.record)) {
          const invalid = (deps.vet || vet)(await cueBin(), canonical(d.record), '#BrewRecord')
          if (invalid.length) entity(`the record does not pass the contract (#BrewRecord): ${invalid.join(' ')}`, 'schema')
          mine.set(recordPath(name), Buffer.from(canonical(d.record)))
        }
        const rdir = recordDir(name)
        for (const f of MEDIA) {
          const p = `${rdir}/${f}`
          const b = d.media[f]
          const have = existsSync(join(dir, p)) ? readFileSync(join(dir, p)) : null
          if (b && !(have && have.equals(b))) mine.set(p, b)
          if (!b && have) mine.set(p, null)
        }
        for (const f of existsSync(join(dir, rdir)) ? readdirSync(join(dir, rdir)) : []) {
          if (f !== 'index.json' && !MEDIA.includes(f)) mine.set(`${rdir}/${f}`, null)
        }
      }
      // the history: the repository of the record
      const id = d.record.repository_id
      const repo = await src.rest('GET', `/repositories/${id}`)
      if (!repo) entity(`repository ${id} is not visible to the token`, 'repository-not-visible')
      const owned = claim(owners, name, repo.id, repo.full_name)
      if (owned.status === 'held') entity(heldBy(name, owned.entry), 'held')
      // a record of the contract before number 1 kept as it is has no
      // history of this contract to stand next to
      const hist = isFormer(d.record) ? new Map() : await historyOf(dir, { name, kind: r.kind, repo, publisher: opts.publisher, src, skip: d.record.profile === 'published' ? d.record.tag : null, record: d.record, warnings: r.warnings })
      for (const [p, b] of hist) {
        const invalid = (deps.vet || vet)(await cueBin(), b.toString('utf8'), '#BrewVersion')
        if (invalid.length) entity(`${p} does not pass the contract (#BrewVersion): ${invalid.join(' ')}`, 'schema')
        mine.set(p, b)
      }
      for (const [p, b] of mine) changes.set(p, b)
      r.files = mine.size
      owners = owned.entries
      r.claim = owned.notice ?? null
    } catch (err) {
      if (!(err instanceof EntityError || err instanceof APIError || err instanceof RefusedError)) throw err
      r.action = 'untouched'
      r.reason = err.message
    }
  }
  if (!opts.only) {
    const root = join(dir, ROOT)
    for (const n of existsSync(root) ? readdirSync(root).sort() : []) {
      if (!byName.has(n)) warn(`${recordDir(n)}/ has no package file Formula/${n}.rb or Casks/${n}.rb`)
    }
  }
  for (const r of results) {
    log(`${r.name}: ${r.action}${r.reason ? ` (${r.reason})` : ''}${r.files ? `, ${r.files} file(s)` : ''}`)
    if (r.claim) log(r.claim)
    for (const w of r.warnings) warn(`${r.name}: ${w}`)
  }

  const ownedAfter = formatOwnership(owners)
  if (ownedAfter !== ownedBefore) changes.set(OWNERSHIP, Buffer.from(ownedAfter))

  // the working copy describe would leave passes the check of the tap: the
  // records, the history, the package files and ownership.yml it reads
  const scratch = mkdtempSync(join(tmpdir(), 'brew-describe-'))
  try {
    for (const d of [ROOT, HISTORY, ...Object.values(KINDS).map((k) => k.dir)]) {
      if (existsSync(join(dir, d))) cpSync(join(dir, d), join(scratch, d), { recursive: true })
    }
    if (ownedBefore !== null) writeFileSync(join(scratch, OWNERSHIP), ownedBefore)
    for (const [p, b] of changes) {
      if (b === null) rmSync(join(scratch, p), { force: true })
      else {
        mkdirSync(dirname(join(scratch, p)), { recursive: true })
        writeFileSync(join(scratch, p), b)
      }
    }
    const checked = await checkCatalog(scratch, { cue: cueBin, lenient: true })
    if (checked.problems.length) throw new RefusedError(`the working copy describe would leave does not pass the check of the tap; nothing is written:\n${checked.problems.join('\n')}`)
    for (const w of checked.outOfStep) warn(`${w}; the check of the tap refuses it`)
    log(`the records pass the check of the tap: ${checked.count} record(s)`)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  const written = [...changes].filter(([, b]) => b !== null).map(([p]) => p).sort()
  const deleted = [...changes].filter(([, b]) => b === null).map(([p]) => p).sort()
  if (opts.dryRun) log(`would write ${written.length} and delete ${deleted.length} file(s)`)
  else {
    for (const [p, b] of changes) {
      if (b === null) rmSync(join(dir, p), { force: true })
      else {
        mkdirSync(dirname(join(dir, p)), { recursive: true })
        writeFileSync(join(dir, p), b)
      }
    }
    log(`wrote ${written.length} and deleted ${deleted.length} file(s); commit them as a change of the tap, with the trailer Publisher: ${opts.publisher}`)
  }
  return { results, written, deleted, warnings: count() }
}
