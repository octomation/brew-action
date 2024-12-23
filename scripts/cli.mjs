// The check command for maintainers, bin/brew-action.mjs: the check of the
// action (CONTRACT.md 4) on the working copy, or, with --release, the
// package file against a published release (docs/content/formula.md). It
// writes nothing.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { check } from './check.mjs'
import { describe } from './describe.mjs'
import { hubLinks, link } from './link.mjs'
import { publisherOf } from './record.mjs'
import { rewriteTap } from './rewrite.mjs'
import { clientsFromEnv } from './offline.mjs'
import { checkName, checkPackage, KINDS, packagePath, packageVersion, parseVersion, readPackage, RefusedError, REPOSITORY, UsageError } from './package.mjs'
import { sourceRelease } from './publish.mjs'
import { asciiJSON } from './record.mjs'

export const USAGE = `usage: brew-action check [--name NAME] [--formula FILE | --cask FILE]
                         [--repository OWNER/NAME] [--catalog OWNER/NAME]
                         [--service-url URL] [--service-open CMD] [--dir DIR]
       brew-action check --release (--formula FILE | --cask FILE) [--name NAME]
                         [--tag TAG] [--repository OWNER/NAME]
       brew-action link (--formula FILE | --cask FILE) [--name NAME] [--tag TAG]
                         [--repository OWNER/NAME] [--catalog OWNER/NAME]
                         [--service-url URL] [--dir DIR]
       brew-action link --hub DIR [--catalog OWNER/NAME]
       brew-action describe --hub DIR [--catalog OWNER/NAME] [--name NAME]
                         [--links CHANNEL=FILE]... [--dry-run]
       brew-action rewrite --hub DIR [--catalog OWNER/NAME]

check prints the card the tap's catalog would get before the release:
repository_id, repository, project.*, thumb, icon, package, service, the
facts of the package file and the link of the card, from the repository's metadata and topics on GitHub and
README.md and docs/public/ of the working copy (--dir, the current
directory by default); then the refusals and the warnings. The package and
the service come from --formula or --cask (a snapshot build's file), else
from the tap's file of the name (--catalog, octolab/homebrew-tap by
default). --name defaults to the file name; --repository to
GITHUB_REPOSITORY, then to the origin remote. GITHUB_TOKEN reads the API.
Exit 1 on a refusal.

check --release checks the package file as publish does: the class or the
cask token against the name, the version against the tag (--tag,
GITHUB_REF_NAME, then the version of the file) and every download against
the published release of the repository, its assets and checksums.

link prints the link other hubs keep about the package (CONTRACT.md 4):
the link of its card (the page in the tap's catalog, the brew command and
the commands of its life), the name, whether it runs a service and its
address, from the inputs and .goreleaser.yml of DIR (the
working copy at the tag; without --tag, the latest stable release). The
file of --formula or --cask is not read: its path gives the kind and the
name. No link (a prerelease tag, a release marked a draft or a prerelease,
a private repository): nothing on stdout, the reason on stderr, exit 0.

link --hub prints the links of every package of a working copy of the tap,
from its records: { "<repository_id>": { repository, url, install, … } }.

describe fills a working copy of the tap once (CONTRACT.md 4): a derived
record for every package without a published one, with the neighbours of
the link files of --links (install=FILE, skills=FILE, vanity=FILE: their
link --hub), and a derived file history/<name>/<tag>.json for every version
the tap's git history holds. It reads GitHub (GET only, GITHUB_TOKEN) and
writes into DIR, nothing else: commit the result as a change of the tap.

rewrite writes the cards and the files of the history of a working copy of
the tap in the form of this version, in place, without the network: a card
of schema 2 (brew-action v0.2.0 to v0.2.2) becomes schema 1 with the facts
of its package file and its link, each history/<name>/<tag>.json gets
install. The package files and every other field stay as they are. It
prints the paths it wrote; what it left is on stderr, with exit 1. Run the
check of the tap after it: node <package>/scripts/catalog-check.mjs DIR.`

// originRepository reads owner/name from the origin remote of a checkout.
export function originRepository(cwd) {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] || null
  } catch {
    return null
  }
}

// releaseCommand checks a package file against its release: the summary,
// or throws.
export async function releaseCommand(opts, deps = {}) {
  const env = deps.env || process.env
  const cwd = opts.dir || process.cwd()
  const given = ['formula', 'cask'].filter((k) => opts[k])
  if (given.length !== 1) throw new UsageError(given.length ? '--formula and --cask exclude each other' : 'one of --formula or --cask is required')
  const kind = given[0]
  const file = opts[kind]
  let text
  try {
    text = readFileSync(resolve(cwd, file), 'utf8')
  } catch (err) {
    throw new UsageError(`--${kind} ${file}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`)
  }
  const name = checkName(opts.name || basename(file, '.rb'))
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(cwd)
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || 'unknown'} is not owner/name`)
  const ownVersion = packageVersion(text)
  const tag = opts.tag || env.GITHUB_REF_NAME || (ownVersion ? `v${ownVersion}` : '')
  if (!parseVersion(tag)) throw new UsageError(`--tag ${tag || '(none)'}: release tags look like vX.Y.Z`)
  const src = deps.sourceClient || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN }).source
  const release = await sourceRelease(src, repository, tag)
  const errors = checkPackage(text, { kind, name, tag, repository, assets: release.assets, checksums: release.checksums })
  if (errors.length) throw new RefusedError(`${file}: ${errors.join('; ')}`)
  const downloads = readPackage(text).urls.length
  const against = release.checksums ? ', every one an asset of the release with its checksum' : ', every one an asset of the release'
  return `${packagePath(kind, name)}: ${KINDS[kind].label} ${name} ${tag}, ${downloads} download(s) from ${repository}${against}`
}

// cli runs bin/brew-action.mjs: exit 0 done, 1 refused, 2 usage.
export async function cli(argv, io = {}) {
  const out = io.stdout || process.stdout
  const err = io.stderr || process.stderr
  const env = io.env || process.env
  const [command, ...rest] = argv
  if (!command || command === '-h' || command === '--help' || command === 'help') {
    out.write(`${USAGE}\n`)
    return command ? 0 : 2
  }
  if (!['check', 'link', 'describe', 'rewrite'].includes(command)) {
    err.write(`unknown command ${command}\n${USAGE}\n`)
    return 2
  }
  let values
  try {
    ;({ values } = parseArgs({
      args: rest,
      options: {
        formula: { type: 'string' },
        cask: { type: 'string' },
        name: { type: 'string' },
        tag: { type: 'string' },
        repository: { type: 'string' },
        catalog: { type: 'string' },
        release: { type: 'boolean' },
        hub: { type: 'string' },
        links: { type: 'string', multiple: true },
        'dry-run': { type: 'boolean' },
        'service-url': { type: 'string' },
        'service-open': { type: 'string' },
        dir: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
    }))
  } catch (e) {
    err.write(`${e.message}\n${USAGE}\n`)
    return 2
  }
  if (values.help) {
    out.write(`${USAGE}\n`)
    return 0
  }
  try {
    if (command === 'link') return await linkCommand(values, { out, err, env, deps: io.deps })
    if (command === 'describe') return await describeCommand(values, { out, err, env, deps: io.deps })
    if (command === 'rewrite') return rewriteCommand(values, { out, err })
    for (const k of ['links', 'dry-run']) if (values[k] !== undefined) throw new UsageError(`--${k}: only with describe`)
    if (values.hub !== undefined) throw new UsageError('--hub: only with link')
    if (values.release) {
      const loose = ['catalog', 'service-url', 'service-open'].filter((k) => values[k] !== undefined)
      if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(', ')}: not with --release`)
      err.write(`${await releaseCommand(values, { ...io.deps, env })}\n`)
      return 0
    }
    if (values.tag !== undefined) throw new UsageError('--tag: only with --release; check runs before the tag')
    const cwd = resolve(values.dir || process.cwd())
    const catalog = values.catalog || 'octolab/homebrew-tap'
    const clients = io.deps?.clients || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN, token: env.GITHUB_TOKEN, catalog })
    const result = await check(
      {
        cwd,
        repository: values.repository || env.GITHUB_REPOSITORY || originRepository(cwd),
        catalog,
        name: values.name,
        formula: values.formula && resolve(cwd, values.formula),
        cask: values.cask && resolve(cwd, values.cask),
        serviceUrl: values['service-url'],
        serviceOpen: values['service-open'],
      },
      { sourceClient: clients.source, catalogClient: clients.tap },
    )
    out.write(asciiJSON(result.preview))
    for (const n of result.notes ?? []) err.write(`note: ${n}\n`)
    for (const w of result.warnings) err.write(`warning: ${w}\n`)
    for (const r of result.refusals) err.write(`refused: ${r}\n`)
    err.write(`${result.refusals.length ? 'refused' : 'passed'}: ${result.refusals.length} refusal(s), ${result.warnings.length} warning(s)\n`)
    return result.refusals.length ? 1 : 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return e instanceof UsageError ? 2 : 1
  }
}

// linkCommand runs link and link --hub.
async function linkCommand(values, { out, err, env, deps }) {
  const catalog = values.catalog || 'octolab/homebrew-tap'
  if (values.release) throw new UsageError('--release: not with link')
  if (values.hub !== undefined) {
    const loose = ['formula', 'cask', 'name', 'tag', 'repository', 'service-url', 'service-open', 'dir'].filter((k) => values[k] !== undefined)
    if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(', ')}: not with --hub`)
    const { links, notes } = hubLinks(resolve(values.hub), { catalog })
    for (const n of notes) err.write(`${n}\n`)
    out.write(asciiJSON(links))
    err.write(`${Object.keys(links).length} link(s)\n`)
    return 0
  }
  if (values['service-open'] !== undefined) throw new UsageError('--service-open: not with link')
  const given = ['formula', 'cask'].filter((k) => values[k])
  if (given.length !== 1) throw new UsageError(given.length ? '--formula and --cask exclude each other' : 'one of --formula or --cask is required')
  const cwd = resolve(values.dir || process.cwd())
  const clients = deps?.clients || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN, catalog })
  const answer = await link(
    {
      catalog,
      repository: values.repository || env.GITHUB_REPOSITORY || originRepository(cwd),
      kind: given[0],
      name: values.name || basename(values[given[0]], '.rb'),
      tag: values.tag,
      serviceUrl: values['service-url'],
      cwd,
    },
    { sourceClient: clients.source },
  )
  if (answer.note) err.write(`${answer.note}\n`)
  if (answer.link) out.write(`${JSON.stringify(answer.link)}\n`)
  else err.write(`no link: ${answer.reason}\n`)
  return 0
}

// rewriteCommand runs rewrite on a working copy of the tap.
function rewriteCommand(values, { out, err }) {
  if (values.hub === undefined) throw new UsageError('rewrite needs --hub DIR, a working copy of the tap')
  const loose = ['formula', 'cask', 'name', 'tag', 'repository', 'service-url', 'service-open', 'dir', 'release', 'links', 'dry-run'].filter((k) => values[k] !== undefined)
  if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(', ')}: not with rewrite`)
  const { rewritten, problems } = rewriteTap({ dir: resolve(values.hub), catalog: values.catalog || 'octolab/homebrew-tap' })
  for (const p of rewritten) out.write(`${p}\n`)
  for (const p of problems) err.write(`left: ${p}\n`)
  err.write(`rewrote ${rewritten.length} file(s), left ${problems.length}\n`)
  return problems.length ? 1 : 0
}

// describeCommand runs describe on a working copy of the tap.
async function describeCommand(values, { out, err, env, deps }) {
  if (values.hub === undefined) throw new UsageError('describe needs --hub DIR, a working copy of the tap')
  const loose = ['formula', 'cask', 'tag', 'repository', 'service-url', 'service-open', 'dir', 'release'].filter((k) => values[k] !== undefined)
  if (loose.length) throw new UsageError(`${loose.map((k) => `--${k}`).join(', ')}: not with describe`)
  const catalog = values.catalog || 'octolab/homebrew-tap'
  const clients = deps?.clients || clientsFromEnv(env, { githubToken: env.GITHUB_TOKEN, catalog })
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  const result = await describe(
    { dir: resolve(values.hub), catalog, only: values.name, links: values.links ?? [], dryRun: values['dry-run'] === true, publisher: publisherOf(version) },
    { sourceClient: clients.source, log: (m) => err.write(`${m}\n`), warning: (m) => err.write(`warning: ${m}\n`) },
  )
  for (const p of result.written) out.write(`${p}\n`)
  for (const p of result.deleted) out.write(`deleted ${p}\n`)
  return result.results.some((r) => r.action === 'untouched') ? 1 : 0
}
