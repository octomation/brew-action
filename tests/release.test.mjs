// The release workflow and what it reads: changelog-action checks the note
// and the picture before the release and announces the release after it,
// both at one pin; its rules live in the action, not in a copy here. The
// version label of the picture is checked here, since the action does not
// read the source of the picture.

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const walk = (dir) =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  )

const ACTION = 'octomation/changelog-action'

test('cd checks with changelog-action before the release and announces with it after, at one pin by SHA', () => {
  const cd = read('.github/workflows/cd.yml')
  const pins = [...cd.matchAll(/uses:\s*octomation\/changelog-action@(\S+)(?: # (v\d+\.\d+\.\d+))?/g)].map((m) => `${m[1]} # ${m[2]}`)
  assert.equal(pins.length, 3, 'three calls: check, then publish to the changelog of the author and to the changelog of the line')
  // the check and the changelog of the line run one version; the maker's own
  // site keeps the layout of the previous contract, so its announcement, the
  // second call, may run an earlier release, still pinned by SHA
  assert.equal(new Set([pins[0], pins[2]]).size, 1, 'one version')
  for (const pin of pins) assert.match(pin, /^[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
  // check runs in the job release, before the release is created, and gives
  // its title and body
  const release = cd.slice(cd.indexOf('\n  release:'), cd.indexOf('\n  changelog:'))
  const check = release.indexOf(`uses: ${ACTION}@`)
  assert.ok(check > 0 && check < release.indexOf('gh release create'))
  assert.match(release.slice(check), /^[^\n]*\n\s+with:\n\s+command: check\n/)
  assert.match(release, /TITLE: \$\{\{ steps\.note\.outputs\.title \}\}/)
  assert.match(release, /BODY: \$\{\{ steps\.note\.outputs\.body-file \}\}/)
  // check builds the record publish will write: the inputs it is built from
  // are the same in every call
  const withOf = (at) => {
    const lines = cd.slice(at).split('\n').slice(1)
    const indent = /^(\s*)with:/.exec(lines[0])?.[1]
    assert.ok(indent !== undefined, 'a with: block')
    const fields = {}
    for (const l of lines.slice(1)) {
      if (/^\s*(#.*)?$/.test(l)) continue
      if (!l.startsWith(`${indent}  `)) break
      const kv = new RegExp(`^${indent}  ([a-z-]+):(?: (.*))?$`).exec(l)
      assert.ok(kv, `a key of with: in ${JSON.stringify(l)}`)
      fields[kv[1]] = kv[2] ?? ''
    }
    return fields
  }
  const [a, ...announces] = [...cd.matchAll(/uses:\s*octomation\/changelog-action@/g)].map((m) => withOf(m.index))
  const RECORD = ['project', 'kind', 'note', 'thumb', 'notes-url', 'source-tag']
  const pick = (w) => Object.fromEntries(RECORD.filter((k) => k in w).map((k) => [k, w[k]]))
  for (const b of announces) assert.deepEqual(pick(a), pick(b))
  assert.deepEqual(announces.map((b) => b['catalog-repository']), ['octopot/kamil.samigullin.info', 'octolab/changelog'])
  assert.equal(a['notes-url'], 'https://brew-action.octolab.org/changelog/{tag}/')
})

test('no copy of changelog-action: no checkout of its repository, no port of its rules', () => {
  const found = []
  for (const f of ['.github/workflows', '.github/actions', '.github/scripts'].flatMap(walk)) {
    const text = read(f)
    if (/repository:\s*octomation\/changelog-action/.test(text)) found.push(`${f}: checks out the action`)
    if (/changelog-action\/scripts\//.test(text)) found.push(`${f}: imports a file of the action`)
  }
  if (existsSync(join(ROOT, '.github/scripts/release-note.mjs'))) found.push('.github/scripts/release-note.mjs')
  assert.deepEqual(found, [])
})

// The picture of every announcement must not name another version; the
// action checks the PNG itself, not the source it was rendered from.
test('the version label of the picture is the newest release note', () => {
  const [newest] = readdirSync(join(ROOT, 'docs/content/changelog'))
    .filter((f) => /^v\d+\.\d+\.\d+\.md$/.test(f))
    .map((f) => f.slice(0, -3))
    .sort((a, b) => {
      const [x, y] = [a, b].map((t) => t.slice(1).split('.').map(Number))
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
    })
  assert.ok(existsSync(join(ROOT, 'docs/public/thumb.png')))
  assert.ok(read('docs/scripts/thumb.html').includes(`<div class="version">${newest}</div>`), `docs/scripts/thumb.html: the version label is not ${newest}; update it and render docs/public/thumb.png again`)
})
