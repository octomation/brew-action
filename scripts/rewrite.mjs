// brew-action rewrite: the cards and the files of the history of a working
// copy of a tap in the form of this version, in place, without the
// network. A card of schema 2, the form brew-action v0.2.0 to v0.2.2 wrote,
// becomes schema 1 with the facts of its package file and its link, by the
// rule of addresses of --catalog; a card of schema 1 gets them again; each
// history/<name>/<tag>.json gets install, the card's commands for the
// version the package file holds and null for every other. Every other
// field and every other file stay as they are: the Formulae and the Casks
// byte for byte, the publisher and the profile of a card too.
//
//   brew-action rewrite --hub DIR [--catalog OWNER/NAME]
//
// A card whose tag is not the version of its package file is left as it
// is, named in the problems: its facts would not be of its tag; publish it
// again, or describe writes a derived card. So is a record of v0.1.0 or of a
// newer schema, a card of another name than its directory, a directory that
// is not a package name, and anything that is not a regular file or a
// directory: rewrite follows no symbolic link, so it writes nothing outside
// DIR. Run the check of the tap after it: rewrite writes the form, the
// check judges the tap.

import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { checkTap, linkOf, siteOf, SITES, versionInstallOf } from './address.mjs'
import { cardFacts, NO_PLATFORMS } from './channel.mjs'
import { HISTORY, withInstall } from './history.mjs'
import { KINDS, NAME, packageVersion, UsageError } from './package.mjs'
import { canonical, cardOf, isCard, isNewer, isOldCard, RECORD_FILE, recordDir, ROOT } from './record.mjs'

const VERSION_NAME = /^(v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?)\.json$/

const readJson = (file) => {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

// what a path of the tap is, never following a link: 'file', 'dir',
// 'none', or 'other' (a symbolic link, a device…)
const kindOf = (file) => {
  let st
  try {
    st = lstatSync(file)
  } catch {
    return 'none'
  }
  return st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other'
}
const validName = (name) => NAME.test(name) && name.length <= 100

// rewriteTap rewrites the working copy of a tap at dir: { rewritten,
// problems }, the paths it wrote from the root, and one line for each file
// it left.
export function rewriteTap({ dir, catalog = 'octolab/homebrew-tap' }) {
  checkTap(catalog)
  if (!siteOf(catalog)) throw new UsageError(`--catalog ${catalog}: no catalog site this action knows, and a card carries its link to it; the taps with a site are ${Object.keys(SITES).join(', ')}`)
  const root = kindOf(dir)
  if (root === 'other' && lstatSync(dir).isSymbolicLink()) throw new UsageError(`--hub ${dir}: a symbolic link, which rewrite does not follow; give the directory of the working copy of the tap`)
  if (root !== 'dir') throw new UsageError(`--hub ${dir}: no such directory; rewrite runs on a working copy of the tap`)
  const rewritten = []
  const problems = []
  const write = (rel, value) => {
    const file = join(dir, rel)
    const bytes = canonical(value)
    if (readFileSync(file, 'utf8') === bytes) return
    writeFileSync(file, bytes)
    rewritten.push(rel)
  }
  // the directories of names under base, each a real directory of a
  // package name; anything else is named and left
  const dirs = (base) => {
    const k = kindOf(join(dir, base))
    if (k === 'none') return []
    if (k !== 'dir') {
      problems.push(`${base}: not a directory; left as it is`)
      return []
    }
    const out = []
    for (const e of readdirSync(join(dir, base)).sort()) {
      const k = kindOf(join(dir, base, e))
      if (k !== 'dir') problems.push(`${base}/${e}: not a directory; left as it is`)
      else if (!validName(e)) problems.push(`${base}/${e}/: not a package name; left as it is`)
      else out.push(e)
    }
    return out
  }
  // a file to rewrite: a regular file, or a problem when it is anything else
  const regular = (rel) => {
    const k = kindOf(join(dir, rel))
    if (k === 'file') return true
    if (k !== 'none') problems.push(`${rel}: not a regular file; left as it is`)
    return false
  }

  // the package files: the kind and the version of each name
  const held = new Map()
  for (const kind of Object.keys(KINDS)) {
    const base = KINDS[kind].dir
    if (kindOf(join(dir, base)) !== 'dir') continue
    for (const f of readdirSync(join(dir, base)).sort()) {
      if (!f.endsWith('.rb') || kindOf(join(dir, base, f)) !== 'file') continue
      const name = f.slice(0, -3)
      if (held.has(name)) held.set(name, null)
      else {
        const text = readFileSync(join(dir, base, f), 'utf8')
        held.set(name, { kind, text, version: packageVersion(text) })
      }
    }
  }

  // the cards: the names whose history follows, with their kind and the
  // version the tap installs
  const cards = new Map()
  for (const name of dirs(ROOT)) {
    const rel = `${recordDir(name)}/${RECORD_FILE}`
    if (!regular(rel)) continue
    const record = readJson(join(dir, rel))
    const pkg = held.get(name)
    if (!record) problems.push(`${rel}: not a JSON object; left as it is`)
    else if (isNewer(record)) problems.push(`${rel}: schema ${JSON.stringify(record.schema)}, newer than this version knows; left as it is`)
    else if (!isCard(record) && !isOldCard(record)) problems.push(`${rel}: not a card of schema 1 or 2, such as a record of brew-action v0.1.0, with no core to keep; left as it is: publish ${name} again, or describe writes a derived card`)
    else if (record.project?.name !== name) problems.push(`${rel}: the card of ${JSON.stringify(record.project?.name ?? null)} in the directory of ${name}; left as it is`)
    else if (!Object.hasOwn(KINDS, record.package)) problems.push(`${rel}: package ${JSON.stringify(record.package ?? null)}; left as it is`)
    else if (!pkg || pkg.kind !== record.package) problems.push(`${rel}: no ${KINDS[record.package].dir}/${name}.rb${pkg === null ? ', or both a Formula and a Cask' : ''}; left as it is`)
    else if (record.tag !== `v${pkg.version}`) problems.push(`${rel}: the card is of ${record.tag}, ${KINDS[pkg.kind].dir}/${name}.rb is at ${pkg.version}, and the facts of the card are those of its tag; left as it is: publish ${name} v${pkg.version} again, or describe writes a derived card`)
    else if (!cardFacts(pkg.text, pkg.kind).platforms.length) problems.push(`${rel}: ${KINDS[pkg.kind].dir}/${name}.rb: ${NO_PLATFORMS}; left as it is`)
    else {
      const link = linkOf({ catalog, name, kind: pkg.kind, service: record.service !== null && record.service !== undefined })
      write(rel, cardOf(record, cardFacts(pkg.text, pkg.kind), link))
      cards.set(name, { kind: pkg.kind, current: record.tag })
    }
  }

  // the files of the history: the card's install for the version the tap
  // installs, null for every other
  for (const name of dirs(HISTORY)) {
    const card = cards.get(name)
    for (const f of readdirSync(join(dir, HISTORY, name)).sort()) {
      const m = VERSION_NAME.exec(f)
      if (!m) continue
      const rel = `${HISTORY}/${name}/${f}`
      if (!regular(rel)) continue
      if (!card) {
        problems.push(`${rel}: no card of ${name} this run wrote; left as it is`)
        continue
      }
      const v = readJson(join(dir, rel))
      if (!v || v.tag !== m[1]) {
        problems.push(`${rel}: not the file of version ${m[1]}; left as it is`)
        continue
      }
      write(rel, withInstall(v, versionInstallOf({ catalog, name, kind: card.kind, current: m[1] === card.current })))
    }
  }
  return { rewritten, problems }
}

