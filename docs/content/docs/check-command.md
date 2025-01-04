---
title: Check before a tag
description: The command line of brew-action — pure zero-network check prints the card the tap would get from a working copy and local JSON input; verify-release checks a package file against its published release; link prints the #BrewRef the other showcases keep.
---

# Check before a tag

```bash
gh api repos/<owner>/<repo> | npx --yes github:octomation/brew-action#v0.4.1 check \
  --repository-file - [--name NAME] [--formula FILE | --cask FILE] \
  [--repository OWNER/NAME] [--service-url URL] [--service-open CMD] [--dir DIR]
npx --yes github:octomation/brew-action#v0.4.1 verify-release (--formula FILE | --cask FILE) \
  [--name NAME] [--tag TAG] [--repository OWNER/NAME] [--dir DIR]
```

The first form is `command: check` of CI on a maintainer's machine: before
the tag, it makes **zero network calls** and prints the card the tap would
get, from an explicit local JSON file (`--event-file` or
`--repository-file`) and the working copy as it is, then the notes,
warnings and refusals. The second (`verify-release`) checks a package file
by [the rules](/formula/) `publish` applies, against the published release.
Neither writes anything anywhere.

## The card

| Flag | Default | |
|:-----|:--------|:--|
| `--event-file` | | path to a GitHub Actions event payload JSON file (e.g. `${{ github.event_path }}`) whose `.repository` object carries repository metadata; pass `-` for stdin; mutually exclusive with `--repository-file` |
| `--repository-file` | | path to a bare GitHub repository JSON object (e.g. `gh api repos/<owner>/<repo>`); pass `-` for stdin; mutually exclusive with `--event-file` |
| `--name` | the file name | the package's name in the tap; takes precedence over `--formula`/`--cask`; without either package file it is required |
| `--formula`, `--cask` | | optional local package file, e.g. from `goreleaser release --snapshot`, to check its kind, platforms, declared kind and service inputs; without either, package facts are `null` and `package-checked` is `false` |
| `--repository` | `GITHUB_REPOSITORY` (optional) | optional `owner/name` identity cross-check against `repo.full_name` (case-insensitive) |
| `--service-url`, `--service-open` | | as the inputs `service-url` and `service-open` of `publish` |
| `--dir` | the current directory | the working copy: `README.md`, `docs/public/thumb.png`, `docs/public/icon.svg` and `.github/hugs.json` |

Exactly one of `--event-file` or `--repository-file` is required (passing
both or neither is a usage error; there is no implicit fallback to
`GITHUB_EVENT_PATH`). The repository object must provide the required
fields strictly with no silent defaults: `id` (positive safe integer),
`full_name` (`owner/name`), `topics` (array of strings), `is_template`
(boolean), `archived` (boolean), and `fork` (boolean). Optional nullable
fields are `description`, `homepage`, `license` (`{ spdx_id }`), and
`parent` (`{ full_name }`). When `fork` is `true` and `parent.full_name` is
absent or empty (as in GitHub webhook event payloads), `project.upstream`
is `null` with an explanatory note.

Repository `id` and `full_name` come from the JSON input. When
`GITHUB_REPOSITORY_ID` is set and differs from `repo.id`, or when
`--repository` / `GITHUB_REPOSITORY` is set and differs from
`repo.full_name` (ASCII case-insensitive), `check` refuses. Working-copy
files (`README.md`, `docs/public/thumb.png`, `docs/public/icon.svg`,
`.github/hugs.json`) come from `--dir` (`GITHUB_WORKSPACE` in Actions).
Package facts come only from `--formula` or `--cask`: `check` never reads a
tap or calls the GitHub API, rejects `--catalog` / `catalog-repository` and
`token`, and ignores `github-token`.

It prints the part of [the record](/record/) that does not depend on the
release: `repository_id`, `repository`, `project`, `thumb`, `icon`,
`package`, `service`, and the facts of the package file (`platforms`,
`binaries`, `apps`, `version_command`, `macos`); without a package file
they are `null`. `schema`, `type`, `profile`, `written_by`, `tag`, `sha`,
`published_at`, `slogan`, `links.release` and `neighbors` come with the
publication. No address and no command: the site of the tap makes them.

It refuses on what `publish` only warns about, so that it is fixed before
the tag:

- a form error of the card: two values of a topic axis, an empty value, a
  value of another form than `[a-z0-9]+(-[a-z0-9]+)*`, `status--archived`,
  `kind--template` against the template flag, an invalid `.github/hugs.json`
  guide declaration or orphan `series--`, a picture or an icon that fails
  its check. Before a refusal for the topics, it says how many of GitHub's
  20 places are taken;
- a repository identity mismatch against `GITHUB_REPOSITORY` / `--repository`
  or `GITHUB_REPOSITORY_ID`;
- when `--formula` or `--cask` is given: a file of the wrong kind, a
  package file that gives no readable platforms, a declared kind the
  package contradicts (a `service do` block without `kind--service`, a Cask
  with an `app` without `kind--app`, or the reverse), or `--service-url` /
  `--service-open` for a package without a service.

Everything else is a warning or a note: a missing description or emoji, a
homepage that is not https, no `kind--…` or `theme--…` topic, a README
without a heading or a paragraph, a missing picture or icon, a Formula
license other than the repository's, a service without an address, or
`service-url`/`service-open` passed without a package file are warnings.
When neither `--formula` nor `--cask` is supplied, a `note:` says the
package was not checked (and the action output `package-checked` is
`false`). Gate admission (`PUB_BREW`) is enforced fail-closed by
`publish` before any write; tap name ownership (`ownership.yml`) is
enforced by `publish` and by `catalog-check`/`vet`.

A `note:` line prints the axes as read, and one more names each value
outside the values in use: no refusal and no warning, since the values are
open, but a typo such as `kind--clii` shows.

```console
$ gh api repos/octomation/maintainer | brew-action check --repository-file - \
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

`brew-action verify-release` checks a Formula or Cask against its published
GitHub release:

| Flag | Default | |
|:-----|:--------|:--|
| `--formula`, `--cask` | | the file; one of them |
| `--name` | the file name | the package's name |
| `--tag` | `GITHUB_REF_NAME`, then the file's version | the release tag, `vX.Y.Z` |
| `--repository` | `GITHUB_REPOSITORY`, then the `origin` remote | the repository of the release |
| `--dir` | the current directory | base directory for relative package paths and `origin` |

It reads the published release (with `GITHUB_TOKEN`, if set) and checks
the class or the cask token against the name, every `version` against the
tag, and that every download is one of the release's assets and its
sha256 the checksum of that file:

```console
$ brew-action verify-release --formula dist/homebrew/Formula/maintainer.rb --tag v0.6.2
Formula/maintainer.rb: Formula maintainer v0.6.2, 4 download(s) from octomation/maintainer, every one an asset of the release with its checksum
```

`verify-release` replaces `check --release` from v0.4.0 and earlier; passing
`--release` to `check` exits 2 with a pointer to `verify-release`.

## The link

```bash
npx --yes github:octomation/brew-action#v0.4.1 link --catalog OWNER/NAME (--formula FILE | --cask FILE) \
  [--tag TAG] [--name NAME] [--repository OWNER/NAME] [--dir DIR]
npx --yes github:octomation/brew-action#v0.4.1 link --hub DIR --catalog OWNER/NAME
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
