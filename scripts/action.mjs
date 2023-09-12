#!/usr/bin/env node
// The action's entry point: maps the inputs from action.yml to a
// publication, writes the outputs and the step summary. Exit codes: 0
// success or nothing to do, 1 refused or an API failure, 2 usage.

import { appendFileSync, readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CATALOG, publish } from './publish.mjs'
import { UsageError } from './package.mjs'

// VERSION is the action's own release: the Publisher of what it writes,
// whatever ref or commit a workflow pins it by.
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

// input reads an action input the way @actions/core does.
const input = (name, env = process.env) => (env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`] || '').trim()

// escape keeps a message on one workflow command line.
export const escape = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

const OUTPUTS = ['decision', 'changed', 'catalog-commit', 'catalog-tag', 'name', 'version']

function writeOutputs(out, env) {
  if (!env.GITHUB_OUTPUT) return
  const lines = OUTPUTS.filter((k) => out[k] !== undefined).map((k) => `${k}=${String(out[k]).replace(/[\r\n]/g, ' ')}\n`)
  appendFileSync(env.GITHUB_OUTPUT, lines.join(''))
}

function writeSummary(out, env, catalog, dryRun) {
  if (!env.GITHUB_STEP_SUMMARY) return
  const cell = (s) => String(s ?? '').replace(/[|\r\n<>`]/g, ' ')
  const rows = [
    '| Package | Release | Decision | Tag | Install |',
    '|:--|:--|:--|:--|:--|',
    `| ${cell(out.path)} | ${cell(out.version)} | ${cell(out.decision)}${dryRun ? ' (dry run)' : ''} | ${cell(out['catalog-tag'])} | ${cell(out.install)} |`,
  ]
  appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${cell(catalog)}\n\n${rows.join('\n')}\n`)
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
    throw new UsageError(`${kind} ${file}: ${err.code === 'ENOENT' ? 'no such file; download the artifact of the release job first' : err.message}`)
  }
  return { kind, file, text }
}

export async function main(env = process.env, deps = {}) {
  const workspace = env.GITHUB_WORKSPACE || process.cwd()
  const at = (p) => (isAbsolute(p) ? p : resolve(workspace, p))
  const publisher = `${env.GITHUB_ACTION_REPOSITORY || 'octomation/brew-action'}@v${VERSION}`
  try {
    const missing = ['token', 'source-tag'].filter((n) => !input(n, env))
    if (missing.length) throw new UsageError(`the action needs the input(s): ${missing.join(', ')}`)
    const { kind, file, text } = packageFile(env, at)
    const dryRun = boolean('dry-run', env)
    const catalog = input('catalog-repository', env) || CATALOG
    const out = await publish(
      {
        kind,
        file,
        text,
        name: input('name', env) || basename(file, '.rb'),
        token: input('token', env),
        githubToken: input('github-token', env),
        sourceTag: input('source-tag', env),
        callerRepository: env.GITHUB_REPOSITORY,
        catalog,
        dryRun,
        publisher,
      },
      deps,
    )
    writeOutputs(out, env)
    writeSummary(out, env, catalog, dryRun)
    return 0
  } catch (err) {
    console.log(`::error::${escape(err.message)}`)
    return err instanceof UsageError ? 2 : 1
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
