---
title: The catalog record
description: How brew-action writes catalog/<name>/ and history/<name>/ into the tap from the project's repository — the record of schema 2 and its two profiles, where each field comes from, the card from the description, topics, README, picture, icon and release, the neighbours, the history, a revoked package, what a project provides and what a tap provides.
---

# The catalog record

What a person reads about a package in the tap — its emoji, its name and
what it is, its site, its kind, its picture and icon, the slogan of its
release, the address of its local service — comes from the project's own
repository. The action reads it, checks it against its own schema, and
writes it as `catalog/<name>/index.json`, with `thumb.png` and `icon.svg`
beside it, and the file of the version as `history/<name>/<tag>.json`:
`publish` in the same commit as the package; `describe` once, when a tap
is first filled.

## The record

```json
{
  "schema": 2,
  "profile": "published",
  "publisher": "octomation/brew-action@v0.2.2",
  "repository_id": 325270885,
  "repository": "octomation/maintainer",
  "tag": "v0.6.2",
  "sha": "8b73de35768ff20dada7cd4930983e92c0513ba4",
  "published_at": "2026-11-27T18:25:27Z",
  "slogan": "Room to breathe",
  "links": { "release": "https://github.com/octomation/maintainer/releases/tag/v0.6.2" },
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
  "thumb": "thumb.png",
  "icon": "icon.svg",
  "neighbors": {
    "install": {
      "url": "https://install.octolab.org/catalog/maintainer/",
      "install": [{ "id": "curl", "command": "curl -sSf https://install.octolab.org/maintainer | sh -s -- -b ~/.local/bin" }],
      "since": "v0.6.2"
    },
    "skills": { "url": "https://skills.octolab.org/tools/maintainer/", "skills": ["maintainer", "review"] },
    "vanity": {
      "url": "https://go.octolab.org/toolset/maintainer/",
      "install": [{ "id": "go-install", "command": "go install go.octolab.org/toolset/maintainer@v0.6.2" }]
    }
  },
  "package": "formula",
  "service": { "url": null, "open": "maintainer service open" }
}
```

Everything from `repository_id` to `icon` is the core every OctoLab hub
shares: the same repository gives the same card in every hub that shows
it. `neighbors` is what the other hubs say about the project, and
`package` and `service` belong to the tap.

| Field | From |
|:--|:--|
| `schema` | `2` |
| `profile` | `published` for a record `publish` wrote, `derived` for one `describe` wrote |
| `publisher` | `octomation/brew-action@vX.Y.Z`, the action's own version, in both profiles |
| `repository_id` | the GitHub id of the repository, which survives a transfer or a rename; `publish` checks it against the repository the workflow runs in |
| `repository` | its name, `owner/name`, as it is now |
| `tag` | the release tag: a stable `vX.Y.Z` for `publish`; for `describe`, the tag the package file downloads from, `v` + its `version` |
| `sha` | the commit the tag names |
| `published_at`, `links.release` | the GitHub release of the tag: when it was published, UTC to the second, and its page; both `null` for a tag without a release |
| `slogan` | the name of the release, `<tag> — <Slogan>.`, without the tag and the closing period |
| `project.name` | the package's name in the tap, the key in `PUB_BREW` |
| `project.title`, `project.description` | `README.md` at the tag: its first level-one heading and the first paragraph of prose after it |
| `project.emoji`, `project.about` | the description of the repository, `<emoji> <what it is>` |
| `project.url` | the homepage of the repository, when it is a plain https URL |
| `project.kind`, `theme`, `family`, `status` | the topics `kind--…`, `theme--…`, `family--…` and `status--…`, and the template flag |
| `project.archived`, `fork`, `upstream`, `license` | GitHub: the flags, the parent of a fork, the SPDX id of the license |
| `thumb` | `thumb.png` when `docs/public/thumb.png` at the tag passes its check, else `null` |
| `icon` | `icon.svg` when `docs/public/icon.svg` at the tag passes its check, else `null` |
| `neighbors` | the input `links` of `publish`, or `--links` of `describe`: the declared neighbours, each cut to the fields the tap shows; absent when there are none |
| `package` | `formula` or `cask`: which file of the tap installs it |
| `service` | for a Formula with a `service do` block, `url`, the `service-url` input or the first `http://<name>.localhost:<port>/` in its `caveats`, and `open`, the `service-open` input; `null` without a service block, always `null` for a Cask |

Every field but `neighbors` is there in every record: what is absent says
`null`. The
record is written in one byte form: two-space JSON in the schema's key
order, everything beyond ASCII escaped (the emoji included), a final
newline. Two runs of one release write the same bytes, and a record that
differs only in its spelling counts as the same.

Nothing else of the package file goes into the record: the platforms, the
binaries, the app, the license and the `desc` are the tap's to read from
the file it holds.

One record per package: each publication replaces the record before it.
Nothing updates it between publications: a project
[publishes again](/publish/#publish-again) to bring it up to date. The
tap shows what `brew` installs; the versions it has held are in
[the history](#the-history).

## Two profiles

- **published**: `publish` wrote it, about a stable release of the
  repository that `PUB_BREW` admits for the name. `describe` leaves it as
  it is.
- **derived**: `describe` wrote it when the tap was first filled, for a
  package with no published record: a package nobody publishes with the
  action yet, a record of v0.1.0. It needs no admission, and its tag may
  be a prerelease. The next publication replaces it.

## The card

The card is built from what the repository already says, the same way for
every hub. Anything that is missing or wrong gives `null` in its field and
a warning: `publish` never stops for it. `check` refuses on
the form errors among them, marked below, so that they are fixed before a
tag.

- **The description** of the repository, `<emoji> <what it is>.`: the
  first token is `project.emoji` when it is an emoji (1 to 8 code points,
  no letter, digit, space or control), the rest, on one line with single
  spaces, is `project.about`.

  ```bash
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

A project may be in other hubs too: the install script, the skills, the
vanity import path, the changelog. `cd.hub.yml` collects the link each
hub gives about the project, and `publish` keeps those the tap's catalog
shows, with the fields it takes from each:

| Neighbour | Fields |
|:--|:--|
| `install` | `url`, `install`, `since` |
| `skills` | `url`, `skills` |
| `vanity` | `url`, `install` |
| `changelog` | `url`, `slogan` |

`url` is the project's card in the neighbouring catalog (for `changelog`,
the note of this release); `install` is a list of `{ id, command }`, the
first the main one. The tap's own link and undeclared hubs are left out.
An unknown field goes silently, a bad fact goes with a warning, a link
without an https `url` of one line and at most 2048 characters goes whole
with a warning. An element of `install` without a string `id` goes with
a warning; a command of an `id` outside the open list (`brew`,
`curl`, `go-install`, `go-get`, `claude`, `codex`, `skills`, `binary`)
goes silently, a command of a known `id` that is not one line of at most
512 characters goes with a warning. Empty, not JSON or not an object:
no `neighbors` and a warning. What a record says about its
neighbours is what the publisher passed when it published, and the next
publication brings it up to date.

The tap's own link, which the other hubs keep, is
`{ url, install, name, service, service_url }`: the card
`https://brew.octolab.org/<name>/`, the command
`brew install octolab/tap/<name>` (`--cask` for a Cask), and the facts of
the service from `.goreleaser.yml` at the tag. See
[the link](/reference/#the-link).

## The history

`history/<name>/<tag>.json`, at the root of the tap, is one small file
per version the tap has held, `#Version` of `schema/brew.cue`:

```json
{
  "schema": 1,
  "repository_id": 325270885,
  "tag": "v0.6.2",
  "sha": "8b73de35768ff20dada7cd4930983e92c0513ba4",
  "published_at": "2026-11-27T18:25:27Z",
  "listed_at": "2026-12-06T14:00:56Z",
  "slogan": "Room to breathe",
  "links": { "release": "https://github.com/octomation/maintainer/releases/tag/v0.6.2" },
  "profile": "published",
  "publisher": "octomation/brew-action@v0.2.2",
  "package": "formula"
}
```

| Field | On a publication of the same tag again |
|:--|:--|
| `repository_id`, `tag`, `sha` | never change; another `sha` is refused |
| `published_at`, `slogan`, `links.release` | read again |
| `listed_at` | when the version came to the tap; never changes |
| `notes` | `{ url, slogan }` of the `changelog` neighbour, when there is one |
| `profile` | `derived` becomes `published` |
| `publisher` | updated |
| `package` | `formula` or `cask` |

`publish` writes the file of its tag with the record; a tag older than
the tap's package writes only its file. `describe` writes derived files
for the versions the tap has held, leaving out what it can't know. The
catalog lists the versions from these files; Homebrew installs only the
current one.

## A revoked package

The owner revokes a package with the skill's
`scripts/revoke.mjs <name>... --reason <text> [--hub <dir>] [--dry-run]
[--no-push]`, under the owner's own `gh` login (`--dry-run` prints the plan
and writes nothing): the name leaves `PUB_BREW`, and one checked commit removes
`catalog/<name>/` and `history/<name>/` and keeps the package file with
the sign of a revocation, right under its class or cask line:

```ruby
  disable! date: "2026-12-06", because: "revoked: <reason>"
```

A `disable!` or `deprecate!` whose `because:` is a string that starts with
`revoked` is the sign: Homebrew refuses to install the package, the
catalog hides it, and neither `describe` nor the check of the tap take it
for a package without a record. A revoked package that keeps a record or
a history is a problem of the check.

## The schema

`schema/brew.cue` is the contract of the record, and the action owns it;
[`CONTRACT.md`](https://github.com/octomation/brew-action/blob/v0.2.2/CONTRACT.md)
says where each field comes from and what each command does with it.

```bash
cue vet -c -d '#Record' schema/brew.cue catalog/*/index.json
```

`#Record` takes both forms a tap may hold: schema 2, and schema 1 of
brew-action v0.1.0, until `describe` or a publication replaces it, and
`#Version` the files of the history. A record of a schema newer than 2
passes, and `describe` leaves it as it is: a tap
updates its pin before a publisher writes a newer schema. `publish` vets
every record before anything is written, with cue v0.18.0: the one on the
runner's `PATH`, or the release it downloads and checks against its pinned
sha256. A record that fails stops the run, with what cue reports.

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
project's `AGENTS.md` says the same once for every hub. Without any of it
the package is published all the same: the record says `null` for what
is missing, and a warning names it.

## What a tap provides

- **A branch `main`** the action commits to, with `Formula/`, `Casks/`,
  `catalog/` and `history/`; a push to it rebuilds whatever the tap
  serves.
- **The check.** One command from the tap's root, with the action at the
  tag the tap pins (Node.js 22 or later; cue v0.18.0 is downloaded and
  checked when it is not on `PATH`):

  ```bash
  node <brew-action>/scripts/catalog-check.mjs .
  ```

  It checks a record of schema 2 against `schema/brew.cue`, a record of
  schema 1 with the exact rule of v0.1.0, and that each `catalog/<name>/`
  holds `index.json` and exactly the files its record names, with the
  name of its directory. It checks the history: every file against
  `#Version`, named by its tag, of the repository of its record; the file
  of the record's tag equal to the record; no history without a record;
  no record or history of a revoked package. It prints every problem and
  exits 1 on any. It warns, and passes, on a published record without the
  file of its tag (a publisher on an old pin), a record behind its
  package file, and a package without a record. What needs `PUB_BREW` —
  one name for one repository id — `publish` checks.
- **The first filling**, once, locally:
  [`describe`](/describe/), then a commit of the result.
- **The gate**, `PUB_BREW` (see [the gate](/publish/#the-gate)), an
  organization variable and nothing else, and **a GitHub App** installed
  on the tap with Contents: write and Variables: read, whose key the
  projects have as secrets.

## From brew-action v0.1.0

A record brew-action v0.1.0 wrote from `.github/card.json` is
`"schema": 1`, of another form, with `icon.svg` and `og.png` beside it.
The tap reads it as it is; `describe`, when the tap is first filled,
replaces it with a derived record of schema 2 and removes `og.png`, and
the next publication makes it published. `.github/card.json` is not read any more. See
[From v0.1.0](/migration/).
