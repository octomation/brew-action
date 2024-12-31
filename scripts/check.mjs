// check (CONTRACT.md 4): before the tag, on the working copy.
// It reads the repository's metadata and topics through the API and
// README.md and docs/public/ from the working copy as they are, and prints
// the preliminary view of the record: repository_id, repository, project.*,
// thumb, icon, package and service and the facts of the package file, as
// the tap would get them, without the fields of the release. It refuses on
// a form error of a field, the declared kind against the package, an
// inapplicable service input, a repository_id that is not the workflow's,
// and a repository PUB_BREW does not admit (with a token, the publisher's
// own question: would the tap admit my publication?); everything else is a
// warning. A key whose value no longer names the repository is a warning
// to the owner, under PUB_BREW. With the tap named, it reads the tap's
// ownership.yml (the raw file of a public tap without a token, else the
// contents API with the token the command has) and says whose the name is:
// yours, free (the first publication claims it), or held by another
// repository, a refusal; a file it cannot read is a warning, never a pass.

import { workingGuide } from './project.mjs'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'

import { cardFacts, channelWarnings, NO_PLATFORMS, factsOf, inapplicable, kindAgainstFact, serviceOf, SERVICE_URL } from './channel.mjs'
import { coreOf, DICTIONARY, forChannel, unknownAxes } from './core.mjs'
import { admitted, VARIABLE } from './gate.mjs'
import { diagnosticText } from './log.mjs'
import { earlyCheck, UNCHECKED } from './ownership.mjs'
import { checkName, isPackageName, KINDS, packagePath, REPOSITORY, UsageError } from './package.mjs'
import { CHANNEL, FILES } from './source.mjs'
import { tapFile } from './tap.mjs'

// TOPICS is how many topics GitHub keeps on a repository.
export const TOPICS = 20
const AXES = ['kind', 'theme', 'family', 'status']

const readLocal = (cwd, path) => {
  const p = resolve(cwd, path)
  return existsSync(p) && statSync(p).isFile() ? readFileSync(p) : null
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

// check runs one check. opts: cwd (the working copy), repository,
// repositoryId, catalog, name, formula or cask (paths in the working copy),
// serviceUrl, serviceOpen, token (the tap's: the gate). deps: sourceClient,
// catalogClient (reads the tap's package file and ownership.yml; with the
// token, the gate), raw (reads ownership.yml of a public tap without a
// token; null: the contents API alone).
// Returns { preview, diagnostics, warnings, refusals, notes, name,
// gateWarning, ownership }: gateWarning, { message, title, command } or
// null, is the gate's warning to the owner, when the value of the variable
// no longer names the repository; ownership, { status, message } or null
// without a tap, is the early check of the name in its ownership.yml.
export async function check(opts, deps = {}) {
  const cwd = opts.cwd || process.cwd()
  const repository = opts.repository
  if (!REPOSITORY.test(repository || '')) throw new UsageError(`the repository ${repository || '(unknown)'} is not owner/name`)
  if (opts.catalog && !REPOSITORY.test(opts.catalog)) throw new UsageError(`catalog-repository ${opts.catalog} is not owner/name`)
  if (opts.serviceUrl && !SERVICE_URL.test(opts.serviceUrl)) throw new UsageError(`service-url ${opts.serviceUrl} is not http://<name>.localhost:<port>/`)
  const given = ['formula', 'cask'].filter((k) => opts[k])
  if (given.length > 1) throw new UsageError('formula and cask exclude each other')
  const kindGiven = given[0] ?? null
  const name = checkName(opts.name || (kindGiven ? basename(opts[kindGiven], '.rb') : ''))

  const refusals = []
  const warnings = []
  let gateWarning = null
  let ownership = null
  const repo = await deps.sourceClient.rest('GET', `/repos/${repository}`)
  if (!repo) throw new UsageError(`${repository}: the repository is not readable with the github-token`)
  if (opts.repositoryId && Number(opts.repositoryId) !== repo.id) refusals.push(`${repository} has id ${repo.id}, but the workflow runs in repository ${opts.repositoryId}`)

  // the core from the working copy, without a release
  const { core, diagnostics } = forChannel(
    coreOf({ repo, previewGuide: () => workingGuide(cwd), release: null, readme: readLocal(cwd, FILES.readme), thumb: readLocal(cwd, FILES.thumb), icon: readLocal(cwd, FILES.icon) }),
    CHANNEL,
  )

  // the package: a snapshot build's file, else the tap's of the name
  let facts = null
  let text = null
  if (kindGiven) {
    const p = resolve(cwd, opts[kindGiven])
    if (!existsSync(p)) throw new UsageError(`${kindGiven} ${opts[kindGiven]}: no such file`)
    text = readFileSync(p, 'utf8')
    facts = factsOf(text, kindGiven, name)
  } else if (opts.catalog && deps.catalogClient) {
    for (const kind of Object.keys(KINDS)) {
      const bytes = await tapFile(deps.catalogClient.rest, opts.catalog, packagePath(kind, name), undefined)
      if (bytes) {
        text = bytes.toString('utf8')
        facts = factsOf(text, kind, name)
        break
      }
    }
  }
  if (!facts) warnings.push(`no package file: neither the formula or cask input nor ${opts.catalog || 'the tap'} has ${name}; the declared kind is not compared with it`)

  const service = facts ? serviceOf(facts, opts) : null
  const card = facts ? cardFacts(text, facts.package) : { platforms: null, binaries: null, apps: null, version_command: null, macos: null }
  if (facts && !card.platforms.length) refusals.push(`the ${facts.package} of ${name}: ${NO_PLATFORMS}`)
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

  // refusals: form errors, the kind against the package, the inputs, the gate
  const formErrors = diagnostics.filter((d) => d.class === 'form-error')
  if (formErrors.some((d) => d.field === 'project.series' || AXES.some((a) => d.field === `project.${a}`))) refusals.push(occupancy(repo.topics ?? [], repo.is_template === true).text)
  for (const d of formErrors) refusals.push(diagnosticText(d, { refused: true }))
  if (facts) {
    const mismatch = kindAgainstFact(core.project.kind, facts)
    if (mismatch) refusals.push(mismatch)
    const why = inapplicable(facts, opts)
    if (why) refusals.push(why)
  } else if (opts.serviceUrl || opts.serviceOpen) {
    warnings.push('service-url and service-open are not checked against a package file: there is none')
  }
  if (opts.token && opts.catalog && deps.catalogClient) {
    const g = await admitted({ rest: deps.catalogClient.rest, catalog: opts.catalog, repository: repo.full_name, repositoryId: repo.id })
    if (g.status !== 'admitted') refusals.push(g.reason)
    else if (g.warning) gateWarning = { message: g.warning, title: VARIABLE, command: g.command }
  }
  // the name in the tap: ownership.yml, read as it is now; yours and free
  // are said as they are, held and a file that breaks its form refuse, and
  // a file not read is a warning; without the tap named, a plain line says
  // it is not checked
  if (opts.catalog) {
    ownership = await earlyCheck({ showcase: opts.catalog, name, repositoryId: repo.id, isName: isPackageName, raw: deps.raw ?? null, rest: deps.catalogClient?.rest ?? deps.sourceClient?.rest ?? null })
    if (ownership.status === 'held' || ownership.status === 'invalid') refusals.push(ownership.message)
    else if (ownership.status === 'unreadable' || ownership.status === 'missing') warnings.push(ownership.message)
  } else ownership = { status: 'unchecked', message: UNCHECKED }

  for (const d of diagnostics.filter((x) => x.class === 'warning')) warnings.push(diagnosticText(d))
  if (facts) warnings.push(...channelWarnings(core.project, facts, service))
  // the axes as read, and a value outside the dictionaries in use as a
  // note: no refusal and no warning, but a typo like kind--clii shows
  const p = core.project
  const notes = [`axes: kind ${p.kind ?? '-'}, theme ${p.theme ?? '-'}, family ${p.family ?? '-'}, status ${p.status ?? '-'}`]
  for (const u of unknownAxes(p)) notes.push(`${u.axis}--${u.value}: not among the values in use (${DICTIONARY[u.axis].join(', ')}); the catalog shows it as it is`)
  return { name, preview, diagnostics, warnings, refusals, notes, gateWarning, ownership }
}
