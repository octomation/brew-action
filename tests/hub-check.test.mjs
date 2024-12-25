// hub-check: the check of the tap and an idempotent describe (the command,
// on a working copy) over a working tree of the tap, offline. The stub as-is passes; a tap without records
// does not, since the first describe writes them.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { copyStubs } from '../scripts/dev/dry-run.mjs'
import { hubCheck } from '../scripts/dev/hub-check.mjs'

const TAP = fileURLToPath(new URL('fixtures/homebrew-tap/', import.meta.url))
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

function tapOf(catalog) {
  const dir = mkdtempSync(join(tmpdir(), 'hub-check-test-'))
  dirs.push(dir)
  cpSync(join(TAP, 'hugs.json'), join(dir, 'hugs.json'))
  for (const d of ['Formula', 'Casks']) cpSync(join(TAP, d), join(dir, d), { recursive: true })
  if (catalog) copyStubs(catalog, join(dir, 'catalog'))
  // the names the stub holds, next to its catalog/
  if (catalog && existsSync(join(catalog, '..', 'ownership.yml'))) cpSync(join(catalog, '..', 'ownership.yml'), join(dir, 'ownership.yml'))
  else mkdirSync(join(dir, 'catalog'))
  return dir
}

test('the stub as-is passes the check and describe changes nothing', async () => {
  assert.deepEqual(await hubCheck(tapOf(join(TAP, 'stubs', 'as-is', 'catalog'))), [])
})

test('a tap without records fails: the first describe writes them', async () => {
  const problems = await hubCheck(tapOf(null))
  assert.ok(problems.some((p) => p.startsWith('describe: would write catalog/')), problems.join('\n'))
  assert.ok(problems.some((p) => p === 'describe: sushi: written, 2 file(s)'), problems.join('\n'))
})

test('a package describe refuses fails the check, though nothing changes', async () => {
  const tap = tapOf(join(TAP, 'stubs', 'as-is', 'catalog'))
  const f = join(tap, 'Formula', 'pulse.rb')
  writeFileSync(f, readFileSync(f, 'utf8').replaceAll('0.2.1', '0.2.9'))
  const problems = await hubCheck(tap)
  assert.ok(problems.some((p) => /^describe: pulse: untouched/.test(p)), problems.join('\n'))
  assert.ok(problems.includes('describe: exit 1'), problems.join('\n'))
})

test('a record describe skips (a newer contract) fails the check: it proves nothing', async () => {
  const tap = tapOf(join(TAP, 'stubs', 'as-is', 'catalog'))
  writeFileSync(join(tap, 'catalog', 'pulse', 'index.json'), '{"schema":3,"type":"brew"}\n')
  const problems = await hubCheck(tap)
  assert.ok(problems.some((p) => /^describe: pulse: skipped/.test(p)), problems.join('\n'))
})
