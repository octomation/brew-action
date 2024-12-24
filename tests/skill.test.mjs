// The skill brew-action on two projects, end to end: what agents.mjs and
// workflows.mjs write is compared with golden fixtures (golden.mjs), so the
// fixtures are the skill's own output and can't drift from it. A second
// run changes nothing.
//
// - new: a project with an AGENTS.md and no workflows (cd.hub.yml, cd.yml,
//   ci.hub.yml from the skeletons);
// - legacy: the workflows of maintainer v0.6.2 in the layout of the earlier
//   skill (its brew.yml and the job that calls it go, the job hub comes).
//
// Offline: the tag of the action is not resolved, the areas pin the tag
// (the commit of a tag is pinned by the test of resolveTag in tests/v0.2.test.mjs).

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { scratch } from './fake.mjs'
import { golden } from './golden.mjs'

const here = (p) => fileURLToPath(new URL(`./${p}`, import.meta.url))
const SKILL = here('../skills/brew-action/scripts')
const env = { ...process.env, BREW_ACTION_REMOTE: join(scratch('no-remote-'), 'missing.git') }

function skill(dir, ...args) {
  const agents = spawnSync(process.execPath, [join(SKILL, 'agents.mjs'), 'AGENTS.md'], { cwd: dir, env, encoding: 'utf8' })
  assert.equal(agents.status, 0, agents.stderr)
  const workflows = spawnSync(process.execPath, [join(SKILL, 'workflows.mjs'), '--dir', dir, ...args], { env, encoding: 'utf8' })
  assert.equal(workflows.status, 0, workflows.stderr)
  return `${agents.stdout}${workflows.stdout}`
}

function again(dir) {
  const agents = spawnSync(process.execPath, [join(SKILL, 'agents.mjs'), '--check', 'AGENTS.md'], { cwd: dir, env, encoding: 'utf8' })
  assert.equal(agents.status, 0, agents.stdout + agents.stderr)
  const workflows = spawnSync(process.execPath, [join(SKILL, 'workflows.mjs'), '--dir', dir, '--check'], { env, encoding: 'utf8' })
  assert.equal(workflows.status, 0, workflows.stdout + workflows.stderr)
  assert.match(workflows.stdout, /up to date\n$/)
}

test('the skill on a new project writes the golden AGENTS.md and workflows; a second run changes nothing', () => {
  const dir = scratch('skill-new-')
  cpSync(here('fixtures/skill/new/in'), dir, { recursive: true })
  skill(dir, '--catalog', 'example/homebrew-tap', '--name', 'hello')
  golden(dir, here('fixtures/skill/new/out'))
  again(dir)
})

test('the skill on the layout of the earlier skill (maintainer v0.6.2) migrates it to the golden one; a second run changes nothing', () => {
  const dir = scratch('skill-legacy-')
  mkdirSync(join(dir, '.github'), { recursive: true })
  cpSync(here('fixtures/legacy/workflows'), join(dir, '.github/workflows'), { recursive: true })
  cpSync(here('fixtures/skill/new/in/AGENTS.md'), join(dir, 'AGENTS.md'))
  const out = skill(dir, '--catalog', 'acme/homebrew-tap', '--name', 'maintainer', '--service-open', 'maintainer service open')
  assert.match(out, /the job brew that called brew\.yml removed/)
  golden(dir, here('fixtures/skill/legacy/out'))
  again(dir)
})
