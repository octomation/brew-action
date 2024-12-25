// ownership.yml: the grammar of the file, its writer, the invariant of the
// check of the tap and the early check of a publisher.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  checkRecords, claim, earlyCheck, fetchOwnership, formatOwnership, lineOf, MISSING, OwnershipError, parseOwnership, readOwnership,
} from '../scripts/ownership.mjs'
import { isPackageName } from '../scripts/package.mjs'

const GOOD = 'harness: {"1475521890": "lifeosm/harness"}\nmaintainer: {"325270885": "octomation/maintainer"}\nmaintainer-cli: {"325270885": "octomation/maintainer"}\n'
const parse = (text) => parseOwnership(text, { isName: isPackageName })
const FORM = 'expected <name>: {"<repository id>": "owner/repo"}'

test('the grammar: one line per name, sorted bytewise, every name once', () => {
  const { entries, problems } = parse(GOOD)
  assert.deepEqual(problems, [])
  assert.deepEqual([...entries.keys()], ['harness', 'maintainer', 'maintainer-cli'])
  assert.deepEqual(entries.get('maintainer'), { id: '325270885', label: 'octomation/maintainer', line: 2 })
  // an empty file holds no names
  assert.deepEqual(parse(''), { entries: new Map(), problems: [] })
  assert.deepEqual(readOwnership(Buffer.from(GOOD), { isName: isPackageName }), entries)
})

test('the grammar: every other form of a line is refused with its number and the expected form', () => {
  for (const line of [
    '',
    '# a comment',
    '  maintainer: {"325270885": "octomation/maintainer"}',
    'maintainer: {"325270885": "octomation/maintainer"} # the tool',
    'maintainer:  {"325270885": "octomation/maintainer"}',
    'maintainer: {"325270885":"octomation/maintainer"}',
    'maintainer: {325270885: "octomation/maintainer"}',
    "maintainer: {'325270885': 'octomation/maintainer'}",
    '"maintainer": {"325270885": "octomation/maintainer"}',
    'maintainer: {"0325270885": "octomation/maintainer"}',
    'maintainer: {"0": "octomation/maintainer"}',
    'maintainer: {"99999999999999999": "octomation/maintainer"}',
    'maintainer: {"325270885": "octomation"}',
    'maintainer: {"325270885": "octomation/maintainer/x"}',
    'maintainer: {"325270885": "octomation/maintainer", "1": "a/b"}',
    'maintainer:',
    'maintainer: 325270885',
    'Maintainer: {"325270885": "octomation/maintainer"}',
    'main_tainer: {"325270885": "octomation/maintainer"}',
    'maintainer: {"325270885": "octomation/maintainer"}\r',
  ]) {
    assert.deepEqual(parse(`harness: {"1475521890": "lifeosm/harness"}\n${line}\n`).problems, [`ownership.yml:2: ${FORM}`], JSON.stringify(line))
  }
  // a name of another domain's rule is that domain's: vanity takes a slash
  assert.deepEqual(parseOwnership('ecosystem/tablo: {"203407151": "octopot/tablo"}\n').problems, [])
  assert.deepEqual(parse('ecosystem/tablo: {"203407151": "octopot/tablo"}\n').problems, [`ownership.yml:1: ${FORM}`])
})

test('the grammar: unsorted, twice, no newline at the end; the first problem only', () => {
  assert.deepEqual(parse('maintainer: {"1": "a/b"}\nharness: {"2": "c/d"}\n').problems, ['ownership.yml:2: harness is out of order; lines are sorted by name'])
  // bytewise: a hyphen sorts before a letter, an upper case before a lower
  assert.deepEqual(parseOwnership('a-b: {"1": "a/b"}\naa: {"1": "a/b"}\n').problems, [])
  assert.deepEqual(parseOwnership('aa: {"1": "a/b"}\na-b: {"1": "a/b"}\n').problems, ['ownership.yml:2: a-b is out of order; lines are sorted by name'])
  assert.deepEqual(parse('harness: {"1": "a/b"}\nharness: {"1": "a/b"}\n').problems, ['ownership.yml:2: harness appears twice'])
  assert.deepEqual(parse('harness: {"1": "a/b"}\nharness: {"2": "c/d"}\n').problems, ['ownership.yml:2: harness appears twice'])
  assert.deepEqual(parse('harness: {"1": "a/b"}').problems, [`ownership.yml:1: ${FORM}`])
  assert.deepEqual(parse('harness: {"1": "a/b"}\nmaintainer: {"2": "c/d"}').problems, [`ownership.yml:2: ${FORM}`])
  assert.deepEqual(parse('x\ny\n').problems, [`ownership.yml:1: ${FORM}`])
  assert.deepEqual(parse('harness: {"1": "a/b"}\n\n').problems, [`ownership.yml:2: ${FORM}`])
  // readOwnership refuses with the first problem, and a missing file
  assert.throws(() => readOwnership('x\n'), (err) => err instanceof OwnershipError && err.message === `ownership.yml:1: ${FORM}`)
  assert.throws(() => readOwnership(null), (err) => err instanceof OwnershipError && err.message === MISSING)
  assert.equal(MISSING, 'ownership.yml is missing; every showcase holds its names in it')
})

test('the writer: the form the parser reads back, sorted, a newline after every line', () => {
  assert.equal(lineOf('maintainer', 325270885, 'octomation/maintainer'), 'maintainer: {"325270885": "octomation/maintainer"}')
  const { entries } = parse(GOOD)
  assert.equal(formatOwnership(entries), GOOD)
  assert.equal(formatOwnership(new Map()), '')
  const shuffled = new Map([...entries].reverse())
  assert.equal(formatOwnership(shuffled), GOOD)
  for (const text of [GOOD, '', 'a: {"1": "a/b"}\n']) assert.equal(formatOwnership(parse(text).entries), text)
})

test('a publication: claims a free name, keeps its own, rewrites a stale label, refuses another holder', () => {
  const { entries } = parse(GOOD)
  const c = claim(entries, 'pulse', 653571204, 'octomation/pulse')
  assert.equal(c.status, 'claimed')
  assert.equal(c.notice, 'pulse: claimed in ownership.yml for octomation/pulse (repository 653571204)')
  assert.equal(formatOwnership(c.entries), `${GOOD}pulse: {"653571204": "octomation/pulse"}\n`)
  assert.equal(entries.has('pulse'), false, 'the entries read stay as they are')
  assert.deepEqual(claim(entries, 'maintainer', 325270885, 'octomation/maintainer'), { status: 'yours', entries })
  const r = claim(entries, 'maintainer', 325270885, 'octomation/maint')
  assert.equal(r.status, 'relabelled')
  assert.equal(r.notice, 'maintainer: the line of ownership.yml named octomation/maintainer, now octomation/maint (repository 325270885); rewritten')
  assert.match(formatOwnership(r.entries), /^maintainer: \{"325270885": "octomation\/maint"\}$/m)
  const h = claim(entries, 'harness', 1, 'someone/harness')
  assert.equal(h.status, 'held')
  assert.deepEqual(h.entry, { id: '1475521890', label: 'lifeosm/harness', line: 1 })
})

test('the check: every name with records has its line, every record the line\'s repository; a line alone is a reservation', () => {
  const { entries } = parse(GOOD)
  const names = new Map([
    ['harness', [{ path: 'catalog/harness/index.json', id: 1475521890 }, { path: 'Formula/harness.rb', id: undefined }]],
    ['maintainer', [{ path: 'catalog/maintainer/index.json', id: 325270885 }, { path: 'history/maintainer/v0.6.1.json', id: 7 }]],
    ['pulse', [{ path: 'Formula/pulse.rb', id: undefined }]],
  ])
  assert.deepEqual(checkRecords(entries, names), [
    'history/maintainer/v0.6.1.json: repository 7 does not hold maintainer; ownership.yml gives it to octomation/maintainer (325270885)',
    'pulse has records but no line in ownership.yml',
  ])
  // maintainer-cli has a line and no records: a reservation, no message
  assert.deepEqual(checkRecords(entries, new Map()), [])
})

test('the early check: yours, free, held, a broken file refuses, an unread file is never a pass', async () => {
  const at = (text) => async () => text
  const ask = (name, id, o) => earlyCheck({ showcase: 'octolab/homebrew-tap', name, repositoryId: id, isName: isPackageName, ...o })
  assert.deepEqual(await ask('maintainer', 325270885, { raw: at(GOOD) }), { status: 'yours', message: 'maintainer: yours' })
  assert.deepEqual(await ask('pulse', 653571204, { raw: at(GOOD) }), { status: 'free', message: 'pulse: free, claimed by the first publication; a maintainer can reserve it now' })
  assert.deepEqual(await ask('harness', 653571204, { raw: at(GOOD) }), { status: 'held', message: 'harness: held by lifeosm/harness (repository 1475521890)' })
  assert.deepEqual(await ask('harness', 1, { raw: at('x\n') }), { status: 'invalid', message: `octolab/homebrew-tap: ownership.yml:1: ${FORM}` })
  assert.deepEqual(await ask('harness', 1, { raw: at(null), rest: null }), { status: 'unreadable', message: 'not checked: ownership.yml of octolab/homebrew-tap is not readable' })
  // a private tap: the raw file is not there, the contents API with the token is
  const calls = []
  const rest = async (method, path) => {
    calls.push(`${method} ${path}`)
    return { type: 'file', content: Buffer.from(GOOD).toString('base64') }
  }
  assert.equal((await ask('maintainer', 325270885, { raw: at(null), rest })).status, 'yours')
  assert.deepEqual(calls, ['GET /repos/octolab/homebrew-tap/contents/ownership.yml'])
  // the raw file comes first, without the token
  calls.length = 0
  assert.equal((await ask('maintainer', 325270885, { raw: at(GOOD), rest })).status, 'yours')
  assert.deepEqual(calls, [])
  // neither: a 404, an error, something that is not a file
  for (const r of [async () => null, async () => { throw new Error('403') }, async () => ({ type: 'dir', entries: [] })]) {
    assert.equal((await ask('maintainer', 1, { raw: async () => { throw new Error('offline') }, rest: r })).status, 'unreadable')
  }
  assert.deepEqual(await fetchOwnership('octolab/homebrew-tap', { raw: null, rest: null }), { unreadable: 'not checked: ownership.yml of octolab/homebrew-tap is not readable' })
  // a 404 of the file while the tap itself is readable: the file is missing
  const repoOnly = async (method, path) => (path === '/repos/octolab/homebrew-tap' ? { full_name: 'octolab/homebrew-tap' } : null)
  assert.deepEqual(await ask('maintainer', 1, { raw: at(null), rest: repoOnly }), { status: 'missing', message: 'octolab/homebrew-tap: ownership.yml is missing; every showcase holds its names in it' })
})
