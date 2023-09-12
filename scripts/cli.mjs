// The check command: checks a Formula or a Cask as the action would before
// publishing it, and prints the catalog record of a manifest, without
// writing anything. bin/brew-action.mjs runs it.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'

import { canonical, checkManifest, checkPng, checkRecord, checkSvg, recordFor } from './hub-kit.mjs'
import { client } from './github.mjs'
import { checkName, checkPackage, KINDS, packagePath, packageVersion, parseVersion, readPackage, RefusedError, REPOSITORY, UsageError } from './package.mjs'
import { HUB, sourceRelease } from './publish.mjs'

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

export const USAGE = `usage: brew-action check (--formula FILE | --cask FILE) [--name NAME] [--tag TAG]
                         [--repository OWNER/NAME] [--release] [--card FILE]

Checks a Formula or a Cask as the action does before it publishes one: the
class or the cask token against the name, the version against the tag, and
every download against the releases of the repository. --name defaults to
the file name; --tag to GITHUB_REF_NAME, then to the version of the file;
--repository to GITHUB_REPOSITORY, then to the origin remote. --release
reads the published release with GITHUB_TOKEN, if set, and checks that
every download is one of its assets and its sha256 that file's checksum.
--card checks a manifest, such as .github/card.json, with its icon and
preview relative to the current directory, and prints the catalog record
the action would write.`

// originRepository reads owner/name from the origin remote of a checkout.
export function originRepository(cwd) {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] || null
  } catch {
    return null
  }
}

// checkCommand returns { summary, record } or throws: a UsageError for
// what the caller got wrong, a RefusedError for what the file got wrong.
export async function checkCommand(opts, deps = {}) {
  const env = deps.env || process.env
  const cwd = opts.cwd || process.cwd()
  const given = ['formula', 'cask'].filter((k) => opts[k])
  if (given.length !== 1) throw new UsageError(given.length ? '--formula and --cask exclude each other' : 'one of --formula or --cask is required')
  const kind = given[0]
  const file = opts[kind]
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    throw new UsageError(`--${kind} ${file}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`)
  }
  const name = checkName(opts.name || basename(file, '.rb'))
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(cwd)
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || 'unknown'} is not owner/name`)
  const ownVersion = packageVersion(text)
  const tag = opts.tag || env.GITHUB_REF_NAME || (ownVersion ? `v${ownVersion}` : '')
  if (!parseVersion(tag)) throw new UsageError(`--tag ${tag || '(none)'}: release tags look like vX.Y.Z`)
  let release = {}
  if (opts.release) release = await sourceRelease(deps.sourceClient || client(env.GITHUB_TOKEN), repository, tag)
  const errors = checkPackage(text, { kind, name, tag, repository, assets: release.assets, checksums: release.checksums })
  if (errors.length) throw new RefusedError(`${file}: ${errors.join('; ')}`)
  const downloads = readPackage(text).urls.length
  const against = release.checksums ? ', every one an asset of the release with its checksum' : release.assets ? ', every one an asset of the release' : ''
  const summary = `${packagePath(kind, name)}: ${KINDS[kind].label} ${name} ${tag}, ${downloads} download(s) from ${repository}${against}`

  let record = null
  if (opts.card) {
    let manifest
    try {
      manifest = JSON.parse(readFileSync(opts.card, 'utf8'))
    } catch (err) {
      throw new UsageError(`--card ${opts.card}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`)
    }
    const problems = checkManifest(manifest)
    const read = (p) => (existsSync(join(cwd, p)) ? readFileSync(join(cwd, p)) : null)
    const has = (key, check) => {
      if (manifest[key] == null) return false
      const bytes = read(manifest[key])
      const found = bytes ? check(bytes) : [`${key}: ${manifest[key]} is not a file`]
      problems.push(...found)
      return !found.length
    }
    const icon = has('icon', (b) => checkSvg(b.toString('utf8')))
    const og = has('og', (b) => checkPng(b))
    if (problems.length) throw new RefusedError(`${opts.card}: ${problems.join('; ')}`)
    const value = recordFor({ manifest, hub: HUB, name, repository, publisher: `octomation/brew-action@v${VERSION}`, icon, og })
    const invalid = checkRecord(value, { hub: HUB })
    if (invalid.length) throw new RefusedError(`${opts.card}: ${invalid.join('; ')}`)
    record = canonical(value)
  }
  return { summary, record }
}

// cli runs bin/brew-action.mjs: exit 0 done, 1 refused, 2 usage.
export async function cli(argv, io = {}) {
  const out = io.stdout || process.stdout
  const err = io.stderr || process.stderr
  const [command, ...rest] = argv
  if (!command || command === '-h' || command === '--help' || command === 'help') {
    out.write(`${USAGE}\n`)
    return command ? 0 : 2
  }
  if (command !== 'check') {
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
        release: { type: 'boolean' },
        card: { type: 'string' },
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
    const { summary, record } = await checkCommand(values, io.deps)
    err.write(`${summary}\n`)
    if (record) out.write(record)
    return 0
  } catch (e) {
    err.write(`${e.message}\n`)
    return e instanceof UsageError ? 2 : 1
  }
}
