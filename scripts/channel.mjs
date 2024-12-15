// The facts of the channel a package file states (CONTRACT.md 2, 4): which
// file installs it, a service block, an app, the license and the address in
// the caveats; the fields package and service of a record, and the warnings
// of the channel. The file is read as text, never run.

import { KINDS } from './package.mjs'

// SERVICE_URL is the address of a local service as schema/brew.cue takes it.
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
