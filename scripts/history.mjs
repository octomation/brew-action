// The history of a package in the tap: one small file per version,
// history/<name>/<tag>.json at the root of the tap, #BrewVersion of the
// contract. publish writes the file of its tag in the commit of the record;
// a publication of an older tag writes only its file. The file holds what
// the version is, never how to install it: Hugs makes the commands.

import { SCHEMA_VERSION, TYPE } from './record.mjs'

export const HISTORY = 'history'
export const historyDir = (name) => `${HISTORY}/${name}`
export const historyPath = (name, tag) => `${historyDir(name)}/${tag}.json`

// utc is a moment as the records write it: UTC to the second.
export const utc = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z')

// versionOf builds the file of a version in the order of the contract; what
// is not known is null. listedAt never changes once written: the caller
// passes the one of the file already in the tap. notes is the release note
// of the changelog neighbour (notesOf), or null.
export function versionOf({ repositoryId, tag, sha = null, publishedAt = null, slogan = null, release = null, listedAt = null, notes = null, profile, writtenBy, pkg }) {
  return {
    schema: SCHEMA_VERSION,
    type: TYPE,
    profile,
    repository_id: repositoryId,
    tag,
    sha: sha ?? null,
    published_at: publishedAt ?? null,
    listed_at: listedAt ?? null,
    slogan: slogan ?? null,
    links: { release: release ?? null },
    notes: notes ?? null,
    written_by: writtenBy,
    package: pkg,
  }
}

// notesOf is the release note of a file of a version: { url, slogan } of
// the first changelog neighbour that names one, or null.
export function notesOf(neighbors) {
  const n = (Array.isArray(neighbors) ? neighbors : []).find((x) => x?.type === 'changelog' && typeof x.notes === 'string')
  return n ? { url: n.notes, slogan: n.slogan ?? null } : null
}
