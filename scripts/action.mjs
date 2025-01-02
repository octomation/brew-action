#!/usr/bin/env node
// The action's entry point: maps the inputs from action.yml to one of the
// commands check, link and publish, writes the outputs and the step
// summary, which opens with every warning of the run. Exit codes: 0 success or nothing to do, 1 refused or an API
// failure, 2 usage. The API clients are GitHub's, or their local stand-ins
// when BREW_ACTION_SNAPSHOTS or BREW_ACTION_TAP_DIR are set (offline.mjs).

import { appendFileSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkCatalog } from './catalog.mjs'
import { check } from './check.mjs'
import { CueError, ensureCue } from '@octolab/hugs/cue'
import { link } from './link.mjs'
import { annotation, attention, escape, printWarning } from './log.mjs'
import { clientsFromEnv } from './offline.mjs'
import { RefusedError, UsageError } from './package.mjs'
import { publish } from './publish.mjs'
import { asciiJSON, publisherOf } from './record.mjs'

export { escape }

// VERSION is the action's own release: the Publisher of what it writes,
// whatever ref or commit a workflow pins it by.
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

// input reads an action input the way @actions/core does.
const input = (name, env = process.env) => (env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`] || '').trim()

const OUTPUTS = ['decision', 'changed', 'catalog-commit', 'catalog-tag', 'name', 'version', 'link']

function writeOutputs(out, env) {
  if (!env.GITHUB_OUTPUT) return
  const lines = []
  for (const k of OUTPUTS.filter((x) => out[x] !== undefined)) {
    const v = Array.isArray(out[k]) ? out[k].join('\n') : String(out[k])
    if (v.includes('\n')) {
      const eof = `EOF_${Math.random().toString(36).slice(2)}`
      lines.push(`${k}<<${eof}\n${v}\n${eof}\n`)
    } else lines.push(`${k}=${v}\n`)
  }
  appendFileSync(env.GITHUB_OUTPUT, lines.join(''))
}

const cell = (s) => String(s ?? '').replace(/[|\r\n<>`]/g, ' ')

// summaryOf is the usual summary of a command; main writes it after the
// warnings of the run (attention).
function summaryOf(command, out, catalog, dryRun) {
  let rows
  if (command === 'publish') {
    rows = [
      '| Package | Release | Decision | Tag |',
      '|:--|:--|:--|:--|',
      `| ${cell(out.path)} | ${cell(out.version)} | ${cell(out.decision)}${dryRun ? ' (dry run)' : ''} | ${cell(out['catalog-tag'])} |`,
    ]
  } else {
    rows = ['| Package | Refusals | Warnings |', '|:--|:--|:--|', `| ${cell(out.name)} | ${out.refusals.length} | ${out.warnings.length} |`]
  }
  return `### ${cell(catalog)} · ${command}\n\n${rows.join('\n')}\n`
}

const boolean = (name, env) => {
  const v = input(name, env) || 'false'
  if (!['true', 'false'].includes(v)) throw new UsageError(`${name} must be true or false, not ${v}`)
  return v === 'true'
}

// packageFile reads the formula or the cask input: exactly one of them.
function packageFile(env, at) {
  const given = ['formula', 'cask'].filter((k) => input(k, env))
  if (given.length !== 1) {
    throw new UsageError(given.length ? 'formula and cask exclude each other' : 'one of the inputs formula or cask is required, e.g. formula: dist/homebrew/Formula/<name>.rb')
  }
  const kind = given[0]
  const file = input(kind, env)
  if (!file.endsWith('.rb')) throw new UsageError(`${kind} ${file}: a Ruby file, <name>.rb`)
  let text
  try {
    text = readFileSync(at(file), 'utf8')
  } catch (err) {
    // a run by hand has no artifact of the release run: publish takes the
    // tap's file of the same version
    if (err.code === 'ENOENT') return { kind, file, text: null }
    throw new UsageError(`${kind} ${file}: ${err.message}`)
  }
  return { kind, file, text }
}

const COMMANDS = ['check', 'publish', 'link', 'vet']
// the inputs a command does not take: given, they are a usage error
const FOREIGN = {
  check: ['tag', 'dry-run', 'links', 'link-file'],
  publish: ['link-file'],
  link: ['dry-run', 'links', 'service-url', 'service-open'],
}

// printCheck prints the preliminary view, the refusals and the warnings.
export function printCheck(out, log, warn) {
  log(`the record the catalog would get, before the release:\n${asciiJSON(out.preview).trimEnd()}`)
  for (const n of out.notes ?? []) log(`${out.name}: ${n}`)
  if (out.ownership && ['yours', 'free', 'unchecked'].includes(out.ownership.status)) log(out.ownership.message)
  for (const w of out.warnings) warn(`${out.name}: ${w}`)
  if (out.gateWarning) warn(`${out.name}: ${out.gateWarning.message}`, out.gateWarning)
  // a refusal that names the package already (the early check of
  // ownership.yml) is not named twice
  for (const r of out.refusals) log(annotation('error', r.startsWith(`${out.name}: `) ? r : `${out.name}: ${r}`))
}

export async function main(env = process.env, deps = {}) {
  const workspace = env.GITHUB_WORKSPACE || process.cwd()
  const at = (p) => (isAbsolute(p) ? p : resolve(workspace, p))
  const log = deps.log || console.log
  // the writer of a record is this package and its version, whatever ref
  // pins it (CONTRACT.md 2)
  const publisher = publisherOf(VERSION)
  // every warning of the run, for the summary: printed as it comes
  const warnings = []
  const print = deps.warning || printWarning(log)
  const warning = (message, how = {}) => {
    warnings.push({ ...how, message })
    print(message, how)
  }
  let summary = ''
  const command = input('command', env) || 'publish'
  try {
    if (command === 'describe') throw new UsageError('describe is no command of the action any more: it fills a tap once, locally (npx … describe --hub <tap>); a project publishes again by hand instead (cd.hub.yml)')
    if (!COMMANDS.includes(command)) throw new UsageError(`command must be one of ${COMMANDS.join(', ')}, not ${command}`)
    if (command === 'vet') {
      const root = at(input('path', env) || '.')
      if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new RefusedError(`${root}: no such directory; name the root of the tap`)
      const result = await checkCatalog(root, { cue: () => ensureCue({ env }) })
      for (const problem of result.problems) log(annotation('error', problem))
      for (const note of result.warnings) warning(note)
      const ok = result.problems.length === 0
      writeOutputs({ decision: ok ? 'pass' : 'refuse', changed: false }, env)
      log(ok ? `OK ${result.count} record(s)` : `FAIL ${result.count} record(s), ${result.problems.length} problem(s)`)
      return ok ? 0 : 1
    }
    const foreign = FOREIGN[command].filter((n) => input(n, env) && !(n === 'dry-run' && input(n, env) === 'false'))
    if (foreign.length) throw new UsageError(`${command} does not take the input(s): ${foreign.join(', ')}`)
    const catalog = input('catalog-repository', env)
    if (!catalog) throw new UsageError('the action needs the input catalog-repository')
    const clients = deps.clients || clientsFromEnv(env, { token: input('token', env), githubToken: input('github-token', env), catalog })
    if (clients.offline) log('offline: the API answers from local files (BREW_ACTION_SNAPSHOTS, BREW_ACTION_TAP_DIR)')
    const common = { catalogClient: clients.tap, sourceClient: clients.source, raw: clients.raw ?? null, ...deps, warning }
    let out
    if (command === 'link') {
      const given = ['formula', 'cask'].filter((k) => input(k, env))
      if (given.length !== 1) throw new UsageError(given.length ? 'formula and cask exclude each other' : 'one of the inputs formula or cask is required, as for publish')
      const file = input(given[0], env)
      const answer = await link(
        {
          catalog,
          repository: env.GITHUB_REPOSITORY,
          kind: given[0],
          name: input('name', env) || basename(file, '.rb'),
          tag: input('tag', env),
          cwd: workspace,
        },
        common,
      )
      const target = input('link-file', env)
      if (answer.note) log(answer.note)
      if (answer.link) {
        const text = JSON.stringify(answer.link)
        log(`link: ${text}`)
        if (target) {
          mkdirSync(dirname(at(target)), { recursive: true })
          writeFileSync(at(target), `${text}\n`)
        }
        writeOutputs({ decision: 'link', changed: false, link: text }, env)
      } else {
        log(`no link: ${answer.reason}`)
        writeOutputs({ decision: 'none', changed: false, link: '' }, env)
      }
      return 0
    }
    if (command === 'publish') {
      if (!input('token', env) && !clients.offline) throw new UsageError('publish needs the input token')
      const { kind, file, text } = packageFile(env, at)
      out = await publish(
        {
          kind,
          file,
          text,
          name: input('name', env) || basename(file, '.rb'),
          // empty: the latest stable vX.Y.Z of the repository
          sourceTag: input('tag', env),
          // the released commit is the one the workflow runs on only when it
          // runs on the tag; a run from a branch publishes the tag as it is
          sourceSha: input('tag', env) && env.GITHUB_REF === `refs/tags/${input('tag', env)}` ? env.GITHUB_SHA : '',
          links: input('links', env),
          callerRepository: env.GITHUB_REPOSITORY,
          repositoryId: env.GITHUB_REPOSITORY_ID,
          catalog,
          serviceUrl: input('service-url', env),
          serviceOpen: input('service-open', env),
          dryRun: boolean('dry-run', env),
          publisher,
        },
        common,
      )
    } else {
      const given = ['formula', 'cask'].filter((k) => input(k, env))
      out = await check(
        {
          cwd: workspace,
          repository: env.GITHUB_REPOSITORY,
          repositoryId: env.GITHUB_REPOSITORY_ID,
          catalog,
          name: input('name', env),
          ...Object.fromEntries(given.map((k) => [k, at(input(k, env))])),
          serviceUrl: input('service-url', env),
          serviceOpen: input('service-open', env),
          token: input('token', env),
        },
        common,
      )
      printCheck(out, log, warning)
      // a refusal fails the step, with the decision refuse (action.yml)
      writeOutputs({ decision: out.refusals.length ? 'refuse' : 'pass', changed: false, name: out.name }, env)
      summary = summaryOf(command, out, catalog, false)
      return out.refusals.length ? 1 : 0
    }
    writeOutputs(out, env)
    summary = summaryOf(command, out, catalog, boolean('dry-run', env))
    return 0
  } catch (err) {
    if (command === 'vet') writeOutputs({ decision: 'refuse', changed: false }, env)
    log(annotation('error', err.message))
    // a cue that cannot run is the runner's, not a bug of the action: no stack
    if (!(err instanceof UsageError || err instanceof RefusedError || err instanceof CueError || err?.status !== undefined)) log(escape(err.stack || ''))
    return err instanceof UsageError ? 2 : 1
  } finally {
    // the warnings first, whatever the outcome; then the usual summary
    const text = attention(warnings) + summary
    if (env.GITHUB_STEP_SUMMARY && text) appendFileSync(env.GITHUB_STEP_SUMMARY, text)
  }
}

// isMain compares real paths: a file URL built from argv by hand breaks on
// spaces, non-ASCII and symlinked install paths.
function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMain()) process.exitCode = await main()
