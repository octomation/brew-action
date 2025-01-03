// Offline connection skill runs shared by the tests and fixture command.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { scratch } from './fake.mjs'

const here = (p) => fileURLToPath(new URL(`./${p}`, import.meta.url))
export const SKILL = here('../skills/brew-action/scripts')
export const env = { ...process.env, BREW_ACTION_REMOTE: join(scratch('no-remote-'), 'missing.git') }

function skill(dir, ...args) {
  const agents = spawnSync(process.execPath, [join(SKILL, 'agents.mjs'), 'AGENTS.md'], { cwd: dir, env, encoding: 'utf8' })
  assert.equal(agents.status, 0, agents.stderr)
  const workflows = spawnSync(process.execPath, [join(SKILL, 'workflows.mjs'), '--dir', dir, ...args], { env, encoding: 'utf8' })
  assert.equal(workflows.status, 0, workflows.stderr)
  return `${agents.stdout}${workflows.stdout}`
}

export function newProject() {
  const dir = scratch('skill-new-')
  cpSync(here('fixtures/skill/new/in'), dir, { recursive: true })
  skill(dir, '--catalog', 'example/homebrew-tap', '--name', 'hello')
  return { dir, fixture: here('fixtures/skill/new/out') }
}

export function legacyProject() {
  const dir = scratch('skill-legacy-')
  mkdirSync(join(dir, '.github'), { recursive: true })
  cpSync(here('fixtures/legacy/workflows'), join(dir, '.github/workflows'), { recursive: true })
  cpSync(here('fixtures/skill/new/in/AGENTS.md'), join(dir, 'AGENTS.md'))
  const out = skill(dir, '--catalog', 'acme/homebrew-tap', '--name', 'maintainer', '--service-open', 'maintainer service open')
  return { dir, fixture: here('fixtures/skill/legacy/out'), out }
}
