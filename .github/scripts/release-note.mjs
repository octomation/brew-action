#!/usr/bin/env node
// cd's check of this repository's own release before the release exists and
// locks the tag: the note and the picture must pass what changelog-action
// asks of every project it announces (the `changelog` job of cd), so an
// announcement that would be refused never gets a release. Prints the
// release title and writes the release body.
//
//   node .github/scripts/release-note.mjs v0.2.0 "$RUNNER_TEMP/notes.md"
//
// The reading of the note follows changelog-action v0.1.0, scripts/note.mjs:
// the heading "# vX.Y.Z — Slogan." with a slogan of at most 48 characters,
// and a description in the front matter, if any, of one plain line of at
// most 400, without control characters. The record it would make is not
// vetted here: changelog-action's schema is not a dependency of this
// repository; the limits above are the ones of its #Line, slogan and
// description.

import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { thumb } from '../../scripts/core.mjs'

// oneLine turns every control character and every run of whitespace into
// one space, as changelog-action reads a line.
const oneLine = (s) => String(s ?? '').replace(/[\p{Cc}\u2028\u2029\s]+/gu, ' ').trim()

export const MAX_SLOGAN = 48
export const MAX_DESCRIPTION = 400
export const PICTURE = 'docs/public/thumb.png'
export const notePath = (tag) => `docs/content/changelog/${tag}.md`

// frontMatter reads the flat `key: value` lines of title and description
// between the leading `---` fences; anything else there is skipped.
export function frontMatter(text) {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(src)
  if (!m) return { fields: {}, body: src }
  const fields = {}
  for (const line of m[1].split('\n')) {
    const kv = /^(title|description):(?:\s+(.*))?$/.exec(line)
    if (!kv) continue
    let value = (kv[2] ?? '').trim()
    if (/^[>|[{&*!]/.test(value) || /^(null|~)$/i.test(value) || (value.startsWith("'") && !/^'.*'$/.test(value))) {
      throw new Error(`${kv[1]} must be a plain one-line value, not ${value}`)
    }
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value)
      } catch {
        throw new Error(`${kv[1]} is not a valid double-quoted string; use single quotes or escape it`)
      }
      if (typeof value !== 'string') throw new Error(`${kv[1]} is not a string`)
    } else if (/^'.*'$/.test(value)) value = value.slice(1, -1).replace(/''/g, "'")
    if (/[\p{Cc}\u2028\u2029]/u.test(value.replace(/[\t\n]/g, ' '))) throw new Error(`${kv[1]} holds a control character`)
    fields[kv[1]] = value
  }
  return { fields, body: src.slice(m[0].length) }
}

// readNote checks the note of a tag: { title, slogan, description, body },
// body being what follows the heading.
export function readNote(text, tag) {
  const { fields, body } = frontMatter(text)
  const lines = body.split('\n')
  let fence = null
  let index = -1
  for (let i = 0; i < lines.length && index < 0; i++) {
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i])
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null
    } else if (f) fence = f[1]
    else if (/^#\s+\S/.test(lines[i])) index = i
  }
  if (index < 0) throw new Error(`no heading; the note starts with "# ${tag} — Slogan."`)
  const title = lines[index].replace(/^#\s+/, '').replace(/\s+#+\s*$/, '').trim()
  const dash = /\s+[—–-]\s+/.exec(title)
  if (!dash || title.slice(0, dash.index) !== tag) throw new Error(`the heading "${title}" is not "${tag} — Slogan."`)
  if (/[\p{Cc}\u2028\u2029]/u.test(title)) throw new Error(`the heading holds a control character`)
  const slogan = oneLine(title.slice(dash.index + dash[0].length)).replace(/([^.])\.$/, '$1')
  if (!slogan) throw new Error(`the heading has no slogan after "${tag} —"`)
  if ([...slogan].length > MAX_SLOGAN) throw new Error(`the slogan "${slogan}" is ${[...slogan].length} characters, the limit is ${MAX_SLOGAN}`)
  if (fields.title !== undefined && fields.title !== title) throw new Error(`the title "${fields.title}" of the front matter differs from the heading "${title}"`)
  const description = fields.description === undefined ? null : oneLine(fields.description) || null
  if (description && [...description].length > MAX_DESCRIPTION) throw new Error(`the description is ${[...description].length} characters, the limit is ${MAX_DESCRIPTION}`)
  return { title, slogan, description, body: lines.slice(index + 1).join('\n').replace(/^\n+/, '') }
}

// check reads the note and the picture of a tag from root: { title, body }.
export function check(tag, root = '.') {
  const at = (p) => resolve(root, p)
  let text
  try {
    text = readFileSync(at(notePath(tag)), 'utf8')
  } catch (err) {
    throw new Error(err.code === 'ENOENT' ? `${notePath(tag)}: no release note at the tag` : err.message)
  }
  let note
  try {
    note = readNote(text, tag)
  } catch (err) {
    throw new Error(`${notePath(tag)}: ${err.message}`)
  }
  // the picture rule of the hubs
  const problems = thumb(readFileSync(at(PICTURE))).diagnostics.map((d) => (d.detail ? `${d.code} (${d.detail})` : d.code))
  if (problems.length) throw new Error(`${PICTURE}: ${problems.join('; ')}`)
  return note
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMain()) {
  const [tag, out] = process.argv.slice(2)
  try {
    if (!tag || !out) throw new Error('usage: release-note.mjs <tag> <body file>')
    const note = check(tag)
    writeFileSync(out, note.body)
    // stdout is the title: cd captures it
    console.log(note.title)
  } catch (err) {
    console.error(`::error::${err.message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`)
    process.exit(1)
  }
}
