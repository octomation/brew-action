// The package a project publishes to the tap: a Formula, as GoReleaser's
// brews writes it to dist/homebrew/Formula/<name>.rb, or a Cask, as
// homebrew_casks or a template of the project writes it. The file is read as
// text and never run: the checks look for the lines Homebrew's DSL gives
// them and refuse what they cannot follow. docs/content/formula.md states the
// contract.

export class UsageError extends Error {}
export class RefusedError extends Error {}

export const KINDS = {
  formula: { dir: 'Formula', label: 'Formula', install: 'brew install' },
  cask: { dir: 'Casks', label: 'Cask', install: 'brew install --cask' },
}
export const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/
// MAX_SIZE is far above any Formula GoReleaser writes: a bigger file is not one
export const MAX_SIZE = 1024 * 1024

export const packagePath = (kind, name) => `${KINDS[kind].dir}/${name}.rb`
export const otherKind = (kind) => (kind === 'formula' ? 'cask' : 'formula')

// tapName is how brew names a tap repository: octolab/homebrew-tap is octolab/tap.
export const tapName = (repository) => repository.replace(/\/homebrew-/, '/')
export const installCommand = (kind, name, catalog) => `${KINDS[kind].install} ${tapName(catalog)}/${name}`

// NAME is a package name, as schema/brew.cue takes it: one kebab-case segment.
export const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// checkName returns a valid package name or throws a UsageError.
export function checkName(name) {
  if (typeof name !== 'string' || name.length > 100 || !NAME.test(name)) {
    throw new UsageError(`name ${JSON.stringify(name)}: kebab-case, at most 100 characters, e.g. maintainer`)
  }
  return name
}

// className is the class Homebrew expects in Formula/<name>.rb, as
// Formulary.class_s spells it: golangci-lint is GolangciLint.
export function className(name) {
  return (name.charAt(0).toUpperCase() + name.slice(1).toLowerCase())
    .replace(/[-_.\s]([a-zA-Z0-9])/g, (_, c) => c.toUpperCase())
    .replaceAll('+', 'x')
    .replace(/(.)@(\d)/, '$1AT$2')
}

// --- versions -------------------------------------------------------------------------

// parseVersion reads a stable vX.Y.Z, or null.
export function parseVersion(tag) {
  const m = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag || '')
  return m ? m.slice(1).map(BigInt) : null
}

export const isPrerelease = (tag) => /^v\d+\.\d+\.\d+-/.test(tag || '')

export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

// --- reading ---------------------------------------------------------------------------

// code is the lines without comments and livecheck blocks: the url of a
// livecheck is where brew looks for a newer version, not a download.
function code(text) {
  const out = []
  let end = null
  for (const line of text.split('\n')) {
    if (end !== null) {
      if (end.test(line)) end = null
      continue
    }
    if (/^\s*#/.test(line)) continue
    const m = /^(\s*)livecheck\s+do\s*$/.exec(line)
    if (m) {
      end = new RegExp(`^${m[1]}end\\s*$`)
      continue
    }
    out.push(line)
  }
  return out
}

// item is a quoted string of a match, or the bare expression in its place.
const item = (m) => (m[1] ? { value: m[2], literal: true } : { value: m[3], literal: false })
const VALUE = String.raw`\s+(?:(["'])([^"']*)\1|(\S+))`
const indent = (line) => /^\s*/.exec(line)[0].length

// siblings are the lines of the block a line belongs to, at its own depth:
// the run of lines around it indented at least as deep, blank lines aside.
// A url and its sha256 are siblings in every layout brew and GoReleaser
// write: url then sha256 in a Formula's "if Hardware::CPU…" block, sha256
// then url in a Cask's "on_arm do" block, both at the top of a cask.
function siblings(lines, at) {
  const depth = indent(lines[at])
  const inside = (l) => !l.trim() || indent(l) >= depth
  let from = at
  while (from > 0 && inside(lines[from - 1])) from--
  let to = at
  while (to < lines.length - 1 && inside(lines[to + 1])) to++
  return lines.slice(from, to + 1).filter((l) => l.trim() && indent(l) === depth)
}

// readPackage finds what the checks need: the kind, the Formula class or the
// cask token, the versions, the downloads (url and mirror) each with the
// sha256 lines of its block, and a disabled checksum.
export function readPackage(text) {
  const lines = code(text)
  const src = lines.join('\n')
  const classes = [...src.matchAll(/^class\s+([A-Za-z0-9_]+)\s*<\s*Formula\s*$/gm)].map((m) => m[1])
  const tokens = [...src.matchAll(/^cask\s+(["'])([^"']+)\1\s+do\s*$/gm)].map((m) => m[2])
  const kind = classes.length && !tokens.length ? 'formula' : tokens.length && !classes.length ? 'cask' : null
  const versions = [...src.matchAll(new RegExp(`^\\s*version${VALUE}`, 'gm'))].map(item)
  const urls = []
  lines.forEach((line, at) => {
    const m = new RegExp(`^\\s*(?:url|mirror)${VALUE}`).exec(line)
    if (!m) return
    const sums = siblings(lines, at)
      .map((l) => new RegExp(`^\\s*sha256${VALUE}`).exec(l))
      .filter(Boolean)
      .map(item)
    urls.push({ ...item(m), sums })
  })
  return { kind, classes, tokens, versions, urls, noCheck: /^\s*sha256\s+:no_check\b/m.test(src) }
}

// packageVersion is the first version line of a package, or null.
export const packageVersion = (text) => readPackage(text).versions.find((v) => v.literal)?.value ?? null

// releaseURL splits a download from a GitHub release into its repository,
// tag and file, or returns null.
export function releaseURL(url) {
  let u
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const parts = u.pathname.split('/').slice(1)
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.search || u.hash) return null
  if (parts.length !== 6 || parts[2] !== 'releases' || parts[3] !== 'download' || parts.some((p) => !p)) return null
  return { repository: `${parts[0]}/${parts[1]}`, tag: decodeURIComponent(parts[4]), file: decodeURIComponent(parts[5]) }
}

// expand fills #{version} in a cask url, the one interpolation the checks follow.
const expand = (url, version) => url.replaceAll('#{version}', version)

// sourcesOf names the repositories whose releases a package downloads from,
// lowercased; a download from anywhere else is "elsewhere".
export function sourcesOf(text) {
  const { urls, versions } = readPackage(text)
  const version = versions.find((v) => v.literal)?.value ?? ''
  return new Set(urls.map((u) => (u.literal ? releaseURL(expand(u.value, version))?.repository.toLowerCase() : null) ?? 'elsewhere'))
}

// --- checking --------------------------------------------------------------------------

// parseChecksums reads a checksums file as GoReleaser writes it, "<hex>  <file>"
// per line, into the sha256 of each file: a Map of file name to its sum.
export function parseChecksums(text) {
  return new Map([...String(text).matchAll(/^([0-9a-fA-F]{64}) [ *](\S.*?)\s*$/gm)].map((m) => [m[2], m[1].toLowerCase()]))
}

// checkPackage returns what is wrong with a package for one release: its
// kind and name, its version against the tag, and every download against the
// releases of the repository, each with the sha256 of its own block. assets,
// the names of the release's files, and checksums, the sum of each file in
// its checksums file, are optional: without them the file names and the sums
// are not compared with the release.
export function checkPackage(text, { kind, name, tag, repository, assets = null, checksums = null }) {
  const label = KINDS[kind].label
  if (typeof text !== 'string' || !text.trim()) return [`the ${label} is empty`]
  if (Buffer.byteLength(text) > MAX_SIZE) return [`the ${label} is larger than ${MAX_SIZE / 1024} KiB`]
  if (text.includes('\u0000')) return [`the ${label} is not text`]
  const p = readPackage(text)
  const errors = []
  if (p.kind !== kind) {
    if (p.kind) return [`it is a ${KINDS[p.kind].label}, not a ${label}; pass it as ${p.kind}`]
    return [kind === 'formula' ? 'no "class <Name> < Formula" line: not a Formula' : 'no "cask "<token>" do" line: not a Cask']
  }
  if (kind === 'formula') {
    const want = className(name)
    if (p.classes.length !== 1) errors.push(`${p.classes.length} Formula classes; a Formula defines one`)
    else if (p.classes[0] !== want) errors.push(`class ${p.classes[0]} does not match the name ${name}: ${packagePath(kind, name)} defines class ${want}`)
  } else if (p.tokens.length !== 1) errors.push(`${p.tokens.length} cask blocks; a Cask has one`)
  else if (p.tokens[0] !== name) errors.push(`cask "${p.tokens[0]}" does not match the name ${name}: ${packagePath(kind, name)} is cask "${name}"`)

  const version = tag.replace(/^v/, '')
  if (!p.versions.length) errors.push(`no version line; it must say version "${version}"`)
  for (const v of p.versions) {
    if (!v.literal) errors.push(`version ${v.value} is not a fixed version; it must say version "${version}"`)
    else if (v.value !== version) errors.push(`version "${v.value}" is not the release ${tag}; it must say version "${version}"`)
  }

  if (!p.urls.length) errors.push('no url: it downloads nothing')
  for (const u of p.urls) {
    if (!u.literal) {
      errors.push(`url ${u.value} is not a string the action can check`)
      continue
    }
    const url = expand(u.value, version)
    if (url.includes('#{')) {
      errors.push(`url ${u.value} interpolates more than #{version}; spell the rest out`)
      continue
    }
    const r = releaseURL(url)
    if (!r || r.repository.toLowerCase() !== repository.toLowerCase()) {
      errors.push(`url ${url} does not download from the releases of ${repository}`)
      continue
    }
    if (r.tag !== tag) {
      errors.push(`url ${url} downloads from the release ${r.tag}, not ${tag}`)
      continue
    }
    if (assets && !assets.has(r.file)) errors.push(`url ${url}: the release ${tag} has no asset ${r.file}`)
    // the sha256 of a download is the one line of its block
    if (!u.sums.length) {
      errors.push(`url ${url} has no sha256 in its block`)
      continue
    }
    if (u.sums.length > 1) {
      errors.push(`url ${url} has ${u.sums.length} sha256 lines in its block; give each download a block of its own`)
      continue
    }
    const [sum] = u.sums
    if (!sum.literal) {
      if (!p.noCheck) errors.push(`the sha256 of url ${url} is ${sum.value}, not a checksum`)
      continue
    }
    if (!/^[0-9a-fA-F]{64}$/.test(sum.value)) {
      errors.push(`the sha256 of url ${url} is "${sum.value}", not 64 hex digits`)
      continue
    }
    if (checksums) {
      const want = checksums.get(r.file)
      if (!want) errors.push(`url ${url}: ${r.file} is not in the checksums of the release ${tag}`)
      else if (want !== sum.value.toLowerCase()) {
        errors.push(`url ${url}: sha256 ${sum.value.toLowerCase()} is not the checksum of ${r.file} in the release ${tag} (${want}); the ${label} was written for other archives`)
      }
    }
  }
  if (p.noCheck) errors.push('sha256 :no_check: every download needs its checksum')
  return errors
}
