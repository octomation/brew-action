// link (CONTRACT.md 4): the thin link the tap gives
// its neighbours about a package, and the neighbours' links a published
// record keeps as neighbors.
//
//   { url, install: [{ id: "brew", command }], name, service, service_url }
//
// url is the card of the package in the tap's catalog, by the public rule of
// its addresses (SITES); install is the brew command; the facts come from
// the inputs and from .goreleaser.yml at the tag (its brews or
// homebrew_casks entry of the name), never from the tap. link --hub prints
// the links of every package of a working copy of the tap, from its records.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { SERVICE_URL } from './channel.mjs'
import { isHttpsUrl, isLine } from './core.mjs'
import { checkName, compareVersions, installCommand, isPrerelease, KINDS, parseVersion, REPOSITORY, UsageError } from './package.mjs'
import { parseRecord, RECORD_FILE, ROOT } from './record.mjs'
import { latestStable, releaseMark } from './source.mjs'

// SITES is the public rule of the card addresses: the catalog built from a
// tap shows the package <name> at <site><name>/. A tap not listed here has
// no known catalog, and link gives no link for it.
export const SITES = { 'octolab/homebrew-tap': 'https://brew.octolab.org/' }

export const cardUrl = (catalog, name) => (SITES[String(catalog).toLowerCase()] ? `${SITES[String(catalog).toLowerCase()]}${name}/` : null)

// CHANNEL is the key of the tap in links and in neighbors.
export const CHANNEL = 'brew'

// NEIGHBORS are the neighbours the tap's catalog shows and the fields it
// takes from each; the facts of each producer are checked by FACTS.
export const NEIGHBORS = {
  install: ['url', 'install', 'since'],
  skills: ['url', 'skills'],
  vanity: ['url', 'install'],
  changelog: ['url', 'slogan'],
}

// COMMAND_IDS is the open list of command ids the hubs know: a command of
// another id is skipped without a word.
export const COMMAND_IDS = ['brew', 'curl', 'go-install', 'go-get', 'claude', 'codex', 'skills', 'binary']
// a stable tag without leading zeros, as #Tag of the schema reads one
const STABLE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const SKILL = /^[a-z0-9]+(-[a-z0-9]+)*$/
const PLATFORM = /^[a-z0-9]+\/[a-z0-9_]+$/
const PACKAGE_NAME = /^[a-z0-9]+([.@+-][a-z0-9]+)*$/
const runes = (s) => [...s].length
const distinct = (v) => new Set(v).size === v.length

// FACTS check one fact each: true keeps it, false drops it with a warning.
// A skill name stays within the 64 characters the schema allows.
export const FACTS = {
  since: (v) => typeof v === 'string' && STABLE.test(v),
  platforms: (v) => Array.isArray(v) && v.length > 0 && v.every((p) => typeof p === 'string' && PLATFORM.test(p)) && distinct(v),
  skills: (v) => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && SKILL.test(s) && s.length <= 64) && distinct(v),
  name: (v) => typeof v === 'string' && PACKAGE_NAME.test(v),
  service: (v) => typeof v === 'boolean',
  service_url: (v) => isLine(v) && runes(v) <= 512,
  slogan: (v) => isLine(v) && runes(v) <= 48 && !/(^|[^.])\.$/.test(v),
}

const isUrl = (v) => isHttpsUrl(v) && v.length <= 2048
const isCommand = (v) => isLine(v) && runes(v) <= 512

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

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ---------------------------------------------------------------- the link

// linkOf builds the link of a package from what is known of it; a fact that
// is not known stays out.
export function linkOf({ catalog, name, kind, service, serviceUrl }) {
  const url = cardUrl(catalog, name)
  if (!url) return null
  const link = { url, install: [{ id: 'brew', command: installCommand(kind, name, catalog) }], name }
  if (typeof service === 'boolean') link.service = service
  if (service !== false && serviceUrl) link.service_url = serviceUrl
  return link
}

// link answers the step and the command link for a package: { link, reason };
// link null is "no link" (an empty output, no file), with the reason. opts:
// catalog, repository, name, kind, file (the formula or cask input), tag
// (empty: the latest stable release), serviceUrl, cwd. deps: sourceClient
// ({ rest }).
export async function link(opts, deps = {}) {
  const { catalog, repository, kind } = opts
  let tag = opts.tag
  if (!REPOSITORY.test(catalog || '')) throw new UsageError(`catalog-repository ${catalog || '(none)'} is not owner/name`)
  if (!REPOSITORY.test(repository || '')) throw new UsageError(`the repository ${repository || '(none)'} is not owner/name`)
  if (!KINDS[kind]) throw new UsageError('one of the inputs formula or cask is required, as for publish')
  const name = checkName(opts.name)
  if (opts.serviceUrl && !SERVICE_URL.test(opts.serviceUrl)) throw new UsageError(`service-url ${opts.serviceUrl} is not http://<name>.localhost:<port>/`)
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
  if (!cardUrl(catalog, name)) return { link: null, reason: `${catalog} has no catalog site this action knows: the card address is unknown` }
  const repo = await rest('GET', `/repos/${repository}`)
  if (!repo) return { link: null, reason: `${repository} is not readable with the github-token` }
  if (repo.private || (repo.visibility && repo.visibility !== 'public')) return { link: null, reason: `${repository} is not public: its links stay out of the neighbours' records` }
  const at = join(opts.cwd || process.cwd(), '.goreleaser.yml')
  const alt = join(opts.cwd || process.cwd(), '.goreleaser.yaml')
  const file = existsSync(at) ? at : existsSync(alt) ? alt : null
  let facts = { found: false }
  if (file) facts = goreleaserFacts(readFileSync(file, 'utf8'), { kind, name, repository: repo.full_name || repository })
  let service
  let serviceUrl = null
  if (kind === 'cask') service = false
  else if (facts.found) service = facts.service
  if (service !== false) {
    serviceUrl = opts.serviceUrl || null
    if (!serviceUrl && facts.caveats) serviceUrl = new RegExp(`http://${escapeRe(name)}\\.localhost:[1-9][0-9]{0,4}/`).exec(facts.caveats)?.[0] ?? null
    if (serviceUrl && !SERVICE_URL.test(serviceUrl)) serviceUrl = null
  }
  const note = file ? (facts.found ? null : `${file.split('/').pop()} has no ${kind === 'formula' ? 'brews' : 'homebrew_casks'} entry ${name}: the service facts are left out`) : 'no .goreleaser.yml at the tag: the service facts are left out'
  return { link: linkOf({ catalog, name, kind, service, serviceUrl }), reason: null, note }
}

// ---------------------------------------------------------------- link --hub

// REVOKED reads the sign of a revoked package (CONTRACT.md 4, revoke): a
// disable! or deprecate! whose because: is a string starting with revoked.
// the call may go on over lines that end with a comma
// (or in brackets, over as many lines as it takes)
export const REVOKED = /^[ \t]*(disable|deprecate)!(?:\s*\([^)]*?\bbecause:\s*(["'])revoked\b|(?:[ \t(][^\n]*?,[ \t]*\n)*[^\n]*?\bbecause:\s*(["'])revoked\b)/m

export const isRevoked = (text) => REVOKED.test(String(text).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))

// hubLinks prints the links of every package of a working copy of the tap,
// keyed by repository_id: records of schema 2 only (a record of
// schema 1 has no id), revoked packages and private sources left out (the
// tap holds none: a record is only written for a repository its token
// reads, so it is not checked again here). One link per repository: when
// several packages share one, the link is the main package's, the one
// named as the repository (case aside), else the one with the newest tag,
// else the first by name; a note names the others. Returns { links, notes }.
export function hubLinks(dir, { catalog = 'octolab/homebrew-tap' } = {}) {
  const root = join(dir, ROOT)
  if (!existsSync(dir)) throw new UsageError(`--hub ${dir}: no such directory`)
  const notes = []
  const by = new Map()
  for (const name of existsSync(root) ? readdirSync(root).sort() : []) {
    const record = parseRecord(existsSync(join(root, name, RECORD_FILE)) ? readFileSync(join(root, name, RECORD_FILE)) : null)
    if (!record) continue
    if (record.schema !== 2) {
      notes.push(`${name}: a record of schema ${record.schema} has no repository_id, left out`)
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
    const l = linkOf({ catalog, name, kind, service: record.service !== null, serviceUrl: record.service?.url ?? null })
    if (!l) throw new UsageError(`${catalog} has no catalog site this action knows: the card address is unknown`)
    const id = String(record.repository_id)
    if (!by.has(id)) by.set(id, [])
    by.get(id).push({ entry: { repository: record.repository, ...l }, tag: parseVersion(record.tag) ? record.tag : null })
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

// neighborsOf reads the input links of publish, by the rules every hub
// shares: only the neighbours the tap's catalog declares (its own channel
// and any other go silently); a link without a good url goes whole, with a
// warning; a command of an unknown id goes silently, a bad command of a
// known id with a warning; a bad fact goes alone, with a warning; then the
// link is cut to the fields declared for that neighbour, an unknown field
// going silently. Empty, not JSON or not an object: no neighbors and a
// warning. Returns { neighbors, warnings }: neighbors null when nothing is
// left.
export function neighborsOf(input) {
  const warnings = []
  const text = typeof input === 'string' ? input.trim() : ''
  if (!text) return { neighbors: null, warnings: ['links: none given; the record has no neighbors'] }
  let all
  try {
    all = JSON.parse(text)
  } catch {
    return { neighbors: null, warnings: ['links: the input is not JSON; the record has no neighbors'] }
  }
  if (all === null || typeof all !== 'object' || Array.isArray(all)) return { neighbors: null, warnings: ['links: the input is not a JSON object; the record has no neighbors'] }
  const out = {}
  for (const channel of Object.keys(NEIGHBORS)) {
    const l = all[channel]
    if (l === undefined) continue
    const at = `links.${channel}`
    if (l === null || typeof l !== 'object' || Array.isArray(l) || !isUrl(l.url)) {
      warnings.push(`${at}: no https url of one line and at most 2048 characters; the link is left out`)
      continue
    }
    const checked = { url: l.url }
    if (l.install !== undefined) {
      if (!Array.isArray(l.install)) warnings.push(`${at}.install: not a list; left out`)
      else {
        const good = []
        for (const c of l.install) {
          if (c === null || typeof c !== 'object' || Array.isArray(c) || typeof c.id !== 'string') {
            warnings.push(`${at}.install: a command without an id; left out`)
            continue
          }
          if (!COMMAND_IDS.includes(c.id)) continue
          if (!isCommand(c.command)) {
            warnings.push(`${at}.install: the ${c.id} command is not one line of at most 512 characters; left out`)
            continue
          }
          good.push({ id: c.id, command: c.command })
        }
        if (good.length) checked.install = good
      }
    }
    for (const [f, valid] of Object.entries(FACTS)) {
      if (l[f] === undefined) continue
      if (valid(l[f])) checked[f] = l[f]
      else warnings.push(`${at}.${f}: not a valid ${f}; left out`)
    }
    const kept = {}
    for (const f of NEIGHBORS[channel]) if (checked[f] !== undefined) kept[f] = checked[f]
    out[channel] = kept
  }
  return { neighbors: Object.keys(out).length ? out : null, warnings }
}
