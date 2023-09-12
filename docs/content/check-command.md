---
title: Check a Formula
description: The check command of brew-action for maintainers — check a Formula or a Cask as the action does, offline or against the published release, and print the catalog record of a manifest.
---

# Check a Formula

```bash
npx --yes github:octomation/brew-action#v0.1.0 check \
  (--formula FILE | --cask FILE) [--name NAME] [--tag TAG] \
  [--repository OWNER/NAME] [--release] [--card FILE]
```

checks a Formula or a Cask by [the rules](/formula/) the action applies
before it publishes one, and writes nothing anywhere.

| Flag | Default | |
|:-----|:--------|:--|
| `--formula`, `--cask` | | the file; one of them |
| `--name` | file name | the package's name |
| `--tag` | `GITHUB_REF_NAME`, then the file's version | the release tag, `vX.Y.Z` |
| `--repository` | `GITHUB_REPOSITORY`, then the `origin` remote | the repository of the release |
| `--release` | off | read the published release (with `GITHUB_TOKEN`, if set) and check that every download is one of its assets and its sha256 the checksum of that file |
| `--card` | | a manifest, such as `.github/card.json`: check it with its icon and preview, relative to the current directory, and print the record the action would write |

## Examples

The Formula GoReleaser wrote, against its published release:

```console
$ brew-action check --release --formula dist/homebrew/Formula/maintainer.rb --tag v0.6.2
Formula/maintainer.rb: Formula maintainer v0.6.2, 4 download(s) from octomation/maintainer, every one an asset of the release with its checksum
```

The record of a project, from its root:

```console
$ brew-action check --formula dist/homebrew/Formula/reminders.rb --card .github/card.json
Formula/reminders.rb: Formula reminders v0.1.0, 4 download(s) from tact-app/reminders
{
  "schema": 1,
  "name": "reminders",
  …
}
```

The summary goes to stderr, the record to stdout.

## Exit codes

| Code | |
|:-----|:--|
| 0 | the file passes; with `--card`, the record is printed |
| 1 | refused: every problem on one line |
| 2 | a usage error |
