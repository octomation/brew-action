#!/usr/bin/env node
// agents.mjs puts the hub blocks into a publisher's AGENTS.md: the common
// block hub:presentation, word for word, and the block of this channel,
// hub:brew, by the exact algorithm of the hubs (presentation-block.md,
// edition 4). Every hub action's skill runs the same algorithm, so any order
// of the four skills gives one file, byte for byte, and a second run changes
// nothing.
//
//   node agents.mjs [AGENTS.md]          write the file, print what changed
//   node agents.mjs --check [AGENTS.md]  print what would change, exit 1 if anything
//
// Self-contained: no dependencies, the blocks are next to it in ../blocks/.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CHANNELS = ['brew', 'install', 'skills', 'vanity']
const OPEN = /^<!-- hub:([a-z]+) v(0|[1-9][0-9]*) -->$/
const close = (channel) => `<!-- /hub:${channel} -->`
const CLOSE = /^<!-- \/hub:([a-z]+) -->$/
const HEADING = /^ {0,3}(#{2,3})(?:[ \t]+(.*?))?[ \t]*$/
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const isBlank = (line) => line.trim() === ''

// parseBlock reads a canonical block: { channel, version, lines }.
export function parseBlock(text) {
  const lines = text.replace(/\n$/, '').split('\n')
  const m = OPEN.exec(lines[0])
  if (!m || lines.at(-1) !== close(m[1])) throw new Error('a block opens with <!-- hub:<channel> vN --> and closes with <!-- /hub:<channel> -->')
  return { channel: m[1], version: Number(m[2]), lines }
}

// fenced marks the lines of fenced code, the fences included. A closing
// fence is the opening one's character only, at least as many, then spaces
// or tabs; a backtick fence whose info string has a backtick is no fence.
function fenced(lines) {
  const inside = []
  let fence = null
  for (const line of lines) {
    if (fence) {
      inside.push(true)
      if (new RegExp(`^ {0,3}(\\${fence[0]}{${fence.length},})[ \\t]*$`).test(line)) fence = null
      continue
    }
    const f = FENCE.exec(line)
    if (f && !(f[1][0] === '`' && line.slice(line.indexOf(f[1]) + f[1].length).includes('`'))) {
      fence = f[1]
      inside.push(true)
      continue
    }
    inside.push(false)
  }
  inside.open = fence !== null
  return inside
}

// scan finds, outside fenced code, the headings of level 2 and 3 and the hub
// blocks: { headings: [{ at, level, text }], blocks: [{ channel, version, from, to }] }.
// Markers inside fenced code are text, and so is an opening marker whose
// closing one does not follow, outside fenced code, before another opening
// marker: taking it for a block would hide the rest of the file and, on the
// next run, let a block of ours close it.
function scan(lines) {
  const code = fenced(lines)
  const headings = []
  const blocks = []
  let open = null
  lines.forEach((line, at) => {
    if (code[at]) return
    if (open) {
      if (line === close(open.channel)) {
        blocks.push({ ...open, to: at })
        open = null
      }
      return
    }
    const m = OPEN.exec(line)
    if (m && closes(lines, code, at, m[1])) {
      open = { channel: m[1], version: Number(m[2]), from: at }
      return
    }
    const h = HEADING.exec(line)
    if (h) headings.push({ at, level: h[1].length, text: h[2] ?? '' })
  })
  return { headings, blocks }
}

// closes tells whether the marker opened at line at is closed, outside
// fenced code, before any other opening marker.
function closes(lines, code, at, channel) {
  for (let i = at + 1; i < lines.length; i++) {
    if (code[i]) continue
    if (lines[i] === close(channel)) return true
    if (OPEN.test(lines[i])) return false
  }
  return false
}

// refusal finds what rule 10 refuses, outside fenced code: a fence never
// closed, a marker without its pair, a block twice. { line, reason } with a
// 1-based line, or null.
function refusal(lines) {
  const code = fenced(lines)
  if (code.open) {
    const at = code.lastIndexOf(false) + 1
    return { line: at + 1, reason: 'a fenced code block opened here is never closed: a section added at the end would fall inside the code' }
  }
  const seen = new Map()
  let open = null
  for (let at = 0; at < lines.length; at++) {
    if (code[at]) continue
    const o = OPEN.exec(lines[at])
    const c = CLOSE.exec(lines[at])
    if (o) {
      if (open) return { line: open.at + 1, reason: `<!-- hub:${open.channel} --> has no closing marker before the next opening one` }
      open = { channel: o[1], at }
    } else if (c) {
      if (!open || open.channel !== c[1]) return { line: at + 1, reason: `<!-- /hub:${c[1]} --> closes no block opened before it` }
      if (seen.has(open.channel)) return { line: open.at + 1, reason: `hub:${open.channel} is here a second time (first at line ${seen.get(open.channel) + 1})` }
      seen.set(open.channel, open.at)
      open = null
    }
  }
  if (open) return { line: open.at + 1, reason: `<!-- hub:${open.channel} --> has no closing marker` }
  return null
}

const isRelease = (text) => /releas/i.test(text) || /релиз|Релиз/.test(text)

// shift sets the headings of a block to the level of its section: ### of the
// canonical text becomes level + 1, #### level + 2, and so on.
function shift(lines, level) {
  return lines.map((line) => line.replace(/^(#{3,6})(?=[ \t])/, (h) => '#'.repeat(Math.min(6, h.length - 3 + level + 1))))
}
const unshifted = (lines) => lines.map((line) => line.replace(/^#{1,6}(?=[ \t])/, '#'))

// sectionLevel is the level of the heading a line stands under, 2 without one.
const sectionLevel = (headings, at) => headings.filter((h) => h.at < at).at(-1)?.level ?? 2

// diff is a line diff of two small texts.
export function diff(a, b) {
  const n = a.length
  const m = b.length
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i++]}`)
      j++
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) out.push(`+ ${b[j++]}`)
    else out.push(`- ${a[i++]}`)
  }
  return out.join('\n')
}

// insert puts the blocks into the text of an AGENTS.md (null or '' for none)
// and returns { text, notes }: notes say what changed and what the skill
// leaves to the publisher. blocks are the canonical texts, the common block
// first.
export function insert(text, blocks) {
  const ours = blocks.map((b) => (typeof b === 'string' ? parseBlock(b) : b))
  const source = text ?? ''
  // the blocks are written with \n line breaks (rule 7): a file with \r
  // would end up with mixed ones, and the skills could read its headings
  // apart, so it is left for the owner to convert
  if (source.includes('\r')) {
    const line = source.slice(0, source.indexOf('\r')).split('\n').length
    return { text: source, refused: true, notes: [`line ${line}: the file has CR (U+000D) line breaks: nothing is changed; convert it to LF first, e.g. with dos2unix, and run again`] }
  }
  const trailing = source === '' || source.endsWith('\n')
  let lines = source === '' ? [] : source.replace(/\n$/, '').split('\n')
  const notes = []
  // rule 10: what the skills could read apart is left to the owner
  const refused = refusal(lines)
  if (refused) return { text: source, refused: true, notes: [`line ${refused.line}: ${refused.reason}; nothing is changed: fix it and run again`] }

  for (const block of ours) {
    const { headings, blocks: found } = scan(lines)
    const same = found.filter((b) => b.channel === block.channel)
    if (same.length > 1) notes.push(`${same.length} blocks hub:${block.channel}; the first one is kept up to date, the rest stay as they are`)
    const have = same[0]
    if (have) {
      const level = sectionLevel(headings, have.from)
      const want = shift(block.lines, level)
      const now = lines.slice(have.from, have.to + 1)
      if (have.version > block.version) {
        notes.push(`hub:${block.channel} v${have.version} is newer than this skill's v${block.version}: left as it is; update the skill`)
        continue
      }
      if (have.version === block.version && unshifted(now).join('\n') === unshifted(want).join('\n')) continue
      if (have.version === block.version) notes.push(`hub:${block.channel} v${block.version} was edited by hand: replaced\n${diff(now, want)}`)
      else notes.push(`hub:${block.channel} v${have.version} replaced with v${block.version}`)
      lines.splice(have.from, now.length, ...want)
      continue
    }

    const common = block.channel === 'presentation'
    const channels = found.filter((b) => CHANNELS.includes(b.channel))
    const presentation = found.find((b) => b.channel === 'presentation')
    let at // the line the block goes before
    if (common && channels.length) {
      at = channels[0].from
    } else if (!common && (channels.length || presentation)) {
      const before = channels.filter((b) => b.channel < block.channel).sort((a, b) => b.from - a.from)
      const prev = before.length ? before.reduce((x, y) => (x.channel > y.channel ? x : y)) : presentation
      if (prev) at = prev.to + 1
      else at = channels.filter((b) => b.channel > block.channel).sort((a, b) => a.from - b.from)[0].from
    }
    if (at !== undefined) {
      const want = shift(block.lines, sectionLevel(headings, at))
      const add = [...want]
      if (at > 0 && !isBlank(lines[at - 1])) add.unshift('')
      if (at < lines.length && !isBlank(lines[at])) add.push('')
      lines.splice(at, 0, ...add)
      notes.push(`hub:${block.channel} v${block.version} added`)
      continue
    }

    // no hub block yet: right after the heading of the release section and
    // one blank line, before anything of the section
    let section = headings.find((h) => isRelease(h.text))
    if (!section) {
      const tail = []
      if (lines.length && !isBlank(lines.at(-1))) tail.push('')
      lines.push(...tail, '## Before a release')
      section = { at: lines.length - 1, level: 2 }
      notes.push('no section about releases: added "## Before a release" at the end')
    }
    const want = shift(block.lines, section.level)
    let pos = section.at + 1
    const add = []
    if (pos < lines.length && isBlank(lines[pos])) pos++
    else add.push('')
    add.push(...want)
    if (pos < lines.length && !isBlank(lines[pos])) add.push('')
    lines.splice(pos, 0, ...add)
    notes.push(`hub:${block.channel} v${block.version} added`)
  }

  // rule 8: the step about the social preview, og.png, becomes
  // the step about docs/public/thumb.png, the one file of the hubs' cards and
  // the site's og:image; the only edit outside the markers, its diff printed
  const { blocks: after } = scan(lines)
  const inBlock = (at) => after.some((b) => at >= b.from && at <= b.to)
  lines.forEach((line, at) => {
    if (!inBlock(at) && /\bog\.png\b/.test(line)) {
      const next = line.replace(/\bog\.png\b/g, 'thumb.png')
      notes.push(`line ${at + 1}: og.png is now thumb.png (2400×1260 or 1200×630, at most 2 MiB; the image itself is yours to make)\n- ${line}\n+ ${next}`)
      lines[at] = next
    }
  })
  // what else contradicts thumb.png (a size, the geometry of an assert) is
  // named, not edited
  lines.forEach((line, at) => {
    if (inBlock(at)) return
    const sizes = [...line.matchAll(/\b(\d{3,4})\s*[×x]\s*(\d{3,4})\b/g), ...line.matchAll(/\bsize\b[^()]*\(\s*(\d{3,4})\s*,\s*(\d{3,4})\s*\)/g)]
    for (const m of sizes) {
      const size = `${m[1]}×${m[2]}`
      if (size !== '2400×1260' && size !== '1200×630') notes.push(`line ${at + 1} names the size ${size}; thumb.png is 2400×1260 or 1200×630: check it by hand\n  ${line.trim()}`)
    }
  })

  const out = lines.join('\n') + (trailing && lines.length ? '\n' : '')
  return { text: out, notes }
}

// blocksOf reads the blocks this skill puts: the common one, then brew.
export function blocksOf(dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'blocks')) {
  return ['presentation.md', 'brew.md'].map((f) => readFileSync(join(dir, f), 'utf8'))
}

function main(argv) {
  const check = argv.includes('--check')
  const file = argv.find((a) => !a.startsWith('--')) ?? 'AGENTS.md'
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null
  const { text, notes, refused } = insert(before, blocksOf())
  for (const n of notes) console.log(n)
  if (refused) return check ? 1 : 2
  if (text === (before ?? '')) {
    console.log(`${file}: up to date`)
    return 0
  }
  if (check) {
    console.log(`${file}: would change`)
    return 1
  }
  writeFileSync(file, text)
  console.log(`${file}: written`)
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)))
