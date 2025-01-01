// The contract the action writes by: a copy of the CUE package hugs of
// octolab/hugs, number 1, in schema/hugs/ word for word; and its checks with
// the cue of cue.mjs: one record, file of a version or list of links against
// a definition, the files of a tap in one run, and the cue of the action,
// whose failure is a refusal.
//
//   #BrewRecord   the card catalog/<name>/index.json
//   #BrewVersion  the file of a version history/<name>/<tag>.json
//   #BrewRef      the link link gives the other showcases
//   #Neighbors    the links of the other channels a card keeps

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CueError, cueVet, ensureCue } from './cue.mjs'
import { RefusedError } from './package.mjs'

// SCHEMA is the directory of the package; PACKAGE its files, in order.
export const SCHEMA = dirname(fileURLToPath(
  typeof HUGS_BUNDLED !== 'undefined' && HUGS_BUNDLED
    ? new URL('../schema/hugs/core.cue', import.meta.url)
    : import.meta.resolve('@octolab/hugs/schema/core.cue'),
))
export const PACKAGE = readdirSync(SCHEMA).filter((f) => f.endsWith('.cue')).sort().map((f) => join(SCHEMA, f))
// CONTRACT is the number of the package: what the records carry as schema,
// and the lowest number a showcase must accept (hugs.json).
export const CONTRACT = 1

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

// cue names the files of the package by a path relative to the directory it
// runs in, through symlinks such as /var → /private/var: schema/hugs/<file>
// to a reader
const named = (line) => line.replace(/(?:\.\.\/)+\S*?(?:schema\/hugs|@octolab\/hugs\/schema)\//g, 'schema/hugs/')

// vet checks one JSON value against a definition of the package and returns
// the problems cue reports, empty when it passes.
export function vet(cue, value, definition = '#BrewRecord') {
  const dir = mkdtempSync(join(tmpdir(), 'brew-record-'))
  try {
    writeFileSync(join(dir, 'value.json'), value)
    return cueVet(cue, ['-c', '-d', definition, ...PACKAGE, 'value.json'], { cwd: dir }).map(named)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// vetFiles checks files of a tap against a definition of the package, in
// one run of cue, and returns the problems cue reports, empty when they
// pass. A cue that cannot run is a CueError.
export function vetFiles(cue, files, definition = '#BrewRecord') {
  return cueVet(cue, ['-c', '-d', definition, ...PACKAGE, ...files]).map(named)
}
