#!/usr/bin/env node
// dry-run rebuilds the trial records of the tap offline, with the action's
// own entry point (scripts/action.mjs) for publish and the command describe
// (scripts/cli.mjs) on the local clients of offline.mjs, and compares them
// with the catalog's stubs by value:
//
//   as-is   describe over the fixture tap (tests/fixtures/homebrew-tap): its
//           Formula/*.rb and Casks/*.rb and the derived cards of schema 2
//           brew-action v0.2.0 wrote, which describe replaces with cards of
//           contract 1; sources from the snapshots as they are;
//   target  the as-is result, then publish of every package whose record in
//           the stub target is published (the inputs: its package file,
//           service-open when the stub names one), then describe of the tap
//           (published records are kept); sources from the snapshots with the overlay of the
//           target (axis topics, thumb.png).
//
//   node scripts/dev/dry-run.mjs <out> [--log]
//
// Writes <out>/<state>/catalog/<name>/ (index.json and its media), checks
// each with the check of the tap (catalog.mjs) and prints every difference
// from <stubs>/<state>/catalog by value, media by bytes. Exit 1 on a failed
// command, check or difference. Nothing leaves the machine.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import { main, VERSION } from '../../dist/scripts/action.mjs'
import { checkCatalog } from '../catalog.mjs'
import { cli as brewAction } from '../cli.mjs'
import { ensureCue } from '@octolab/hugs/cue'
import { isCard } from '../record.mjs'

const here = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url))
export const FIXTURES = {
  snapshots: here('tests/fixtures/hub/snapshots'),
  overlay: here('tests/fixtures/hub/target'),
  assets: here('tests/fixtures/assets'),
  tap: here('tests/fixtures/homebrew-tap'),
  gate: here('gate.example.json'),
}
const CATALOG = 'octolab/homebrew-tap'

// run calls the action as a workflow step would, with the inputs as INPUT_*
// and the offline variables; it returns the exit code and the log.
async function run(inputs, env) {
  const lines = []
  const vars = { ...env }
  for (const [k, v] of Object.entries(inputs)) vars[`INPUT_${k.toUpperCase()}`] = v
  const code = await main(vars, { log: (m) => lines.push(m), cue: await ensureCue() })
  return { code, log: lines.join('\n') }
}

// describeTap runs the command describe on a working copy of the tap, as a
// maintainer would (it is no command of the action since v0.2.0).
export async function describeTap(dir, env, catalog = CATALOG) {
  let stdout = ''
  let stderr = ''
  const code = await brewAction(['describe', '--hub', dir, '--catalog', catalog], { env: { PATH: process.env.PATH, ...env }, stdout: { write: (s) => (stdout += s) }, stderr: { write: (s) => (stderr += s) } })
  return { code, log: stderr.trimEnd(), written: stdout.split('\n').filter(Boolean) }
}

const json = (p) => JSON.parse(readFileSync(p, 'utf8'))

// The stubs hold the cards as the version of the action that wrote them
// left them, and their written_by names that version. A stub is
// compared, and copied into a tap, as this version writes it: with the
// writer of the version in package.json, so a release changes no stub.
const ACTION_PIN = /^octomation\/brew-action@v\d+\.\d+\.\d+$/
const THIS_ACTION = `octomation/brew-action@v${VERSION}`
export const asThisVersion = (record) => (isCard(record) && ACTION_PIN.test(record.written_by ?? '') ? { ...record, written_by: THIS_ACTION } : record)

// copyStubs copies a catalog/ of the stubs to dest with the writer of this
// version, keeping the bytes of the records otherwise.
export function copyStubs(catalog, dest) {
  cpSync(catalog, dest, { recursive: true })
  for (const n of readdirSync(dest)) {
    const p = join(dest, n, 'index.json')
    if (!existsSync(p)) continue
    const text = readFileSync(p, 'utf8')
    const record = JSON.parse(text)
    const now = asThisVersion(record).written_by
    if (now !== record.written_by) writeFileSync(p, text.replace(`"written_by": ${JSON.stringify(record.written_by)}`, `"written_by": ${JSON.stringify(now)}`))
  }
}

// compare lists the differences of two catalog/ trees: records by value,
// media by bytes.
export function compare(actualRoot, expectedRoot) {
  const out = []
  const names = (r) => (existsSync(join(r, 'catalog')) ? readdirSync(join(r, 'catalog')).sort() : [])
  const a = names(actualRoot)
  const e = names(expectedRoot)
  for (const n of e.filter((x) => !a.includes(x))) out.push(`${n}: missing`)
  for (const n of a.filter((x) => !e.includes(x))) out.push(`${n}: not in the stub`)
  for (const n of a.filter((x) => e.includes(x))) {
    const da = join(actualRoot, 'catalog', n)
    const de = join(expectedRoot, 'catalog', n)
    const fa = readdirSync(da).sort()
    const fe = readdirSync(de).sort()
    if (fa.join() !== fe.join()) out.push(`${n}: files ${fa.join(', ')}; the stub has ${fe.join(', ')}`)
    const ra = json(join(da, 'index.json'))
    const re = asThisVersion(json(join(de, 'index.json')))
    if (!isDeepStrictEqual(ra, re)) {
      const keys = (o, p = '') => Object.entries(o ?? {}).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]))
      for (const k of [...new Set([...keys(ra), ...keys(re)])]) {
        const get = (o) => k.split('.').reduce((x, s) => x?.[s], o)
        if (!isDeepStrictEqual(get(ra), get(re))) out.push(`${n}: ${k} is ${JSON.stringify(get(ra))}, the stub's ${JSON.stringify(get(re))}`)
      }
    }
    for (const f of fa.filter((x) => x !== 'index.json' && fe.includes(x))) {
      if (!readFileSync(join(da, f)).equals(readFileSync(join(de, f)))) out.push(`${n}: ${f} differs from the stub's`)
    }
  }
  return out
}

// dryRun builds both states under out and returns the report per state.
export async function dryRun(out, { fixtures = FIXTURES, stubs = join(fixtures.tap, 'stubs'), log = false } = {}) {
  const gate = readFileSync(fixtures.gate, 'utf8')
  const scratch = mkdtempSync(join(tmpdir(), 'brew-dry-run-'))
  const report = {}
  const fail = (state, what, r) => {
    throw new Error(`${state}: ${what} exited ${r.code}\n${r.log}`)
  }
  try {
    // the tap as it is: package files and the cards of v0.2.0
    const tap = join(scratch, 'tap')
    mkdirSync(tap)
    for (const d of ['Formula', 'Casks', 'catalog', 'hugs.json', 'ownership.yml']) cpSync(join(fixtures.tap, d), join(tap, d), { recursive: true })
    const base = { BREW_ACTION_TAP_DIR: tap, BREW_ACTION_SNAPSHOTS: fixtures.snapshots, BREW_ACTION_ASSETS: fixtures.assets, GITHUB_WORKSPACE: scratch }

    // as-is: describe over the tap as it is (nothing is published)
    let r = await describeTap(tap, base)
    if (log) console.log(r.log)
    if (r.code !== 0) fail('as-is', 'describe', r)
    const logs = { 'as-is': r.log }
    save(tap, join(out, 'as-is'))

    // target: publish what the stub target holds as published, then describe
    const target = { ...base, BREW_ACTION_OVERLAY: fixtures.overlay, BREW_ACTION_PUB_BREW: gate }
    const published = readdirSync(join(stubs, 'target', 'catalog')).sort().filter((n) => json(join(stubs, 'target', 'catalog', n, 'index.json')).profile === 'published')
    logs.target = ''
    for (const name of published) {
      const stub = json(join(stubs, 'target', 'catalog', name, 'index.json'))
      const kind = stub.package
      const file = join(tap, kind === 'cask' ? 'Casks' : 'Formula', `${name}.rb`)
      const inputs = { command: 'publish', 'catalog-repository': CATALOG, [kind]: file, tag: stub.tag, token: 'offline' }
      if (stub.service?.open) inputs['service-open'] = stub.service.open
      r = await run(inputs, { ...target, GITHUB_REPOSITORY: stub.repository, GITHUB_REPOSITORY_ID: String(stub.repository_id) })
      if (log) console.log(r.log)
      if (r.code !== 0) fail('target', `publish ${name}`, r)
      logs.target += `${r.log}\n`
    }
    r = await describeTap(tap, target)
    if (log) console.log(r.log)
    if (r.code !== 0) fail('target', 'describe', r)
    logs.target += r.log
    save(tap, join(out, 'target'))

    const cue = await ensureCue()
    for (const state of ['as-is', 'target']) {
      const checked = await checkCatalog(join(out, state), { cue: () => cue })
      report[state] = { published: state === 'target' ? published : [], checked, differences: compare(join(out, state), join(stubs, state)), log: logs[state] }
    }
    return report
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

// save copies the catalog/ and ownership.yml of a tap to dest, replacing
// them.
function save(tap, dest) {
  rmSync(join(dest, 'catalog'), { recursive: true, force: true })
  mkdirSync(dest, { recursive: true })
  cpSync(join(tap, 'catalog'), join(dest, 'catalog'), { recursive: true })
  if (existsSync(join(tap, 'ownership.yml'))) cpSync(join(tap, 'ownership.yml'), join(dest, 'ownership.yml'))
}

const cli = async () => {
  const args = process.argv.slice(2)
  const out = args.find((a) => !a.startsWith('--'))
  if (!out) {
    console.error('usage: node scripts/dev/dry-run.mjs <out> [--log]')
    process.exit(2)
  }
  const report = await dryRun(resolve(out), { log: args.includes('--log') })
  let bad = 0
  for (const [state, r] of Object.entries(report)) {
    const ok = !r.checked.problems.length && !r.differences.length
    bad += ok ? 0 : 1
    console.log(`${state}: ${r.checked.problems.length ? `check FAIL ${r.checked.problems.length} problem(s)` : `check OK ${r.checked.count} record(s)`}; ${r.differences.length ? `${r.differences.length} difference(s) from the stub` : 'equal to the stub by value'}${r.published.length ? `; published: ${r.published.join(', ')}` : ''}`)
    for (const p of r.checked.problems) console.log(`  check: ${p}`)
    for (const d of r.differences) console.log(`  diff: ${d}`)
  }
  process.exit(bad ? 1 : 0)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await cli()
