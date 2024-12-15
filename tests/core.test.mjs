// The reference cases of the shared core: every case of fixtures/rules
// (but display.json, a catalog rule) and every snapshot of fixtures/snapshots.
// HUB_FIXTURES points at another copy of the fixtures; by default the copy in
// tests/fixtures/hub is used. Diagnostics compare as a set of field + class.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as core from '../scripts/core.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(process.env.HUB_FIXTURES ?? join(here, 'fixtures', 'hub'));
const rules = join(root, 'rules');
const snapshots = join(root, 'snapshots');

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const pairs = (diagnostics) => [...new Set(diagnostics.map((d) => `${d.field} ${d.class}`))].sort();

const counts = new Map();
function count(set, ok) {
  const c = counts.get(set) ?? { pass: 0, fail: 0 };
  c[ok ? 'pass' : 'fail']++;
  counts.set(set, c);
}

// Compares the values and the diagnostics as a set of pairs.
function check(set, actual, expected) {
  try {
    const { diagnostics: ad = [], ...av } = actual;
    const { diagnostics: ed = [], ...ev } = expected;
    assert.deepStrictEqual(av, ev);
    assert.deepStrictEqual(pairs(ad), pairs(ed));
    count(set, true);
  } catch (err) {
    count(set, false);
    throw err;
  }
}

function cases(file, run) {
  const suite = json(join(rules, file));
  for (const c of suite.cases) {
    test(`${file} ${c.name}`, () => check(file, run(c.input), c.expected));
  }
}

cases('description.json', (i) => core.describe(i.description));
cases('homepage.json', (i) => core.homepage(i.homepage));
cases('license.json', (i) => ({ license: core.licenseId(i.license) }));
cases('release-name.json', (i) => core.slogan(i.tag, i.name));
cases('release-state.json', (i) => core.releaseFields(i.repository, i.release));
cases('topics.json', (i) => core.axes(i.topics, i.is_template));
cases('channels.json', (i) => core.forChannel({ core: i.core, diagnostics: i.diagnostics }, i.channel));

{
  const dir = join(rules, 'readme');
  for (const c of json(join(dir, 'expected.json')).cases) {
    test(`readme ${c.name}`, () => {
      const text = c.file === null ? null : core.decodeReadme(readFileSync(join(dir, c.file)));
      check('readme', core.readme(text), c.expected);
    });
  }
}

{
  const dir = join(rules, 'media');
  const suite = json(join(dir, 'expected.json'));
  const load = (c, filler) => {
    if (c.file === null) return null;
    const bytes = readFileSync(join(dir, c.file));
    if (c.pad_to === undefined) return bytes;
    assert.ok(c.pad_to >= bytes.length, `pad_to of ${c.name} is shorter than the file`);
    return Buffer.concat([bytes, Buffer.alloc(c.pad_to - bytes.length, filler)]);
  };
  for (const c of suite.thumb) {
    test(`media thumb ${c.name}`, () => check('media thumb', core.thumb(load(c, 0)), c.expected));
  }
  for (const c of suite.icon) {
    test(`media icon ${c.name}`, () => check('media icon', core.icon(load(c, 0x20)), c.expected));
  }
}

// Every directory below snapshots/ with an expected.json is one snapshot variant.
function variants(dir) {
  const out = [];
  for (const entry of readdirSync(dir).sort()) {
    const path = join(dir, entry);
    if (!statSync(path).isDirectory()) continue;
    if (existsSync(join(path, 'expected.json'))) out.push(path);
    out.push(...variants(path));
  }
  return out;
}

const found = variants(snapshots);
test('snapshots: 62 variants', () => assert.equal(found.length, 62));

for (const dir of found) {
  test(`snapshot ${relative(snapshots, dir)}`, () => {
    const file = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name)) : null);
    const actual = core.coreOf({
      repo: json(join(dir, 'repo.json')),
      release: json(join(dir, 'release.json')),
      readme: file('README.md'),
      thumb: file('thumb.png'),
      icon: file('icon.svg'),
    });
    const expected = json(join(dir, 'expected.json'));
    try {
      assert.deepStrictEqual(actual.core, expected.core);
      assert.deepStrictEqual(Object.keys(actual.core), Object.keys(expected.core));
      assert.deepStrictEqual(Object.keys(actual.core.project), Object.keys(expected.core.project));
      assert.deepStrictEqual(pairs(actual.diagnostics), pairs(expected.diagnostics));
      count('snapshots', true);
    } catch (err) {
      count('snapshots', false);
      throw err;
    }
  });
}

after(() => {
  let pass = 0;
  let fail = 0;
  const lines = [`hub fixtures: ${root}`];
  for (const [set, c] of counts) {
    pass += c.pass;
    fail += c.fail;
    lines.push(`  ${set.padEnd(20)} ${c.pass}/${c.pass + c.fail}`);
  }
  lines.push(`  ${'total'.padEnd(20)} ${pass}/${pass + fail}`);
  if (existsSync(join(root, 'EDITION'))) lines.unshift(readFileSync(join(root, 'EDITION'), 'utf8').trim());
  console.log(lines.join('\n'));
});
