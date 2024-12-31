// The record of a package in the tap, the card catalog/<name>/index.json
// with thumb.png and icon.svg next to it: #BrewRecord of the contract
// (schema/hugs/brew.cue), the core every showcase shares with type and
// written_by, the neighbours, the fields of the channel package and service
// and the facts of the package file. Facts only: the card holds no address
// of a showcase and no command, Hugs makes both. This file writes the card,
// and the commit and the tag of a publication.

import { isDeepStrictEqual } from 'node:util'

import { CONTRACT } from './schema.mjs'

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const MEDIA = ['thumb.png', 'icon.svg']
// TYPE is the type of the showcase the action writes into: a tap.
export const TYPE = 'brew'
export const SCHEMA_VERSION = CONTRACT

// isFormer tells a record of the contract before number 1: the card of
// brew-action v0.2.3 (its link and publisher), the card of v0.2.0 to v0.2.2
// (schema 2), the record of v0.1.0 (no project). Each names its writer in
// publisher, a field number 1 does not have; a record without type is one
// of them as well.
export const isFormer = (record) =>
  record !== null && typeof record === 'object' && !Array.isArray(record) && (Object.hasOwn(record, 'publisher') || Object.hasOwn(record, 'link') || !Object.hasOwn(record, 'type'))
// isNewer tells a record of a contract newer than the one this action knows.
export const isNewer = (record) => !isFormer(record) && Number.isInteger(record?.schema) && record.schema > SCHEMA_VERSION
// isCard tells a card of this contract from anything else.
export const isCard = (record) =>
  !isFormer(record) && record?.schema === SCHEMA_VERSION && record?.type === TYPE && record?.project !== null && typeof record?.project === 'object'

export const recordDir = (name) => `${ROOT}/${name}`
export const recordPath = (name) => `${recordDir(name)}/${RECORD_FILE}`

// releaseTag is the tap's tag of a publication: <name>--vX.Y.Z.
export const releaseTag = (name, tag) => `${name}--v${String(tag).replace(/^v/, '')}`

// PUBLISHER is the repository of the action: the Publisher trailer and the
// written_by of a record are PUBLISHER@vX.Y.Z.
export const PUBLISHER = 'octomation/brew-action'
export const publisherOf = (version) => `${PUBLISHER}@v${version}`

// recordOf builds a card in the order of the contract. core is the block of
// core.mjs for the tap (without project.name), pkg formula or cask, facts
// the facts of the package file (cardFacts of channel.mjs), neighbors the
// links of the other channels (neighborsOf of link.mjs).
export function recordOf({ profile, writtenBy, name, core, pkg, service, facts, neighbors = [] }) {
  const { title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license, ...extensions } = core.project
  return {
    schema: SCHEMA_VERSION,
    type: TYPE,
    profile,
    repository_id: core.repository_id,
    repository: core.repository,
    tag: core.tag,
    sha: core.sha,
    published_at: core.published_at,
    slogan: core.slogan,
    links: { release: core.links.release },
    written_by: writtenBy,
    project: { name, title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license, ...extensions },
    neighbors,
    package: pkg,
    service: service ? { url: service.url ?? null, open: service.open ?? null } : null,
    platforms: facts.platforms,
    binaries: facts.binaries,
    apps: facts.apps,
    version_command: facts.version_command,
    macos: facts.macos,
    icon: core.icon,
    thumb: core.thumb,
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
