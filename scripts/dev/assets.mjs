#!/usr/bin/env node
// assets writes the fixture of release assets the replay serves
// (offline.mjs): <out>/<owner>__<name>/<tag>/checksums.txt with the sha256
// of every download a package file names, as GoReleaser's checksums.txt
// lists them. The sums come from the package file itself, so the fixture
// proves nothing about a real release: ci's check --release does that for
// tests/fixtures/tap/maintainer.rb and sushi.rb.
//
//   node scripts/dev/assets.mjs <out> <package file>...
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { packageVersion, readPackage, releaseURL } from '../package.mjs'
const [out, ...files] = process.argv.slice(2)
for (const f of files) {
  const text = readFileSync(f, 'utf8'); const v = packageVersion(text)
  const lines = []; let where
  for (const u of readPackage(text).urls) { const r = releaseURL(u.value.replaceAll('#{version}', v)); where = r; lines.push(`${u.sums[0].value.toLowerCase()}  ${r.file}`) }
  const dir = `${out}/${where.repository.replace('/', '__')}/${where.tag}`; mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}/checksums.txt`, [...new Set(lines)].sort((a,b)=>a.slice(66)<b.slice(66)?-1:1).join('\n') + '\n'); console.log(dir)
}
