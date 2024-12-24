#!/usr/bin/env node
// revoke.mjs takes packages out of the Homebrew tap (CONTRACT.md
// 13): the owner decides, asks the agent, and the agent runs this under the
// owner's gh login. Not a workflow: the token that writes organization
// variables never reaches one.
//
//   node revoke.mjs <name>... --catalog <owner/name> --reason <text> [--hub <dir>]
//                   [--dry-run] [--no-push] [--package <brew-action>] [--org <org>]
//
// --catalog names the tap; the skill names none of its own. PUB_BREW is the
// variable of the organization that owns the tap, --org another one.
//
// --dry-run prints the plan (the change of PUB_BREW, the files removed, the
// commit message) and writes nothing: no variable, no file, no commit;
// without --hub it still clones the tap into a temporary directory to read
// it. --no-push commits locally and does not push.
//
// In this order, each step skipped when it is already done, so a second run
// finishes an interrupted one:
// 1. the names leave the organization variable PUB_BREW: new publications
//    stop passing the gate;
// 2. in a clone of the tap (--hub, else a clone of catalog into a temporary
//    directory), one commit: catalog/<name>/ and history/<name>/ removed;
//    the package file stays and gets the sign of a revocation, a line
//    disable! date: "<today>", because: "revoked: <reason>" (Homebrew
//    refuses to install it; the catalog hides it; describe and the check of
//    the tap do not take it for a package without a record);
// 3. before the push, the check of the tap, the command its build runs
//    (node <package>/scripts/catalog-check.mjs .); then git push. The
//    message names what is revoked and why: the commit is the audit.
//
// gh and git are run as found on PATH; BREW_REVOKE_GH names another gh (a
// stand-in for a trial run). Needs Node.js 22+.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
const KINDS = { Formula: /^class\s+\S+\s*<\s*Formula\b.*$/m, Casks: /^cask\s+["'][^"']+["']\s+do\s*$/m }
// the call may go on over lines that end with a comma
// (or in brackets, over as many lines as it takes)
export const REVOKED = /^[ \t]*(disable|deprecate)!(?:\s*\([^)]*?\bbecause:\s*(["'])revoked\b|(?:[ \t(][^\n]*?,[ \t]*\n)*[^\n]*?\bbecause:\s*(["'])revoked\b)/m

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })

// withoutNames removes the names from the value of PUB_BREW: { value, gone }.
export function withoutNames(value, names) {
  let registry
  try {
    registry = JSON.parse(value)
  } catch {
    throw new Error('PUB_BREW is not JSON; fix it by hand first')
  }
  if (registry === null || typeof registry !== 'object' || Array.isArray(registry)) throw new Error('PUB_BREW is not an object of names to repository ids')
  const gone = names.filter((n) => Object.hasOwn(registry, n))
  for (const n of gone) delete registry[n]
  return { value: JSON.stringify(registry), gone }
}

// revokedText puts the sign of a revocation into a package file, right
// after its class or cask line; a file that has it already is returned as
// it is. A disable! or deprecate! of another reason is replaced: one call.
export function revokedText(text, { date, reason }) {
  if (REVOKED.test(text)) return text
  const line = `  disable! date: "${date}", because: ${JSON.stringify(`revoked: ${reason}`)}`
  // an earlier disable! or deprecate! goes whole, its continuation lines too
  // (a line that ends with a comma or an open bracket goes on)
  // (brackets left open, or a line that ends with a comma or a backslash,
  // go on; strings are skipped when brackets are counted)
  const lines = []
  let call = false
  let depth = 0
  for (const l of text.split('\n')) {
    if (call || /^\s*(disable|deprecate)!(\s|\(|$)/.test(l)) {
      const code = l.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/\s+#.*$/, '')
      for (const c of code) depth += '([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0
      call = depth > 0 || /[,\\]\s*$/.test(code)
      if (!call) depth = 0
      continue
    }
    lines.push(l)
  }
  const at = lines.findIndex((l) => KINDS.Formula.test(l) || KINDS.Casks.test(l))
  if (at < 0) throw new Error('no class … < Formula or cask "…" do line to put the revocation under')
  lines.splice(at + 1, 0, line)
  return lines.join('\n')
}

export async function main(argv, env = process.env, out = console) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      reason: { type: 'string' },
      hub: { type: 'string' },
      org: { type: 'string' },
      catalog: { type: 'string' },
      package: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'no-push': { type: 'boolean', default: false },
    },
    allowPositionals: true,
  })
  const names = positionals
  if (!names.length || !values.reason || !values.catalog) throw new Error('usage: revoke.mjs <name>... --catalog OWNER/NAME --reason <text> [--hub DIR] [--dry-run] [--no-push] [--package DIR] [--org ORG]')
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(values.catalog)) throw new Error(`--catalog ${values.catalog}: owner/name of the tap`)
  const org = values.org ?? values.catalog.split('/')[0]
  const dry = values['dry-run']
  for (const n of names) if (!NAME.test(n)) throw new Error(`${n}: not a name of the tap`)
  const reason = values.reason.trim().replace(/\s+/g, ' ')
  const gh = env.BREW_REVOKE_GH || 'gh'
  const date = new Date().toISOString().slice(0, 10)

  // the check of the tap is needed before the push: find it before anything
  // changes. A skill installed on its own has no package beside it.
  const pkg = values.package ? resolve(values.package) : resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
  const checker = join(pkg, 'scripts/catalog-check.mjs')
  if (!existsSync(checker)) {
    const missing = `${checker}: not found; nothing changed. Name a checkout of octomation/brew-action at the version the tap pins with --package`
    if (!dry) throw new Error(missing)
    out.log(`dry run: ${missing}`)
  }
  if (dry) out.log('dry run: the plan, nothing is written')

  // 1. PUB_BREW
  const variable = `orgs/${org}/actions/variables/PUB_BREW`
  const current = JSON.parse(run(gh, ['api', variable])).value
  const { value, gone } = withoutNames(current, names)
  if (gone.length && dry) out.log(`PUB_BREW: would remove ${gone.join(', ')}: ${value}`)
  else if (gone.length) {
    run(gh, ['api', '-X', 'PATCH', variable, '-f', `value=${value}`])
    out.log(`PUB_BREW: removed ${gone.join(', ')}`)
  } else out.log('PUB_BREW: none of the names is there; nothing to remove')

  // 2. the clone of the tap
  let dir = values.hub && resolve(values.hub)
  let temporary = null
  if (!dir) {
    temporary = mkdtempSync(join(tmpdir(), 'brew-revoke-'))
    dir = join(temporary, 'tap')
    run(gh, ['repo', 'clone', values.catalog, dir, '--', '--quiet'])
  }
  try {
    // changes of an interrupted run of these names are taken as they are;
    // anything else stops it
    const own = (p) => names.some((n) => [`catalog/${n}/`, `history/${n}/`].some((d) => p.startsWith(d)) || p === `Formula/${n}.rb` || p === `Casks/${n}.rb`)
    const dirty = run('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''))
    const foreign = dirty.filter((p) => !own(p))
    if (foreign.length) throw new Error(`${dir} has uncommitted changes outside the names (${foreign.join(', ')}); commit or stash them first`)
    if (dirty.length) {
      if (!dry) run('git', ['-C', dir, 'add', '-A', '--', ...dirty])
      out.log(`${dirty.length} change(s) of an interrupted run ${dry ? 'would be' : 'are'} taken as they are`)
    }
    else if (!dry) run('git', ['-C', dir, 'pull', '--ff-only', '--quiet'], { stdio: ['ignore', 'pipe', 'ignore'] })
    const done = dirty.length ? ['changes of an interrupted run'] : []
    for (const name of names) {
      const file = ['Formula', 'Casks'].map((d) => `${d}/${name}.rb`).find((p) => existsSync(join(dir, p)))
      for (const d of [`catalog/${name}`, `history/${name}`]) {
        if (existsSync(join(dir, d))) {
          if (!dry) run('git', ['-C', dir, 'rm', '-r', '--quiet', d])
          done.push(`${d}/ removed`)
        }
      }
      if (file) {
        const text = readFileSync(join(dir, file), 'utf8')
        const next = revokedText(text, { date, reason })
        if (next !== text) {
          if (!dry) {
            writeFileSync(join(dir, file), next)
            run('git', ['-C', dir, 'add', file])
          }
          done.push(`${file}: disable!`)
        }
      } else out.log(`${name}: no package file in the tap`)
    }
    const message = [`chore(${names.join(', ')}): revoke`, '', `Reason: ${reason}`, '', ...done.map((d) => `- ${d}`)].join('\n')
    if (dry) {
      if (done.length) out.log(`would commit:\n${message}`)
      else out.log('the tap holds nothing of the names to remove')
      out.log(`then: the check of the tap, and ${values['no-push'] ? 'no push (--no-push)' : 'the push'}`)
      return
    }
    // 3. the check, the commit, the push
    out.log(run(process.execPath, [checker, '.'], { cwd: dir }).trim())
    if (done.length) {
      run('git', ['-C', dir, 'commit', '--quiet', '-m', message])
      out.log(`committed: ${done.join('; ')}`)
    } else out.log('the tap holds nothing of the names to remove')
    const ahead = run('git', ['-C', dir, 'rev-list', '--count', '@{u}..HEAD']).trim()
    if (ahead === '0') out.log('nothing to push')
    else if (values['no-push']) out.log(`${ahead} commit(s) not pushed (--no-push)`)
    else {
      run('git', ['-C', dir, 'push', '--quiet'])
      out.log(`pushed ${ahead} commit(s)`)
    }
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2))
  } catch (err) {
    console.error(String(err.stderr || err.message).trim())
    process.exitCode = 1
  }
}
