// The package model: what the action reads in a Formula or a Cask, and what
// it refuses, on GoReleaser's own output and on packages of the live tap.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  checkName, checkPackage, className, compareVersions, installCommand, isPrerelease, packagePath, packageVersion, parseChecksums, parseVersion, readPackage,
  releaseURL, sourcesOf, tapName, UsageError,
} from '../scripts/package.mjs'
import { ASSETS, SOURCE, TAG, text } from './fake.mjs'

const formula = text('dist/homebrew/Formula/hello.rb')
const cask = text('dist/homebrew/Casks/hello-app.rb')
const sums = parseChecksums(text('dist/checksums.txt'))
const ok = (t, o = {}) => checkPackage(t, { kind: 'formula', name: 'hello', tag: TAG, repository: SOURCE, assets: new Set(ASSETS), checksums: sums, ...o })

test('class names follow Homebrew', () => {
  assert.equal(className('hello'), 'Hello')
  assert.equal(className('golangci-lint'), 'GolangciLint')
  assert.equal(className('go-1-x'), 'Go1X')
  assert.equal(className('reminders'), 'Reminders')
})

test('names are one kebab-case segment', () => {
  assert.equal(checkName('golangci-lint'), 'golangci-lint')
  for (const bad of ['Hello', 'tact/reminders', 'go@1.22', '-x', '', 'a'.repeat(101)]) assert.throws(() => checkName(bad), UsageError, bad)
})

test('versions and paths', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1n, 2n, 3n])
  for (const t of ['1.2.3', 'v1.2', 'v1.2.3-rc.1', 'v01.2.3', '']) assert.equal(parseVersion(t), null, t)
  assert.equal(isPrerelease('v1.2.3-rc.1'), true)
  assert.equal(isPrerelease('v1.2.3'), false)
  assert.equal(compareVersions('v1.10.0', 'v1.9.9'), 1)
  assert.equal(packagePath('formula', 'hello'), 'Formula/hello.rb')
  assert.equal(packagePath('cask', 'sushi'), 'Casks/sushi.rb')
  assert.equal(tapName('octolab/homebrew-tap'), 'octolab/tap')
  assert.equal(installCommand('cask', 'sushi', 'octolab/homebrew-tap'), 'brew install --cask octolab/tap/sushi')
  assert.equal(installCommand('formula', 'hello', 'octolab/homebrew-tap'), 'brew install octolab/tap/hello')
})

test('GoReleaser’s Formula passes', () => {
  const p = readPackage(formula)
  assert.equal(p.kind, 'formula')
  assert.deepEqual(p.classes, ['Hello'])
  assert.equal(p.urls.length, 4)
  assert.equal(packageVersion(formula), '1.2.3')
  assert.deepEqual(ok(formula), [])
  assert.deepEqual([...sourcesOf(formula)], ['octomation/hello'])
})

test('GoReleaser’s Cask passes, #{version} filled in', () => {
  const p = readPackage(cask)
  assert.equal(p.kind, 'cask')
  assert.deepEqual(p.tokens, ['hello-app'])
  assert.deepEqual(ok(cask, { kind: 'cask', name: 'hello-app' }), [])
  assert.deepEqual([...sourcesOf(cask)], ['octomation/hello'])
})

test('packages of the live tap pass: a GoReleaser Formula and a hand-made Cask', () => {
  const maintainer = text('tap/maintainer.rb')
  const assets = new Set(['maintainer_0.6.2_darwin-amd64.tar.gz', 'maintainer_0.6.2_darwin-arm64.tar.gz', 'maintainer_0.6.2_linux-amd64.tar.gz', 'maintainer_0.6.2_linux-arm64.tar.gz'])
  assert.deepEqual(checkPackage(maintainer, { kind: 'formula', name: 'maintainer', tag: 'v0.6.2', repository: 'octomation/maintainer', assets }), [])
  // its livecheck says url :url, a symbol, and is left out with its block
  const sushi = text('tap/sushi.rb')
  assert.deepEqual(checkPackage(sushi, { kind: 'cask', name: 'sushi', tag: 'v0.3.1', repository: 'octopot/sushi', assets: new Set(['sushi_0.3.1_darwin-arm64.zip']) }), [])
})

test('the kind, the class and the token must match', () => {
  assert.match(ok(cask)[0], /it is a Cask, not a Formula; pass it as cask/)
  assert.match(ok(formula, { kind: 'cask' })[0], /it is a Formula, not a Cask; pass it as formula/)
  assert.match(ok('puts 1\n')[0], /not a Formula/)
  assert.match(ok(formula, { name: 'hello-world' }).join(), /class Hello does not match the name hello-world: Formula\/hello-world\.rb defines class HelloWorld/)
  assert.match(ok(cask, { kind: 'cask', name: 'hello' }).join(), /cask "hello-app" does not match the name hello/)
  assert.match(ok(`${formula}\nclass Other < Formula\nend\n`).join(), /2 Formula classes/)
})

test('the version must be the release', () => {
  assert.match(ok(formula, { tag: 'v1.2.4' }).join(), /version "1\.2\.3" is not the release v1\.2\.4/)
  assert.match(ok(formula.replace(/^\s*version .*\n/m, '')).join(), /no version line; it must say version "1\.2\.3"/)
  assert.match(ok(cask.replace('version "1.2.3"', 'version :latest'), { kind: 'cask', name: 'hello-app' }).join(), /version :latest is not a fixed version/)
})

test('every download comes from the release of the repository', () => {
  assert.match(ok(formula, { repository: 'someone/else' }).join(), /does not download from the releases of someone\/else/)
  assert.deepEqual(ok(formula, { repository: 'Octomation/Hello' }), [], 'owner and name compare case-insensitively')
  assert.match(ok(formula.replace('download/v1.2.3/hello_1.2.3_linux-arm64', 'download/v1.2.2/hello_1.2.3_linux-arm64')).join(), /downloads from the release v1\.2\.2, not v1\.2\.3/)
  assert.match(ok(formula, { assets: new Set(['checksums.txt']) }).join(), /the release v1\.2\.3 has no asset hello_1\.2\.3_darwin-amd64\.tar\.gz/)
  assert.deepEqual(ok(formula, { assets: null }), [], 'offline: the names are not checked')
  const elsewhere = formula.replace('https://github.com/octomation/hello/releases/download/v1.2.3/hello_1.2.3_linux-arm64.tar.gz', 'https://example.com/hello.tar.gz')
  assert.match(ok(elsewhere).join(), /url https:\/\/example\.com\/hello\.tar\.gz does not download/)
  assert.deepEqual([...sourcesOf(elsewhere)].sort(), ['elsewhere', 'octomation/hello'])
  assert.match(ok(formula.replace(/^\s*url .*\n/gm, '')).join(), /no url: it downloads nothing/)
  assert.match(ok(cask.replace('v#{version}/hello_#{version}_darwin-arm64', 'v#{version}/hello_#{version.csv.first}_darwin-arm64'), { kind: 'cask', name: 'hello-app' }).join(), /interpolates more than #\{version\}/)
  assert.match(ok(formula.replace(/url "[^"]+linux-arm64[^"]+"/, 'url URL')).join(), /url URL is not a string the action can check/)
})

test('each download is bound to the sha256 of its own block, in a Formula and a Cask', () => {
  assert.equal(sums.size, 4)
  assert.equal(sums.get('hello_1.2.3_darwin-arm64.tar.gz'), '4d018fb341086ddffbd16435d5ad75d5fc51af1c2e4c0bb74987052d31f460bf')
  const pairs = (t) => Object.fromEntries(readPackage(t).urls.map((u) => [u.value.split('/').pop().replace('#{version}', '1.2.3').replace('#{version}', '1.2.3'), u.sums.map((x) => x.value)]))
  // url then sha256 in a Formula, sha256 then url in a Cask: the same pairs, the checksums file's
  const want = Object.fromEntries([...sums].map(([file, sum]) => [file, [sum]]))
  assert.deepEqual(pairs(formula), want)
  assert.deepEqual(pairs(cask), want)
  assert.deepEqual([...parseChecksums(`${'a'.repeat(64)}  x.tgz\n${'B'.repeat(64)} *y y.zip\n${'f'.repeat(128)}  z\nnot a line\n`)], [['x.tgz', 'a'.repeat(64)], ['y y.zip', 'b'.repeat(64)]])
})

test('a download without its sha256 is refused', () => {
  const deleted = formula.replace(/(hello_1\.2\.3_linux-arm64\.tar\.gz"\n)\s*sha256 "[0-9a-f]{64}"\n/, '$1')
  assert.notEqual(deleted, formula)
  assert.match(ok(deleted).join(), /url https:\/\/github\.com\/octomation\/hello\/releases\/download\/v1\.2\.3\/hello_1\.2\.3_linux-arm64\.tar\.gz has no sha256 in its block/)
  assert.match(ok(deleted, { checksums: null }).join(), /linux-arm64\.tar\.gz has no sha256 in its block/, 'offline too')
  const doubled = cask.replace(/(on_arm do\n)/, `$1      sha256 "${'0'.repeat(64)}"\n`)
  assert.match(ok(doubled, { kind: 'cask', name: 'hello-app' }).join(), /darwin-arm64\.tar\.gz has 2 sha256 lines in its block/)
  assert.match(ok(formula.replace(/sha256 "[0-9a-f]{64}"/, 'sha256 "abc"')).join(), /the sha256 of url .* is "abc", not 64 hex digits/)
})

test('a sha256 of another platform, or of another build, is refused', () => {
  // the darwin-amd64 and linux-amd64 sums swapped: both are sums of the release
  const darwin = sums.get('hello_1.2.3_darwin-amd64.tar.gz')
  const linux = sums.get('hello_1.2.3_linux-amd64.tar.gz')
  const swapped = formula.replace(darwin, 'DARWIN').replace(linux, darwin).replace('DARWIN', linux)
  const errors = ok(swapped)
  assert.equal(errors.length, 2, errors.join('\n'))
  assert.match(errors[0], new RegExp(`darwin-amd64\\.tar\\.gz: sha256 ${linux} is not the checksum of hello_1\\.2\\.3_darwin-amd64\\.tar\\.gz in the release v1\\.2\\.3 \\(${darwin}\\); the Formula was written for other archives`))
  assert.deepEqual(ok(swapped, { checksums: null }), [], 'offline the sums are not compared')
  const rebuilt = formula.replace(darwin, '0'.repeat(64))
  assert.match(ok(rebuilt).join(), /is not the checksum of hello_1\.2\.3_darwin-amd64\.tar\.gz/)
  // a file the checksums file does not list
  const partial = new Map([...sums].filter(([f]) => !f.includes('linux-arm64')))
  assert.match(ok(formula, { checksums: partial }).join(), /hello_1\.2\.3_linux-arm64\.tar\.gz is not in the checksums of the release v1\.2\.3/)
  // and in a Cask, where sha256 comes before url
  assert.match(ok(cask.replace(darwin, '0'.repeat(64)), { kind: 'cask', name: 'hello-app' }).join(), /darwin-amd64\.tar\.gz: sha256 0{64} is not the checksum/)
})

test('a download without its checksum is refused', () => {
  assert.match(ok(cask.replace(/sha256 "[0-9a-f]{64}"/, 'sha256 :no_check'), { kind: 'cask', name: 'hello-app' }).join(), /sha256 :no_check/)
})

test('comments are not code', () => {
  assert.deepEqual(ok(`# url "https://example.com/x.tar.gz"\n${formula}`), [])
  assert.deepEqual(ok(formula.replace('class Hello < Formula', '# class Other < Formula\nclass Hello < Formula')), [])
})

test('an empty, binary or huge file is refused', () => {
  assert.match(ok('')[0], /the Formula is empty/)
  assert.match(ok('class Hello < Formula\n\u0000')[0], /not text/)
  assert.match(ok('#'.repeat(1024 * 1024 + 1))[0], /larger than 1024 KiB/)
})

test('releaseURL splits a release download, and nothing else', () => {
  assert.deepEqual(releaseURL('https://github.com/o/r/releases/download/v1.0.0/a%20b.tgz'), { repository: 'o/r', tag: 'v1.0.0', file: 'a b.tgz' })
  for (const u of ['http://github.com/o/r/releases/download/v1/a', 'https://github.com/o/r/archive/v1.tar.gz', 'https://github.com/o/r/releases/download/v1/a?x=1', 'https://evil.example/o/r/releases/download/v1/a', 'nope']) {
    assert.equal(releaseURL(u), null, u)
  }
})
