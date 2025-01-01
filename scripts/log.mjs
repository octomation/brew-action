// The log of a run: workflow commands for the warnings, and the words for
// the diagnostic pairs a run prints.

// escape keeps a message on one workflow command line.
export const escape = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

// escapeProperty keeps a property of a workflow command, such as its title,
// whole: a comma or a colon would end it.
export const escapeProperty = (s) => escape(s).replace(/:/g, '%3A').replace(/,/g, '%2C')

// TOPIC is the title of a warning that is not the gate's (gate.mjs titles
// its own with the variable).
export const TOPIC = 'Brew'

// annotation is one workflow command: ::warning title=<title>::<message>.
export const annotation = (kind, message, title = '') => `::${kind}${title ? ` title=${escapeProperty(title)}` : ''}::${escape(message)}`

// A notice informs; a warning asks the owner or a maintainer to do
// something. warning(message, { title, command }): the title is the topic,
// TOPIC by default; command is a shell command in the message the owner
// runs, which the summary sets in a code span.
export const printWarning = (log) => (m, { title = TOPIC } = {}) => log(annotation('warning', m, title))

// logger counts the warnings it prints: { log, notice, warn, count() }.
export function logger(deps = {}) {
  const log = deps.log || console.log
  const notice = deps.notice || ((m) => log(annotation('notice', m)))
  const raw = deps.warning || printWarning(log)
  let n = 0
  const warn = (m, how) => {
    n++
    raw(m, how)
  }
  return { log, notice, warn, count: () => n }
}

// md keeps a message as plain text on one line of Markdown: the characters
// of markup and HTML are escaped (an underscore inside a word, as in
// PUB_BREW, is none).
const md = (s) => String(s).replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\\`*[\]<>|]/g, (c) => `\\${c}`)

// code sets a command in a code span, longer fences around its backticks.
function code(s) {
  const text = String(s).replace(/\s*[\r\n]+\s*/g, ' ')
  const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map((x) => x.length)) + 1)
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

// attention is the first block of the step summary: every warning of the
// run, one bullet each, its command in a code span; empty without warnings.
export function attention(warnings) {
  if (!warnings.length) return ''
  const bullets = warnings.map(({ message, title = TOPIC, command }) => {
    const at = command ? String(message).indexOf(command) : -1
    const text = !command ? md(message) : at < 0 ? `${md(message)} ${code(command)}` : `${md(message.slice(0, at))}${code(command)}${md(message.slice(at + command.length))}`
    return `- **${md(title)}**: ${text}`
  })
  return `### Needs attention\n\n${bullets.join('\n')}\n\n`
}

const HINTS = {
  'project.kind no-declaration': 'no kind--… topic: add one, e.g. kind--cli, kind--app, kind--service',
  'project.theme no-declaration': 'no theme--… topic: add one, e.g. theme--agents, theme--dev-workflow',
  'project.kind multiple-values': 'more than one kind--… topic',
  'project.theme multiple-values': 'more than one theme--… topic',
  'project.family multiple-values': 'more than one family--… topic',
  'project.status multiple-values': 'more than one status--… topic',
  'project.kind empty-value': 'the topic kind-- has no value',
  'project.theme empty-value': 'the topic theme-- has no value',
  'project.family empty-value': 'the topic family-- has no value',
  'project.status empty-value': 'the topic status-- has no value',
  'project.kind invalid-value': 'the kind--… value is not lowercase letters and digits with single hyphens',
  'project.theme invalid-value': 'the theme--… value is not lowercase letters and digits with single hyphens',
  'project.family invalid-value': 'the family--… value is not lowercase letters and digits with single hyphens',
  'project.status invalid-value': 'the status--… value is not lowercase letters and digits with single hyphens',
  'project.kind template-without-flag': 'kind--template, but the repository is not a template',
  'project.kind kind-against-template-flag': 'the repository is a template, but a kind--… topic declares another kind',
  'project.status archived-is-a-flag': 'status--archived: an archived project is declared by the Archived flag',
  'project.emoji no-emoji': 'the description of the repository does not start with an emoji',
  'project.about no-description': 'the repository has no description',
  'project.about not-a-line': 'the description of the repository is not one line of text',
  'project.url invalid-homepage': 'the homepage of the repository is not a plain https URL',
  'project.title no-readme': 'no README.md',
  'project.title no-heading': 'README.md has no level-one heading',
  'project.title empty-heading': 'the heading of README.md is empty after cleaning',
  'project.title generic-title': 'the heading of README.md is a generic word',
  'project.title not-a-line': 'the heading of README.md is not one line of text',
  'project.description no-readme': 'no README.md',
  'project.description no-heading': 'README.md has no level-one heading',
  'project.description no-paragraph': 'README.md has no paragraph of prose after its heading',
  'project.description too-long': 'the first paragraph of README.md is longer than 400 characters',
  'project.description not-a-line': 'the first paragraph of README.md is not one line of text',
  'thumb not-png': 'docs/public/thumb.png is not a PNG',
  'thumb too-large': 'docs/public/thumb.png is larger than 2 MiB',
  'thumb wrong-size': 'docs/public/thumb.png is not 2400×1260 or 1200×630',
  'thumb no-file': 'no docs/public/thumb.png',
  'icon no-file': 'no docs/public/icon.svg',
  'slogan no-slogan': 'the name of the release does not read "<tag> — <Slogan>."',
  'published_at no-release': 'the tag has no GitHub release',
}

// diagnosticText words one diagnostic pair for the log. refused: check
// refuses on it, so no record is written and no field becomes null.
export function diagnosticText(d, { refused = false } = {}) {
  const hint = HINTS[`${d.field} ${d.code}`] ?? (d.field === 'icon' ? `docs/public/icon.svg does not pass its check: ${d.code}` : d.code)
  const cls = d.class === 'form-error' ? 'form error' : 'warning'
  const detail = d.detail !== undefined ? ` (${typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail)})` : ''
  return `${d.field}: ${cls}, ${hint}${detail}${refused ? '' : '; the field is null'}`
}
