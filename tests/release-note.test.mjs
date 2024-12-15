// cd's check of this repository's own release note and picture, the rules
// of changelog-action: ci runs it on the newest note, so a note that the
// announcement would refuse fails on main before it is tagged.

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { check, readNote } from '../.github/scripts/release-note.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

test('the newest release note and the picture pass what the announcement asks', () => {
  const tags = readdirSync(new URL('../docs/content/changelog/', import.meta.url))
    .map((f) => /^(v\d+\.\d+\.\d+)\.md$/.exec(f)?.[1])
    .filter(Boolean)
    .sort((a, b) => a.slice(1).localeCompare(b.slice(1), 'en', { numeric: true }))
  const newest = tags.at(-1)
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  assert.equal(newest, `v${version}`, 'package.json names the newest note')
  const note = check(newest, ROOT)
  assert.ok(note.title.startsWith(`${newest} — `))
  assert.ok(!note.body.startsWith('#'), 'the body is what follows the heading')
})

test('the heading gives the title and the slogan; the front matter may add a description', () => {
  assert.deepEqual(readNote('# v1.0.0 — Ship it.\n\nBody.\n', 'v1.0.0'), { title: 'v1.0.0 — Ship it.', slogan: 'Ship it', description: null, body: 'Body.\n' })
  assert.deepEqual(readNote('---\ntitle: "v1.0.0 — Ship it."\ndescription: One line.\n---\n\n# v1.0.0 — Ship it.\nBody.', 'v1.0.0').description, 'One line.')
  assert.equal(readNote('```\n# not a heading\n```\n# v1.0.0 — Wait...\n', 'v1.0.0').slogan, 'Wait...')
})

test('a note the announcement would refuse', () => {
  const refused = (text, message) => assert.throws(() => readNote(text, 'v1.0.0'), message)
  refused('Body only.\n', /no heading/)
  refused('# v1.0.1 — Wrong tag.\n', /is not "v1\.0\.0 — Slogan\."/)
  refused('# v1.0.0 —  \n', /is not "v1\.0\.0 — Slogan\."|no slogan/)
  refused(`# v1.0.0 — ${'x'.repeat(49)}\n`, /49 characters, the limit is 48/)
  refused('---\ntitle: v1.0.0 — Other.\n---\n# v1.0.0 — Ship it.\n', /differs from the heading/)
  refused(`---\ndescription: ${'x'.repeat(401)}\n---\n# v1.0.0 — Ship it.\n`, /401 characters, the limit is 400/)
  refused('---\ndescription: >\n  folded\n---\n# v1.0.0 — Ship it.\n', /plain one-line value/)
  refused('# v1.0.0 — Ship\u0007it.\n', /the heading holds a control character/)
  refused("---\ndescription: 'it's broken\n---\n# v1.0.0 — Ship it.\n", /plain one-line value/)
  refused('---\ndescription: "a\\u0007b"\n---\n# v1.0.0 — Ship it.\n', /holds a control character/)
  refused('---\ndescription: "unterminated\n---\n# v1.0.0 — Ship it.\n', /not a valid double-quoted string/)
})
