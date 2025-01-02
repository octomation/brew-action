// The check of the records of a tap as a function: what
// scripts/catalog-check.mjs runs on a tap's root, and what describe runs on
// the working copy its commit would leave, before it writes. It judges what
// the tap's files say together; the addresses and the commands are Hugs's,
// and so is the configuration of the showcase. It reads no organization
// variable: who may publish is PUB_BREW's question, asked by publish alone;
// which repository a name belongs to is the tap's rule, judged here.
//
// - a name belongs to one repository: its line of ownership.yml, which every
//   name with records (a package file, revoked or not, a card, a history)
//   has, and whose id every card and file of a version repeats; a line
//   without records is a reservation; Formulae and Casks share one
//   namespace, so a name is a Formula or a Cask, never both;
// - every card: cue vet -c -d '#BrewRecord' with the package of the contract
//   (schema/hugs); a record of the contract before number 1 (with publisher
//   or link, or without type) is refused with the fix; a record of a newer
//   contract is named and left to the check of its own version;
// - every card: catalog/<name>/ holds index.json and exactly the files the
//   card names, its name is the directory's, and its facts are those of its
//   package file;
// - history/<name>/<tag>.json: #BrewVersion, the repository of the card, the
//   file of the card's tag equal to the card; a published card without the
//   file of its tag is a warning;
// - the package files: a package without a card, and a card behind its
//   package, are refusals; a revoked package keeps neither a card nor a
//   history.

import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { cardFacts, factsOf, NO_PLATFORMS } from './channel.mjs'
import { CueError } from '@octolab/hugs/cue'
import { HISTORY, notesOf } from './history.mjs'
import { isRevoked } from './link.mjs'
import { checkRecords, FILE as OWNERSHIP, MISSING, noLine, parseOwnership } from './ownership.mjs'
import { isPackageName, KINDS, packageVersion } from './package.mjs'
import { isCard, isFormer, isNewer } from './record.mjs'
import { vetFiles } from './schema.mjs'

// FACTS are the fields of a card read from its package file.
export const FACTS = ['platforms', 'binaries', 'apps', 'version_command', 'macos']

const isDir = (p) => {
  try {
    return fs.lstatSync(p).isDirectory()
  } catch {
    return false
  }
}

// formerSign names what tells a record of the contract before number 1.
// idOf is the repository_id a record names, or undefined: a record without
// one is named by its own check.
const idOf = (r) => (r !== null && typeof r === 'object' && Number.isSafeInteger(r.repository_id) ? r.repository_id : undefined)

const formerSign = (r) => (Object.hasOwn(r, 'publisher') ? 'it names its writer in publisher' : Object.hasOwn(r, 'link') ? 'it carries a link' : 'it has no type')

// checkCatalog checks catalog/ under root: { count, problems, warnings }.
// cue is a function that returns the cue binary to run, called only when a
// record needs it. lenient keeps a package without a card, a card behind its
// package and a record or a file of a version of the contract before
// number 1 apart, in outOfStep, instead of among the problems: describe,
// whose filling may leave a package it could not describe, names them.
export async function checkCatalog(root, { cue, lenient = false }) {
  const dir = path.join(root, 'catalog')
  const problems = []
  const warnings = []
  const outOfStep = lenient ? [] : problems
  const forCue = []
  const records = new Map()
  // names whose history is not this package's to judge: a newer contract,
  // or a record of the former one
  const skipHistory = new Set()
  // the records of every name, { path, id }, for ownership.yml
  const owned = new Map()
  const own = (name, rel, id) => owned.set(name, [...(owned.get(name) ?? []), { path: rel, id }])
  // anything in catalog/ or history/ that is not a directory, a symbolic
  // link included, is named: the check follows no link
  const entries = (base, label) => {
    if (!fs.existsSync(base)) return []
    // a name with a leading dot (.DS_Store) is no entry of the tap
    const all = fs.readdirSync(base).filter((n) => !n.startsWith('.')).sort()
    for (const n of all) if (!isDir(path.join(base, n))) problems.push(`${label}/${n}: not a directory; a card and its history are directories of the tap`)
    return all.filter((n) => isDir(path.join(base, n)))
  }
  const names = entries(dir, 'catalog')
  let count = 0
  for (const name of names) {
    const file = path.join(dir, name, 'index.json')
    const rel = path.relative(root, file)
    if (!fs.existsSync(file)) {
      own(name, `catalog/${name}/`, undefined)
      problems.push(`${path.relative(root, path.join(dir, name))}: no index.json`)
      continue
    }
    count++
    let record
    try {
      record = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (err) {
      own(name, rel, undefined)
      problems.push(`${rel}: not JSON: ${err.message}`)
      continue
    }
    own(name, rel, idOf(record))
    // a record of a contract newer than this package knows is named and
    // left as it is: its shape, its name included, is not this package's to
    // know, and the check of its own version judges it
    if (isNewer(record)) {
      skipHistory.add(name)
      warnings.push(`${rel}: contract ${record.schema}, newer than 1, which this check knows; left to the check of that version`)
      continue
    }
    if (isFormer(record)) {
      skipHistory.add(name)
      outOfStep.push(`${rel}: a record of the contract before number 1 (${formerSign(record)}): publish ${name} again with brew-action v0.2.4 or later, or describe writes a derived card in its place`)
      continue
    }
    forCue.push(file)
    if (!isCard(record)) continue
    records.set(name, record)
    if (record.project.name !== name) problems.push(`${rel}: the name is ${JSON.stringify(record.project.name)}, the directory ${name}`)
    const want = new Set([record.thumb, record.icon].filter(Boolean))
    const have = new Set(fs.readdirSync(path.join(dir, name)).filter((f) => f !== 'index.json'))
    for (const f of have) if (!want.has(f)) problems.push(`${rel}: ${f} is next to the record, which does not name it`)
    for (const f of want) if (!have.has(f)) problems.push(`${rel}: names ${f}, which is not there`)
    if (!isPackageName(name)) problems.push(`${rel}: the directory ${JSON.stringify(name)} is not a package name, kebab-case of at most 100 characters`)
  }

  // the package files: the version each holds, read before the history; a
  // root with Formula/ or Casks/ is a tap, and there a card goes with its
  // file; a root of cards alone (the stubs of a site) has none to judge by
  const tap = Object.values(KINDS).some((k) => isDir(path.join(root, k.dir)))
  const held = new Map()
  for (const kind of Object.keys(KINDS)) {
    const kdir = path.join(root, KINDS[kind].dir)
    for (const f of fs.existsSync(kdir) ? fs.readdirSync(kdir).filter((x) => x.endsWith('.rb')).sort() : []) {
      const text = fs.readFileSync(path.join(kdir, f), 'utf8')
      // Formulae and Casks share one namespace: a name is one package
      const was = held.get(f.slice(0, -3))
      if (was) problems.push(`${KINDS[kind].dir}/${f}: ${KINDS[was.kind].dir}/${was.f} holds the name too; a name is either a Formula or a Cask`)
      held.set(f.slice(0, -3), { kind, f, text, version: packageVersion(text) })
      own(f.slice(0, -3), `${KINDS[kind].dir}/${f}`, undefined)
    }
  }

  // the history: every file of a version passes #BrewVersion, is of the
  // repository of its card, and the file of the card's tag equals the
  // card; a card without the file of its tag is a warning
  const hroot = path.join(root, HISTORY)
  const forVersion = []
  for (const name of entries(hroot, HISTORY)) {
    if (skipHistory.has(name)) continue
    const record = records.get(name)
    if (!record) problems.push(`${HISTORY}/${name}/: no card catalog/${name}/index.json of contract 1; a revocation removes both`)
    const files = fs.readdirSync(path.join(hroot, name)).sort()
    if (!files.length) own(name, `${HISTORY}/${name}/`, undefined)
    for (const f of files) {
      const rel = `${HISTORY}/${name}/${f}`
      if (!f.endsWith('.json')) {
        own(name, rel, undefined)
        problems.push(`${rel}: not a file of a version, <tag>.json`)
        continue
      }
      let v
      try {
        v = JSON.parse(fs.readFileSync(path.join(hroot, name, f), 'utf8'))
      } catch (err) {
        own(name, rel, undefined)
        problems.push(`${rel}: not JSON: ${err.message}`)
        continue
      }
      // the repository of the file is judged by ownership.yml, a file of
      // the former contract included
      own(name, rel, idOf(v))
      if (isFormer(v)) {
        outOfStep.push(`${rel}: a file of the contract before number 1 (${formerSign(v)}): publish ${name} again with brew-action v0.2.4 or later, or describe writes the history anew`)
        continue
      }
      forVersion.push(path.join(hroot, name, f))
      if (v?.tag !== f.slice(0, -5)) problems.push(`${rel}: its tag is ${JSON.stringify(v?.tag)}, the file name ${f}`)
      if (record && v?.tag === record.tag) {
        // the common part and the channel's field; listed_at is the
        // file's own, notes are the record's changelog neighbour's
        // (repository_id is ownership.yml's to judge, below)
        const pairs = [['tag'], ['sha'], ['published_at'], ['slogan'], ['links', 'release'], ['profile'], ['written_by'], ['package']]
        for (const k of pairs) {
          const a = k.reduce((o, x) => o?.[x], v)
          const b = k.reduce((o, x) => o?.[x], record)
          // absent on both sides is no difference; on one side only, it is
          if (JSON.stringify(a) !== JSON.stringify(b)) problems.push(`${rel}: ${k.join('.')} ${JSON.stringify(a)}, the record's ${JSON.stringify(b)}`)
        }
        const want = notesOf(record.neighbors)
        if (JSON.stringify(v?.notes ?? null) !== JSON.stringify(want)) problems.push(`${rel}: notes ${JSON.stringify(v?.notes ?? null)}, the record's changelog neighbour gives ${JSON.stringify(want)}`)
      }
    }
  }
  for (const [name, record] of records) {
    if (tap && !held.has(name)) problems.push(`catalog/${name}/index.json: no Formula/${name}.rb or Casks/${name}.rb; a card goes with its package file, and a revocation keeps the file with the sign`)
    if (record.profile === 'published' && typeof record.tag === 'string' && !fs.existsSync(path.join(hroot, name, `${record.tag}.json`))) {
      warnings.push(`catalog/${name}/index.json: version ${record.tag} has no file ${HISTORY}/${name}/${record.tag}.json; the next publication writes it`)
    }
  }
  // the package files: a card behind its package, a package without a
  // card that is not revoked, a revoked package that keeps a card, a card
  // whose facts are not its package file's
  for (const [name, { kind, f, text, version }] of held) {
    const at = `${KINDS[kind].dir}/${f}`
    const record = records.get(name)
    if (isRevoked(text)) {
      if (fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(hroot, name))) problems.push(`${at}: revoked, but catalog/${name}/ or ${HISTORY}/${name}/ is still there`)
      continue
    }
    if (!fs.existsSync(path.join(dir, name))) {
      outOfStep.push(`${at}: no card catalog/${name}/index.json; the project publishes it with brew-action, or describe writes a derived one`)
      continue
    }
    if (!record) continue
    if (record.package !== kind) {
      problems.push(`catalog/${name}/index.json: package ${record.package}, the file is ${at}`)
      continue
    }
    if (version && record.tag !== `v${version}`) {
      outOfStep.push(`catalog/${name}/index.json: the card is of ${record.tag}, ${at} is at ${version}; publish ${name} v${version} again (its Hubs workflow by hand), or describe writes a derived card of it`)
      continue
    }
    const facts = cardFacts(text, kind)
    if (!facts.platforms.length) problems.push(`${at}: ${NO_PLATFORMS}`)
    for (const k of FACTS) {
      if (!isDeepStrictEqual(record[k], facts[k])) problems.push(`catalog/${name}/index.json: ${k} ${JSON.stringify(record[k] ?? null)}, ${at} says ${JSON.stringify(facts[k])}`)
    }
    const { service } = factsOf(text, kind, name)
    if ((record.service !== null) !== service) problems.push(`catalog/${name}/index.json: service ${JSON.stringify(record.service)}, ${at} ${service ? 'has' : 'has no'} service block`)
  }

  // ownership.yml: every name with records has its line, and every record
  // names the line's repository; a line without records is a reservation.
  // describe (lenient) writes the lines of what it describes, and names a
  // package it left without one. The file is always there: an empty one
  // holds no names
  const ownership = path.join(root, OWNERSHIP)
  if (!fs.existsSync(ownership)) problems.push(MISSING)
  else if (!fs.lstatSync(ownership).isFile()) problems.push(`${OWNERSHIP}: not a file; ${MISSING}`)
  else {
    const { entries, problems: grammar } = parseOwnership(fs.readFileSync(ownership, 'utf8'), { isName: isPackageName })
    problems.push(...grammar)
    if (!grammar.length) {
      const unlined = new Set([...owned.keys()].filter((n) => !entries.has(n)).map(noLine))
      for (const p of checkRecords(entries, owned)) (unlined.has(p) ? outOfStep : problems).push(p)
    }
  }

  // cue: the files of versions against #BrewVersion, the records against
  // #BrewRecord, one run each
  for (const [files, definition] of [[forVersion, '#BrewVersion'], [forCue, '#BrewRecord']]) {
    if (!files.length) continue
    let bin = null
    try {
      bin = await cue()
    } catch (err) {
      problems.push(`cue: ${err.message}`)
    }
    if (!bin) continue
    try {
      const lines = vetFiles(bin, files, definition)
      if (lines.length) problems.push(lines.join('\n'))
    } catch (err) {
      if (!(err instanceof CueError)) throw err
      problems.push(`cue: ${err.message}`)
    }
  }
  return { count, problems, warnings, outOfStep: lenient ? outOfStep : [] }
}
