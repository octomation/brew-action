#!/usr/bin/env node
// catalog-check checks every record of a tap in one run: the command a tap
// runs on its catalog (CONTRACT.md 7).
//
//   node <package>/scripts/catalog-check.mjs [<tap root>]
//
// - schema 2 (and any record but schema 1): cue vet -c -d '#Record' with the
//   package's schema/brew.cue; a schema newer than 2 passes (#Newer);
// - schema 1: hub-kit's own checkRecord, the exact rule of the released form
//   (the CUE #V1 is only its superset);
// - every record: catalog/<name>/ holds index.json and exactly the files the
//   record names, and its name is the directory's.
//
// No catalog/ or no records: nothing to check, exit 0. Any problem: every one
// is printed, exit 1. cue is the pinned v0.18.0: the one on PATH when it is
// that version, else downloaded and checked against its sha256 (cue.mjs).
// What needs the package files of the tap or its PUB_BREW is the publish and
// describe commands'. scripts/catalog.mjs holds the check itself.
import fs from 'node:fs'
import path from 'node:path'

import { checkCatalog } from './catalog.mjs'
import { ensureCue } from './cue.mjs'

const root = path.resolve(process.argv[2] ?? '.')
// a typo in the path must not pass as an empty tap: the root must exist; a
// root without catalog/ has nothing to check
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`${process.argv[2] ?? '.'}: no such directory; name the root of the tap`)
  console.log('FAIL 0 record(s), 1 problem(s)')
  process.exit(1)
}
const { count, problems, warnings } = await checkCatalog(root, { cue: () => ensureCue() })

for (const w of warnings) console.error(`warning: ${w}`)
for (const p of problems) console.error(p)
console.log(problems.length ? `FAIL ${count} record(s), ${problems.length} problem(s)` : `OK ${count} record(s)`)
process.exit(problems.length ? 1 : 0)
