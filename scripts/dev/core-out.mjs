#!/usr/bin/env node
// core-out writes the core block of every snapshot variant, as the action
// builds it offline: the replay client answers the API (offline.mjs) and
// coreAt (source.mjs) reads the repository, the tag, its release and the
// files, as publish and describe do. One file per variant,
// <out>/<owner>__<name>[--head|--<tag>].json, in the form of the hub
// package's stubs/core/as-is/: no project.name, the keys in the order of
// the core, two-space JSON with \u escapes, a final newline.
//
//   node scripts/dev/core-out.mjs <out> [<snapshots>]
//
// <snapshots> defaults to tests/fixtures/hub/snapshots.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadSnapshots, replayClient } from '../offline.mjs'
import { asciiJSON } from '../record.mjs'
import { coreAt, releaseOf, tagCommit } from '../source.mjs'

// coreOut returns [{ block, core, diagnostics }] for every variant.
export async function coreOut(snapshots) {
  const out = []
  for (const r of loadSnapshots(snapshots).values()) {
    for (const v of r.variants) {
      // the default branch is answered by this variant; a tag by its own
      const { rest } = replayClient(snapshots, { variant: v.kind === 'head' ? 'head' : 'main' })
      const repo = await rest('GET', `/repos/${r.repo.full_name}`)
      // the version the artifact names: the variant's tag, none on head/
      const tag = v.kind === 'head' ? null : (v.release?.tag_name ?? null)
      let sha = null
      let release = null
      if (tag !== null) {
        sha = await tagCommit(rest, repo.full_name, tag)
        if (!sha) throw new Error(`${v.block}: no tag ${tag}`)
        release = await releaseOf(rest, repo.full_name, tag)
      }
      const { core, diagnostics } = await coreAt(rest, repo, { tag, sha, release })
      out.push({ block: v.block, core, diagnostics })
    }
  }
  return out
}

const main = async () => {
  const [dest, src] = process.argv.slice(2)
  if (!dest) {
    console.error('usage: node scripts/dev/core-out.mjs <out> [<snapshots>]')
    process.exit(2)
  }
  const snapshots = resolve(src ?? fileURLToPath(new URL('../../tests/fixtures/hub/snapshots', import.meta.url)))
  mkdirSync(dest, { recursive: true })
  const blocks = await coreOut(snapshots)
  for (const b of blocks) writeFileSync(join(dest, `${b.block}.json`), asciiJSON(b.core))
  console.log(`${blocks.length} core block(s) → ${resolve(dest)}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
