// link: the link the tap gives the other showcases about a package, #BrewRef
// of the contract, and the links of the other channels a published record
// keeps as neighbors.
//
//   { type: "brew", showcase, name, tag, package, service }
//
// Facts only: the tap the channel publishes into (catalog-repository), the
// name there, the version, the kind of the package and whether it runs a
// service. Hugs makes the page and the commands of every neighbour from
// them and the site of its showcase in the lock of the family. The facts
// come from the inputs and from .goreleaser.yml at the tag (its brews or
// homebrew_casks entry of the name), never from the tap. link --hub prints
// the links of every package of a working copy of the tap, from its records.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { checkName, compareVersions, isPrerelease, KINDS, parseVersion, REPOSITORY, UsageError } from './package.mjs'
import { isCard, parseRecord, RECORD_FILE, ROOT, TYPE } from './record.mjs'
import { latestStable, releaseMark } from './source.mjs'

// CHANNEL is the type of the tap among the links.
export const CHANNEL = TYPE

// TYPES are the types of showcases, in the order of the contract: the order
// of the neighbours in a record.
export const TYPES = ['install', 'brew', 'vanity', 'skills', 'changelog']

// ---------------------------------------------------------------- .goreleaser.yml

// The few lines of YAML a GoReleaser configuration writes its Homebrew
// entries with: a top-level sequence of mappings, plain, quoted and block
// scalars. Anything else (flow sequences of mappings, anchors) reads as no
// entry: a fact that can't be read is left out, never guessed.

const indentOf = (l) => /^ */.exec(l)[0].length
const blank = (l) => /^\s*(#.*)?$/.test(l)

function scalar(rest) {
  const s = rest.trim()
  if (s.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'\s*(#.*)?$/.exec(s)
    return m ? m[1].replace(/''/g, "'") : null
  }
  if (s.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"\s*(#.*)?$/.exec(s)
    if (!m) return null
    try {
      return JSON.parse(`"${m[1]}"`)
    } catch {
      return null
    }
  }
  if (/^[[{&*!|>]/.test(s)) return null
  return s.replace(/\s+#.*$/, '')
}

// mapping reads the keys of a block mapping at one indentation: key → the
// scalar, the text of a block scalar, or true for a nested block.
function mapping(lines, at) {
  const out = {}
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (blank(l) || indentOf(l) !== at) continue
    const m = /^ *([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(l)
    if (!m) continue
    const rest = (m[2] ?? '').replace(/^#.*$/, '').trim()
    const body = []
    let j = i + 1
    while (j < lines.length && (blank(lines[j]) || indentOf(lines[j]) > at)) body.push(lines[j++])
    if (/^[|>][-+]?$/.test(rest)) {
      const deep = body.filter((x) => x.trim()).map(indentOf)
      const cut = deep.length ? Math.min(...deep) : 0
      const text = body.map((x) => x.slice(cut)).join('\n').replace(/\s+$/, '')
      out[m[1]] = rest.startsWith('>') ? text.replace(/([^\n])\n(?=[^\n ])/g, '$1 ') : text
    } else if (rest === '') out[m[1]] = body.some((x) => !blank(x)) ? true : null
    else out[m[1]] = scalar(rest)
    i = j - 1
  }
  return out
}

// goreleaserEntries reads project_name and the entries of a top-level
// sequence (brews, homebrew_casks) of a GoReleaser configuration.
export function goreleaserEntries(text, section) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n')
  const top = mapping(lines, 0)
  const project = typeof top.project_name === 'string' ? top.project_name : null
  const start = lines.findIndex((l) => new RegExp(`^${section}:\\s*(#.*)?$`).test(l))
  if (start < 0) return { project, entries: [] }
  const block = []
  for (let i = start + 1; i < lines.length && (blank(lines[i]) || indentOf(lines[i]) > 0 || /^- /.test(lines[i])); i++) block.push(lines[i])
  const first = block.find((l) => /^ *- /.test(l))
  if (!first) return { project, entries: [] }
  const dash = indentOf(first)
  const items = []
  for (const l of block) {
    if (!blank(l) && indentOf(l) === dash && /^ *- /.test(l)) items.push([l.replace(/^( *)- /, '$1  ')])
    else if (items.length) items.at(-1).push(l)
  }
  return { project, entries: items.map((it) => mapping(it, dash + 2)) }
}

// template resolves {{ .ProjectName }}; any other template leaves null.
const template = (s, project) => {
  if (typeof s !== 'string') return null
  const out = s.replace(/\{\{-?\s*\.ProjectName\s*-?\}\}/g, project ?? '{{')
  return out.includes('{{') ? null : out
}

// goreleaserFacts are the facts of the entry of a package in .goreleaser.yml:
// { found, service, caveats }; found false without an entry of the name.
export function goreleaserFacts(text, { kind, name, repository }) {
  const section = kind === 'formula' ? 'brews' : 'homebrew_casks'
  const { project: declared, entries } = goreleaserEntries(text, section)
  const project = declared ?? repository?.split('/')[1] ?? null
  const entry = entries.find((e) => (e.name === undefined ? project : template(e.name, project)) === name)
  if (!entry) return { found: false }
  const service = kind === 'formula' && entry.service !== undefined && entry.service !== null && entry.service !== ''
  return { found: true, service, caveats: typeof entry.caveats === 'string' ? template(entry.caveats, project) : null }
}

// ---------------------------------------------------------------- the link

// refOf is the link of a package in a tap: #BrewRef, in the order of the
// contract. service is whether it runs a service; a Cask never does.
export function refOf({ catalog, name, tag, kind, service }) {
  if (!REPOSITORY.test(catalog || '')) throw new UsageError(`catalog-repository ${catalog || '(none)'} is not owner/name`)
  if (!KINDS[kind]) throw new UsageError(`kind ${JSON.stringify(kind ?? null)}: formula or cask`)
  return { type: CHANNEL, showcase: catalog, name: checkName(name), tag: tag ?? null, package: kind, service: kind === 'formula' && service === true }
}

// link answers the step and the command link for a package: { link, reason,
// note }; link null is "no link" (an empty output, no file), with the
// reason. opts: catalog, repository, name, kind, tag (empty: the latest
// stable release), cwd. deps: sourceClient ({ rest }).
export async function link(opts, deps = {}) {
  const { catalog, repository, kind } = opts
  let tag = opts.tag
  if (!REPOSITORY.test(catalog || '')) throw new UsageError(`catalog-repository ${catalog || '(none)'} is not owner/name: name the tap the channel publishes into`)
  if (!REPOSITORY.test(repository || '')) throw new UsageError(`the repository ${repository || '(none)'} is not owner/name`)
  if (!KINDS[kind]) throw new UsageError('one of the inputs formula or cask is required, as for publish')
  const name = checkName(opts.name)
  const rest = deps.sourceClient.rest
  if (!tag) {
    tag = await latestStable(rest, repository)
    if (!tag) return { link: null, reason: `${repository} has no stable vX.Y.Z release` }
  }
  if (isPrerelease(tag)) return { link: null, reason: `${tag} is a prerelease: the tap publishes stable releases only` }
  if (!parseVersion(tag)) throw new UsageError(`tag ${tag}: release tags look like vX.Y.Z`)
  // a GitHub release marked a draft or a prerelease is not published to the
  // tap, so no link either; a tag without a release is judged by its form
  const mark = await releaseMark(rest, repository, tag)
  if (mark) return { link: null, reason: `the release ${tag} is marked a ${mark}: the tap publishes stable releases only` }
  const repo = await rest('GET', `/repos/${repository}`)
  if (!repo) return { link: null, reason: `${repository} is not readable with the github-token` }
  if (repo.private || (repo.visibility && repo.visibility !== 'public')) return { link: null, reason: `${repository} is not public: its links stay out of the neighbours' records` }
  const at = join(opts.cwd || process.cwd(), '.goreleaser.yml')
  const alt = join(opts.cwd || process.cwd(), '.goreleaser.yaml')
  const file = existsSync(at) ? at : existsSync(alt) ? alt : null
  let facts = { found: false }
  if (file) facts = goreleaserFacts(readFileSync(file, 'utf8'), { kind, name, repository: repo.full_name || repository })
  // a service not known to be one is none: the link says false
  const service = kind === 'formula' && facts.found && facts.service === true
  let note = null
  if (kind === 'formula' && !facts.found) note = file ? `${file.split('/').pop()} has no brews entry ${name}: service is false` : 'no .goreleaser.yml at the tag: service is false'
  return { link: refOf({ catalog, name, tag, kind, service }), reason: null, note }
}

// ---------------------------------------------------------------- link --hub

// REVOKED reads the sign of a revoked package (CONTRACT.md 4, revoke): a
// disable! or deprecate! whose because: is a string starting with revoked.
// the call may go on over lines that end with a comma
// (or in brackets, over as many lines as it takes)
export const REVOKED = /^[ \t]*(disable|deprecate)!(?:\s*\([^)]*?\bbecause:\s*(["'])revoked\b|(?:[ \t(][^\n]*?,[ \t]*\n)*[^\n]*?\bbecause:\s*(["'])revoked\b)/m

export const isRevoked = (text) => REVOKED.test(String(text).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))

// hubLinks prints the links of every package of a working copy of the tap,
// keyed by repository_id, each #BrewRef with the repository beside it, by
// which a reader without the id finds it: cards of this contract only,
// revoked packages and private sources left out (the tap holds none: a
// record is only written for a repository its token reads, so it is not
// checked again here). One link per repository: when several packages share
// one, the link is the main package's, the one named as the repository
// (case aside), else the one with the newest tag, else the first by name; a
// note names the others. catalog is the tap the working copy is of. Returns
// { links, notes }.
export function hubLinks(dir, { catalog } = {}) {
  const root = join(dir, ROOT)
  if (!existsSync(dir)) throw new UsageError(`--hub ${dir}: no such directory`)
  if (!REPOSITORY.test(catalog || '')) throw new UsageError(`--catalog ${catalog || '(none)'}: name the tap the working copy is of, owner/name`)
  const notes = []
  const by = new Map()
  for (const name of existsSync(root) ? readdirSync(root).sort() : []) {
    const record = parseRecord(existsSync(join(root, name, RECORD_FILE)) ? readFileSync(join(root, name, RECORD_FILE)) : null)
    if (!record) continue
    if (!isCard(record)) {
      notes.push(`${name}: not a card of contract 1, left out`)
      continue
    }
    const kind = record.package
    const pkg = join(dir, KINDS[kind]?.dir ?? 'Formula', `${name}.rb`)
    if (!KINDS[kind] || !existsSync(pkg)) {
      notes.push(`${name}: no package file ${KINDS[kind]?.dir ?? '?'}/${name}.rb, left out`)
      continue
    }
    if (isRevoked(readFileSync(pkg, 'utf8'))) {
      notes.push(`${name}: revoked, left out`)
      continue
    }
    const ref = refOf({ catalog, name, tag: record.tag, kind, service: record.service !== null })
    const id = String(record.repository_id)
    if (!by.has(id)) by.set(id, [])
    by.get(id).push({ entry: { repository: record.repository, ...ref }, tag: parseVersion(record.tag) ? record.tag : null })
  }
  const links = {}
  for (const [id, all] of [...by].sort(([a], [b]) => Number(a) - Number(b))) {
    const main = mainOf(all)
    if (all.length > 1) {
      const others = all.filter((x) => x !== main).map((x) => x.entry.name)
      notes.push(`${main.entry.repository}: ${main.entry.name} and ${others.join(', ')} share the repository; the link is ${main.entry.name}'s, ${others.join(', ')} left out`)
    }
    links[id] = main.entry
  }
  return { links, notes }
}

// mainOf picks the main package of one repository (hubLinks): the one named
// as the repository, case aside; else the newest tag; else the first by name.
function mainOf(all) {
  const named = all.find((x) => x.entry.name.toLowerCase() === String(x.entry.repository).split('/')[1]?.toLowerCase())
  if (named) return named
  return [...all].sort((a, b) => {
    if (a.tag && b.tag) {
      const c = compareVersions(b.tag, a.tag)
      if (c) return c
    } else if (a.tag || b.tag) return a.tag ? -1 : 1
    return a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : 0
  })[0]
}

// ---------------------------------------------------------------- neighbors

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const order = (n) => [TYPES.indexOf(n.type), String(n.showcase)]

// neighborsOf reads the input links of publish: the JSON list of the links
// of every channel of the release (#Neighbor each). The link into the tap
// itself goes, silently; two links of one type into one showcase, and a
// link that is not an object, are errors, and a link of an unknown form is
// cue's to name (vetNeighbors). What stays is sorted by the order of the
// types, then by showcase. Empty: no neighbours, with a warning. catalog is
// the tap. Returns { neighbors, warnings, errors }.
export function neighborsOf(input, { catalog } = {}) {
  const warnings = []
  const errors = []
  const text = typeof input === 'string' ? input.trim() : ''
  if (!text) return { neighbors: [], warnings: ['links: none given; the record has no neighbours'], errors }
  let all
  try {
    all = JSON.parse(text)
  } catch {
    return { neighbors: [], warnings, errors: ['links: the input is not JSON; it is the list of the links of the release, jq -s . .hub-links/*.json'] }
  }
  if (!Array.isArray(all)) return { neighbors: [], warnings, errors: ['links: the input is not a JSON list; it is the list of the links of the release, jq -s . .hub-links/*.json'] }
  const own = String(catalog ?? '').toLowerCase()
  const seen = new Map()
  const kept = []
  all.forEach((l, i) => {
    if (!isObject(l)) {
      errors.push(`links[${i}]: not an object, a link of the contract`)
      return
    }
    // the link into this very tap: the record is the tap's own
    if (typeof l.showcase === 'string' && l.showcase.toLowerCase() === own) return
    const pair = `${l.type} ${typeof l.showcase === 'string' ? l.showcase.toLowerCase() : l.showcase}`
    if (seen.has(pair)) {
      errors.push(`links[${i}]: a second link of ${l.type} into ${l.showcase} (the first is links[${seen.get(pair)}]); a record keeps one link of a type into a showcase`)
      return
    }
    seen.set(pair, i)
    kept.push(l)
  })
  kept.sort((a, b) => {
    const [ta, sa] = order(a)
    const [tb, sb] = order(b)
    return ta - tb || (sa < sb ? -1 : sa > sb ? 1 : 0)
  })
  return { neighbors: kept, warnings, errors }
}
