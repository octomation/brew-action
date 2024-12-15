// The record of a package in the tap, catalog/<name>/index.json with
// thumb.png and icon.svg next to it, schema 2 (CONTRACT.md 1, 2): the core
// the hubs share with project.name, and the fields of the channel package and
// service. schema/brew.cue is the contract; this file only writes it, and
// the commit and the tag of a publication.

import { isDeepStrictEqual } from 'node:util'

export const ROOT = 'catalog'
export const RECORD_FILE = 'index.json'
export const MEDIA = ['thumb.png', 'icon.svg']
// 1 was the record of brew-action v0.1.0, written by hub-kit
export const SCHEMA_VERSION = 2

export const recordDir = (name) => `${ROOT}/${name}`
export const recordPath = (name) => `${recordDir(name)}/${RECORD_FILE}`

// releaseTag is the tap's tag of a publication: <name>--vX.Y.Z.
export const releaseTag = (name, tag) => `${name}--v${String(tag).replace(/^v/, '')}`

// PUBLISHER is the repository of the action: the Publisher trailer and the
// publisher of a record are PUBLISHER@vX.Y.Z.
export const PUBLISHER = 'octomation/brew-action'
export const publisherOf = (version) => `${PUBLISHER}@v${version}`

// recordOf builds a record in the order of the schema. core is the block of
// core.mjs for the tap (without project.name), pkg formula or cask.
export function recordOf({ profile, publisher, name, core, pkg, service, neighbors = null }) {
  const { title, about, description, emoji, url, kind, theme, family, status, archived, fork, upstream, license } = core.project
  return {
    schema: SCHEMA_VERSION,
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
    ...(neighbors ? { neighbors } : {}),
    package: pkg,
    service: service ? { url: service.url ?? null, open: service.open ?? null } : null,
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
