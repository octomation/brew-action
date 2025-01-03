// Compare the files written by the action or the skill with the committed
// fixtures, including the list of paths. Refresh with npm run fixtures:update.

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { tree } from '../scripts/offline.mjs'

export function goldenPaths(dir, { paths = null } = {}) {
  return tree(dir).filter((p) => paths === null || paths.some((q) => p === q || p.startsWith(`${q}/`)))
}

export function golden(dir, fixture, options) {
  const got = goldenPaths(dir, options)
  assert.ok(existsSync(fixture), `${fixture}: no fixture; run npm run fixtures:update`)
  assert.deepEqual(got, tree(fixture), `${fixture}: other files; run npm run fixtures:update if the change is meant`)
  for (const p of got) {
    assert.ok(readFileSync(join(dir, p)).equals(readFileSync(join(fixture, p))), `${fixture}/${p}: other bytes; run npm run fixtures:update if the change is meant`)
  }
}
