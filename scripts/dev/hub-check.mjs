#!/usr/bin/env node
// hub-check runs, offline, what a maintainer's describe would do over
// a working tree of the tap, and proves it changes nothing:
//
//   1. the check of the tap (catalog-check.mjs) on <root>;
//   2. describe (the command, scripts/cli.mjs) on a copy of <root>'s
//      Formula/, Casks/, catalog/, history/ and ownership.yml (sources from the
//      snapshots): it must exit 0 and not a byte of the copy may change;
//   3. every package of Formula/ and Casks/ must be described and found
//      unchanged (kept, or derived anew with no file to write): one that
//      describe left untouched (refused) or skipped proves nothing and fails.
//
//   node scripts/dev/hub-check.mjs <root> [--catalog OWNER/NAME] [--log]
//
// <root> is read only. Exit 1 on any failure. Nothing leaves the machine
// when cue v0.18.0 is on PATH (or cached); otherwise ensureCue downloads it
// from GitHub, as the action does.

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { tree } from '../offline.mjs'
import { describeTap, FIXTURES } from './dry-run.mjs'

const CHECK = fileURLToPath(new URL('../catalog-check.mjs', import.meta.url))

const snapshotOf = (dir) => Object.fromEntries(tree(dir).map((p) => [p, readFileSync(join(dir, p)).toString('base64')]))

export async function hubCheck(root, { log = () => {}, catalog = 'octolab/homebrew-tap' } = {}) {
  const problems = []
  const c = spawnSync(process.execPath, [CHECK, root], { encoding: 'utf8' })
  log(`$ node scripts/catalog-check.mjs ${root}\n${c.stdout}${c.stderr}exit ${c.status}`)
  if (c.status !== 0) problems.push('the check of the tap fails')
  const packages = ['Formula', 'Casks'].flatMap((d) => (existsSync(join(root, d)) ? readdirSync(join(root, d)).filter((f) => f.endsWith('.rb')).map((f) => f.slice(0, -3)) : []))
  const tap = mkdtempSync(join(tmpdir(), 'brew-hub-check-'))
  try {
    for (const d of ['Formula', 'Casks', 'catalog', 'history', 'ownership.yml']) if (existsSync(join(root, d))) cpSync(join(root, d), join(tap, d), { recursive: true })
    const before = snapshotOf(tap)
    const r = await describeTap(tap, { BREW_ACTION_SNAPSHOTS: FIXTURES.snapshots, BREW_ACTION_ASSETS: FIXTURES.assets }, catalog)
    log(`$ describe\n${r.log}\nexit ${r.code}`)
    if (r.code !== 0) problems.push(`describe: exit ${r.code}`)
    if (r.written.length) problems.push(`describe: would write ${r.written.join(', ')}`)
    const after = snapshotOf(tap)
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p])
    if (changed.length) problems.push(`describe: changed ${changed.join(', ')}`)
    for (const name of packages) {
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (!new RegExp(`^${esc}: (kept|replaced-by-derived)$`, 'm').test(r.log)) {
        const said = new RegExp(`^${esc}: .*$`, 'm').exec(r.log)?.[0] ?? `${name}: not described`
        problems.push(`describe: ${said}`)
      }
    }
  } finally {
    rmSync(tap, { recursive: true, force: true })
  }
  return problems
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--catalog')
  const catalog = at >= 0 ? args[at + 1] : undefined
  const root = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1))
  if (!root) {
    console.error('usage: node scripts/dev/hub-check.mjs <root> [--catalog OWNER/NAME] [--log]')
    process.exit(2)
  }
  const problems = await hubCheck(resolve(root), { log: args.includes('--log') ? console.log : () => {}, ...(catalog ? { catalog } : {}) })
  for (const p of problems) console.log(`FAIL ${p}`)
  console.log(problems.length ? `FAIL ${problems.length} problem(s)` : 'OK the check passes; describe changes nothing')
  process.exit(problems.length ? 1 : 0)
}
