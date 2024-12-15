// Golden fixtures: what the action and the skill write, kept in
// tests/fixtures. A test runs the code and compares what it wrote with the
// fixture byte for byte, the list of files included, so a fixture is never
// a hand-written picture of the code that the code has moved away from.
// UPDATE_FIXTURES=1 rewrites the fixtures from the output instead of
// comparing: a change of the code and of its fixtures goes in one commit,
// and git diff shows what the change does to them.

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { tree } from '../scripts/offline.mjs'

export const UPDATE = process.env.UPDATE_FIXTURES === '1'

// golden compares the files of dir (all, or those under the given relative
// paths) with the fixture directory, or rewrites the fixture from them.
export function golden(dir, fixture, { paths = null } = {}) {
  const under = (p) => paths === null || paths.some((q) => p === q || p.startsWith(`${q}/`))
  const got = tree(dir).filter(under)
  if (UPDATE) {
    rmSync(fixture, { recursive: true, force: true })
    for (const p of got) {
      mkdirSync(dirname(join(fixture, p)), { recursive: true })
      cpSync(join(dir, p), join(fixture, p))
    }
    return
  }
  assert.ok(existsSync(fixture), `${fixture}: no fixture; write it with UPDATE_FIXTURES=1`)
  assert.deepEqual(got, tree(fixture), `${fixture}: other files; refresh with UPDATE_FIXTURES=1 if the change is meant`)
  for (const p of got) {
    assert.ok(readFileSync(join(dir, p)).equals(readFileSync(join(fixture, p))), `${fixture}/${p}: other bytes; refresh with UPDATE_FIXTURES=1 if the change is meant`)
  }
}
