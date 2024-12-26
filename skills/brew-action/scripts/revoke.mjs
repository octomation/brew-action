#!/usr/bin/env node
// revoke.mjs takes packages out of the Homebrew tap (section 13 of
// CONTRACT.md in octomation/brew-action): the owner decides, asks the agent, and the agent runs this under the
// owner's gh login and git credentials. Not a workflow: a revocation is
// the owner's act, not a release's.
//
//   node revoke.mjs <name>... --catalog <owner/name> --reason <text> [--hub <dir>]
//                   [--dry-run] [--no-push] [--package <brew-action>] [--org <org>]
//
// --catalog names the tap; the skill names none of its own. PUB_BREW is the
// variable of the organization that owns the tap, --org another one.
//
// --dry-run prints the plan (the files removed, the commit message) and
// writes nothing: no file, no commit; without --hub it still clones the tap
// into a temporary directory to read it. --no-push commits locally and does
// not push.
//
// In this order, each step skipped when it is already done, so a second run
// finishes an interrupted one:
// 1. in a clone of the tap (--hub, else a clone of catalog into a temporary
//    directory), one commit: catalog/<name>/ and history/<name>/ removed;
//    the package file stays and gets the sign of a revocation, a line
//    disable! date: "<today>", because: "revoked: <reason>" (Homebrew
//    refuses to install it; the catalog hides it; describe and the check of
//    the tap do not take it for a package without a record);
// 2. before the push, the check of the tap, the command its build runs
//    (node <package>/scripts/catalog-check.mjs .); then git push. The
//    message names what is revoked and why: the commit is the audit.
//
// It never changes PUB_BREW. The variable admits repositories, not packages:
// a revoked package leaves the tap, and its repository, if admitted, stays
// admitted. The revocation holds without the gate: publish refuses to write
// over a package file with the sign, so the package does not come back by
// its next release. Whether the repository stays admitted is the owner's
// separate decision, so the run prints, for the repository of each name (its
// card or history, in the working copy or in the tap's git history), the
// command that takes its key out of PUB_BREW, and does not run it: that key
// admits every package of the repository, not only the revoked one.
//
// It never changes ownership.yml either: a revocation does not free a name,
// whose line stays with its repository; removing the line frees it, a
// maintainer's commit of its own.
//
// gh and git are run as found on PATH; BREW_REVOKE_GH names another gh (a
// stand-in for a trial run). Needs Node.js 22+.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

// withdrawal is the command that takes the key of a repository out of
// PUB_BREW, {"<repository id>": "owner/repo"}: read the value, drop the key,
// write the value back (PATCH keeps the sharing), and read it again to show
// the key is gone. Every step must succeed before the next. The owner runs
// it by hand; revoke only prints it.
// The value must be of the form first, an object of repository id to a
// string: a value of another form, the earlier one of names included, or
// null, stops the command before the write.
const FORM_GUARD = 'type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string")'
const FORM_ERROR = 'error("PUB_BREW is not in the form {\\"<repository id>\\": \\"owner/repo\\"}")'
export function withdrawal({ org, id }) {
  return (
    `v="$(gh variable get PUB_BREW --org ${org})" ` +
    `&& v="$(printf '%s' "$v" | jq -ce --arg id ${id} 'if ${FORM_GUARD} then del(.[$id]) else ${FORM_ERROR} end')" ` +
    `&& gh api -X PATCH orgs/${org}/actions/variables/PUB_BREW -f value="$v" >/dev/null ` +
    `&& gh variable get PUB_BREW --org ${org} | jq -e --arg id ${id} '.[$id] == null'`
  )
}

// gitRead reads a file of the clone at a commit, or null.
const gitRead = (dir, ref, path) => {
  try {
    return run('git', ['-C', dir, 'show', `${ref}:${path}`])
  } catch {
    return null
  }
}
// refsOf are the commits a file of the tap may still be read at: HEAD, and
// the parent of the last commit that touched the path (the one that removed
// it, after a revocation).
const refsOf = (dir, path) => {
  const refs = ['HEAD']
  try {
    const sha = run('git', ['-C', dir, 'rev-list', '-1', 'HEAD', '--', path]).trim()
    if (sha) refs.push(`${sha}^`)
  } catch {}
  return refs
}
const idOf = (text) => {
  try {
    const r = JSON.parse(text)
    return Number.isSafeInteger(r?.repository_id) && r.repository_id > 0 ? { id: r.repository_id, repository: typeof r.repository === 'string' ? r.repository : null } : null
  } catch {
    return null
  }
}

// ownerOf reads the repository of a name: from its card in the working copy,
// else at HEAD, else before the commit that removed it (a second run, after
// the revocation was committed), else from a file of its history at the same
// places. null when none of them names one.
function ownerOf(dir, name) {
  const card = `catalog/${name}/index.json`
  const local = existsSync(join(dir, card)) ? idOf(readFileSync(join(dir, card), 'utf8')) : null
  if (local) return local
  for (const ref of refsOf(dir, card)) {
    const found = idOf(gitRead(dir, ref, card) ?? '')
    if (found) return found
  }
  const history = `history/${name}`
  if (existsSync(join(dir, history))) {
    for (const f of readdirSync(join(dir, history)).filter((x) => x.endsWith('.json')).sort()) {
      const found = idOf(readFileSync(join(dir, history, f), 'utf8'))
      if (found) return { id: found.id, repository: null }
    }
  }
  for (const ref of refsOf(dir, history)) {
    let files = []
    try {
      files = run('git', ['-C', dir, 'ls-tree', '--name-only', `${ref}:${history}`]).split('\n').filter((x) => x.endsWith('.json'))
    } catch {}
    for (const f of files) {
      const found = idOf(gitRead(dir, ref, `${history}/${f}`) ?? '')
      if (found) return { id: found.id, repository: null }
    }
  }
  return null
}

// cardsOf reads the repository of each name: { by, unknown }, by a Map of
// repository id to { repository, names }, unknown the names whose
// repository no card or history of the tap names.
function cardsOf(dir, names) {
  const by = new Map()
  const unknown = []
  for (const name of names) {
    const owner = ownerOf(dir, name)
    if (!owner) {
      unknown.push(name)
      continue
    }
    const at = by.get(owner.id) ?? { repository: owner.repository, names: [] }
    at.repository ??= owner.repository
    at.names.push(name)
    by.set(owner.id, at)
  }
  return { by, unknown }
}

// admission tells what happens to PUB_BREW: nothing, and the command the
// owner may run for each repository.
function admission(out, org, { by, unknown }) {
  out.log('PUB_BREW: not changed; it admits repositories, not packages. A revoked package does not come back by its next release: the tap refuses to publish over the sign of a revocation')
  out.log('ownership.yml: not changed; a revocation does not free a name, its line stays. Removing the line frees the name: a maintainer\'s commit of its own')
  for (const [id, { repository, names }] of by) {
    out.log(
      `${repository ?? 'the repository'} (repository ${id}), the repository of ${names.join(', ')}: if admitted, stays admitted. ` +
        `Removing its key is a separate decision of the owner and stops every package of that repository, not only ${names.join(', ')}; if the owner decides so: ${withdrawal({ org, id })}`,
    )
  }
  if (unknown.length) {
    out.log(
      `${unknown.join(', ')}: no card or history in the tap names the repository, so it is not known. If the owner decides to remove its key, ` +
        'they find the repository (the Source: trailer of the tap\'s commits of the name names it) and run, with it in place of <owner/repo>: ' +
        `id="$(gh api repos/<owner/repo> -q .id)" && ${withdrawal({ org, id: '"$id"' })}`,
    )
  }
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

  // 1. the clone of the tap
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
    // the repositories of the cards, read before they go
    const cards = cardsOf(dir, names)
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
      admission(out, org, cards)
      return
    }
    // 2. the check, the commit, the push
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
    admission(out, org, cards)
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
