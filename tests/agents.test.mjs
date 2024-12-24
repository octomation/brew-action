// The skill's insertion of the hub blocks into a publisher's AGENTS.md
// (skills/brew-action/scripts/agents.mjs), blocks v1 of contract 1: the
// common block word for word, the places, the order, the levels, the
// replacement, the markers, the bytes, og.png, idempotence, and one
// file from the four skills in every order.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { blocksOf, insert, parseBlock } from '../skills/brew-action/scripts/agents.mjs'

const dir = new URL('fixtures/agents/', import.meta.url).pathname
const here = new URL('.', import.meta.url).pathname
const read = (f) => readFileSync(join(dir, f), 'utf8')
const [PRESENTATION, BREW] = blocksOf()
const NEIGHBOURS = { install: read('neighbours/install.md'), skills: read('neighbours/skills.md'), vanity: read('neighbours/vanity.md') }
const SKILLS = { brew: [PRESENTATION, BREW], ...Object.fromEntries(Object.entries(NEIGHBOURS).map(([c, b]) => [c, [PRESENTATION, b]])) }
const run = (text, channel = 'brew') => insert(text, SKILLS[channel]).text
const FILES = ['empty.md', 'release-section.md', 'edited-common.md', 'old-version.md', 'no-trailing-newline.md', 'three-blank-lines.md']

function permutations(xs) {
  if (xs.length <= 1) return [xs]
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]))
}

// HUB_PRESENTATION names the hubs' canonical text of the common block, a
// Markdown file with the block fenced: the skill's block must be that text,
// byte for byte.
test('the common block is the canonical text, word for word', (t) => {
  assert.equal(parseBlock(PRESENTATION).channel, 'presentation')
  assert.equal(parseBlock(PRESENTATION).version, 1)
  assert.equal(parseBlock(BREW).version, 1)
  assert.equal(parseBlock(BREW).channel, 'brew')
  if (!process.env.HUB_PRESENTATION) return t.skip('HUB_PRESENTATION is not set')
  const canonical = /````markdown\n([\s\S]*?)````/.exec(readFileSync(process.env.HUB_PRESENTATION, 'utf8'))[1]
  assert.equal(PRESENTATION, canonical)
})

test('an empty file gets the section at the end, then the group', () => {
  const { text, notes } = insert('', SKILLS.brew)
  assert.ok(text.startsWith('## Before a release\n\n<!-- hub:presentation v1 -->\n### How the hubs present this project\n'))
  assert.ok(text.endsWith('<!-- /hub:presentation -->\n\n<!-- hub:brew v1 -->\n### Homebrew tap\n' + BREW.split('\n').slice(2).join('\n')))
  assert.ok(notes.some((n) => n.includes('Before a release')))
  assert.equal(insert(null, SKILLS.brew).text, text)
})

test('a section about releases gets the group right after its heading and one blank line', () => {
  const text = run(read('release-section.md'))
  const lines = text.split('\n')
  const at = lines.indexOf('## Releasing')
  assert.equal(lines[at + 1], '')
  assert.equal(lines[at + 2], '<!-- hub:presentation v1 -->')
  assert.equal(lines[at + 3], '### How the hubs present this project')
  const end = lines.indexOf('<!-- /hub:brew -->')
  assert.equal(lines[end + 1], '')
  assert.equal(lines[end + 2], '1. `ci` is green on `main`.')
  // the text outside the markers is as it was
  const outside = text.replace(/\n<!-- hub:presentation v1 -->[\s\S]*<!-- \/hub:brew -->\n/, '')
  assert.equal(outside, read('release-section.md'))
})

test('headings inside a block follow the level of the section', () => {
  const text = run(read('old-version.md'))
  assert.ok(text.includes('<!-- hub:presentation v1 -->\n#### How the hubs present this project\n'))
  assert.ok(text.includes('<!-- hub:brew v1 -->\n#### Homebrew tap\n'))
})

test('a block of an older version is replaced as a whole, in place', () => {
  const { text, notes } = insert(read('old-version.md'), SKILLS.brew)
  assert.ok(!text.includes('An older text.') && !text.includes('An older channel text.'))
  assert.ok(notes.some((n) => n === 'replaced hub:presentation v0 with hub:presentation v1'))
  assert.ok(notes.some((n) => n === 'replaced hub:brew v0 with hub:brew v1'))
  assert.ok(text.indexOf('#### Old step') < text.indexOf('<!-- hub:presentation v1 -->'))
})

test('a block of a higher version is replaced too: the contracts started again at number 1', () => {
  for (const [brew, presentation] of [['v3', 'v2'], ['v9', 'v9']]) {
    const before = read('release-section.md').replace('## Releasing\n', `## Releasing\n\n<!-- hub:presentation ${presentation} -->\n### Earlier\n<!-- /hub:presentation -->\n\n<!-- hub:brew ${brew} -->\n### Earlier\n<!-- /hub:brew -->\n`)
    const { text, notes } = insert(before, SKILLS.brew)
    assert.ok(!text.includes('### Earlier') && !text.includes(`hub:brew ${brew}`) && !text.includes(`hub:presentation ${presentation} `), text)
    assert.ok(text.includes('<!-- hub:brew v1 -->') && text.includes('<!-- hub:presentation v1 -->'))
    assert.ok(notes.includes(`replaced hub:brew ${brew} with hub:brew v1`), notes.join('\n'))
    assert.ok(notes.includes(`replaced hub:presentation ${presentation} with hub:presentation v1`), notes.join('\n'))
    assert.ok(!notes.some((n) => n.includes('newer') || n.includes('update the skill')))
    assert.equal(insert(text, SKILLS.brew).text, text, 'a second run changes nothing')
  }
})

test('a block of the same version edited by hand is replaced, with a diff', () => {
  // the fixture holds a v1 block another skill wrote: of the same version, it is an edit
  const { text, notes } = insert(read('edited-common.md'), SKILLS.brew)
  assert.ok(!text.includes('Stand-in text'))
  assert.ok(notes.some((n) => n.includes('edited by hand') && n.includes('- Stand-in text that another skill wrote.')))
})

test('the same text at another heading level is not an edit', () => {
  const once = run(read('release-section.md'))
  const relevelled = once.replace('### How the hubs present this project', '#### How the hubs present this project')
  assert.equal(run(relevelled), relevelled)
})

test('the common block of another channel stays; ours goes after the previous channel by name', () => {
  const byInstall = run(read('release-section.md'), 'install')
  const both = run(byInstall)
  const p = both.indexOf('<!-- hub:presentation v1 -->')
  const b = both.indexOf('<!-- hub:brew v1 -->')
  const i = both.indexOf('<!-- hub:install v1 -->')
  assert.ok(p < b && b < i)
  assert.equal(both.split('<!-- hub:presentation').length, 2)
  assert.ok(both.includes('<!-- /hub:presentation -->\n\n<!-- hub:brew v1 -->'))
  assert.ok(both.includes('<!-- /hub:brew -->\n\n<!-- hub:install v1 -->'))
})

test('a channel block without the common one gets it right before', () => {
  const lone = read('release-section.md').replace('## Releasing\n', '## Releasing\n\n<!-- hub:skills v1 -->\n### Agent skills\n<!-- /hub:skills -->\n')
  const text = run(lone)
  assert.ok(text.indexOf('<!-- hub:presentation v1 -->') < text.indexOf('<!-- hub:brew v1 -->'))
  assert.ok(text.indexOf('<!-- hub:brew v1 -->') < text.indexOf('<!-- hub:skills v1 -->'))
})

test('a second run changes nothing', () => {
  for (const f of FILES) {
    const once = run(read(f))
    assert.equal(run(once), once, f)
    assert.deepEqual(insert(once, SKILLS.brew).notes.filter((n) => !n.includes('og.png')), [], f)
  }
})

test('the trailing newline stays as it was', () => {
  assert.ok(!run(read('no-trailing-newline.md')).endsWith('\n'))
  assert.ok(run(read('release-section.md')).endsWith('\n'))
})

test('markers inside fenced code are text, not blocks', () => {
  const fenced = '## Release\n\n```markdown\n<!-- hub:brew v1 -->\n## Releasing in code\n<!-- /hub:brew -->\n```\n'
  const text = run(fenced)
  assert.ok(text.startsWith('## Release\n\n<!-- hub:presentation v1 -->'))
  assert.ok(text.includes('```markdown\n<!-- hub:brew v1 -->\n## Releasing in code\n<!-- /hub:brew -->\n```'))
})

test('og.png: a step about og.png outside the blocks becomes thumb.png, with its diff, once', () => {
  const { text, notes } = insert(read('old-version.md'), SKILLS.brew)
  assert.ok(text.includes('The social preview is docs/public/thumb.png, 1200×630.'))
  assert.ok(!text.includes('og.png'))
  assert.ok(notes.some((n) => n.includes('og.png is now thumb.png') && n.includes('- The social preview is docs/public/og.png, 1200×630.') && n.includes('+ The social preview is docs/public/thumb.png, 1200×630.')))
  assert.deepEqual(insert(text, SKILLS.brew).notes, [])
  // a word that only contains og.png stays; og.png inside a block of another channel stays
  const other = '## Releasing\n\nSee blog.png and frog.png.\n\n<!-- hub:skills v1 -->\n### Agent skills\n\nThe og.png of skills.\n<!-- /hub:skills -->\n'
  const kept = run(other)
  assert.ok(kept.includes('See blog.png and frog.png.'))
  assert.ok(kept.includes('The og.png of skills.'))
})

test('og.png: a size other than thumb.png’s is named, not edited', () => {
  const { text, notes } = insert('## Releasing\n\nThe preview is docs/public/thumb.png, 1280×640.\n', SKILLS.brew)
  assert.ok(text.includes('1280×640'))
  assert.ok(notes.some((n) => n.includes('names the size 1280×640') && n.includes('check it by hand')))
  assert.ok(!insert('## Releasing\n\nThe preview is thumb.png, 2400×1260.\n', SKILLS.brew).notes.some((n) => n.includes('names the size')))
})

test('the four skills in every order give one file, byte for byte', () => {
  let orders = 0
  for (const f of FILES) {
    const results = new Set()
    for (const order of permutations(Object.keys(SKILLS))) {
      let text = read(f)
      for (const c of order) text = run(text, c)
      results.add(text)
      for (const c of order) assert.equal(run(text, c), text, `${f}: ${c} again`)
      orders++
    }
    assert.equal(results.size, 1, f)
    const [text] = results
    const order = [...text.matchAll(/^<!-- hub:([a-z]+) v\d+ -->$/gm)].map((m) => m[1])
    assert.deepEqual(order, ['presentation', 'brew', 'install', 'skills', 'vanity'], f)
  }
  console.log(`# ${orders} orders of four skills over ${FILES.length} files: one file each`)
})

test('a fence closes only with its own character', () => {
  const mixed = '# P\n\n```\n```~~~\n## Release example\n```\n\n## Releasing\n\ntext\n'
  const text = run(mixed)
  assert.ok(text.includes('## Releasing\n\n<!-- hub:presentation v1 -->'))
  assert.ok(text.includes('## Release example\n```\n'))
})

test('a file that ends with blank lines keeps them before the new section, and gets none more', () => {
  const source = read('three-blank-lines.md')
  const text = run(source)
  assert.ok(text.startsWith('# Agent guide\n\nNothing about it yet.\n\n\n\n## Before a release\n\n<!-- hub:presentation v1 -->'))
  // without a blank line at the end, one is added; an empty file starts with the heading
  assert.ok(run('# A\n').startsWith('# A\n\n## Before a release\n\n'))
  assert.ok(run('').startsWith('## Before a release\n\n'))
})

// a refusal: nothing is written, the reason and the line are named
const refuses = (source, line, words) => {
  const r = insert(source, SKILLS.brew)
  assert.equal(r.text, source)
  assert.equal(r.refused, true)
  assert.ok(r.notes[0].startsWith(`line ${line}: `), r.notes[0])
  assert.ok(r.notes[0].includes(words), r.notes[0])
}

test('a refusal: a fence that never closes', () => {
  refuses('# P\n\n~~~text\nexample\n', 3, 'never closed')
  refuses('# P\n\n```\nexample\n', 3, 'never closed')
})

test('a refusal: a carriage return', () => {
  refuses('## Release\n\ntext\r\n', 3, 'U+000D')
  refuses('## Release\r\n', 1, 'U+000D')
})

test('a refusal: an opening marker without its closing one', () => {
  refuses('# P\n\n<!-- hub:brew v1 -->\n\n## Releasing\n\nUser text that matters.\n', 3, 'no closing marker')
  refuses('# P\n\n<!-- hub:brew v1 -->\n\n```text\n<!-- /hub:brew -->\n```\n\n## Releasing\n', 3, 'no closing marker')
  refuses('<!-- hub:brew v1 -->\n<!-- hub:skills v1 -->\nx\n<!-- /hub:skills -->\n', 1, 'before the next opening one')
})

test('a refusal: a closing marker without its opening one', () => {
  refuses('# P\n\n<!-- /hub:brew -->\n', 3, 'closes no block')
  refuses('<!-- hub:brew v1 -->\nx\n<!-- /hub:skills -->\n', 3, 'closes no block')
})

test('a refusal: one block twice', () => {
  const block = '<!-- hub:brew v1 -->\nx\n<!-- /hub:brew -->\n'
  refuses(`## Release\n\n${block}\n${block}`, 7, 'second time (first at line 3)')
})

test('a refusal: markers in fenced code are text and refuse nothing', () => {
  const text = run('## Releasing\n\n```text\n<!-- /hub:brew -->\n<!-- hub:skills v1 -->\n```\n')
  assert.ok(text.includes('```text\n<!-- /hub:brew -->\n<!-- hub:skills v1 -->\n```'))
  assert.ok(text.includes('<!-- hub:presentation v1 -->'))
})

test('a refusal: the CLI writes nothing and exits 2, --check exits 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agents-refuse-'))
  const file = join(dir, 'AGENTS.md')
  writeFileSync(file, '# P\n\n```\nx\n')
  const cli = join(here, '..', 'skills', 'brew-action', 'scripts', 'agents.mjs')
  assert.equal(spawnSync(process.execPath, [cli, '--check', file]).status, 1)
  const r = spawnSync(process.execPath, [cli, file], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /^line 3: /)
  assert.equal(readFileSync(file, 'utf8'), '# P\n\n```\nx\n')
})
