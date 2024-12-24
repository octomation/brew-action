// The facts of the channel a package file states (CONTRACT.md 2, 4): which
// file installs it, a service block, an app, the license and the address in
// the caveats; the fields package and service of a record, and the warnings
// of the channel. The file is read as text, never run.

import { KINDS } from './package.mjs'

// SERVICE_URL is the address of a local service as #BrewRecord of the contract takes it.
export const SERVICE_URL = /^http:\/\/[a-z0-9]+(-[a-z0-9]+)*\.localhost:[1-9][0-9]{0,4}\/$/

// code drops comment lines: a commented-out service block is no block.
const code = (text) => String(text).split('\n').filter((l) => !/^\s*#/.test(l))

// caveatsOf is the text of the caveats of a package: the def caveats … end
// method of a Formula, or the caveats heredoc of a Cask.
export function caveatsOf(text) {
  const lines = code(text)
  const at = lines.findIndex((l) => /^\s*def\s+caveats\b/.test(l))
  if (at >= 0) {
    const indent = /^\s*/.exec(lines[at])[0]
    const end = lines.findIndex((l, i) => i > at && new RegExp(`^${indent}end\\s*$`).test(l))
    return lines.slice(at + 1, end < 0 ? undefined : end).join('\n')
  }
  const here = lines.findIndex((l) => /^\s*caveats\s+<<[~-]?(['"]?)([A-Z_]+)\1\s*$/.test(l))
  if (here >= 0) {
    const word = /<<[~-]?(['"]?)([A-Z_]+)\1/.exec(lines[here])[2]
    const end = lines.findIndex((l, i) => i > here && l.trim() === word)
    return lines.slice(here + 1, end < 0 ? undefined : end).join('\n')
  }
  const one = lines.map((l) => /^\s*caveats\s+(["'])(.*)\1\s*$/.exec(l)).find(Boolean)
  return one ? one[2] : ''
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// caveatsAddress is the first http://<name>.localhost:<port>/ of the caveats.
export function caveatsAddress(text, name) {
  const m = new RegExp(`http://${escapeRe(name)}\\.localhost:[1-9][0-9]{0,4}/`).exec(caveatsOf(text))
  return m && SERVICE_URL.test(m[0]) ? m[0] : null
}

// factsOf reads the facts of a package file of a kind (formula or cask).
export function factsOf(text, kind, name) {
  const src = code(text).join('\n')
  const license = kind === 'formula' ? (/^\s*license\s+(["'])([^"']+)\1\s*$/m.exec(src)?.[2] ?? null) : null
  return {
    package: kind,
    service: kind === 'formula' && /^\s*service\s+do\b/m.test(src),
    app: kind === 'cask' && /^\s*app\s+["']/m.test(src),
    license,
    address: kind === 'formula' ? caveatsAddress(text, name) : null,
  }
}

// ---------------------------------------------------------------- the facts of the card

// The facts the catalog shows about a package, read from its file at the
// tag (CONTRACT.md 2): the platforms, the binaries, the apps of a Cask, the
// command that prints the installed version and the lowest macOS release.
// What the text does not say plainly is left out, never guessed: a fact
// not in the form the schema holds it to is not said clearly, and omitted.

// the arch a condition names, Go's names
const ARCH = { arm: 'arm64', intel: 'amd64' }
// a command that prints the version: a binary, then plain arguments
export const VERSION_COMMAND = /^[A-Za-z0-9._+-]+( [A-Za-z0-9._+=:/@-]+)*$/
// the arguments of a call that prints the version: one version flag
const VERSION_FLAGS = new Set(['version', '--version', '-version', '-v', '-V'])
// the forms of the schema (#Binary, #App, #Platform, macos)
const BINARY = /^[A-Za-z0-9._+-]+$/
const PLATFORM = /^[a-z0-9]+\/[a-z0-9]+$/
const MACOS = /^[a-z]+(_[a-z]+)*$/
// #App: a #Line, no slash, at most 256 runes
const isApp = (a) =>
  /^\S/.test(a) && /\S$/.test(a) && !/[\p{Cc}\u2028\u2029]/u.test(a) && !/\s{2}/.test(a) &&
  !/[\t\u0085\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/.test(a) && !a.includes('/') && [...a].length <= 256

// the other side of a condition, for else
const OTHER = { darwin: { os: 'linux' }, linux: { os: 'darwin' }, arm64: { arch: 'amd64' }, amd64: { arch: 'arm64' } }

// the condition a line opens, for platformsOf: { os }, { arch } or both,
// {} for any other block; null when the line opens no block. A condition
// of several parts joined by && names each; a condition with ||, a negation
// (if !…) or unless is not read: { unreadable }, and no url in its block
// counts.
function opens(line) {
  const l = line.trim()
  let m = /^on_(macos|linux|arm|intel)\s+do\b/.exec(l)
  if (m) return m[1] === 'macos' ? { os: 'darwin' } : m[1] === 'linux' ? { os: 'linux' } : { arch: ARCH[m[1]] }
  m = /^if\s+(.*)$/.exec(l)
  if (m) {
    const c = m[1]
    if (/\|\||\bor\b|\bnot\b|!(?!=)/.test(c)) return { unreadable: true }
    const out = {}
    const arm = /Hardware::CPU\.arm\?/.test(c)
    const intel = /Hardware::CPU\.intel\?/.test(c)
    if (arm !== intel) out.arch = arm ? 'arm64' : 'amd64'
    const mac = /\bOS\.mac\?/.test(c)
    const linux = /\bOS\.linux\?/.test(c)
    if (mac !== linux) out.os = mac ? 'darwin' : 'linux'
    return out
  }
  if (/^unless\b/.test(l) && !/\bend\s*$/.test(l)) return { unreadable: true }
  if (/^(?:case|begin|def|class|module|while|until)\b/.test(l) && !/\bend\s*$/.test(l)) return {}
  if (/(?:\bdo|\{)\s*(\|[^|]*\|)?\s*$/.test(l) && !/^#/.test(l)) return {}
  return null
}

// platformsOf is the os/arch pairs the downloads of a package are for,
// sorted: each url by the blocks around it (on_macos, on_linux, on_arm,
// on_intel, if Hardware::CPU.arm? or .intel?, if OS.mac? or .linux?, both
// joined by &&), but for the url of a livecheck, a resource or a patch; an
// os the blocks do not
// name is the one of depends_on :macos or :linux, else darwin for a Cask
// and both for a Formula; an arch they do not name is the one of
// depends_on arch:, else both.
export function platformsOf(text, kind) {
  const lines = code(text)
  const src = lines.join('\n')
  const onlyOs = /^\s*depends_on\s+:macos\b/m.test(src) ? 'darwin' : /^\s*depends_on\s+:linux\b/m.test(src) ? 'linux' : null
  const archDep = /^\s*depends_on\s+arch:\s+:(\w+)/m.exec(src)?.[1]
  const onlyArch = archDep ? ({ arm64: 'arm64', arm: 'arm64', intel: 'amd64', x86_64: 'amd64' })[archDep] ?? null : null
  const out = new Set()
  const stack = []
  // the depth inside a block whose urls are not the package's
  let skipped = 0
  let heredoc = null
  for (const line of lines) {
    const t = line.trim()
    // the text of a heredoc (caveats) is no code
    if (heredoc) {
      if (t === heredoc) heredoc = null
      continue
    }
    const here = /<<[~-]?(['"]?)([A-Z_]+)\1\s*$/.exec(t)
    if (skipped) {
      if (/^end\b/.test(t)) skipped--
      else if (opens(line)) skipped++
      if (here) heredoc = here[2]
      continue
    }
    // the url of a livecheck, a resource or a patch is no download of the
    // package
    if (/^(?:livecheck|resource|patch)\b.*\bdo\s*(\|[^|]*\|)?\s*$/.test(t)) {
      skipped = 1
      continue
    }
    if (/^end\b/.test(t)) {
      stack.pop()
      continue
    }
    // else and elsif turn the condition of their if
    if (/^(?:elsif|else)\b/.test(t)) {
      const was = stack.pop() ?? {}
      // the other side of a condition of one part; of two, not said
      const other = was.unreadable ? { unreadable: true } : was.os && was.arch ? {} : (OTHER[was.os ?? was.arch] ?? {})
      stack.push(/^elsif\b/.test(t) ? opens(t.replace(/^elsif/, 'if')) : other)
      continue
    }
    if (/^url\s+["']/.test(t) && !stack.some((b) => b.unreadable)) {
      const os = [...stack].reverse().find((b) => b.os)?.os ?? onlyOs
      const arch = [...stack].reverse().find((b) => b.arch)?.arch ?? onlyArch
      for (const o of os ? [os] : kind === 'cask' ? ['darwin'] : ['darwin', 'linux']) for (const a of arch ? [arch] : ['amd64', 'arm64']) if (PLATFORM.test(`${o}/${a}`)) out.add(`${o}/${a}`)
    }
    const b = opens(line)
    if (b) stack.push(b)
    if (here) heredoc = here[2]
  }
  return [...out].sort()
}

// the strings of a Ruby argument list, "a", "b" => "c": each the target of
// a rename or the string itself
const targets = (args) => {
  const out = []
  const re = /(["'])([^"']*)\1(?:\s*=>\s*(["'])([^"']*)\3)?/g
  for (const m of args.matchAll(re)) out.push(m[4] ?? m[2])
  return out
}
const base = (p) => p.split('/').at(-1)
const sortedUnique = (xs) => [...new Set(xs)].sort()

// binariesOf is the commands a package puts on PATH, sorted: bin.install of
// a Formula (the target of a rename), binary of a Cask (its target:).
export function binariesOf(text, kind) {
  const src = code(text).join('\n')
  const out = []
  if (kind === 'formula') for (const m of src.matchAll(/^\s*bin\.install\s+(.+)$/gm)) out.push(...targets(m[1]).map(base))
  else {
    for (const m of src.matchAll(/^\s*binary\s+(["'])([^"']+)\1(?:\s*,\s*target:\s*(["'])([^"']+)\3)?/gm)) out.push(base(m[4] ?? m[2]))
  }
  return sortedUnique(out.filter((b) => BINARY.test(b) && b !== '.' && b !== '..'))
}

// appsOf is the apps a Cask installs, sorted; none for a Formula.
export function appsOf(text, kind) {
  if (kind !== 'cask') return []
  const src = code(text).join('\n')
  return sortedUnique([...src.matchAll(/^\s*app\s+(["'])([^"']+)\1(?:\s*,\s*target:\s*(["'])([^"']+)\3)?/gm)].map((m) => base(m[4] ?? m[2])).filter(isApp))
}

// versionCommandOf is the command that prints the installed version: the
// first system call of the test block of a Formula, a binary of the package
// and one version flag (version, --version, -version, -v, -V), system
// "#{bin}/x", "version", system bin/"x", "version" or system
// "#{bin}/x --version"; null for a Cask,
// without a test block, or when the call runs anything else.
export function versionCommandOf(text, kind, binaries = binariesOf(text, kind)) {
  if (kind !== 'formula') return null
  const lines = code(text)
  const at = lines.findIndex((l) => /^\s*test\s+do\b/.test(l))
  if (at < 0) return null
  const indent = /^\s*/.exec(lines[at])[0]
  const end = lines.findIndex((l, i) => i > at && new RegExp(`^${indent}end\\s*$`).test(l))
  const call = lines.slice(at + 1, end < 0 ? undefined : end).map((l) => /^\s*system\s+(.+)$/.exec(l)).find(Boolean)
  if (!call) return null
  // bin/"x", the path of Homebrew's own form, is the same "#{bin}/x"
  call[1] = call[1].replace(/^bin\s*\/\s*"([^"\\#{}]+)"/, '"#{bin}/$1"')
  const args = [...call[1].matchAll(/"([^"\\]*)"/g)].map((m) => m[1])
  const first = /^#\{bin\}\/(.+)$/.exec(args[0] ?? '')
  if (!first || !/^"[^"]*"(\s*,\s*"[^"]*")*\s*$/.test(call[1])) return null
  const command = [first[1], ...args.slice(1)].join(' ')
  if (!VERSION_COMMAND.test(command) || [...command].length > 128) return null
  const [, ...rest] = command.split(' ')
  if (rest.length !== 1 || !VERSION_FLAGS.has(rest[0])) return null
  return binaries.includes(command.split(' ')[0]) ? command : null
}

// macosOf is the lowest macOS release a package asks for, as Homebrew names
// it (depends_on macos: :tahoe or ">= :tahoe"), or null.
export function macosOf(text) {
  const m = /^\s*depends_on\s+macos:\s+(?:(["'])>=\s*:([a-z_]+)\1|:([a-z_]+))\s*$/m.exec(code(text).join('\n'))
  const name = m ? (m[2] ?? m[3]) : null
  return name && MACOS.test(name) ? name : null
}

// NO_PLATFORMS is why a package file gives a card no platforms: the card
// needs one at least, so the check refuses it before the tag, not publish
// after the release.
export const NO_PLATFORMS = 'its platforms are not said clearly: no url the blocks of the file place (on_macos, on_linux, on_arm, on_intel, if OS.mac? or Hardware::CPU.arm?), and a card names one platform at least'

// cardFacts are the facts of the card, in the order of the schema.
export function cardFacts(text, kind) {
  const binaries = binariesOf(text, kind)
  return {
    platforms: platformsOf(text, kind),
    binaries,
    apps: appsOf(text, kind),
    version_command: versionCommandOf(text, kind, binaries),
    macos: macosOf(text),
  }
}

// serviceOf is the service field of a record: null without a service block,
// otherwise the address (the service-url input, else the caveats) and the
// command that opens it (the service-open input).
export function serviceOf(facts, { serviceUrl = '', serviceOpen = '' } = {}) {
  if (!facts?.service) return null
  return { url: serviceUrl || facts.address || null, open: serviceOpen || null }
}

// inapplicable says why a service input does not apply to the package, or
// returns null: the inputs describe a service block the file must have.
export function inapplicable(facts, { serviceUrl = '', serviceOpen = '' } = {}) {
  const given = [serviceUrl && 'service-url', serviceOpen && 'service-open'].filter(Boolean)
  if (!given.length || facts.service) return null
  const what = facts.package === 'cask' ? 'a Cask runs no service' : 'the Formula has no service block'
  return `${given.join(' and ')}: ${what}; the input does not apply`
}

// kindAgainstFact compares the declared kind with the package (CONTRACT.md 4):
// a service block goes with kind service, a Cask with an app with kind app,
// both ways. template comes from the repository's flag, not the package,
// and an undeclared kind is not compared. Returns the mismatch or null.
export function kindAgainstFact(kind, facts) {
  if (!facts || kind === null || kind === undefined || kind === 'template') return null
  const label = KINDS[facts.package].label
  if (facts.service && kind !== 'service') return `the ${label} runs a service (service do), but the topics declare kind--${kind}`
  if (!facts.service && kind === 'service') return `the topics declare kind--service, but the ${label} has no service block`
  if (facts.app && kind !== 'app') return `the Cask installs an app, but the topics declare kind--${kind}`
  if (!facts.app && kind === 'app') return `the topics declare kind--app, but the ${label} installs no app`
  return null
}

// channelWarnings are the warnings of the channel besides the kind: the
// license of the Formula against the repository's, a service without an
// address.
export function channelWarnings(project, facts, service) {
  const out = []
  if (!facts) return out
  if (facts.license !== null && facts.license !== project.license) {
    out.push(`the Formula's license ${facts.license} is not the repository's ${project.license ?? '(none)'}`)
  }
  if (service && service.url === null) out.push('the service has no address: neither the service-url input nor the caveats name http://<name>.localhost:<port>/')
  return out
}
