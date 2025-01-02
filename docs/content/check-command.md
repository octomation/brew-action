---
title: Check before a tag
description: The command line of brew-action — check prints the card the tap would get from a working copy, the axes, what refuses it and the warnings, before the tag; check --release checks a package file against its published release; link prints the #BrewRef the other showcases keep.
---

# Check before a tag

```bash
npx --yes github:octomation/brew-action#v0.3.3 check [--name NAME] [--formula FILE | --cask FILE] \
  [--repository OWNER/NAME] [--catalog OWNER/NAME] [--service-url URL] [--service-open CMD] [--dir DIR]
npx --yes github:octomation/brew-action#v0.3.3 check --release (--formula FILE | --cask FILE) \
  [--name NAME] [--tag TAG] [--repository OWNER/NAME]
```

The first form is `command: check` of the CI on a maintainer's machine:
before the tag, it prints the card the tap would get, from the repository on GitHub
and the working copy as it is, then what refuses it and the warnings. The
second checks a package file by [the rules](/formula/) `publish` applies,
against the published release. Neither writes anything anywhere.

## The card

| Flag | Default | |
|:-----|:--------|:--|
| `--name` | the file name | the package's name in the tap; without `--formula` or `--cask` it is required |
| `--formula`, `--cask` | | a snapshot build's package file, e.g. from `goreleaser release --snapshot`, to compare the declared kind with and take the service from; without it, the tap's file of the name |
| `--repository` | `GITHUB_REPOSITORY`, then the `origin` remote | the repository on GitHub |
| `--catalog` | none | the tap whose file of the name is read without `--formula` or `--cask`; without it no tap is read |
| `--service-url`, `--service-open` | | as the inputs `service-url` and `service-open` of `publish` |
| `--dir` | the current directory | the working copy: `README.md`, `docs/public/thumb.png` and `docs/public/icon.svg` |

It reads the repository's metadata and topics through the API with
`GITHUB_TOKEN` (`GITHUB_TOKEN="$(gh auth token)"`), and the files from
the disk, so a new README, picture or icon can be checked before they are
committed. It prints the part of [the record](/record/) that does not
depend on the release: `repository_id`, `repository`, `project`, `thumb`,
`icon`, `package`, `service`, the facts of the package file (`platforms`,
`binaries`, `apps`, `version_command`, `macos`); without a package file
they are `null`. `schema`, `type`, `profile`, `written_by`, `tag`, `sha`,
`published_at`, `slogan`, `links.release` and `neighbors` come with the
publication. No address and no command: the site of the tap makes them.

It refuses on what `publish` only warns about, so that it is fixed before
the tag:

- a form error of the card: two values of a topic axis, an empty value, a
  value of another form than `[a-z0-9]+(-[a-z0-9]+)*`, `status--archived`,
  `kind--template` against the template flag, a picture or an icon that
  fails its check. Before a refusal for the topics, it says how many of
  GitHub's 20 places are taken;
- a declared kind the package contradicts: a `service do` block without
  `kind--service`, a Cask with an `app` without `kind--app`, or the
  reverse;
- `--service-url` or `--service-open` for a package without a service;
- a package file that gives no platform: the card names one at least;
- with `--catalog`, a name the tap's [`ownership.yml`](/publish/#ownershipyml)
  gives to another repository, `<name>: held by <owner/repo> (repository
  <id>)`, and a file there that breaks its form. A name that is this
  repository's, or free, is a note: `<name>: yours`, `<name>: free,
  claimed by the first publication; a maintainer can reserve it now`. A
  file it cannot read, the raw file of a public tap without a token or
  through the API with `GITHUB_TOKEN`, is a warning, `not checked:
  ownership.yml of <tap> is not readable`, never a pass. Without
  `--catalog` the name is not checked, and a note says so:
  `ownership.yml is not checked: no catalog-repository`.

Everything else is a warning: a missing description or emoji, a homepage
that is not https, no `kind--…` or `theme--…` topic, a README without a
heading or a paragraph, a missing picture or icon; a Formula license
other than the repository's; a service without an address; no package
file to compare the kind with. In the action, `command: check` with a
`token` also asks the tap's gate, the publisher's own question: would
the tap admit my publication? It refuses a repository whose id is not a
key of `PUB_BREW`, and a `note:` names a key whose value no longer names
the repository. It refuses a repository whose id is not the workflow's
too.

A `note:` line prints the axes as read, and one more names each value
outside the values in use: no refusal and no warning, since the values are
open, but a typo such as `kind--clii` shows.

```console
$ GITHUB_TOKEN="$(gh auth token)" brew-action check --name maintainer \
    --formula dist/homebrew/Formula/maintainer.rb --service-open 'maintainer service open'
{
  "repository_id": 325270885,
  "repository": "octomation/maintainer",
  "project": {
    "name": "maintainer",
    "title": "I'm a maintainer",
    "about": "Contribution assistant for open-source projects.",
    "description": null,
    "emoji": "👨‍🔧",
    …
    "kind": "service",
    "theme": "dev-workflow",
    …
  },
  "thumb": "thumb.png",
  "icon": "icon.svg",
  "package": "formula",
  "service": {
    "url": null,
    "open": "maintainer service open"
  },
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"],
  "binaries": ["maintainer"],
  "apps": [],
  "version_command": "maintainer version",
  "macos": null
}
note: axes: kind service, theme dev-workflow, family octolab, status active
warning: project.description: warning, README.md has no paragraph of prose after its heading; the field is null
warning: the service has no address: neither the service-url input nor the caveats name http://<name>.localhost:<port>/
passed: 0 refusal(s), 2 warning(s)
```

The card goes to stdout, in the byte form of the record; the notes, the
warnings, the refusals (`refused: …`) and the verdict go to stderr.

## A package against its release

| Flag | Default | |
|:-----|:--------|:--|
| `--release` | | this form |
| `--formula`, `--cask` | | the file; one of them |
| `--name` | the file name | the package's name |
| `--tag` | `GITHUB_REF_NAME`, then the file's version | the release tag, `vX.Y.Z` |
| `--repository` | `GITHUB_REPOSITORY`, then the `origin` remote | the repository of the release |

It reads the published release (with `GITHUB_TOKEN`, if set) and checks
the class or the cask token against the name, every `version` against the
tag, and that every download is one of the release's assets and its
sha256 the checksum of that file:

```console
$ brew-action check --release --formula dist/homebrew/Formula/maintainer.rb --tag v0.6.2
Formula/maintainer.rb: Formula maintainer v0.6.2, 4 download(s) from octomation/maintainer, every one an asset of the release with its checksum
```

`--tag` belongs to this form only: the card is checked before the tag.

## The link

```bash
npx --yes github:octomation/brew-action#v0.3.3 link --catalog OWNER/NAME (--formula FILE | --cask FILE) \
  [--tag TAG] [--name NAME] [--repository OWNER/NAME] [--dir DIR]
npx --yes github:octomation/brew-action#v0.3.3 link --hub DIR --catalog OWNER/NAME
```

The first form is `command: link`: it prints the `#BrewRef` the other
showcases keep about the package in the tap `--catalog`, from the inputs
and `.goreleaser.yml` of `--dir`, the working copy at the tag. The file of
`--formula` or `--cask` is not read: its path gives the kind and the
name. `service` is `true` only when the `brews` entry of the name has a
`service` block.

```console
$ brew-action link --catalog octolab/homebrew-tap --formula dist/homebrew/Formula/maintainer.rb --tag v0.6.2
{"type":"brew","showcase":"octolab/homebrew-tap","name":"maintainer","tag":"v0.6.2","package":"formula","service":true}
```

No link (a prerelease, a release marked a draft or a prerelease, a
private repository) prints nothing on stdout, the reason on stderr, and
exits 0. `link --hub` prints the links of every package of a working copy
of the tap `--catalog`, from its records, keyed by repository id, each
`#BrewRef` with its `repository` beside it:

```json
{
  "325270885": {
    "repository": "octomation/maintainer",
    "type": "brew",
    "showcase": "octolab/homebrew-tap",
    "name": "maintainer",
    "tag": "v0.6.2",
    "package": "formula",
    "service": true
  }
}
```

That is the file another showcase hands its `describe` for
[the first filling](/describe/#the-neighbours). Revoked packages are left
out, and so is a record that is not a card of contract 1, with a note.

## Exit codes

| Code | |
|:-----|:--|
| 0 | passed, maybe with warnings |
| 1 | refused: every refusal on its own line, or every problem of the package file on one line |
| 2 | a usage error |
