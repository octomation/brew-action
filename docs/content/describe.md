---
title: Fill a tap once
description: The describe command of brew-action — run once, locally, on a working copy of a tap, it writes a derived record for every package without a published one, with the neighbours of the other hubs' link files and the history of the versions the tap has held; its cases, the check before it writes, and link --hub.
---

# Fill a tap once

A tap holds packages before any of them is published with the action:
Formulae GoReleaser pushed, Casks written by hand, records of v0.1.0.
`describe` gives each a record of schema 2 once, when the tap is prepared
for the catalog. It runs locally, by the owner or an agent the owner
asks, on a working copy of the tap; the result is committed as an
ordinary change of the tap.

```bash
GITHUB_TOKEN="$(gh auth token)" npx --yes github:octomation/brew-action#v0.2.1 \
  describe --hub ../homebrew-tap \
  --links install=install.links.json --links skills=skills.links.json --links vanity=vanity.links.json
```

It reads GitHub (GET only, with `GITHUB_TOKEN`) and writes into the
working copy, nothing else: no commit, no push, no tag, no gate. It never
changes a package file. There is no workflow for it, in the tap or in a
project, and nothing runs it on a schedule: the catalog does not follow
the repositories. A project brings its record up to date by
[publishing again](/publish/#publish-again).

## The cases

For each `Formula/*.rb` and `Casks/*.rb`, from the package file and the
record beside it:

- **A published record** (schema 2, profile `published`): kept as it is.
  A record behind its package file is a warning,
  `stale record: its tag is …, the package file is at …`; the next
  publication fixes it.
- **A record of a schema newer than 2**: left as it is and listed as
  skipped. A newer action wrote it.
- **A revoked package**, whose file carries
  [the sign of a revocation](/record/#a-revoked-package): skipped, no
  record.
- **Anything else**: no record, a record of v0.1.0, a derived record. A
  derived record is written anew from the package file: the repository and
  the tag its downloads come from, the release of that tag if there is one,
  and `README.md`, `docs/public/thumb.png` and `docs/public/icon.svg` at
  the tag. `catalog/<name>/` keeps exactly the files the record names, so
  the `og.png` of a record of v0.1.0 goes.

A derived record needs no admission: it says what the tap already holds.
Its tag may be a prerelease, and without a GitHub release its
`published_at`, `links.release` and `slogan` are `null`. The service
comes from the `caveats`; `service.open` is `null`, since only a
publication knows the command.

A package that downloads from the former name of a renamed repository
(the same id) is a warning; one that downloads from another repository
than its record's is refused.

## The neighbours

`describe` reads no other hub. Each hub prints the links of its own
packages, keyed by repository id, with its action's `link --hub`; the
tap's own is

```bash
npx --yes github:octomation/brew-action#v0.2.1 link --hub ../homebrew-tap > brew.links.json
```

`--links <channel>=<file>` hands `describe` the file of a neighbour,
once per neighbour: `install`, `skills`, `vanity`. A derived record keeps
the link of its repository as [`neighbors`](/record/#neighbors), matched
by `repository_id`, else by `repository` without ASCII case, by the same
rules as `publish`. The order is: the four link files first, then the
four `describe` runs. A neighbour's version may differ from the record's
tag.

## The history

Then, for every package it describes, `describe` writes a derived file
`history/<name>/<tag>.json` for each version the tap has held: the
versions of the package file in the git history of the tap, and the
tap's tags `<name>--vX.Y.Z`. Its facts come from the publisher's tag;
what is not known is left out, never guessed, and `listed_at` is the
date of the tap's tag when there is one. A file already there stays. The
releases of the repository are not imported one by one: only what the tap
has held.

## Checked before it writes

A package that fails keeps what it has, is listed with the reason, and
the others go on. Before anything is written, the records the working
copy would hold pass the check of the tap,
`scripts/catalog-check.mjs`, and every new file of a version passes
`#Version` of `schema/brew.cue`; a problem writes nothing. `--dry-run`
decides and logs, and writes nothing.

The log has a line per package with the files it changes, its warnings,
then the check and the files:

```text
harness: replaced-by-derived, 7 file(s)
maintainer: kept
sushi: written, 6 file(s)
warning: sushi: thumb: warning, no docs/public/thumb.png; the field is null
the records pass the check of the tap: 11 record(s)
wrote 12 and deleted 1 file(s); commit them as a change of the tap, with the trailer Publisher: octomation/brew-action@v0.2.1
```

`--name` describes one package; `--catalog` names the tap, by default
`octolab/homebrew-tap`.
