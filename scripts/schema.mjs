// The schema of the brew channel, schema/brew.cue, and its checks with the
// cue of cue.mjs: one record or file of history against a definition, the
// files of a tap in one run, and the cue of the action, whose failure is a
// refusal.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CueError, cueVet, ensureCue } from './cue.mjs'
import { RefusedError } from './package.mjs'

export const SCHEMA = fileURLToPath(new URL('../schema/brew.cue', import.meta.url))

// requireCue is ensureCue of cue.mjs for the commands: a cue that cannot be
// had refuses the run (exit 1, the reason without a stack), as any other
// refusal of the action.
export async function requireCue(options) {
  try {
    return await ensureCue(options)
  } catch (err) {
    if (err instanceof CueError) throw new RefusedError(err.message)
    throw err
  }
}

// vet checks a record against a definition of the schema and returns the
// problems cue reports, empty when it passes.
export function vet(cue, record, definition = '#Record') {
  const dir = mkdtempSync(join(tmpdir(), 'brew-record-'))
  try {
    writeFileSync(join(dir, 'index.json'), record)
    // cue names the schema by a path relative to dir, through symlinks such
    // as /var → /private/var: it is schema/brew.cue to a reader
    return cueVet(cue, ['-c', '-d', definition, SCHEMA, 'index.json'], { cwd: dir }).map((line) => line.replace(/(?:\.\.\/)+\S*?schema\/brew\.cue/g, 'schema/brew.cue'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// vetFiles checks files of a tap against a definition of the schema, in one
// run of cue, and returns the problems cue reports, empty when they pass. A
// cue that cannot run is a CueError.
export function vetFiles(cue, files, definition = '#Record') {
  return cueVet(cue, ['-c', '-d', definition, SCHEMA, ...files])
}
