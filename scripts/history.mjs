// The history of a package in the tap (CONTRACT.md 13): one small
// file per version, history/<name>/<tag>.json at the root of the tap, schema
// #Version of schema/brew.cue. publish writes the file of its tag in the
// commit of the record, and turns the install of the file it replaces to
// null; a publication of an older tag writes only its file.

export const HISTORY = 'history'
export const historyDir = (name) => `${HISTORY}/${name}`
export const historyPath = (name, tag) => `${historyDir(name)}/${tag}.json`
export const VERSION_SCHEMA = 1

// utc is a moment as the records write it: UTC to the second.
export const utc = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z')

// versionOf builds the file of a version in the order of the schema. before
// is the file already in the tap, or null: listed_at never changes once
// written. notes is the changelog link of this publication, or null.
// install is the commands that install the version (versionInstallOf of
// address.mjs): null when the tap's package file holds another version.
export function versionOf({ repositoryId, tag, sha, publishedAt, slogan, release, listedAt, notes, profile, publisher, pkg, install }) {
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
  v.install = install ?? null
  return v
}

// withInstall is a file of a version with its install, every other key as
// it was: what rewrite makes of a file of brew-action v0.2.2 or earlier,
// and what publish makes of the file of the version it replaces.
export function withInstall(v, install) {
  const out = {}
  for (const [k, x] of Object.entries(v)) if (k !== 'install') out[k] = x
  out.install = install ?? null
  return out
}

// notesOf is the notes of a file of a version: the changelog neighbour.
export const notesOf = (neighbors) => (neighbors?.changelog?.url ? { url: neighbors.changelog.url, slogan: neighbors.changelog.slogan } : null)
