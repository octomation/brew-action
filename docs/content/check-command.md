---
title: Check before a tag
description: The command line of brew-action — check prints the card the tap would get from a working copy, the axes, what refuses it and the warnings, before the tag; check --release checks a package file against its published release; link prints the link the other hubs keep; rewrite moves a tap to the card of this version.
---

# Check before a tag

```bash
npx --yes github:octomation/brew-action#v0.2.3 check [--name NAME] [--formula FILE | --cask FILE] \
  [--repository OWNER/NAME] [--catalog OWNER/NAME] [--service-url URL] [--service-open CMD] [--dir DIR]
npx --yes github:octomation/brew-action#v0.2.3 check --release (--formula FILE | --cask FILE) \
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
| `--catalog` | `octolab/homebrew-tap` | the tap whose file of the name is read without `--formula` or `--cask` |
| `--service-url`, `--service-open` | | as the inputs `service-url` and `service-open` of `publish` |
| `--dir` | the current directory | the working copy: `README.md`, `docs/public/thumb.png` and `docs/public/icon.svg` |

It reads the repository's metadata and topics through the API with
`GITHUB_TOKEN` (`GITHUB_TOKEN="$(gh auth token)"`), and the files from
the disk, so a new README, picture or icon can be checked before they are
committed. It prints the part of [the record](/record/) that does not
depend on the release: `repository_id`, `repository`, `project`, `thumb`,
`icon`, `package`, `service`, the facts of the package file (`platforms`,
`binaries`, `apps`, `version_command`, `macos`) and the card's `link`;
without a package file the facts and `link` are `null`. `profile`,
`publisher`, `tag`, `sha`, `published_at`, `slogan` and `links.release`
come with the release.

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
- a tap without a catalog site this action knows: it gets no card.

Everything else is a warning: a missing description or emoji, a homepage
that is not https, no `kind--…` or `theme--…` topic, a README without a
heading or a paragraph, a missing picture or icon; a Formula license
other than the repository's; a service without an address; no package
file to compare the kind with. In the action, `command: check` with a
`token` also asks the tap's gate and refuses a name `PUB_BREW` does not
admit, and refuses a repository whose id is not the workflow's.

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
  "macos": null,
  "link": {
    "url": "https://brew.octolab.org/maintainer/",
    "install": [{ "id": "brew", "command": "brew install --formula octolab/tap/maintainer" }],
    "life": [
      { "role": "upgrade", "command": "brew upgrade --formula octolab/tap/maintainer" },
      …
    ]
  }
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
npx --yes github:octomation/brew-action#v0.2.3 link (--formula FILE | --cask FILE) [--tag TAG] \
  [--name NAME] [--repository OWNER/NAME] [--catalog OWNER/NAME] [--service-url URL] [--dir DIR]
npx --yes github:octomation/brew-action#v0.2.3 link --hub DIR [--catalog OWNER/NAME]
```

The first form is `command: link`: it prints the link the other hubs keep
about the package, from the inputs and `.goreleaser.yml` of `--dir`, the
working copy at the tag. The file of `--formula` or `--cask` is not read:
its path gives the kind and the name.

```console
$ brew-action link --formula dist/homebrew/Formula/maintainer.rb --tag v0.6.2 --service-url http://maintainer.localhost:17841/
{"url":"https://brew.octolab.org/maintainer/","install":[{"id":"brew","command":"brew install --formula octolab/tap/maintainer"}],"life":[{"role":"upgrade","command":"brew upgrade --formula octolab/tap/maintainer"},{"role":"remove","command":"brew uninstall --formula octolab/tap/maintainer"},{"role":"start","command":"brew services start octolab/tap/maintainer"},{"role":"stop","command":"brew services stop octolab/tap/maintainer"}],"name":"maintainer","service":true,"service_url":"http://maintainer.localhost:17841/"}
```

No link (a prerelease, a private repository, a tap without a known
catalog site) prints nothing on stdout, the reason on stderr, and exits
0. `link --hub` prints the links of every package of a working copy of
the tap, from its records, keyed by repository id:
`{ "<repository_id>": { "repository", "url", "install", "life", … } }`, for
[the first filling](/describe/#the-neighbours) of the other hubs.
Revoked packages are left out, and so is a record that is not a card of
schema 1, with a note.

## Rewrite a tap

```bash
npx --yes github:octomation/brew-action#v0.2.3 rewrite --hub DIR [--catalog OWNER/NAME]
```

`rewrite` moves the cards and the history of a working copy of a tap to
the form of this version, in place, without the network and without a
token: each card of schema 2 (v0.2.0 to v0.2.2) or of schema 1 gets
`schema: 1`, the facts of its package file and its `link` by the rule of
addresses of `--catalog` (`octolab/homebrew-tap` by default), and each
`history/<name>/<tag>.json` gets `install`, the card's command for the
version the tap holds and `null` for every other. Every other field stays,
the `publisher` and the `profile` included; the Formulae and the Casks
keep their bytes. It prints the paths it wrote, and `left:` with the
reason for each file it left as it is: a card behind its package file, a
record of v0.1.0 or of a newer schema, a card of another name than its
directory, anything that is not a regular file or a directory. It follows
no symbolic link, the root included. A second run writes nothing. Run the
check of the tap after it, and commit both with the move of the tap's pin.

## Exit codes

| Code | |
|:-----|:--|
| 0 | passed, maybe with warnings |
| 1 | refused: every refusal on its own line, or every problem of the package file on one line |
| 2 | a usage error |
