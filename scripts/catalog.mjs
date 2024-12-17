// The check of the records of a tap (CONTRACT.md 7) as a function: what
// scripts/catalog-check.mjs runs on a tap's root, and what describe runs on
// the working copy its commit would leave, before it writes.
//
// - schema 2 (and any record but schema 1): cue vet -c -d '#Record' with the
//   package's schema/brew.cue; a schema newer than 2 passes (#Newer);
// - schema 1: hub-kit's own checkRecord, the exact rule of the released form
//   (the CUE #V1 is only its superset);
// - every record: catalog/<name>/ holds index.json and exactly the files the
//   record names, and its name is the directory's;
// - history/<name>/<tag>.json: #Version, the repository of the record,
//   the file of the record's tag equal to the record; a published record
//   without it is a warning;
// - the package files: a record behind its package and a package without a
//   record are warnings; a revoked package (CONTRACT.md 13) keeps neither a
//   record nor a history.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { HISTORY, notesOf } from './history.mjs'
import { checkRecord } from './hub-kit.mjs'
import { isRevoked } from './link.mjs'
import { KINDS, packageVersion } from './package.mjs'
import { SCHEMA } from './schema.mjs'

// checkCatalog checks catalog/ under root: { count, problems }. cue is a
// function that returns the cue binary to run, called only when a record
// needs it.
export async function checkCatalog(root, { cue }) {
  const dir = path.join(root, 'catalog')
  const problems = []
  const warnings = []
  const forCue = []
  const records = new Map()
  const newerNames = new Set()

  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory()).sort() : []
  let count = 0
  for (const name of names) {
    const file = path.join(dir, name, 'index.json')
    const rel = path.relative(root, file)
    if (!fs.existsSync(file)) {
      problems.push(`${path.relative(root, path.join(dir, name))}: no index.json`)
      continue
    }
    count++
    let record
    try {
      record = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (err) {
      problems.push(`${rel}: not JSON: ${err.message}`)
      continue
    }
    if (record?.schema === 2) records.set(name, record)
    if (Number.isInteger(record?.schema) && record.schema > 2) newerNames.add(name)
    const v1 = record?.schema === 1
    if (v1) problems.push(...checkRecord(record, { hub: 'tap', path: rel }))
    else forCue.push(file)

    // a record of a schema newer than 2 is passed as it is (#Newer): its
    // shape, its name included, is not this package's to know
    const newer = Number.isInteger(record?.schema) && record.schema > 2
    const recordName = v1 ? record.name : record?.project?.name
    if (!newer && recordName !== name) problems.push(`${rel}: the name is ${JSON.stringify(recordName)}, the directory ${name}`)
    if (!v1 && !newer) {
      const want = new Set([record.thumb, record.icon].filter(Boolean))
      const have = new Set(fs.readdirSync(path.join(dir, name)).filter((f) => f !== 'index.json'))
      for (const f of have) if (!want.has(f)) problems.push(`${rel}: ${f} is next to the record, which does not name it`)
      for (const f of want) if (!have.has(f)) problems.push(`${rel}: names ${f}, which is not there`)
    } else if (v1) {
      const want = new Set([record.icon, record.og].filter(Boolean))
      const have = new Set(fs.readdirSync(path.join(dir, name)).filter((f) => f !== 'index.json'))
      for (const f of have) if (!want.has(f)) problems.push(`${rel}: ${f} is next to the record, which does not name it`)
      for (const f of want) if (!have.has(f)) problems.push(`${rel}: names ${f}, which is not there`)
    }
  }

  // the history: every file of a version passes #Version, is of the
  // repository of its record, and the file of the record's tag equals the
  // record; a record without the file of its tag is a warning
  const hroot = path.join(root, HISTORY)
  const forVersion = []
  for (const name of fs.existsSync(hroot) ? fs.readdirSync(hroot).filter((n) => fs.statSync(path.join(hroot, n)).isDirectory()).sort() : []) {
    // the history of a record of a newer schema is that action's to know
    if (newerNames.has(name)) continue
    const record = records.get(name)
    if (!record) problems.push(`${HISTORY}/${name}/: no record catalog/${name}/index.json of schema 2; a revocation removes both`)
    for (const f of fs.readdirSync(path.join(hroot, name)).sort()) {
      const rel = `${HISTORY}/${name}/${f}`
      if (!f.endsWith('.json')) {
        problems.push(`${rel}: not a file of a version, <tag>.json`)
        continue
      }
      let v
      try {
        v = JSON.parse(fs.readFileSync(path.join(hroot, name, f), 'utf8'))
      } catch (err) {
        problems.push(`${rel}: not JSON: ${err.message}`)
        continue
      }
      forVersion.push(path.join(hroot, name, f))
      if (v?.tag !== f.slice(0, -5)) problems.push(`${rel}: its tag is ${JSON.stringify(v?.tag)}, the file name ${f}`)
      if (record && v?.repository_id !== record.repository_id) problems.push(`${rel}: repository_id ${v?.repository_id}, the record's ${record.repository_id}`)
      if (record && v?.tag === record.tag) {
        // the common part and the channel's field; listed_at is the
        // file's own, notes are the record's neighbors.changelog
        const pairs = [['repository_id'], ['tag'], ['sha'], ['published_at'], ['slogan'], ['links', 'release'], ['profile'], ['publisher'], ['package']]
        for (const k of pairs) {
          const a = k.reduce((o, x) => o?.[x], v)
          const b = k.reduce((o, x) => o?.[x], record)
          // absent on both sides is no difference; on one side only, it is
          if (JSON.stringify(a) !== JSON.stringify(b)) problems.push(`${rel}: ${k.join('.')} ${JSON.stringify(a)}, the record's ${JSON.stringify(b)}`)
        }
        const want = notesOf(record.neighbors) ?? undefined
        if (JSON.stringify(v?.notes) !== JSON.stringify(want)) problems.push(`${rel}: notes ${JSON.stringify(v?.notes)}, the record's neighbors.changelog ${JSON.stringify(want)}`)
      }
    }
  }
  for (const [name, record] of records) {
    if (record.profile === 'published' && typeof record.tag === 'string' && !fs.existsSync(path.join(hroot, name, `${record.tag}.json`))) {
      warnings.push(`catalog/${name}/index.json: version ${record.tag} has no file ${HISTORY}/${name}/${record.tag}.json; a publication on the new pin writes it`)
    }
  }
  // the package files: a record behind its package (a warning until the
  // next publication), a revoked package that keeps a record, a package
  // without a record that is not revoked (describe writes one)
  for (const kind of Object.keys(KINDS)) {
    const kdir = path.join(root, KINDS[kind].dir)
    for (const f of fs.existsSync(kdir) ? fs.readdirSync(kdir).filter((x) => x.endsWith('.rb')).sort() : []) {
      const name = f.slice(0, -3)
      const text = fs.readFileSync(path.join(kdir, f), 'utf8')
      const record = records.get(name)
      if (isRevoked(text)) {
        if (fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(hroot, name))) problems.push(`${KINDS[kind].dir}/${f}: revoked, but catalog/${name}/ or ${HISTORY}/${name}/ is still there`)
        continue
      }
      if (!fs.existsSync(path.join(dir, name))) warnings.push(`${KINDS[kind].dir}/${f}: no record; describe writes a derived one`)
      const version = packageVersion(text)
      if (record && version && record.tag !== `v${version}`) warnings.push(`catalog/${name}/index.json: stale record of ${record.tag}, the package file is at ${version}; the next publication fixes it`)
      if (record && record.package !== kind) problems.push(`catalog/${name}/index.json: package ${record.package}, the file is ${KINDS[kind].dir}/${f}`)
    }
  }

  if (forVersion.length) {
    let bin = null
    try {
      bin = await cue()
    } catch (err) {
      problems.push(`cue: ${err.message}`)
    }
    if (bin) {
      try {
        execFileSync(bin, ['vet', '-c', '-d', '#Version', SCHEMA, ...forVersion], { stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (err) {
        problems.push(String(err.stderr || err.stdout || err.message).trim())
      }
    }
  }

  if (forCue.length) {
    let bin = null
    try {
      bin = await cue()
    } catch (err) {
      problems.push(`cue: ${err.message}`)
    }
    if (bin) {
      try {
        execFileSync(bin, ['vet', '-c', '-d', '#Record', SCHEMA, ...forCue], { stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (err) {
        if (err.code === 'ENOENT') problems.push(`${bin} is not on PATH`)
        else problems.push(String(err.stderr || err.stdout || err.message).trim())
      }
    }
  }
  return { count, problems, warnings }
}
