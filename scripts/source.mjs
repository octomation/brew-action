// The source repository of a package, read through the REST API (or its
// replay, offline.mjs): the repository, the commit of a tag, the release of
// a tag with the sums of its checksums files, and the files the core takes
// at a ref. coreAt builds the core block of a snapshot with core.mjs.

import { additions, remoteGuide } from './project.mjs'
import { coreOf, forChannel } from './core.mjs'
import { encodePath } from './github.mjs'
import { parseChecksums, RefusedError } from './package.mjs'

export const CHANNEL = 'homebrew-tap'

// EntityError is a refusal of one package: describe goes on with the others.
export class EntityError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

const refuse = (message) => {
  throw new RefusedError(message)
}

// fileAt reads one path at a ref (the default branch without one):
// { type: 'file', bytes }, { type } of what else is there, or null.
export async function fileAt(rest, repository, path, ref) {
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : ''
  const res = await rest('GET', `/repos/${repository}/contents/${encodePath(path)}${q}`)
  if (!res) return null
  if (Array.isArray(res)) return { type: 'dir', entries: res }
  if (res.type !== 'file') return { type: res.type }
  let { content, encoding } = res
  // above 1 MB the contents API leaves the content out: read the blob
  if (encoding !== 'base64') {
    const blob = await rest('GET', `/repos/${repository}/git/blobs/${res.sha}`)
    if (!blob) refuse(`${repository}: blob ${res.sha} of ${path} not found`)
    content = blob.content
    encoding = blob.encoding
  }
  return { type: 'file', bytes: Buffer.from(content, encoding === 'utf-8' ? 'utf8' : 'base64') }
}

// bytesAt is fileAt for the core: the bytes of a file, null for anything else.
export const bytesAt = async (rest, repository, path, ref) => {
  const f = await fileAt(rest, repository, path, ref)
  return f?.type === 'file' ? f.bytes : null
}

// tagCommit reads the commit a tag points to through the tag's own ref, an
// annotated tag dereferenced: never a branch of the same name. null when
// the repository has no such tag.
export async function tagCommit(rest, repository, tag) {
  const ref = await rest('GET', `/repos/${repository}/git/ref/tags/${encodePath(tag)}`)
  if (!ref) return null
  let object = ref.object
  for (let depth = 0; object?.type === 'tag' && depth < 5; depth++) object = (await rest('GET', `/repos/${repository}/git/tags/${object.sha}`))?.object
  if (object?.type !== 'commit' || !object.sha) return null
  return object.sha
}

// releaseOf reads the published release of a tag: null for none or a draft.
export async function releaseOf(rest, repository, tag) {
  const release = await rest('GET', `/repos/${repository}/releases/tags/${encodePath(tag)}`)
  if (!release || release.draft) return null
  return release
}

// releaseMark tells why the GitHub release of a tag is no stable release:
// 'draft', 'prerelease', or null (a stable release, or no release at all).
// The API answers a draft only in the list of releases, so the list is read
// when the tag has no published release.
export async function releaseMark(rest, repository, tag) {
  const release = await rest('GET', `/repos/${repository}/releases/tags/${encodePath(tag)}`)
  if (release) return release.draft ? 'draft' : release.prerelease ? 'prerelease' : null
  for (let page = 1; page <= 20; page++) {
    const list = await rest('GET', `/repos/${repository}/releases?per_page=100&page=${page}`)
    const found = Array.isArray(list) ? list.find((r) => r.tag_name === tag) : null
    if (found) return found.draft ? 'draft' : found.prerelease ? 'prerelease' : null
    if (!Array.isArray(list) || list.length < 100) return null
  }
  return null
}

// CHECKSUMS names the combined checksums files GoReleaser uploads:
// checksums.txt, or <project>_<version>_checksums.txt by default.
export const CHECKSUMS = /checksums\.txt$/i

// checksumsOf reads the sha256 of each file the checksums files of a release
// list: null when it has none.
export async function checksumsOf(src, repository, release) {
  let checksums = null
  for (const a of (release.assets || []).filter((x) => CHECKSUMS.test(x.name))) {
    const bytes = await src.asset(`/repos/${repository}/releases/assets/${a.id}`)
    if (!bytes) refuse(`${repository} ${release.tag_name}: ${a.name} could not be downloaded`)
    checksums ??= new Map()
    for (const [file, sum] of parseChecksums(bytes.toString('utf8'))) {
      if (checksums.has(file) && checksums.get(file) !== sum) refuse(`${repository} ${release.tag_name}: the checksums files of the release disagree on ${file}`)
      checksums.set(file, sum)
    }
  }
  return checksums
}

// FILES are the paths the core reads at the tag.
export const FILES = { readme: 'README.md', thumb: 'docs/public/thumb.png', icon: 'docs/public/icon.svg' }

// coreAt builds the core block of the tap (CONTRACT.md 2): repo is the GET
// /repos answer; tag and sha the version, both null for none; release the
// published release of the tag or null. The files are read at the commit of
// the tag, on the default branch without a version. Returns { core,
// diagnostics, files: { thumb, icon } } with the bytes of a valid picture
// and icon.
export async function coreAt(rest, repo, { tag = null, sha = null, release = null } = {}) {
  if (tag !== null && sha === null) {
    sha = await tagCommit(rest, repo.full_name, tag)
    if (!sha) throw new EntityError(`cannot resolve ${repo.full_name} ${tag}`)
  }
  const ref = tag === null ? null : sha
  const [readme, thumb, icon] = await Promise.all(Object.values(FILES).map((p) => bytesAt(rest, repo.full_name, p, ref)))
  const input = tag === null ? null : { tag_name: tag, sha, published_at: release?.published_at ?? null, name: release?.name ?? null }
  const built = forChannel(coreOf({ repo, release: input, readme, thumb, icon }), CHANNEL)
  const commit = ref ?? (await rest('GET', `/repos/${encodePath(repo.full_name)}/commits/${encodeURIComponent(repo.default_branch)}`))?.sha
  const bytes = await remoteGuide(rest, repo.full_name, commit)
  Object.assign(built.core.project, additions(built.core.project, repo.topics, bytes))
  return { ...built, files: { thumb: built.core.thumb ? thumb : null, icon: built.core.icon ? icon : null } }
}

// The fields case 1 of describe rewrites in place (the
// repository's metadata, topics and the release), and their diagnostics.
export const REREAD = ['emoji', 'about', 'url', 'license', 'archived', 'fork', 'upstream', 'kind', 'theme', 'family', 'status']
export const REREAD_DIAGNOSTICS = new Set([...REREAD.map((f) => `project.${f}`), 'slogan', 'published_at'])

const STABLE = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/

// latestStable is the tag of the highest stable vX.Y.Z release of a
// repository, published and neither a draft nor a prerelease (the tag of a
// run by hand with an empty input), or null. A tag without its release, as
// after a release workflow that failed, is not one: publish needs the
// release.
export async function latestStable(rest, repository) {
  const names = []
  for (let page = 1; page <= 20; page++) {
    const got = await rest('GET', `/repos/${repository}/releases?per_page=100&page=${page}`)
    if (!Array.isArray(got) || !got.length) break
    names.push(...got.filter((r) => !r.draft && !r.prerelease).map((r) => r.tag_name))
    if (got.length < 100) break
  }
  const key = (t) => STABLE.exec(t).slice(1).map(Number)
  return names.filter((t) => STABLE.test(t)).sort((a, b) => {
    const [x, y] = [key(a), key(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
  }).at(-1) ?? null
}
