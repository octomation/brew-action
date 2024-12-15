// The history of a package in the tap (CONTRACT.md 13): one small
// file per version, history/<name>/<tag>.json at the root of the tap, schema
// #Version of schema/brew.cue. publish writes the file of its tag in the
// commit of the record; a publication of an older tag writes only its file.

export const HISTORY = 'history'
export const historyDir = (name) => `${HISTORY}/${name}`
export const historyPath = (name, tag) => `${historyDir(name)}/${tag}.json`
export const VERSION_SCHEMA = 1

// utc is a moment as the records write it: UTC to the second.
export const utc = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z')

// versionOf builds the file of a version in the order of the schema. before
// is the file already in the tap, or null: listed_at never changes once
// written. notes is the changelog link of this publication, or null.
export function versionOf({ repositoryId, tag, sha, publishedAt, slogan, release, listedAt, notes, profile, publisher, pkg }) {
  const v = { schema: VERSION_SCHEMA, repository_id: repositoryId, tag }
  if (sha) v.sha = sha
  if (publishedAt !== undefined) v.published_at = publishedAt
  if (listedAt) v.listed_at = listedAt
  if (slogan !== undefined) v.slogan = slogan
  if (release !== undefined) v.links = { release }
  if (notes?.url) v.notes = notes.slogan ? { url: notes.url, slogan: notes.slogan } : { url: notes.url }
  v.profile = profile
  v.publisher = publisher
  v.package = pkg
  return v
}

// notesOf is the notes of a file of a version: the changelog neighbour.
export const notesOf = (neighbors) => (neighbors?.changelog?.url ? { url: neighbors.changelog.url, slogan: neighbors.changelog.slogan } : null)
