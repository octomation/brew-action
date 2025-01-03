import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { goldenPaths } from './golden.mjs'
import { derived, mixed, neighbors, published } from './record-fixtures.mjs'
import { legacyProject, newProject } from './skill-fixtures.mjs'

const records = []
for (const produce of [published, mixed, neighbors, derived]) records.push(await produce())
const outputs = records.map(({ tap, fixture, options }) => ({ dir: tap, fixture, options }))
outputs.push(newProject(), legacyProject())

for (const { dir, fixture, options } of outputs) {
  const files = goldenPaths(dir, options)
  rmSync(fixture, { recursive: true, force: true })
  for (const path of files) {
    const dest = join(fixture, path)
    mkdirSync(dirname(dest), { recursive: true })
    cpSync(join(dir, path), dest)
  }
}
