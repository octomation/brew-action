#!/usr/bin/env node
// catalog-check checks every record of a tap in one run against its
// package files: the command a tap runs in its own CI, next to the check and
// the build of Hugs.
//
//   node <package>/scripts/catalog-check.mjs [<tap root>]
//
// - a name belongs to one repository: the line of ownership.yml, whose id
//   its card and every file of its history carry; the file is always
//   there; Formulae and Casks share one namespace, so a name is a Formula
//   or a Cask, never both;
// - every card: cue vet -c -d '#BrewRecord' with the package of the
//   contract, schema/hugs; a record of the contract before number 1 is
//   refused, with the fix (publish again, describe); a newer contract is
//   named and left to the check of its own version;
// - every card: catalog/<name>/ holds index.json and exactly the files the
//   card names, its name is the directory's, and its facts are those of its
//   package file;
// - the history against its card (#BrewVersion); a package file without a
//   card, and a card behind its package file, are refused.
//
// It knows no address and no command: those are Hugs's, from hugs.json and
// the lock of the family. No catalog/ or no records: nothing to check, exit
// 0. Any problem: every one is printed, exit 1. cue is the pinned v0.18.0:
// the one on PATH when it is that version, else downloaded and checked
// against its sha256 (cue.mjs). It reads no organization variable: PUB_BREW
// admits publishers, and only publish reads it. scripts/catalog.mjs holds the
// check itself.
import fs from 'node:fs'
import path from 'node:path'

import { checkCatalog } from './catalog.mjs'
import { ensureCue } from '@octolab/hugs/cue'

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
