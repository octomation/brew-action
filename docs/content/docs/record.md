---
title: The catalog record
description: How brew-action writes catalog/<name>/ and history/<name>/ into the tap from the project's repository — the card of contract 1 of Hugs and its two profiles, where each field comes from, the facts of the package file, the card from the description, topics, README, picture, icon and release, the neighbours, the history, a revoked package, what a project provides and what a tap provides.
---

# The catalog record

What a person reads about a package in the tap — its emoji, its name and
what it is, its site, its kind, its picture and icon, the slogan of its
release, the address of its local service — comes from the project's own
repository. The action reads it, checks it against contract 1 of Hugs, and
writes it as `catalog/<name>/index.json`, with `thumb.png` and `icon.svg`
beside it, and the file of the version as `history/<name>/<tag>.json`:
`publish` in the same commit as the package; `describe` once, when a tap
is first filled.

## The record

```json
{
  "schema": 1,
  "type": "brew",
  "profile": "published",
  "repository_id": 325270885,
  "repository": "octomation/maintainer",
  "tag": "v0.6.2",
  "sha": "8b73de35768ff20dada7cd4930983e92c0513ba4",
  "published_at": "2026-11-27T18:25:27Z",
  "slogan": "Room to breathe",
  "links": { "release": "https://github.com/octomation/maintainer/releases/tag/v0.6.2" },
  "written_by": "octomation/brew-action@v0.3.3",
  "project": {
    "name": "maintainer",
    "title": "I'm a maintainer",
    "about": "Contribution assistant for open-source projects.",
    "description": null,
    "emoji": "👨‍🔧",
    "url": "https://maintainer.octolab.org/",
    "kind": "service",
    "theme": "dev-workflow",
    "family": "octolab",
    "status": "active",
    "archived": false,
    "fork": false,
    "upstream": null,
    "license": "MIT"
  },
  "neighbors": [
    {
      "type": "install",
      "showcase": "octolab/install",
      "name": "maintainer",
      "tag": "v0.6.2",
      "since": "v0.6.2",
      "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"]
    },
    { "type": "skills", "showcase": "octolab/skills", "name": "maintainer", "tag": "v0.6.2", "skills": ["maintainer"] },
    {
      "type": "changelog",
      "showcase": "octolab/changelog",
      "name": "maintainer",
      "tag": "v0.6.2",
      "notes": "https://maintainer.octolab.org/changelog/v0.6.2/",
      "slogan": "Fetch, status and the hub in one binary"
    }
  ],
  "package": "formula",
  "service": { "url": null, "open": "maintainer service open" },
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"],
  "binaries": ["maintainer"],
  "apps": [],
  "version_command": "maintainer version",
  "macos": null,
  "icon": "icon.svg",
  "thumb": "thumb.png"
}
```

This is the card, `#BrewRecord` of contract 1 of Hugs. Everything from
`schema` to `project` is the core every showcase shares: the same
repository gives the same core in every showcase that shows it.
`neighbors` is what the other showcases say about the project; `package`,
`service` and the facts of the package file belong to the tap. The card
holds facts only, no page address and no command: the site of the tap
makes the page of the package and every `brew` command from them.

| Field | From |
|:--|:--|
| `schema` | `1`, the number of the contract |
| `type` | `brew`, the type of the showcase |
| `profile` | `published` for a record `publish` wrote, `derived` for one `describe` wrote |
| `repository_id` | the GitHub id of the repository, which survives a transfer or a rename; `publish` checks it against the repository the workflow runs in |
| `repository` | its name, `owner/name`, as it is now |
| `tag` | the release tag: a stable `vX.Y.Z` for `publish`; for `describe`, the tag the package file downloads from, `v` + its `version` |
| `sha` | the commit the tag names |
| `published_at`, `links.release` | the GitHub release of the tag: when it was published, UTC to the second, and its page; both `null` for a tag without a release |
| `slogan` | the name of the release, `<tag> — <Slogan>.`, without the tag and the closing period |
| `written_by` | `octomation/brew-action@vX.Y.Z`, the action's own version, in both profiles |
| `project.name` | the package's name in the tap; it belongs to the repository its line of `ownership.yml` names, the card's `repository_id` |
| `project.title`, `project.description` | `README.md` at the tag: its first level-one heading and the first paragraph of prose after it |
| `project.emoji`, `project.about` | the description of the repository, `<emoji> <what it is>` |
| `project.url` | the homepage of the repository, when it is a plain https URL |
| `project.kind`, `theme`, `family`, `status` | the topics `kind--…`, `theme--…`, `family--…` and `status--…`, and the template flag |
| `project.series` | the optional `series--<slug>` topic within the family |
| `project.guides` | relative paths from `.github/hugs.json` at the release commit |
| `project.archived`, `fork`, `upstream`, `license` | GitHub: the flags, the parent of a fork, the SPDX id of the license |
| `neighbors` | the input `links` of `publish`, or `--links` of `describe`: the list of the links of the other showcases; `[]` when there are none |
| `package` | `formula` or `cask`: which file of the tap installs it |
| `service` | for a Formula with a `service do` block, `url`, the `service-url` input or the first `http://<name>.localhost:<port>/` in its `caveats`, and `open`, the `service-open` input; `null` without a service block, always `null` for a Cask |
| `platforms` | the Go `os/arch` pairs the package file downloads for, sorted, by the blocks around each `url` (`on_macos`, `on_linux`, `on_arm`, `on_intel`, `if Hardware::CPU.arm?`, `if OS.mac? && Hardware::CPU.arm?`) and `depends_on`, the urls of `resource` and `livecheck` blocks and of a condition with `unless`, `!` or `||` aside; a Cask is `darwin` unless it says otherwise; one at least, or `check` refuses |
| `binaries` | what the package puts on `PATH`: `bin.install` of a Formula, `binary` of a Cask, sorted |
| `apps` | the `app` stanzas of a Cask, sorted; `[]` for a Formula |
| `version_command` | the first `system` call of the Formula's `test do` block, a binary of the package with one version flag (`version`, `--version`, `-version`, `-v`, `-V`), such as `maintainer version`; `null` for a Cask or when the test runs anything else |
| `macos` | the lowest macOS the package asks for, as Homebrew names it (`depends_on macos: :tahoe`), else `null` |
| `icon` | `icon.svg` when `docs/public/icon.svg` at the tag passes its check, else `null` |
| `thumb` | `thumb.png` when `docs/public/thumb.png` at the tag passes its check, else `null` |

Every field is there in every record: what is not known says `null`. The
record is written in one byte form: two-space JSON in the contract's key
order, everything beyond ASCII escaped (the emoji included), a final
newline. Two runs of one release write the same bytes, and a record that
differs only in its spelling counts as the same.

The facts are read from the text of the package file and never guessed:
what it does not say plainly is left out, and the check of the tap reads
them again and refuses a card that disagrees. The license and the `desc`
stay out of the record: the tap reads them from the file it holds.

One record per package: each publication replaces the record before it.
Nothing updates it between publications: a project
[publishes again](/publish/#publish-again) to bring it up to date. The
tap shows what `brew` installs; the versions it has held are in
[the history](#the-history).

## Two profiles

- **published**: `publish` wrote it, about a stable release of the
  repository that `PUB_BREW` admits and that holds the name in the tap.
  `describe` leaves it as it is.
- **derived**: `describe` wrote it when the tap was first filled, for a
  package with no published record: a package nobody publishes with the
  action yet, a derived record of the contract before number 1. It needs no admission, and its tag may
  be a prerelease. The next publication replaces it.

## The card

The card is built from what the repository already says, the same way for
every hub. The optional series and guides have their own rules below.
For the other fields, a missing or invalid value usually gives `null` and
a warning. Run `check` to catch form errors before tagging.

- **The description** of the repository, `<emoji> <what it is>.`: the
  first token is `project.emoji` when it is an emoji (1 to 8 code points,
  no letter, digit, space or control), the rest, on one line with single
  spaces, is `project.about`.

  ```bash-template
  gh repo edit owner/tool --description "🧰 What the tool does." --homepage https://tool.octolab.org/
  ```

- **The homepage**, a plain https URL: `project.url`. Another one is left
  out with a warning; none at all is no warning.
- **The topics** `<axis>--<value>`, at most one value of each axis. The
  value is lowercase letters and digits with single hyphens inside,
  `[a-z0-9]+(-[a-z0-9]+)*`; the values are open, and the ones in use are
  for reference:

  | Axis | Values in use | Without one |
  |:--|:--|:--|
  | `kind--…` | `cli`, `app`, `action`, `service`, `library`, `research`, `catalog`, `template`, `site` | a warning; `template` when the repository is a template |
  | `theme--…` | `agents`, `dev-workflow`, `knowledge`, `productivity`, `go-toolkit`, `platform` | a warning |
  | `family--…` | `octolab`, `tact`, `sparkle`, `hugs`, `lifeos` | `null` |
  | `status--…` | `active`, `experimental`, `legacy` | `active` |

  A value outside the ones in use is kept as it is, with no warning;
  `check` names it, so that a typo such as `kind--clii` shows. Two values
  of an axis, an empty value (`kind--`), a value of another form,
  `status--archived` (an archived project is the Archived flag), or
  `kind--template` against the template flag, either way, is a **form
  error**. The older form `kind-cli` is no axis. GitHub keeps 20 topics;
  `check` says how many are taken before it refuses for them.
- **The kind against the package.** A Formula with a `service do` block
  goes with `kind--service`, a Cask with an `app` with `kind--app`, both
  ways. A mismatch is a warning for `publish`, and the record keeps the
  declared kind; `check` refuses on it.
- **The README**, `README.md` at the tag: its first level-one heading,
  without its emoji and markup, is `project.title` (a bare `Tool`,
  `Service`, `Module`, `Library`, `Template` or `Project` is not); the
  first paragraph of prose after it, at most 400 characters, is
  `project.description`.
- **The release**, named `<tag> — <Slogan>.`, such as
  `v1.2.3 — Room to breathe.`: the slogan is at most 48 characters.

## Series and guides

A project with `family--acme` and `series--tools` belongs to the tools
series of the acme family. Another family can use the same series name
independently. Refresh the current card to pick up a change of topics.

A project can supply one or both guide paths in `.github/hugs.json`:

```json
{"guides":{"human":"docs/","agent":"docs/agents/"}}
```

For a website at `https://example.org/tools/editor`, the second path
opens `https://example.org/tools/editor/docs/agents/`. A new path takes
a new release. A change of website only takes a refresh of the card.

`check` reads the working copy. Publication reads the file at the tagged
commit. Use a regular UTF-8 file of at most 4096 bytes. A series without a
family, an invalid declaration or an unverifiable file stops publication.
Absent fields are omitted. Upgrade Hugs and the tap's catalog check before
using either field. Older readers of contract 1 reject the new keys.

## The picture and the icon

- **`docs/public/thumb.png`** at the tag: a PNG of 2400×1260 or 1200×630,
  at most 2 MiB. The same picture is the `og:image` of the project's site
  and the picture of its release announcements. Written as
  `catalog/<name>/thumb.png`.
- **`docs/public/icon.svg`** at the tag: an SVG of at most 64 KiB, UTF-8
  XML with an `svg` root, without scripts, `foreignObject`, event
  attributes, external references, CSS `@import` or `image-set`. Written
  as `catalog/<name>/icon.svg`.

A file that is missing is a warning; a file that fails its check is a
**form error**. Either way the record says `null` and nothing is copied,
and an old copy in `catalog/<name>/` goes in the same commit.

## Neighbors

A project may be in other showcases too: the install script, the skills,
the vanity import path, the changelog. `cd.hub.yml` collects the link
each showcase gives about the project, and `publish` keeps them as
`neighbors`, a list of links of the contract (`#Neighbor`). Each names
its `type`, the `showcase` repository, the project's `name` there and its
`tag`, and the fields of its type:

| Type | Fields of its type |
|:--|:--|
| `install` | `since`, `platforms` |
| `brew` | `package`, `service` |
| `vanity` | `module`, `main_packages` |
| `skills` | `skills` |
| `changelog` | `notes`, the release note's URL, and `slogan` |

The link into the tap itself goes; the rest is sorted by the order of
the types, `install`, `brew`, `vanity`, `skills`, `changelog`, then by
showcase. Two links of one type into one showcase are refused, and so is
a link of no form of the contract, checked with cue against `#Neighbors`.
Input that is not a JSON list is refused; empty input gives
`neighbors: []` and a warning. What a record says about its neighbours
is what the publisher passed when it published, and the next publication
brings it up to date.

The tap's own link, which the other showcases keep, is one `#BrewRef`:

```json
{"type":"brew","showcase":"octolab/homebrew-tap","name":"maintainer","tag":"v0.6.2","package":"formula","service":true}
```

See [the link](/reference/#the-link).

## The history

`history/<name>/<tag>.json`, at the root of the tap, is one small file
per version the tap has held, `#BrewVersion` of the contract:

```json
{
  "schema": 1,
  "type": "brew",
  "profile": "published",
  "repository_id": 325270885,
  "tag": "v0.6.2",
  "sha": "8b73de35768ff20dada7cd4930983e92c0513ba4",
  "published_at": "2026-11-27T18:25:27Z",
  "listed_at": "2026-11-27T18:31:02Z",
  "slogan": "Room to breathe",
  "links": { "release": "https://github.com/octomation/maintainer/releases/tag/v0.6.2" },
  "notes": {
    "url": "https://maintainer.octolab.org/changelog/v0.6.2/",
    "slogan": "Fetch, status and the hub in one binary"
  },
  "written_by": "octomation/brew-action@v0.3.3",
  "package": "formula"
}
```

| Field | On a publication of the same tag again |
|:--|:--|
| `profile` | `derived` becomes `published` |
| `repository_id`, `tag`, `sha` | never change; another `sha` is refused |
| `published_at`, `slogan`, `links.release` | read again |
| `listed_at` | when the version came to the tap; never changes |
| `notes` | `{ url, slogan }` of the `changelog` neighbour, `null` without one |
| `written_by` | updated |
| `package` | `formula` or `cask` |

Every field is there, `null` when it is not known, and none is a
command. `publish` writes the file of its tag with the record; a tag
older than the tap's package writes only its file. `describe` writes
derived files for the versions the tap has held, `null` for what it
can't know. The catalog lists the versions from these files; Homebrew
installs only the current one.

## A revoked package

The owner revokes a package with the skill's
`scripts/revoke.mjs <name>... --reason <text> [--hub <dir>] [--dry-run]
[--no-push]`, under the owner's own `gh` login (`--dry-run` prints the plan
and writes nothing): one checked commit removes
`catalog/<name>/` and `history/<name>/` and keeps the package file with
the sign of a revocation, right under its class or cask line. `publish`
refuses to write over a package file with the sign, so the package does
not come back by its next release. `PUB_BREW` stays as it is: it admits
the repository, not the package, and the repository, if admitted, stays
admitted. The script prints the command that takes the repository's key
out of it; removing the key is the owner's separate decision, and it
stops every package of the repository:

```ruby
  disable! date: "2026-12-06", because: "revoked: <reason>"
```

A `disable!` or `deprecate!` whose `because:` is a string that starts with
`revoked` is the sign: Homebrew refuses to install the package, the
catalog hides it, and neither `describe` nor the check of the tap take it
for a package without a record. A revoked package that keeps a record or
a history is a problem of the check.

## The schema

The contract of the record is the package `hugs` of contract 1 of Hugs,
copied word for word into `dist/schema/hugs/` (`brew.cue`, `core.cue` and the
rest);
[`CONTRACT.md`](https://github.com/octomation/brew-action/blob/v0.3.3/CONTRACT.md)
says where each field comes from and what each command does with it.

```bash
cue vet -c -d '#BrewRecord' dist/schema/hugs/*.cue catalog/<name>/index.json
cue vet -c -d '#BrewVersion' dist/schema/hugs/*.cue history/<name>/<tag>.json
```

`#BrewRecord` takes the card, `#BrewVersion` the files of the history,
`#BrewRef` the link. A record of the contract before number 1, which
brew-action v0.1.0 to v0.2.3 wrote, is refused by the check of the tap
with the fix (below). A record of a newer contract is a warning of the
check, and `describe` leaves it as it is: a tap updates its pin before a
publisher writes a newer contract. `publish` vets every record before
anything is written, with cue v0.18.0: the one on the runner's `PATH`, or
the release it downloads and checks against its pinned sha256. A record
that fails stops the run, with what cue reports.

## What a project provides

- **The description** of the repository as `<emoji> <what it is>.`, and
  an **https homepage**.
- **The topics** `kind--…` and `theme--…`, and `family--…` and
  `status--…` where they apply.
- **A README** that opens with `# Name` and a paragraph saying what it is.
- **`docs/public/thumb.png`** (2400×1260 or 1200×630, at most 2 MiB) and
  **`docs/public/icon.svg`** (at most 64 KiB).
- **A GitHub release** titled `<tag> — Slogan.`.
- For the tap: **admission** to `PUB_BREW`, and `cd.hub.yml` with the
  job that calls it and the check in CI, from
  [the quick start](/quick-start/). The inputs `service-url` and
  `service-open` describe a local service, when its `caveats` don't.

The block `hub:presentation` that the skill `brew-action` puts into the
project's `AGENTS.md` also explains how to supply [series and guides](#series-and-guides).
Both are optional.

## What a tap provides

- **`hugs.json`** at the root, the configuration of a showcase of Hugs:
  `{"schema": 1, "type": "brew", "site": "https://<host>"}`. `publish`
  reads it before anything else and refuses a tap without it, of another
  type, or that takes a contract older than 1.
- **A branch `main`** the action commits to, with `Formula/`, `Casks/`,
  `catalog/` and `history/`; a push to it rebuilds whatever the tap
  serves.
- **The check.** One command from the tap's root, with the action at the
  tag the tap pins (Node.js 22 or later; cue v0.18.0 is downloaded and
  checked when it is not on `PATH`):

  ```bash
  node <brew-action>/scripts/catalog-check.mjs .
  ```

  It checks each card against `#BrewRecord` of `dist/schema/hugs/`, that each
  `catalog/<name>/` holds `index.json` and exactly the files its card
  names, with the name of its directory, and that its facts are what its
  package file says. It checks the history: every file against
  `#BrewVersion`, named by its tag, of the repository of its card; the
  file of the card's tag equal to the card, `written_by` and `notes`
  included; no history without a card; no card or history of a revoked
  package. A package without a card and a card behind its package file
  are problems too, and so is a record of the contract before number 1,
  with the fix. It prints every problem and exits 1 on any. It warns, and
  passes, on a published card without the file of its tag (a publisher on
  an old pin) and on a record of a newer contract. It checks no address
  and no command. A name belongs to one repository, its line of
  `ownership.yml`: every name with records has one, every card and file of
  a version carries its id, and a name is a Formula or a Cask, never
  both. It reads no organization variable: the admission, `PUB_BREW`, is
  `publish`'s.
- **The first filling**, once, locally:
  [`describe`](/describe/), then a commit of the result.
- **The gate**, `PUB_BREW` (see [the gate](/publish/#the-gate)), an
  organization variable of repository id to `owner/repo` that admits
  publishers and nothing else, and **a GitHub App** installed
  on the tap with Contents: write and Variables: read, whose key the
  projects have as secrets.

## From brew-action v0.2.3

The cards and the files of the history that v0.2.0 to v0.2.3 wrote are of
the contract before number 1: they name their writer in `publisher`, the
card of v0.2.3 carries a `link` with the page and the commands, the file
of a version an `install`, and none has a `type`. The check of the tap
refuses each, naming the fix: the project publishes again with v0.2.4 or
later, or `describe` writes a derived card in its place. `describe`
puts a derived card in place of every record of the former contract, a
published one with a warning, and writes the files of its versions anew;
the next publication writes the published card.

## From brew-action v0.1.0

A record brew-action v0.1.0 wrote from `.github/card.json` is
`"schema": 1`, of another form, with `icon.svg` and `og.png` beside it,
and no `project`. Nothing reads it since v0.2.3: the check of the tap
refuses it, and `describe` replaces it with a derived card and removes
`og.png`; the next publication makes it published. `.github/card.json` is not read any more. See
[From v0.1.0](/migration/).
