// The record of a package in the tap, the card catalog/<name>/index.json
// with thumb.png and icon.svg next to it, schema 1 (CONTRACT.md 1, 2): the
// core the hubs share with project.name, the fields of the channel package
// and service, the facts of the package file and the card's own link.
// schema/brew.cue is the contract; this file only writes it, and the commit
// and the tag of a publication.

import { isDeepStrictEqual } from 'node:util'

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const MEDIA = ['thumb.png', 'icon.svg']
// the schema the action writes and reads, the one number of the card of
// every hub
export const SCHEMA_VERSION = 1
// the same card without its link and its facts, as brew-action v0.2.0 to
// v0.2.2 wrote it: schema 2, by that publisher. The check refuses it with
// the fix; a number above 1 by anyone else is a newer schema, passed.
export const OLD_SCHEMA = 2
const OLD_PUBLISHER = /^octomation\/brew-action@v0\.2\.[0-2]$/
export const isOldCard = (record) => record?.schema === OLD_SCHEMA && OLD_PUBLISHER.test(record?.publisher ?? '')
export const isNewer = (record) => Number.isInteger(record?.schema) && record.schema > SCHEMA_VERSION && !isOldCard(record)
// isCard tells a card of this schema from anything else: the record of
// v0.1.0, which was schema 1 too, has no project.
export const isCard = (record) => record?.schema === SCHEMA_VERSION && record?.project !== null && typeof record?.project === 'object'

// rewriteCommand is the command that rewrites the cards and the files of
// the history of a tap in the form of this version, in place: --catalog
// only for a tap the links name that is not the default, a command to run
// as it is, never one with a blank to fill.
export const rewriteCommand = (catalog) => `brew-action rewrite --hub .${catalog && catalog !== 'octolab/homebrew-tap' ? ` --catalog ${catalog}` : ''}`

export const recordDir = (name) => `${ROOT}/${name}`
export const recordPath = (name) => `${recordDir(name)}/${RECORD_FILE}`

// releaseTag is the tap's tag of a publication: <name>--vX.Y.Z.
export const releaseTag = (name, tag) => `${name}--v${String(tag).replace(/^v/, '')}`

// PUBLISHER is the repository of the action: the Publisher trailer and the
// publisher of a record are PUBLISHER@vX.Y.Z.
export const PUBLISHER = 'octomation/brew-action'
export const publisherOf = (version) => `${PUBLISHER}@v${version}`

// recordOf builds a card in the order of the schema. core is the block of
// core.mjs for the tap (without project.name), pkg formula or cask, facts
// the facts of the package file (cardFacts of channel.mjs), link the link
// of the card (linkOf of address.mjs).
export function recordOf({ profile, publisher, name, core, pkg, service, facts, link, neighbors = null }) {
  const { title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license } = core.project
  return cardOf({
    profile,
    publisher,
    repository_id: core.repository_id,
    repository: core.repository,
    tag: core.tag,
    sha: core.sha,
    published_at: core.published_at,
    slogan: core.slogan,
    links: { release: core.links.release },
    project: { name, title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license },
    thumb: core.thumb,
    icon: core.icon,
    neighbors,
    package: pkg,
    service: service ? { url: service.url ?? null, open: service.open ?? null } : null,
  }, facts, link)
}

// cardOf is a card from the fields of a record, the facts of its package
// file and its link, every key in the order of the schema: what publish
// writes, and what rewrite makes of a card of brew-action v0.2.0 to v0.2.2.
export function cardOf(r, facts, link) {
  return {
    schema: SCHEMA_VERSION,
    profile: r.profile,
    publisher: r.publisher,
    repository_id: r.repository_id,
    repository: r.repository,
    tag: r.tag,
    sha: r.sha,
    published_at: r.published_at,
    slogan: r.slogan,
    links: r.links,
    project: r.project,
    thumb: r.thumb,
    icon: r.icon,
    ...(r.neighbors ? { neighbors: r.neighbors } : {}),
    package: r.package,
    service: r.service,
    platforms: facts.platforms,
    binaries: facts.binaries,
    apps: facts.apps,
    version_command: facts.version_command,
    macos: facts.macos,
    link,
  }
}

// asciiJSON is the byte form of the records and blocks: two-space JSON in
// the key order it was built with, every character past ASCII escaped as
// \uXXXX (UTF-16, lowercase), a final newline. Two runs write the same bytes.
export const asciiJSON = (value) =>
  JSON.stringify(value, null, 2).replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n'
export const canonical = asciiJSON

// parseRecord reads a record: the value, or null for none or broken JSON.
export function parseRecord(bytes) {
  if (!bytes) return null
  try {
    return JSON.parse(Buffer.from(bytes).toString('utf8'))
  } catch {
    return null
  }
}

// sameRecord compares two records by value: key order and the spelling of
// characters do not count.
export const sameRecord = (a, b) => a !== null && b !== null && isDeepStrictEqual(a, b)

// trailers of a publication commit: the tap tells a publication from any
// other commit by them, and the tag goes on publications only.
export const trailers = ({ repository, sha, publisher }) => [`Source: ${repository}@${sha}`, `Publisher: ${publisher}`]

// parseTrailers reads the trailers of a commit message.
export function parseTrailers(message) {
  const text = message ?? ''
  const source = /^Source: ([^@\s]+)@([0-9a-f]{7,40})\s*$/m.exec(text)
  const publisher = /^Publisher: (\S+)\s*$/m.exec(text)
  return { repository: source?.[1] ?? null, sha: source?.[2] ?? null, publisher: publisher?.[1] ?? null }
}
