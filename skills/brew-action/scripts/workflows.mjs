#!/usr/bin/env node
// workflows.mjs connects a project's workflows to the Homebrew tap by the
// layout of the hubs: the release workflow calls
// .github/workflows/cd.hub.yml after the release is built; cd.hub.yml links
// the hubs and publishes to each; the CI checks the card on every pull
// request and push to main. Every hub action's skill runs the same
// algorithm, each with its own areas, so any order of the four skills gives
// one file, byte for byte, and a second run changes nothing.
//
//   node workflows.mjs [--dir .] [--catalog OWNER/NAME] [--name NAME] [--cask]
//                      [--package FILE] [--service-url URL]
//                      [--service-open CMD] [--check]
//
// - cd.hub.yml: created from the skeleton (../templates/cd.hub.yml) when
//   missing; the areas hub:link:brew and hub:publish:brew go between their
//   markers, in the order of the channels; link writes its link to
//   .hub-links/brew.json, and the job links merges the files into the list
//   publish takes (jq -s . .hub-links/*.json); a skeleton of the earlier
//   merge into an object is moved to the list;
// - the release workflow (pushed tags, a job with GoReleaser or a release):
//   the job hub, when there is none; without a release workflow, a minimal
//   cd.yml; when the job that releases is not found for sure, nothing is
//   changed and the edit is printed;
// - the CI workflow (pull_request): the job hub-check, when there is none,
//   with the area hub:check:brew; without one, ci.hub.yml.
//
// An area of the same version and text stays; a changed or older one is
// replaced whole, its diff printed; a newer one stays and is named. Text
// outside the markers is never changed. A pair of markers that does not
// close, or one area twice, changes nothing and exits 2. --check prints what
// would change and exits 1 if anything would. The tap (--catalog), NAME and
// the package file default to what the areas already hold; the skill names
// no tap of its own.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const HERE = dirname(fileURLToPath(import.meta.url))
const TEMPLATES = join(HERE, '../templates')
export const CHANNEL = 'brew'
export const AREA_VERSION = 1
export const REPOSITORY = 'octomation/brew-action'
// the version of the action the areas call: the skill's own (metadata.version
// of SKILL.md), so a skill of vX.Y.Z pins vX.Y.Z
export const VERSION = /^\s+version:\s*"?([0-9][^"\s]*)"?\s*$/m.exec(readFileSync(join(HERE, '../SKILL.md'), 'utf8'))[1]
export const TAG = `v${VERSION}`
// the pin by the tag: what the areas carry until the tag's commit is known,
// marked on the same line so that the next run with the network pins it
export const PIN_MARK = '# pin: sha after release'
export const PIN = `${REPOSITORY}@${TAG} ${PIN_MARK}`
// pinOf is the pin of an area: the commit of the tag, the tag in a comment,
// else the tag itself with the mark
export const pinOf = (sha) => (sha ? `${REPOSITORY}@${sha} # ${TAG}` : PIN)

// resolveTag gives the commit the tag names, or null without the network
// or the tag. An annotated tag is peeled (refs/tags/vX.Y.Z^{}): the sha of
// the tag object is no pin. BREW_ACTION_REMOTE overrides the repository
// (tests use a local one).
export function resolveTag(tag = TAG, remote = process.env.BREW_ACTION_REMOTE ?? `https://github.com/${REPOSITORY}.git`) {
  let out
  try {
    out = execFileSync('git', ['ls-remote', remote, `refs/tags/${tag}`, `refs/tags/${tag}^{}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
  } catch {
    return null
  }
  const refs = new Map(out.split('\n').filter(Boolean).map((l) => l.split('\t').reverse()))
  const sha = refs.get(`refs/tags/${tag}^{}`) ?? refs.get(`refs/tags/${tag}`)
  return /^[0-9a-f]{40}$/.test(sha ?? '') ? sha : null
}
// the action's own repository calls itself by path: it can't pin
// the commit it is in, and ./ is exactly the code of the release commit
export const SELF = './'

// ownRepository tells the action's own repository: action.yml at the root
// and the repository named octomation/brew-action (given, else the origin).
export function ownRepository(dir, repository) {
  if (!existsSync(join(dir, 'action.yml'))) return false
  let name = repository
  if (name === undefined) {
    try {
      const url = execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      name = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1]
    } catch {
      name = undefined
    }
  }
  return name?.toLowerCase() === REPOSITORY
}
const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
const APP_TOKEN = 'actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0'
const DOWNLOAD = 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2'
export const UPLOAD = 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2'

export class LayoutError extends Error {}

const template = (f) => readFileSync(join(TEMPLATES, f), 'utf8')

// REPOSITORY_NAME is owner/name of a repository on GitHub.
const REPOSITORY_NAME = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/

// inputs are the lines of the inputs a publish or link step of the tap
// needs: the tap, the name, the package file, and for publish the service
// address.
function inputs(p, indent, { service = false } = {}) {
  const pad = ' '.repeat(indent)
  const out = [`${pad}catalog-repository: ${p.catalog}`, `${pad}name: ${p.name}`, `${pad}${p.kind}: ${p.package}`]
  if (service && p.serviceUrl) out.push(`${pad}service-url: ${p.serviceUrl}`)
  return out
}

// areas builds the three areas of the tap for a project: { link, publish,
// check }, each a list of lines, markers included.
export function areas(p) {
  const [owner, repository] = p.catalog.split('/')
  const link = [
    `      # hub:link:${CHANNEL} v${AREA_VERSION}`,
    `      - name: Link ${CHANNEL}`,
    '        continue-on-error: true',
    `        uses: ${p.uses ?? PIN}`,
    '        with:',
    '          command: link',
    '          tag: ${{ needs.tag.outputs.tag }}',
    `          link-file: .hub-links/${CHANNEL}.json`,
    ...inputs(p, 10),
    `      # /hub:link:${CHANNEL}`,
  ]
  const publish = [
    `  # hub:publish:${CHANNEL} v${AREA_VERSION}`,
    `  ${CHANNEL}:`,
    '    name: Homebrew tap',
    '    needs: [ tag, links ]',
    "    if: ${{ !cancelled() && needs.tag.result == 'success' }}",
    '    runs-on: ubuntu-24.04',
    '    steps:',
    `      - uses: ${CHECKOUT}`,
    '        with:',
    '          ref: ${{ needs.tag.outputs.tag }}',
    '          persist-credentials: false',
    '      # the package file of the release run; a run by hand has none, and',
    '      # publish takes the file of the same version from the tap',
    '      - name: Download the package file',
    '        continue-on-error: true',
    `        uses: ${DOWNLOAD}`,
    '        with:',
    '          name: homebrew',
    '          path: dist/homebrew',
    '      # no permission-* inputs: the token gets the App\'s permissions on the',
    '      # tap, Contents: write for the commit and the tag, Variables: read for',
    '      # PUB_BREW, which admits this repository by its id',
    '      - id: token',
    `        uses: ${APP_TOKEN}`,
    '        with:',
    '          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}',
    '          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}',
    `          owner: ${owner}`,
    `          repositories: ${repository}`,
    `      - uses: ${p.uses ?? PIN}`,
    '        with:',
    '          command: publish',
    '          tag: ${{ needs.tag.outputs.tag }}',
    '          links: ${{ needs.links.outputs.links }}',
    '          token: ${{ steps.token.outputs.token }}',
    ...inputs(p, 10, { service: true }),
    ...(p.serviceOpen ? [`          service-open: ${p.serviceOpen}`] : []),
    `  # /hub:publish:${CHANNEL}`,
  ]
  const check = [
    `      # hub:check:${CHANNEL} v${AREA_VERSION}`,
    `      - name: Check ${CHANNEL}`,
    '        if: ${{ !cancelled() }}',
    `        uses: ${p.uses ?? PIN}`,
    '        with:',
    '          command: check',
    '          event-file: ${{ github.event_path }}',
    `          name: ${p.name}`,
    `      # /hub:check:${CHANNEL}`,
  ]
  return { link, publish, check }
}

// fromAreas reads the project's values back from areas already in a file
// (cd.hub.yml's publish region, falling back to its link region).
export function fromAreas(text) {
  const lines = text.split('\n')
  const readRegion = (kind) => {
    const at = lines.findIndex((l) => l.trim() === `# hub:${kind}:${CHANNEL} v${AREA_VERSION}` || new RegExp(`^\\s*# hub:${kind}:${CHANNEL} v\\d+$`).test(l))
    if (at < 0) return null
    const end = lines.findIndex((l, i) => i > at && l.trim() === `# /hub:${kind}:${CHANNEL}`)
    return lines.slice(at, end < 0 ? undefined : end)
  }
  const body = readRegion('publish') ?? readRegion('link')
  if (!body) return {}
  const val = (k) => body.map((l) => new RegExp(`^\\s+${k}: (.+)$`).exec(l)?.[1]).filter(Boolean).at(-1)
  const kind = val('cask') ? 'cask' : 'formula'
  return { catalog: val('catalog-repository'), name: val('name'), kind, package: val(kind), serviceUrl: val('service-url'), serviceOpen: val('service-open') }
}

// MERGE is the run of the step of the job links that merges the link files
// into the list publish takes: no file, an empty list; a broken file fails
// the step. EARLIER are the runs it replaces: the earlier skeleton's, which
// merged the files into an object keyed by the channel, and the list that
// hid a broken file behind an empty one.
export const MERGE = [
  'shopt -s nullglob',
  'files=(.hub-links/*.json)',
  "links='[]'",
  `if ((\${#files[@]})); then links="$(jq -c -s '.' "\${files[@]}")"; fi`,
  'echo "links=${links}" >> "${GITHUB_OUTPUT}"',
]
export const EARLIER = [
  [
    'mkdir -p .hub-links',
    `links=$(jq -cn 'reduce inputs as $l ({}; . + {(input_filename | split("/")[-1] | rtrimstr(".json")): $l})' .hub-links/*.json 2>/dev/null || echo '{}')`,
    'echo "links=$links" >> "$GITHUB_OUTPUT"',
  ],
  [
    'mkdir -p .hub-links',
    `links=$(jq -cs '.' .hub-links/*.json 2>/dev/null || echo '[]')`,
    'echo "links=$links" >> "$GITHUB_OUTPUT"',
  ],
]

// mergeStep finds the step of the job links whose id is merge and brings it
// to the skeleton's: kept when it is that step, written as it when its run
// is MERGE or one of EARLIER, refused with its line otherwise. Returns
// { text, changed }.
export function mergeStep(text) {
  const lines = text.split('\n')
  const job = lines.findIndex((l) => /^ {2}links:\s*$/.test(l))
  const jobEnd = job < 0 ? -1 : lines.findIndex((l, i) => i > job && /^ {2}[^\s#]/.test(l))
  const at = job < 0 ? -1 : lines.findIndex((l, i) => i > job && (jobEnd < 0 || i < jobEnd) && /^\s*(-\s+)?id:\s*merge\s*$/.test(l))
  if (at < 0) throw new LayoutError('the job links has no step with id: merge, which merges the link files')
  const start = lines.slice(0, at + 1).findLastIndex((l) => /^\s*-\s/.test(l))
  const indent = lines[start].search(/-/)
  let end = start + 1
  while (end < lines.length && (lines[end].trim() === '' || lines[end].search(/\S/) > indent)) end++
  while (end > start + 1 && lines[end - 1].trim() === '') end--
  const run = lines.slice(start, end).findIndex((l) => /^\s*(-\s+)?run:\s*\|\s*$/.test(l))
  if (run < 0) throw new LayoutError(`the step merge at line ${start + 1}: no run: | block to bring to the list of links`)
  const body = lines.slice(start + run + 1, end)
  const plain = body.map((l) => l.trim()).filter((l) => l !== '')
  const same = (a) => a.length === plain.length && a.every((l, i) => l === plain[i])
  if (!same(MERGE) && !EARLIER.some(same)) throw new LayoutError(`the step merge at line ${start + 1} merges the link files in a way this skill does not know (line ${start + run + 2}: ${body[0]?.trim() ?? ''}); write it as the skeleton's step: ${MERGE.join('; ')}`)
  const pad = ' '.repeat(indent + 4)
  const step = [
    `${' '.repeat(indent)}- name: Merge the links`,
    `${' '.repeat(indent + 2)}id: merge`,
    `${' '.repeat(indent + 2)}run: |`,
    ...MERGE.map((l) => pad + l),
  ]
  const now = lines.slice(start, end)
  if (now.length === step.length && now.every((l, i) => l === step[i])) return { text, changed: false }
  return { text: [...lines.slice(0, start), ...step, ...lines.slice(end)].join('\n'), changed: true }
}

// place puts an area between the begin and end markers of a pair.
// Returns { text, note } with note null when nothing changed.
export function place(text, pair, kind, area) {
  const lines = text.split('\n')
  const begin = lines.map((l, i) => (l.trim() === `# hub:${pair} begin` ? i : -1)).filter((i) => i >= 0)
  const end = lines.map((l, i) => (l.trim() === `# hub:${pair} end` ? i : -1)).filter((i) => i >= 0)
  if (begin.length !== 1 || end.length !== 1 || end[0] < begin[0]) throw new LayoutError(`the markers # hub:${pair} begin and # hub:${pair} end are not one pair`)
  const found = []
  for (let i = begin[0] + 1; i < end[0]; i++) {
    const m = new RegExp(`^\\s*# hub:${kind}:([a-z]+) v(\\d+)$`).exec(lines[i])
    if (!m) continue
    const close = lines.findIndex((l, j) => j > i && j < end[0] && l.trim() === `# /hub:${kind}:${m[1]}`)
    if (close < 0) throw new LayoutError(`# hub:${kind}:${m[1]} at line ${i + 1} does not close`)
    // an area inside an area, or the close of another one, is a broken pair
    const inner = lines.findIndex((l, j) => j > i && j < close && /^\s*# \/?hub:[a-z]+:[a-z]+( v\d+)?$/.test(l))
    if (inner >= 0) throw new LayoutError(`# hub:${kind}:${m[1]} at line ${i + 1} holds the marker ${lines[inner].trim()} at line ${inner + 1}: a pair is broken`)
    found.push({ channel: m[1], version: Number(m[2]), from: i, to: close })
    i = close
  }
  const mine = found.filter((a) => a.channel === CHANNEL)
  if (mine.length > 1) throw new LayoutError(`the area hub:${kind}:${CHANNEL} is there twice`)
  if (mine.length) {
    const a = mine[0]
    const have = lines.slice(a.from, a.to + 1)
    if (a.version > AREA_VERSION) return { text, note: `hub:${kind}:${CHANNEL} v${a.version} is newer than this skill's v${AREA_VERSION}: left as it is` }
    if (a.version === AREA_VERSION && have.join('\n') === area.join('\n')) return { text, note: null }
    lines.splice(a.from, a.to - a.from + 1, ...area)
    return { text: lines.join('\n'), note: `hub:${kind}:${CHANNEL} replaced:\n${diff(have, area)}` }
  }
  const before = found.filter((a) => a.channel < CHANNEL).at(-1)
  const at = before ? before.to + 1 : begin[0] + 1
  lines.splice(at, 0, ...area)
  return { text: lines.join('\n'), note: `hub:${kind}:${CHANNEL} added` }
}

function diff(a, b) {
  const out = []
  for (const l of a) if (!b.includes(l)) out.push(`- ${l}`)
  for (const l of b) if (!a.includes(l)) out.push(`+ ${l}`)
  return out.join('\n')
}

// topLevel reads the top-level keys of a workflow: [{ key, from, to }].
function topLevel(lines) {
  const keys = []
  lines.forEach((l, i) => {
    const m = /^([A-Za-z_"'][^:#]*):/.exec(l)
    if (m) keys.push({ key: m[1].replace(/["']/g, ''), from: i })
  })
  keys.forEach((k, i) => (k.to = i + 1 < keys.length ? keys[i + 1].from : lines.length))
  return keys
}

// jobsOf reads the jobs of a workflow: [{ id, from, to }] (from, to as lines).
export function jobsOf(text) {
  const lines = text.split('\n')
  const jobs = topLevel(lines).find((k) => k.key === 'jobs')
  if (!jobs) return { lines, jobs: null, list: [] }
  const list = []
  for (let i = jobs.from + 1; i < jobs.to; i++) {
    const m = /^ {2}([A-Za-z_][\w-]*):\s*(#.*)?$/.exec(lines[i])
    if (m) list.push({ id: m[1], from: i })
  }
  list.forEach((j, i) => (j.to = i + 1 < list.length ? list[i + 1].from : jobs.to))
  return { lines, jobs, list }
}

// addJob puts a job at the end of jobs: (before trailing blank lines).
// at the end of jobs:, exactly one blank line before the job, no
// blank lines multiplied, the file ends with one line break.
export function addJob(text, jobLines) {
  const { lines, jobs } = jobsOf(text)
  if (!jobs) throw new LayoutError('the workflow has no jobs:')
  const job = [...jobLines]
  while (job.length && job.at(-1).trim() === '') job.pop()
  let at = jobs.to
  while (at > jobs.from + 1 && lines[at - 1].trim() === '') at--
  let rest = at
  while (rest < lines.length && lines[rest].trim() === '') rest++
  const after = rest < lines.length ? ['', ...lines.slice(rest)] : []
  const out = [...lines.slice(0, at), '', ...job, ...after]
  while (out.length && out.at(-1) === '') out.pop()
  return out.join('\n') + '\n'
}

const onBlock = (text) => {
  const lines = text.split('\n')
  const on = topLevel(lines).find((k) => k.key === 'on' || k.key === 'true')
  return on ? lines.slice(on.from, on.to).join('\n') : ''
}
const isRelease = (text) => /\bpush\b/.test(onBlock(text)) && /\btags\b/.test(onBlock(text))
const isCI = (text) => /\bpull_request\b/.test(onBlock(text))
const RELEASES = /goreleaser\/goreleaser-action@|goreleaser release|gh release create|softprops\/action-gh-release@|ncipollo\/release-action@/

function workflowsIn(dir) {
  const d = join(dir, '.github/workflows')
  return existsSync(d) ? readdirSync(d).filter((f) => /\.ya?ml$/.test(f) && f !== 'cd.hub.yml').sort() : []
}

// legacyBrew tells the brew.yml the skill of brew-action v0.1 wrote.
const legacyBrew = (text) => text !== null && /Added by the skill\s*(#\s*)?brew-action/.test(text)

// withoutJobs removes jobs with the comment right above each; the comment
// above the next job stays with it.
export function withoutJobs(text, ids) {
  const { lines, list } = jobsOf(text)
  const cut = []
  for (const j of list.filter((x) => ids.includes(x.id))) {
    let from = j.from
    while (from > 0 && /^\s*#/.test(lines[from - 1])) from--
    let to = j.to
    while (to > j.from + 1 && (/^\s*#/.test(lines[to - 1]) || lines[to - 1].trim() === '')) to--
    while (to < j.to && lines[to].trim() === '') to++
    cut.push([from, to])
  }
  for (const [from, to] of cut.reverse()) lines.splice(from, to - from)
  return lines.join('\n')
}

// renameNeeds puts to (or nothing) for the ids in every needs: list.
export function renameNeeds(text, ids, to) {
  return text.replace(/^(\s+needs:\s*)\[([^\]]*)\]/gm, (all, head, body) => {
    const items = body.split(',').map((x) => x.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean)
    if (!items.some((x) => ids.includes(x))) return all
    const out = []
    for (const x of items.map((x) => (ids.includes(x) ? to : x))) if (x && !out.includes(x)) out.push(x)
    return `${head}[ ${out.join(', ')} ]`
  }).replace(/^([ \t]+needs:[ \t]*)([\w-]+)[ \t]*$/gm, (all, head, id) => (ids.includes(id) ? (to ? `${head}${to}` : `${head}[ ]`) : all))
    .split('\n')
    .reduce(blockNeeds(ids, to), { out: [], list: null })
    .out.join('\n')
}

// blockNeeds renames in the block form of needs:, one "- id" per line.
function blockNeeds(ids, to) {
  return (st, line) => {
    const head = /^([ \t]+)needs:[ \t]*(#.*)?$/.exec(line)
    if (head) {
      st.out.push(line)
      st.list = { indent: head[1].length, seen: [] }
      return st
    }
    // a comment or a blank line inside the list keeps it going
    if (st.list && (/^\s*(#.*)?$/.test(line))) {
      st.out.push(line)
      return st
    }
    const item = st.list && /^([ \t]*)-[ \t]+(["']?)([\w-]+)\2[ \t]*(#.*)?$/.exec(line)
    if (item && item[1].length >= st.list.indent) {
      const id = ids.includes(item[3]) ? to : item[3]
      if (id && !st.list.seen.includes(id)) {
        st.list.seen.push(id)
        st.out.push(`${item[1]}- ${id === item[3] ? `${item[2]}${id}${item[2]}` : id}${item[4] ? ` ${item[4]}` : ''}`)
      }
      return st
    }
    st.list = null
    st.out.push(line)
    return st
  }
}

// renameSourceTag rewrites the input source-tag of a brew-action step.
export function renameSourceTag(text, uses = PIN) {
  const lines = text.split('\n')
  let step = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(-\s+)?uses:\s*octomation\/brew-action@/.test(lines[i])) step = i
    else if (/^\s*-\s/.test(lines[i]) || /^\s{0,2}\S/.test(lines[i])) step = -1
    if (step >= 0 && /^\s+source-tag:/.test(lines[i])) {
      lines[i] = lines[i].replace('source-tag:', 'tag:')
      // tag is an input since v0.2.0: a step on an older pin moves with it
      lines[step] = lines[step].replace(/octomation\/brew-action@\S+(\s+#.*)?$/, uses)
    }
  }
  return lines.join('\n')
}

// connect plans every change: { files: Map<path, text>, notes }.
export function connect(dir, given = {}) {
  const notes = []
  const files = new Map()
  const wf = (f) => `.github/workflows/${f}`
  const read = (p) => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), 'utf8') : null)

  // the project's values: the options, else what the areas hold
  let hubText = read(wf('cd.hub.yml'))
  const held = hubText ? fromAreas(hubText) : {}
  const catalog = given.catalog ?? held.catalog
  if (!catalog) throw new LayoutError('--catalog: the tap the package is published into, owner/name, e.g. acme/homebrew-tap')
  if (!REPOSITORY_NAME.test(catalog)) throw new LayoutError(`--catalog ${catalog}: owner/name of the tap`)
  const name = given.name ?? held.name
  if (!name) throw new LayoutError('--name: the name of the package in the tap, e.g. maintainer')
  const kind = given.cask ? 'cask' : given.package?.includes('/Casks/') ? 'cask' : held.kind ?? 'formula'
  const p = {
    catalog,
    name,
    kind,
    package: given.package ?? held.package ?? `dist/homebrew/${kind === 'cask' ? 'Casks' : 'Formula'}/${name}.rb`,
    serviceUrl: given.serviceUrl ?? held.serviceUrl,
    serviceOpen: given.serviceOpen ?? held.serviceOpen,
    uses: SELF,
  }
  if (ownRepository(dir, given.repository)) notes.push(`the action's own repository: its areas call it as uses: ${SELF}`)
  else {
    const sha = given.sha !== undefined ? given.sha : resolveTag()
    p.uses = pinOf(sha)
    if (!sha) notes.push(`${REPOSITORY} ${TAG}: the commit of the tag is not known (no network, or no such tag yet): the areas pin the tag, marked ${PIN_MARK}; run again with the network to pin its sha`)
  }
  const a = areas(p)

  // cd.hub.yml
  if (hubText === null) {
    hubText = template('cd.hub.yml')
    notes.push(`${wf('cd.hub.yml')}: created from the skeleton`)
  } else if (!hubText.startsWith('# hub:cd.hub v1 ')) notes.push(`${wf('cd.hub.yml')}: its first line is not the skeleton's # hub:cd.hub v1; the areas go in all the same`)
  const merged = mergeStep(hubText)
  if (merged.changed) {
    hubText = merged.text
    notes.push(`${wf('cd.hub.yml')}: the job links merges the link files into a list, as publish takes them: jq -c -s . over .hub-links/*.json, a broken file fails the step`)
  }
  for (const [pair, k, area] of [['links', 'link', a.link], ['publish', 'publish', a.publish]]) {
    const r = place(hubText, pair, k, area)
    hubText = r.text
    if (r.note) notes.push(`${wf('cd.hub.yml')}: ${r.note}`)
  }
  if (hubText !== read(wf('cd.hub.yml'))) files.set(wf('cd.hub.yml'), hubText)

  // what the skill of brew-action v0.1 left, migrated: its brew.yml goes,
  // the job that calls it too (needs: names hub instead), and the input
  // source-tag of brew-action, renamed tag in v0.2.0, is rewritten
  const all = workflowsIn(dir).filter((f) => f !== 'brew.yml' || !legacyBrew(read(wf(f)))).map((f) => ({ f, text: read(wf(f)) }))
  const original = new Map(all.map((w) => [w.f, w.text]))
  const migrationNotes = notes.length
  if (legacyBrew(read(wf('brew.yml')))) {
    files.set(wf('brew.yml'), null)
    notes.push(`${wf('brew.yml')}: the workflow of the earlier skill, removed: cd.hub.yml does its work`)
  }
  for (const w of all) {
    let text = w.text
    const { lines, list } = jobsOf(text)
    // only the jobs that call the earlier skill's brew.yml: a brew.yml of
    // the project's own stays called
    const legacy = legacyBrew(read(wf('brew.yml'))) ? 'brew' : legacyBrew(read(wf('brew.yaml'))) ? 'brew' : null
    const gone = legacy ? list.filter((j) => /^\s+uses:\s*\.\/\.github\/workflows\/brew\.ya?ml\s*(#.*)?$/m.test(lines.slice(j.from, j.to).join('\n'))) : []
    if (gone.length) {
      text = withoutJobs(text, gone.map((j) => j.id))
      notes.push(`${wf(w.f)}: the job ${gone.map((j) => j.id).join(', ')} that called brew.yml removed; needs: names hub instead`)
    }
    const renamed = renameSourceTag(text, p.uses)
    if (renamed !== text) notes.push(`${wf(w.f)}: the input source-tag of brew-action is tag since v0.2.0: rewritten`)
    if (renamed !== w.text) {
      w.text = renamed
      w.migrated = gone.map((j) => j.id)
      files.set(wf(w.f), renamed)
    }
  }

  // the release workflow and its job hub
  const releases = all.filter((w) => isRelease(w.text))
  const withHub = releases.filter((w) => jobsOf(w.text).list.some((j) => j.id === 'hub'))
  let placed = false
  if (withHub.length) {
    placed = true
  } else if (!releases.length) {
    if (read(wf('cd.yml')) !== null) notes.push(`${wf('cd.yml')} is not run by pushed tags: add the job hub to the release workflow by hand`)
    else {
      placed = true
      files.set(wf('cd.yml'), template('cd.yml'))
      notes.push(`${wf('cd.yml')}: created, the minimal release workflow with the job hub`)
    }
  } else {
    const cands = releases.flatMap((w) => {
      const { lines, list } = jobsOf(w.text)
      return list.filter((j) => RELEASES.test(lines.slice(j.from, j.to).join('\n'))).map((j) => ({ ...w, job: j.id }))
    })
    const job = template('hub.job.yml').replace(/<the job that releases>/, '<job>').split('\n').filter((l, i, arr) => !(i === arr.length - 1 && l === ''))
    if (cands.length === 1) {
      placed = true
      const c = cands[0]
      let text = addJob(c.text, job.map((l) => l.replaceAll('<job>', c.job)))
      if (c.migrated?.length) text = renameNeeds(text, c.migrated, 'hub')
      files.set(wf(c.f), text)
      notes.push(`${wf(c.f)}: the job hub added after ${c.job}`)
      const { lines, list } = jobsOf(c.text)
      const rel = list.find((j) => j.id === c.job)
      const body = lines.slice(rel.from, rel.to).join('\n')
      if (!/name:\s*homebrew\b/.test(body)) {
        notes.push(`${wf(c.f)}: the job ${c.job} keeps no artifact homebrew; add, right after GoReleaser:\n      - name: Keep the package file for the tap\n        if: \${{ !contains(github.ref_name, '-') }}\n        uses: ${UPLOAD}\n        with:\n          name: homebrew\n          path: dist/homebrew/\n          if-no-files-found: error\n          retention-days: 30`)
      }
    } else {
      notes.push(`the job that releases is not found for sure (${cands.length ? cands.map((c) => `${c.f}: ${c.job}`).join(', ') : 'none with GoReleaser or a release'}); add to the release workflow:\n${job.join('\n')}`)
    }
  }

  // without the job hub the earlier layout stays as it was: it is what
  // still publishes
  const migrated = files.has(wf('brew.yml')) || all.some((w) => files.get(wf(w.f)) !== undefined && w.text !== original.get(w.f))
  if (!placed && migrated) {
    files.delete(wf('brew.yml'))
    for (const w of all) {
      if (w.text === original.get(w.f)) continue
      w.text = original.get(w.f)
      w.migrated = []
      files.delete(wf(w.f))
    }
    notes.splice(migrationNotes, notes.length - migrationNotes, ...notes.slice(migrationNotes).filter((n) => !/brew\.yml|source-tag/.test(n)))
    notes.push('the earlier brew.yml, its job and source-tag stay as they are until the job hub is in the release workflow; run this again after adding it')
  }

  // the CI and its job hub-check
  let ciFile = null
  const cis = all.filter((w) => isCI(w.text))
  const checked = cis.filter((w) => jobsOf(w.text).list.some((j) => j.id === 'hub-check'))
  if (checked.length) ciFile = checked[0].f
  else if (cis.length === 1) ciFile = cis[0].f
  else if (cis.length > 1) ciFile = cis.find((w) => w.f === 'ci.yml')?.f ?? cis[0].f
  let ciText
  if (!ciFile) {
    ciFile = 'ci.hub.yml'
    ciText = template('ci.hub.yml')
    notes.push(`${wf(ciFile)}: created, no workflow runs on pull_request`)
  } else {
    ciText = files.get(wf(ciFile)) ?? read(wf(ciFile))
    if (!jobsOf(ciText).list.some((j) => j.id === 'hub-check')) {
      ciText = addJob(ciText, template('hub-check.job.yml').replace(/\n$/, '').split('\n'))
      notes.push(`${wf(ciFile)}: the job hub-check added`)
    }
  }
  const r = place(ciText, 'check', 'check', a.check)
  if (r.note) notes.push(`${wf(ciFile)}: ${r.note}`)
  if (r.text !== read(wf(ciFile))) files.set(wf(ciFile), r.text)
  // a job removed where no hub came: needs: lose its name
  for (const w of all) {
    if (!w.migrated?.length) continue
    const t = files.get(wf(w.f))
    const hasHub = jobsOf(t).list.some((j) => j.id === 'hub')
    const next = renameNeeds(t, w.migrated, hasHub ? 'hub' : null)
    if (next !== t) files.set(wf(w.f), next)
  }
  return { files, notes }
}

export function main(argv, out = console) {
  const { values } = parseArgs({
    args: argv,
    options: {
      dir: { type: 'string', default: '.' },
      catalog: { type: 'string' },
      name: { type: 'string' },
      cask: { type: 'boolean' },
      package: { type: 'string' },
      'service-url': { type: 'string' },
      'service-open': { type: 'string' },
      repository: { type: 'string' },
      sha: { type: 'string' },
      check: { type: 'boolean', default: false },
    },
  })
  try {
    const { files, notes } = connect(values.dir, { catalog: values.catalog, name: values.name, cask: values.cask, package: values.package, serviceUrl: values['service-url'], serviceOpen: values['service-open'], repository: values.repository, sha: values.sha })
    for (const n of notes) out.log(n)
    if (values.check) {
      out.log(files.size ? `would change ${[...files.keys()].join(', ')}` : 'up to date')
      return files.size ? 1 : 0
    }
    for (const [p, t] of files) {
      if (t === null) {
        rmSync(join(values.dir, p))
        continue
      }
      mkdirSync(dirname(join(values.dir, p)), { recursive: true })
      writeFileSync(join(values.dir, p), t)
    }
    out.log(files.size ? `changed ${[...files.keys()].join(', ')}` : 'up to date')
    return 0
  } catch (err) {
    if (!(err instanceof LayoutError)) throw err
    out.error(`nothing changed: ${err.message}`)
    return 2
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2))
