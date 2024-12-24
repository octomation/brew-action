// The facts of a card read from a package file: the platforms, the
// binaries and apps, the version command and the macOS.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { appsOf, binariesOf, cardFacts, macosOf, platformsOf, versionCommandOf } from '../scripts/channel.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const TAP = join(ROOT, 'tests/fixtures/homebrew-tap')
const text = (p) => readFileSync(join(TAP, p), 'utf8')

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
  // Homebrew's own path form names the same binary
  assert.equal(versionCommandOf(withTest('    system bin/"a", "version"'), 'formula'), 'a version')
  assert.equal(versionCommandOf(withTest('    system bin/"other", "version"'), 'formula'), null, 'not a binary of the package')
  assert.equal(versionCommandOf(withTest('    system bin/"a", "help"'), 'formula'), null, 'no version flag')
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
