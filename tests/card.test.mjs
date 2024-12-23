// The card of schema 1: the facts read from a package file, the one rule of
// addresses that gives every command, and rewrite, which moves a working
// copy of a tap to the card in place and never leaves it.

import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { installOf, lifeOf, linkOf, pageOf, siteOf, tapName, tapOfSite, versionInstallOf } from '../scripts/address.mjs'
import { appsOf, binariesOf, cardFacts, macosOf, platformsOf, versionCommandOf } from '../scripts/channel.mjs'
import { canonical } from '../scripts/record.mjs'
import { rewriteTap } from '../scripts/rewrite.mjs'
import { scratch } from './fake.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const TAP = join(ROOT, 'tests/fixtures/homebrew-tap')
const text = (p) => readFileSync(join(TAP, p), 'utf8')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))

// ------------------------------------------------------------------ address

test('the rule of addresses: the page, the install and the life of a package, each command explicit', () => {
  assert.equal(siteOf('Octolab/Homebrew-Tap'), 'https://brew.octolab.org/')
  assert.equal(siteOf('someone/homebrew-tap'), null)
  assert.equal(tapOfSite('https://brew.octolab.org/'), 'octolab/homebrew-tap')
  assert.equal(tapName('Octolab/Homebrew-Tap'), 'octolab/tap', 'as brew names the tap, in lower case')
  assert.equal(pageOf('octolab/homebrew-tap', 'hello'), 'https://brew.octolab.org/hello/')
  assert.deepEqual(installOf('formula', 'hello', 'octolab/homebrew-tap'), [{ id: 'brew', command: 'brew install --formula octolab/tap/hello' }])
  assert.deepEqual(installOf('cask', 'sushi', 'octolab/homebrew-tap'), [{ id: 'brew', command: 'brew install --cask octolab/tap/sushi' }])
  assert.deepEqual(lifeOf('cask', 'sushi', 'octolab/homebrew-tap', true).map((l) => l.role), ['upgrade', 'remove'], 'a Cask has no service')
  assert.deepEqual(lifeOf('formula', 'pulse', 'octolab/homebrew-tap', true), [
    { role: 'upgrade', command: 'brew upgrade --formula octolab/tap/pulse' },
    { role: 'remove', command: 'brew uninstall --formula octolab/tap/pulse' },
    { role: 'start', command: 'brew services start octolab/tap/pulse' },
    { role: 'stop', command: 'brew services stop octolab/tap/pulse' },
  ])
  assert.equal(linkOf({ catalog: 'someone/homebrew-tap', name: 'hello', kind: 'formula' }), null, 'no site, no link')
  assert.deepEqual(versionInstallOf({ catalog: 'octolab/homebrew-tap', name: 'hello', kind: 'formula', current: false }), null)
  // no command of a bad name, a bad kind or a bad tap
  for (const name of ['Hello', 'a b', 'a;b', '../x', '-x', '']) assert.throws(() => installOf('formula', name, 'octolab/homebrew-tap'), /kebab-case|name/, name)
  assert.throws(() => installOf('bottle', 'hello', 'octolab/homebrew-tap'), /formula or cask/)
  for (const tap of ['octolab', 'octolab/homebrew-tap/x', 'a b/c', '']) assert.throws(() => installOf('formula', 'hello', tap), /owner\/name/, tap)
})

// ------------------------------------------------------------------ facts

const FORMULA = `class Hello < Formula
  desc "Says hello"
  version "1.2.3"
  depends_on macos: ">= :sonoma"

  on_macos do
    if Hardware::CPU.intel?
      url "https://example.com/hello_darwin_amd64.tar.gz"
    end
    if Hardware::CPU.arm?
      url "https://example.com/hello_darwin_arm64.tar.gz"
    end
  end
  on_linux do
    if Hardware::CPU.intel? && Hardware::CPU.is_64_bit?
      url "https://example.com/hello_linux_amd64.tar.gz"
    end
  end

  livecheck do
    url "https://example.com/never.tar.gz"
  end

  def install
    bin.install "hello"
    bin.install "helper" => "hello-helper"
  end

  def caveats
    <<~EOS
      url "https://example.com/not-code.tar.gz"
    EOS
  end

  test do
    system "#{bin}/hello", "--version"
  end
end
`

test('the facts of a Formula: the platforms of its urls, its binaries, the command of its test, its macOS', () => {
  assert.deepEqual(platformsOf(FORMULA, 'formula'), ['darwin/amd64', 'darwin/arm64', 'linux/amd64'], 'livecheck and caveats are no downloads')
  assert.deepEqual(binariesOf(FORMULA, 'formula'), ['hello', 'hello-helper'], 'the target of a rename')
  assert.deepEqual(appsOf(FORMULA, 'formula'), [])
  assert.equal(versionCommandOf(FORMULA, 'formula'), 'hello --version')
  assert.equal(macosOf(FORMULA), 'sonoma')
  assert.deepEqual(Object.keys(cardFacts(FORMULA, 'formula')), ['platforms', 'binaries', 'apps', 'version_command', 'macos'])
  // else turns the condition; one url without blocks is every platform
  const elsed = 'class A < Formula\n  on_macos do\n    if Hardware::CPU.arm?\n      url "a"\n    else\n      url "b"\n    end\n  end\nend\n'
  assert.deepEqual(platformsOf(elsed, 'formula'), ['darwin/amd64', 'darwin/arm64'])
  assert.deepEqual(platformsOf('class A < Formula\n  url "a"\nend\n', 'formula'), ['darwin/amd64', 'darwin/arm64', 'linux/amd64', 'linux/arm64'])
  assert.deepEqual(platformsOf('class A < Formula\n  depends_on :linux\n  depends_on arch: :arm64\n  url "a"\nend\n', 'formula'), ['linux/arm64'])
  // the version command: a binary of the package with plain arguments, else none
  const withTest = (body) => `class A < Formula\n  def install\n    bin.install "a"\n  end\n  test do\n${body}\n  end\nend\n`
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a", "version"'), 'formula'), 'a version')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a --version"'), 'formula'), 'a --version')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/other", "version"'), 'formula'), null, 'not a binary of the package')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a", "$(rm -rf ~)"'), 'formula'), null, 'no shell')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a", ENV["X"]'), 'formula'), null, 'nothing but strings')
  assert.equal(versionCommandOf(withTest('    assert_match "x", shell_output("#{bin}/a")'), 'formula'), null, 'a system call only')
  assert.equal(versionCommandOf('class A < Formula\n  bin.install "a"\nend\n', 'formula'), null, 'no test block')
  assert.equal(macosOf('class A < Formula\n  # depends_on macos: :tahoe\nend\n'), null, 'a comment is no dependency')
  // a version command is a binary and one version flag, nothing else
  for (const flag of ['version', '--version', '-version', '-v', '-V']) assert.equal(versionCommandOf(withTest(`    system "#{bin}/a", "${flag}"`), 'formula'), `a ${flag}`, flag)
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a"'), 'formula'), null, 'no flag')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a", "help"'), 'formula'), null, 'not a version flag')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a", "version", "--short"'), 'formula'), null, 'more than the flag')
  assert.equal(versionCommandOf(withTest('    system "#{bin}/a serve --port=0"'), 'formula'), null, 'a command of another kind')
})

test('the platforms: a condition of two parts names both, the url of a resource is no download, facts out of form are omitted', () => {
  const compound = `class A < Formula
  if OS.mac? && Hardware::CPU.arm?
    url "https://example.com/a_darwin_arm64.tar.gz"
  end
  if OS.linux? && Hardware::CPU.intel?
    url "https://example.com/a_linux_amd64.tar.gz"
  end
end
`
  assert.deepEqual(platformsOf(compound, 'formula'), ['darwin/arm64', 'linux/amd64'])
  // a condition with ||, a negation or unless is not read: its url does not count
  const lone = (cond) => `class A < Formula\n  ${cond}\n    url "a"\n  else\n    url "b"\n  end\nend\n`
  for (const cond of ['if OS.mac? || Hardware::CPU.arm?', 'if !OS.mac?', 'if !Hardware::CPU.is_64_bit?', 'unless OS.linux?']) {
    assert.deepEqual(platformsOf(lone(cond), 'formula'), [], cond)
    assert.deepEqual(cardFacts(lone(cond), 'formula').platforms, [], 'nothing left: the check refuses it')
  }
  const mixed = 'class A < Formula\n  on_macos do\n    url "m"\n  end\n  unless OS.mac?\n    url "x"\n  end\nend\n'
  assert.deepEqual(platformsOf(mixed, 'formula'), ['darwin/amd64', 'darwin/arm64'], 'the readable url counts alone')
  const withResource = `class A < Formula
  on_macos do
    url "https://example.com/a_darwin.tar.gz"
  end
  resource "extra" do
    on_linux do
      url "https://example.com/extra_linux.tar.gz"
    end
    url "https://example.com/extra.tar.gz"
  end
end
`
  assert.deepEqual(platformsOf(withResource, 'formula'), ['darwin/amd64', 'darwin/arm64'], 'the urls of a resource are not the package')
  // no url the blocks place: no platform, which the check refuses
  assert.deepEqual(cardFacts('class A < Formula\n  def install\n  end\nend\n', 'formula').platforms, [])
  // not in the form of the schema: omitted, never written
  const cask = `cask "a" do
  depends_on macos: :Tahoe
  url "https://example.com/a.zip"
  app "Two  Spaces.app"
  app " Lead.app"
  app "Fine.app"
end
`
  assert.deepEqual(cardFacts(cask, 'cask'), { platforms: ['darwin/amd64', 'darwin/arm64'], binaries: [], apps: ['Fine.app'], version_command: null, macos: null })
})

test('the facts of a Cask: darwin unless it says linux, its apps and binaries, no version command', () => {
  const cask = `cask "sushi" do
  version "1.0.0"
  depends_on macos: :tahoe
  on_arm do
    url "https://example.com/sushi_arm64.zip"
  end
  on_intel do
    url "https://example.com/sushi_amd64.zip"
  end
  app "Sushi.app"
  binary "#{appdir}/Sushi.app/Contents/MacOS/sushi", target: "sushi-cli"
end
`
  assert.deepEqual(cardFacts(cask, 'cask'), { platforms: ['darwin/amd64', 'darwin/arm64'], binaries: ['sushi-cli'], apps: ['Sushi.app'], version_command: null, macos: 'tahoe' })
  // the fixtures of the tap
  assert.deepEqual(cardFacts(text('Casks/sushi.rb'), 'cask').apps, ['Sushi.app'])
  assert.equal(cardFacts(text('Formula/maintainer.rb'), 'formula').version_command, 'maintainer version')
})

// ------------------------------------------------------------------ rewrite

// a tap as v0.2.2 left it: the cards of schema 2 of the fixture tap and a
// history
function oldTap() {
  const dir = scratch('rewrite-')
  for (const [from, to] of [['Formula/maintainer.rb', 'Formula/maintainer.rb'], ['Casks/sushi.rb', 'Casks/sushi.rb']]) {
    mkdirSync(join(dir, to, '..'), { recursive: true })
    writeFileSync(join(dir, to), text(from))
  }
  for (const name of ['maintainer', 'sushi']) {
    mkdirSync(join(dir, 'catalog', name), { recursive: true })
    writeFileSync(join(dir, 'catalog', name, 'index.json'), text(`catalog/${name}/index.json`))
  }
  const card = json(join(dir, 'catalog/maintainer/index.json'))
  mkdirSync(join(dir, 'history/maintainer'), { recursive: true })
  for (const tag of [card.tag, 'v0.6.1']) {
    writeFileSync(join(dir, `history/maintainer/${tag}.json`), canonical({ schema: 1, repository_id: card.repository_id, tag, profile: 'derived', publisher: card.publisher, package: 'formula' }))
  }
  return { dir, tag: card.tag }
}

test('rewrite: the cards become schema 1 with their facts and link, the history gets install, a second run writes nothing', () => {
  const { dir, tag } = oldTap()
  const formula = readFileSync(join(dir, 'Formula/maintainer.rb'))
  const { rewritten, problems } = rewriteTap({ dir })
  assert.deepEqual(problems, [])
  assert.deepEqual(rewritten, ['catalog/maintainer/index.json', 'catalog/sushi/index.json', 'history/maintainer/v0.6.1.json', `history/maintainer/${tag}.json`])
  const card = json(join(dir, 'catalog/maintainer/index.json'))
  assert.equal(card.schema, 1)
  assert.equal(card.publisher, 'octomation/brew-action@v0.2.0', 'the publisher stays')
  assert.deepEqual(card.link.install, [{ id: 'brew', command: 'brew install --formula octolab/tap/maintainer' }])
  assert.deepEqual(json(join(dir, `history/maintainer/${tag}.json`)).install, card.link.install, 'the version the tap installs')
  assert.equal(json(join(dir, 'history/maintainer/v0.6.1.json')).install, null, 'Homebrew installs only the version of the file')
  assert.deepEqual(readFileSync(join(dir, 'Formula/maintainer.rb')), formula, 'the package files byte for byte')
  assert.deepEqual(rewriteTap({ dir }), { rewritten: [], problems: [] })
})

test('rewrite never leaves the tap: no symbolic link followed, no bad name, no card of another name', () => {
  const { dir } = oldTap()
  const outside = scratch('outside-')
  writeFileSync(join(outside, 'index.json'), text('catalog/maintainer/index.json'))
  const before = readFileSync(join(outside, 'index.json'))
  // a card directory that is a link out of the tap
  symlinkSync(outside, join(dir, 'catalog/linked'))
  // a card file that is a link
  mkdirSync(join(dir, 'catalog/pulse'))
  symlinkSync(join(outside, 'index.json'), join(dir, 'catalog/pulse/index.json'))
  // a directory that is no package name
  mkdirSync(join(dir, 'catalog/Bad_Name'))
  writeFileSync(join(dir, 'catalog/Bad_Name/index.json'), '{}')
  // a card in the directory of another name
  mkdirSync(join(dir, 'catalog/other'))
  writeFileSync(join(dir, 'catalog/other/index.json'), text('catalog/maintainer/index.json'))
  // a history file that is a link
  symlinkSync(join(outside, 'index.json'), join(dir, 'history/maintainer/v0.5.0.json'))
  const { problems } = rewriteTap({ dir })
  assert.ok(problems.includes('catalog/linked: not a directory; left as it is'), problems.join('\n'))
  assert.ok(problems.includes('catalog/pulse/index.json: not a regular file; left as it is'), problems.join('\n'))
  assert.ok(problems.includes('catalog/Bad_Name/: not a package name; left as it is'), problems.join('\n'))
  assert.ok(problems.includes('catalog/other/index.json: the card of "maintainer" in the directory of other; left as it is'), problems.join('\n'))
  assert.ok(problems.includes('history/maintainer/v0.5.0.json: not a regular file; left as it is'), problems.join('\n'))
  assert.deepEqual(readFileSync(join(outside, 'index.json')), before, 'nothing written outside the tap')
  assert.ok(lstatSync(join(dir, 'catalog/pulse/index.json')).isSymbolicLink())
  // the root itself is a working copy, not a link to one
  const link = join(scratch('root-'), 'tap')
  symlinkSync(dir, link)
  assert.throws(() => rewriteTap({ dir: link }), /a symbolic link, which rewrite does not follow/)
  assert.throws(() => rewriteTap({ dir, catalog: 'someone/homebrew-tap' }), /no catalog site/)
})

test('rewrite leaves a card behind its package, a record of v0.1.0 and a newer schema, and names each', () => {
  const { dir } = oldTap()
  writeFileSync(join(dir, 'Formula/maintainer.rb'), text('Formula/maintainer.rb').replaceAll('0.6.2', '0.6.3'))
  mkdirSync(join(dir, 'catalog/harness'))
  writeFileSync(join(dir, 'catalog/harness/index.json'), canonical({ schema: 1, name: 'harness', repository: 'lifeosm/harness', publisher: 'octomation/brew-action@v0.1.0' }))
  mkdirSync(join(dir, 'catalog/goimports'))
  writeFileSync(join(dir, 'catalog/goimports/index.json'), canonical({ schema: 3, anything: true }))
  const { rewritten, problems } = rewriteTap({ dir })
  assert.deepEqual(rewritten, ['catalog/sushi/index.json'])
  assert.ok(problems.some((p) => p.startsWith('catalog/maintainer/index.json: the card is of v0.6.2, Formula/maintainer.rb is at 0.6.3')), problems.join('\n'))
  assert.ok(problems.some((p) => p.startsWith('catalog/harness/index.json: not a card of schema 1 or 2')), problems.join('\n'))
  assert.ok(problems.includes('catalog/goimports/index.json: schema 3, newer than this version knows; left as it is'), problems.join('\n'))
  assert.ok(problems.includes('history/maintainer/v0.6.1.json: no card of maintainer this run wrote; left as it is'), problems.join('\n'))
})
