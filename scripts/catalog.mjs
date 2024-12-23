// The check of the records of a tap (CONTRACT.md 7) as a function: what
// scripts/catalog-check.mjs runs on a tap's root, what describe runs on the
// working copy its commit would leave, before it writes, and what rewrite
// is followed by.
//
// - every record: cue vet -c -d '#Record' with the package's
//   schema/brew.cue, the card of schema 1; a card of schema 2, which
//   brew-action v0.2.0 to v0.2.2 wrote, and a record of v0.1.0 are refused
//   with the fix; any other schema above 1 passes as newer (#Newer);
// - every card: catalog/<name>/ holds index.json and exactly the files the
//   card names, its name is the directory's, its link is the one the rule
//   of addresses gives (address.mjs) in the tap of its url, every card of
//   one tap, and its facts are those of the package file;
// - history/<name>/<tag>.json: #Version, the repository of the card, the
//   file of the card's tag equal to the card, install the card's commands
//   for the version the package file holds and null for every other; a
//   published card without the file of its tag is a warning;
// - the package files: a package without a card, and a card behind its
//   package, are refusals; a revoked package (CONTRACT.md 13) keeps
//   neither a card nor a history.

import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { installOf, linkOf, tapOfSite } from './address.mjs'
import { cardFacts, factsOf, NO_PLATFORMS } from './channel.mjs'
import { CueError } from './cue.mjs'
import { HISTORY, notesOf } from './history.mjs'
import { isRevoked } from './link.mjs'
import { KINDS, NAME, packageVersion } from './package.mjs'
import { isCard, isNewer, isOldCard, rewriteCommand } from './record.mjs'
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

// the tap a card's link names: the site of its url, without <name>/
function tapOfLink(record, name) {
  const url = record?.link?.url
  const suffix = `${name}/`
  if (typeof url !== 'string' || !url.endsWith(suffix)) return null
  return tapOfSite(url.slice(0, -suffix.length))
}

// checkCatalog checks catalog/ under root: { count, problems, warnings }.
// cue is a function that returns the cue binary to run, called only when a
// record needs it. lenient keeps a package without a card and a card behind
// its package apart, in outOfStep, instead of among the problems: describe,
// whose filling may leave a package it could not describe, names them.
export async function checkCatalog(root, { cue, lenient = false }) {
  const dir = path.join(root, 'catalog')
  const problems = []
  const warnings = []
  const outOfStep = lenient ? [] : problems
  const forCue = []
  const records = new Map()
  // names whose history is not this package's to judge: a newer schema,
  // or a card to rewrite first
  const skipHistory = new Set()
  // the taps the links of the cards name: one tap, one catalog
  const taps = new Map()

  // the taps of the cards by name, for the install of their history
  const cardTaps = new Map()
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
  const old = []
  for (const name of names) {
    const file = path.join(dir, name, 'index.json')
    const rel = path.relative(root, file)
    if (!fs.existsSync(file)) {
      problems.push(`${path.relative(root, path.join(dir, name))}: no index.json`)
      continue
    }
    count++
    let record
    try {
      record = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (err) {
      problems.push(`${rel}: not JSON: ${err.message}`)
      continue
    }
    // a record of a schema newer than this package knows is passed as it
    // is (#Newer): its shape, its name included, is not this package's to know
    if (isNewer(record)) {
      skipHistory.add(name)
      forCue.push(file)
      continue
    }
    if (isOldCard(record)) {
      skipHistory.add(name)
      old.push({ rel, name })
      continue
    }
    if (record?.schema === 1 && !isCard(record)) {
      skipHistory.add(name)
      problems.push(`${rel}: a record of the form brew-action v0.1.0 wrote, which this version does not read: publish ${name} again, or describe writes a derived card in its place`)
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
    // the link: the one the rule of addresses gives in the tap of its url
    if (!NAME.test(name) || name.length > 100) {
      problems.push(`${rel}: the directory ${JSON.stringify(name)} is not a package name, kebab-case of at most 100 characters`)
      continue
    }
    if (!Object.hasOwn(KINDS, record.package)) continue
    const tap = tapOfLink(record, name)
    if (!tap) {
      problems.push(`${rel}: link.url ${JSON.stringify(record.link?.url ?? null)} is not the card of ${name} in the catalog of a tap this package knows`)
      continue
    }
    taps.set(tap, [...(taps.get(tap) ?? []), name])
    cardTaps.set(name, tap)
    const expected = linkOf({ catalog: tap, name, kind: record.package, service: record.service !== null && record.service !== undefined })
    if (!isDeepStrictEqual(record.link, expected)) problems.push(`${rel}: the link is not the one the rule of addresses gives for ${name} in ${tap}: ${JSON.stringify(expected)}; publish ${name} again, or rewrite the cards: ${rewriteCommand(tap)}`)
  }
  const tapGuess = taps.size === 1 ? [...taps.keys()][0] : null
  for (const { rel, name } of old) {
    problems.push(`${rel}: a card of schema 2, which brew-action v0.2.0 to v0.2.2 wrote; the card is schema 1 now, with its link and the facts of its package file: publish ${name} again, or rewrite the cards and the files of the history: ${rewriteCommand(tapGuess)}`)
  }
  if (taps.size > 1) problems.push(`the links of the cards are of ${taps.size} taps, and a tap has one catalog: ${[...taps].map(([t, n]) => `${t} (${n.join(', ')})`).join('; ')}`)

  // the package files: the version each holds, read before the history; a
  // root with Formula/ or Casks/ is a tap, and there a card goes with its
  // file; a root of cards alone (the stubs of a site) has none to judge by
  const tap = Object.values(KINDS).some((k) => isDir(path.join(root, k.dir)))
  const held = new Map()
  for (const kind of Object.keys(KINDS)) {
    const kdir = path.join(root, KINDS[kind].dir)
    for (const f of fs.existsSync(kdir) ? fs.readdirSync(kdir).filter((x) => x.endsWith('.rb')).sort() : []) {
      const text = fs.readFileSync(path.join(kdir, f), 'utf8')
      held.set(f.slice(0, -3), { kind, f, text, version: packageVersion(text) })
    }
  }

  // the history: every file of a version passes #Version, is of the
  // repository of its card, and the file of the card's tag equals the
  // card; install is the card's for the version the package file holds and
  // null for every other; a card without the file of its tag is a warning
  const hroot = path.join(root, HISTORY)
  const forVersion = []
  for (const name of entries(hroot, HISTORY)) {
    if (skipHistory.has(name)) continue
    const record = records.get(name)
    if (!record) problems.push(`${HISTORY}/${name}/: no card catalog/${name}/index.json of schema 1; a revocation removes both`)
    const version = held.get(name)?.version
    for (const f of fs.readdirSync(path.join(hroot, name)).sort()) {
      const rel = `${HISTORY}/${name}/${f}`
      if (!f.endsWith('.json')) {
        problems.push(`${rel}: not a file of a version, <tag>.json`)
        continue
      }
      let v
      try {
        v = JSON.parse(fs.readFileSync(path.join(hroot, name, f), 'utf8'))
      } catch (err) {
        problems.push(`${rel}: not JSON: ${err.message}`)
        continue
      }
      forVersion.push(path.join(hroot, name, f))
      if (v?.tag !== f.slice(0, -5)) problems.push(`${rel}: its tag is ${JSON.stringify(v?.tag)}, the file name ${f}`)
      if (record && v?.repository_id !== record.repository_id) problems.push(`${rel}: repository_id ${v?.repository_id}, the record's ${record.repository_id}`)
      if (record && v?.tag === record.tag) {
        // the common part and the channel's field; listed_at is the
        // file's own, notes are the record's neighbors.changelog
        const pairs = [['repository_id'], ['tag'], ['sha'], ['published_at'], ['slogan'], ['links', 'release'], ['profile'], ['publisher'], ['package']]
        for (const k of pairs) {
          const a = k.reduce((o, x) => o?.[x], v)
          const b = k.reduce((o, x) => o?.[x], record)
          // absent on both sides is no difference; on one side only, it is
          if (JSON.stringify(a) !== JSON.stringify(b)) problems.push(`${rel}: ${k.join('.')} ${JSON.stringify(a)}, the record's ${JSON.stringify(b)}`)
        }
        const want = notesOf(record.neighbors) ?? undefined
        if (JSON.stringify(v?.notes) !== JSON.stringify(want)) problems.push(`${rel}: notes ${JSON.stringify(v?.notes)}, the record's neighbors.changelog ${JSON.stringify(want)}`)
      }
      // install, always: null, or exactly the command of the rule of
      // addresses for the card's kind, name and tap; with the package file,
      // that command for the version it holds and the card's tag, null for
      // every other (a missing install is #Version's to name)
      if (record && v && typeof v === 'object' && 'install' in v) {
        const allowed = cardTaps.has(name) ? installOf(record.package, name, cardTaps.get(name)) : null
        const current = held.has(name) && version !== null && version !== undefined && v.tag === `v${version}`
        if (v.install !== null && allowed === null) {
          problems.push(`${rel}: install ${JSON.stringify(v.install)}, but the card's link names no tap this package knows: null`)
        } else if (v.install !== null && !isDeepStrictEqual(v.install, allowed)) {
          problems.push(`${rel}: install ${JSON.stringify(v.install)}, neither null nor ${JSON.stringify(allowed)}, the command of the rule of addresses for ${name}`)
        } else if (held.has(name) && current && record.tag === v.tag && v.install === null) {
          problems.push(`${rel}: install null, the card's ${JSON.stringify(record.link?.install ?? null)}: the tap installs ${v.tag}`)
        } else if (held.has(name) && !current && v.install !== null) {
          problems.push(`${rel}: install ${JSON.stringify(v.install)}, but the tap holds v${version} and Homebrew installs only that: null`)
        }
      }
    }
  }
  for (const [name, record] of records) {
    if (tap && !held.has(name)) problems.push(`catalog/${name}/index.json: no Formula/${name}.rb or Casks/${name}.rb; a card goes with its package file, and a revocation keeps the file with the sign`)
    if (record.profile === 'published' && typeof record.tag === 'string' && !fs.existsSync(path.join(hroot, name, `${record.tag}.json`))) {
      warnings.push(`catalog/${name}/index.json: version ${record.tag} has no file ${HISTORY}/${name}/${record.tag}.json; a publication on the new pin writes it`)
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

  // cue: the files of versions against #Version, the records against
  // #Record, one run each
  for (const [files, definition] of [[forVersion, '#Version'], [forCue, '#Record']]) {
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
