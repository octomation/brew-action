// check (CONTRACT.md 4): before the tag, on the working copy, with zero
// network calls. It reads repository metadata from an explicit local JSON
// input (event-file or repository-file), reads README.md, docs/public/ and
// .github/hugs.json from the working copy, and optionally reads a local
// formula or cask file. It prints the preliminary view of the record:
// repository_id, repository, project.*, thumb, icon, package, service and
// the facts of the package file, without the fields of the release. It
// refuses on a form error of a field, a repository identity mismatch against
// GITHUB_REPOSITORY or GITHUB_REPOSITORY_ID, a package file of the wrong
// kind or with no readable platforms, the declared kind against the package,
// and an inapplicable service input; everything else is a warning or note.

import { workingGuide } from '@octolab/hugs/project'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'

import { cardFacts, channelWarnings, NO_PLATFORMS, factsOf, inapplicable, kindAgainstFact, serviceOf, SERVICE_URL } from './channel.mjs'
import { coreOf, DICTIONARY, FILES, unknownAxes } from './core.mjs'
import { diagnosticText } from './log.mjs'
import { checkName, KINDS, readPackage, REPOSITORY, UsageError } from './package.mjs'

// TOPICS is how many topics GitHub keeps on a repository.
export const TOPICS = 20
const AXES = ['kind', 'theme', 'family', 'status']

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const readLocal = (cwd, path) => {
  const p = resolve(cwd, path)
  return existsSync(p) && statSync(p).isFile() ? readFileSync(p) : null
}

// validateRepository checks the required and optional fields of a GitHub
// repository JSON object strictly: no silent defaults for missing fields.
export function validateRepository(repo, label = 'repository') {
  if (!isPlainObject(repo)) throw new UsageError(`${label}: expected a JSON object`)
  if (typeof repo.id !== 'number' || !Number.isSafeInteger(repo.id) || repo.id <= 0) {
    throw new UsageError(`${label}: id must be a positive safe integer`)
  }
  if (typeof repo.full_name !== 'string' || !REPOSITORY.test(repo.full_name)) {
    throw new UsageError(`${label}: full_name must be owner/name`)
  }
  if (!Array.isArray(repo.topics) || !repo.topics.every((t) => typeof t === 'string')) {
    throw new UsageError(`${label}: topics must be an array of strings`)
  }
  for (const flag of ['is_template', 'archived', 'fork']) {
    if (typeof repo[flag] !== 'boolean') {
      throw new UsageError(`${label}: ${flag} must be a boolean`)
    }
  }
  for (const field of ['description', 'homepage']) {
    if (repo[field] !== undefined && repo[field] !== null && typeof repo[field] !== 'string') {
      throw new UsageError(`${label}: ${field} must be a string or null`)
    }
  }
  if (repo.license !== undefined && repo.license !== null) {
    if (!isPlainObject(repo.license)) throw new UsageError(`${label}: license must be an object or null`)
    if (repo.license.spdx_id !== undefined && repo.license.spdx_id !== null && typeof repo.license.spdx_id !== 'string') {
      throw new UsageError(`${label}: license.spdx_id must be a string or null`)
    }
  }
  if (repo.parent !== undefined && repo.parent !== null) {
    if (!isPlainObject(repo.parent)) throw new UsageError(`${label}: parent must be an object or null`)
    if (repo.parent.full_name !== undefined && repo.parent.full_name !== null && typeof repo.parent.full_name !== 'string') {
      throw new UsageError(`${label}: parent.full_name must be a string or null`)
    }
  }
  return repo
}

function readJsonInput(path, label, { cwd, allowStdin = false, stdin }) {
  let raw
  if (allowStdin && path === '-') {
    try {
      raw = stdin !== undefined ? String(stdin) : readFileSync(0, 'utf8')
    } catch (err) {
      throw new UsageError(`${label} -: ${err.message}`)
    }
  } else {
    const resolved = resolve(cwd, path)
    try {
      if (!statSync(resolved).isFile()) throw new UsageError(`${label} ${path}: not a file`)
      raw = readFileSync(resolved, 'utf8')
    } catch (err) {
      if (err instanceof UsageError) throw err
      throw new UsageError(`${label} ${path}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`)
    }
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new UsageError(`${label} ${path}: not valid JSON`)
  }
  if (!isPlainObject(parsed)) throw new UsageError(`${label} ${path}: expected a JSON object`)
  return parsed
}

// loadRepository loads and validates repository metadata from either
// eventFile (GitHub Actions event payload with .repository) or
// repositoryFile (bare GitHub repository JSON object).
export function loadRepository({ eventFile = '', repositoryFile = '', cwd = process.cwd(), allowStdin = false, stdin } = {}) {
  const hasEvent = Boolean(eventFile)
  const hasRepo = Boolean(repositoryFile)
  if (hasEvent && hasRepo) throw new UsageError('event-file and repository-file exclude each other')
  if (!hasEvent && !hasRepo) throw new UsageError('one of event-file or repository-file is required')
  if (hasEvent) {
    const payload = readJsonInput(eventFile, 'event-file', { cwd, allowStdin, stdin })
    if (!isPlainObject(payload.repository)) {
      throw new UsageError(`event-file ${eventFile}: event payload has no repository object`)
    }
    return validateRepository(payload.repository, `event-file ${eventFile} (.repository)`)
  }
  const payload = readJsonInput(repositoryFile, 'repository-file', { cwd, allowStdin, stdin })
  return validateRepository(payload, `repository-file ${repositoryFile}`)
}

// occupancy words how full the topics are before a refusal for them: how
// many of the 20 places are taken, and how many the declarations still
// missing (kind and theme without a value, a broken axis to replace) need.
export function occupancy(topics, isTemplate) {
  const used = topics.length
  const declared = (axis) => topics.filter((t) => t.startsWith(`${axis}--`)).length
  // a missing kind (without the template flag) and a missing theme take a
  // place each; an axis of several values gives back all but one
  const missing = (declared('kind') === 0 && !isTemplate ? 1 : 0) + (declared('theme') === 0 ? 1 : 0)
  const surplus = AXES.reduce((n, a) => n + Math.max(0, declared(a) - 1), 0)
  const extra = missing - surplus
  const short = Math.max(0, used + extra - TOPICS)
  return { used, free: TOPICS - used, short, text: `topics: ${used} of ${TOPICS} places taken; ${short ? `${short} short of what the axes need` : 'room for the axes'}` }
}

// check runs one pure, zero-network check. opts:
// - cwd: working copy directory (defaults to process.cwd())
// - eventFile / repositoryFile (mutually exclusive) or repo (pre-parsed object)
// - allowStdin, stdin: enable '-' for eventFile/repositoryFile in CLI
// - repository: optional owner/name cross-check (GITHUB_REPOSITORY / --repository)
// - repositoryId: optional numeric id cross-check (GITHUB_REPOSITORY_ID)
// - name: package name (defaults to basename of formula/cask without .rb)
// - formula / cask: optional path to local package file (mutually exclusive)
// - serviceUrl, serviceOpen: optional service metadata inputs
// Returns { name, preview, diagnostics, warnings, refusals, notes, packageChecked }.
export function check(opts = {}) {
  const cwd = opts.cwd || process.cwd()
  if (opts.repository && !REPOSITORY.test(opts.repository)) {
    throw new UsageError(`the repository ${opts.repository} is not owner/name`)
  }
  if (opts.serviceUrl && !SERVICE_URL.test(opts.serviceUrl)) {
    throw new UsageError(`service-url ${opts.serviceUrl} is not http://<name>.localhost:<port>/`)
  }
  if (opts.serviceOpen && (opts.serviceOpen !== opts.serviceOpen.trim() || /\s{2}|[\p{Cc}]/u.test(opts.serviceOpen))) {
    throw new UsageError('service-open: one line of text with single spaces')
  }
  const given = ['formula', 'cask'].filter((k) => opts[k])
  if (given.length > 1) throw new UsageError('formula and cask exclude each other')
  const kindGiven = given[0] ?? null
  const name = checkName(opts.name || (kindGiven ? basename(opts[kindGiven], '.rb') : ''))

  let repo
  if (opts.repo !== undefined) {
    if (opts.eventFile || opts.repositoryFile) {
      throw new UsageError('repo cannot be combined with event-file or repository-file')
    }
    repo = validateRepository(opts.repo, 'repository')
  } else {
    repo = loadRepository({
      eventFile: opts.eventFile,
      repositoryFile: opts.repositoryFile,
      cwd,
      allowStdin: opts.allowStdin === true,
      stdin: opts.stdin,
    })
  }

  const refusals = []
  const warnings = []
  const notes = []

  // explicit identity cross-checks against workflow environment / CLI flag
  if (opts.repository && opts.repository.toLowerCase() !== repo.full_name.toLowerCase()) {
    refusals.push(`${repo.full_name} does not match repository ${opts.repository}`)
  }
  if (opts.repositoryId !== undefined && opts.repositoryId !== '' && Number(opts.repositoryId) !== repo.id) {
    refusals.push(`${repo.full_name} has id ${repo.id}, but the workflow runs in repository ${opts.repositoryId}`)
  }

  // the core from the working copy, without a release
  const { core, diagnostics } = coreOf({
    repo,
    previewGuide: () => workingGuide(cwd),
    readme: readLocal(cwd, FILES.readme),
    thumb: readLocal(cwd, FILES.thumb),
    icon: readLocal(cwd, FILES.icon),
  })

  // the package: only from the local formula or cask input
  let facts = null
  let text = null
  let kindMatches = false
  if (kindGiven) {
    const p = resolve(cwd, opts[kindGiven])
    try {
      if (!statSync(p).isFile()) throw new UsageError(`${kindGiven} ${opts[kindGiven]}: not a file`)
      text = readFileSync(p, 'utf8')
    } catch (err) {
      if (err instanceof UsageError) throw err
      throw new UsageError(`${kindGiven} ${opts[kindGiven]}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`)
    }
    const parsed = readPackage(text)
    kindMatches = parsed.kind === kindGiven
    if (!kindMatches) {
      refusals.push(
        parsed.kind
          ? `it is a ${KINDS[parsed.kind].label}, not a ${KINDS[kindGiven].label}; pass it as ${parsed.kind}`
          : kindGiven === 'formula'
            ? 'no "class <Name> < Formula" line: not a Formula'
            : 'no "cask "<token>" do" line: not a Cask',
      )
    }
    facts = factsOf(text, kindGiven, name)
  }

  const packageChecked = facts !== null
  const service = facts ? serviceOf(facts, opts) : null
  const card = facts ? cardFacts(text, facts.package) : { platforms: null, binaries: null, apps: null, version_command: null, macos: null }
  if (facts && kindMatches && !card.platforms.length) refusals.push(`the ${facts.package} of ${name}: ${NO_PLATFORMS}`)
  const preview = {
    repository_id: core.repository_id,
    repository: core.repository,
    project: { name, ...core.project },
    thumb: core.thumb,
    icon: core.icon,
    package: facts ? facts.package : null,
    service,
    ...card,
  }

  // refusals: form errors, the kind against the package, inapplicable service inputs
  const formErrors = diagnostics.filter((d) => d.class === 'form-error')
  if (formErrors.some((d) => d.field === 'project.series' || AXES.some((a) => d.field === `project.${a}`))) {
    refusals.push(occupancy(repo.topics, repo.is_template).text)
  }
  for (const d of formErrors) refusals.push(diagnosticText(d, { refused: true }))
  if (facts) {
    const mismatch = kindAgainstFact(core.project.kind, facts)
    if (mismatch) refusals.push(mismatch)
    const why = inapplicable(facts, opts)
    if (why) refusals.push(why)
  } else if (opts.serviceUrl || opts.serviceOpen) {
    warnings.push('service-url and service-open are not checked against a package file: there is none')
  }

  for (const d of diagnostics.filter((x) => x.class === 'warning')) warnings.push(diagnosticText(d))
  if (facts) warnings.push(...channelWarnings(core.project, facts, service))

  // notes: axes, unknown dictionary values, fork upstream omission, unchecked package
  const p = core.project
  notes.push(`axes: kind ${p.kind ?? '-'}, theme ${p.theme ?? '-'}, family ${p.family ?? '-'}, status ${p.status ?? '-'}`)
  for (const u of unknownAxes(p)) {
    notes.push(`${u.axis}--${u.value}: not among the values in use (${DICTIONARY[u.axis].join(', ')}); the catalog shows it as it is`)
  }
  if (repo.fork && !p.upstream) {
    notes.push('project.upstream is null: repository is a fork, but parent.full_name is not in the input; publish reads it from the GitHub API')
  }
  if (!packageChecked) {
    notes.push('package not checked: no formula or cask input; pass one to compare the declared kind and read package facts')
  }

  return { name, preview, diagnostics, warnings, refusals, notes, packageChecked }
}
