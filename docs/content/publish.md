---
title: What the action does
description: The steps of a brew-action publication — the inputs, the gate, the release, the package, the record, the decision against the tap, the commit, the tag, a race on main, a dry run and the log.
---

# What the action does

One run publishes one package of one release: the Formula or Cask a
project's release job left in `dist/homebrew`, with the package's catalog
record, into the tap's `main`. Every check comes before the first write;
the order below is the order of `scripts/publish.mjs`.

## 1. The inputs

Exactly one of `formula` and `cask`, a path to a `.rb` file relative to the
workspace; `token`; and `source-tag`, a stable `vX.Y.Z`. The name is the
file name without `.rb` unless `name` sets it: one kebab-case word, the
package's name in the tap and in its catalog. A usage error exits 2.

A prerelease tag, `vX.Y.Z-…`, is refused here, before anything is read:
the tap takes stable releases only, and the brew job of the
[quick start](/quick-start/) runs on stable tags only.

## The gate

Then the action asks the tap whether the project may publish there. It
reads the organization variables shared with the tap,
`GET /repos/octolab/homebrew-tap/actions/organization-variables`, with
`token`, and looks for a value `<name>=<owner>/<repo>`, compared without
case, in a variable whose name starts with `PUB_`. The variable's name is
only a key: the value decides.

- **Admitted**: the log names the variable, and the run goes on.
- **Refused**: the run fails with the variable and the two commands that
  admit the project (see [troubleshooting](/troubleshooting/#the-tap-does-not-admit-the-project)).
  Nothing else has been read, nothing has been written.
- **Forbidden**: the token may not read the variables (401, 403). The run
  fails with what to grant: a gate that can't be read is a
  misconfiguration, never passed silently.
- **Unverified**: any other failure to read them (404, 5xx, the network).
  The action warns and goes on: an API failure is never a refusal, and the
  hub's own build checks every publication again.

GitHub lists the endpoint under the repository permission **Variables:
read**. The OctoLab Releaser App needs it, and the tap token is minted
without `permission-*` inputs so that it inherits it, scoped to the tap by
`owner` and `repositories`.

## 2. The release

With `github-token`, the action reads the release of `source-tag` in the
workflow's repository: it must be published, not a draft and not marked
as a prerelease on GitHub. It reads the commit the tag names, for the
commit's `Source:` trailer, and the release's checksums file
(`checksums.txt`, or `<project>_<version>_checksums.txt`), when it has
one: the sha256 of each file of the release. The tag need not be signed:
the gate decides who publishes, and many projects of the tap tag without
a signature.

## 3. The package

The file is read as text, never run. A Formula defines the class of its
name, a Cask is `cask "<name>"`; every `version` is the tag's; every `url`
and `mirror` downloads an asset of this release of this repository; every
download has one sha256 in its block, the release's checksum of that
very file. [The Formula and the
Cask](/formula/) has every rule and its message. A package that breaks one
is refused.

## 4. The record

The action reads `.github/card.json` of the project at the tag, checks it
and builds `catalog/<name>/index.json` with `hubs.tap`, with `icon.svg` and
`og.png` when the files the manifest names pass their checks. No manifest,
or one that fails its check: the package is published without a record,
with a warning, and a record already in the tap stays as it is. An icon or
a preview that fails its check is left out with a warning, and the record
says `null`. [The catalog record](/record/) has the details.

## The decision

Then the action reads the tap's `main`: the package's path, the other
kind's path of the same name, the record and its files.

| State of the tap | Decision |
|:--|:--|
| no `Formula/<name>.rb` | `publish`: the package and its record |
| the package of an older release | `publish` |
| the same package; the record differs or is missing | `publish`: only what differs, e.g. the record of a Formula GoReleaser pushed before |
| the same files, the record included | `unchanged`: success, nothing written |
| the record of this release written by a newer brew-action | `unchanged`: success, a notice, nothing written |
| the package of a newer release | failure: refusing to downgrade it |
| a package that downloads from another repository, or a record of another repository | failure: set `name`, or a maintainer moves it |
| `Casks/<name>.rb` beside a Formula of that name, or `Formula/<name>.rb` beside a Cask | failure: a name is either a Formula or a Cask |
| a directory or anything else than a file at the path | failure: a maintainer has to look at it |

A Formula GoReleaser pushed to the tap before the project moved to
brew-action is the same file the brew job writes: the first run adopts it
and writes only the record and the tag.

## The commit

The changes go to the tap in one commit made with GraphQL
`createCommitOnBranch`, so GitHub signs it as the token's App:

```text
chore(tool): publish v1.2.3

Source: owner/tool@3f9c2d…
Publisher: octomation/brew-action@v0.1.0
```

The hub reads the trailers: a bot commit to `Formula/` or `Casks/` without
a `Publisher:` of an octomation action, or from a repository the tap does
not admit, fails its provenance check. The Publisher is the action's own
version from its `package.json`, whatever ref a workflow pins it by.

A record that drops its icon or preview takes the old file away in the
same commit. The commit expects the `main` the decision was made on; when
another publication moved it meanwhile, the action reads the tap again,
decides again and retries, up to five times.

## The tag

After the commit, the action tags it `<name>--vX.Y.Z` in the tap. The tag
marks a publication and never moves: a later render of the same version
(a newer action, a new record) writes a commit and leaves the tag where
it is.

A tag names a publication only: a commit GitHub verifies, with the
headline `chore(<name>): publish vX.Y.Z` and the trailers `Source:` of
this repository and `Publisher:` of brew-action.

- A tag that already exists must name such a commit of this package and
  version; when it names anything else, the run fails before it writes.
- A run that finds the files already there and the tag missing puts the
  tag on the publication that wrote the record or the package.
- A Formula GoReleaser pushed is not a publication: the first run writes
  the record in a publication commit and tags that. With nothing to write
  (the same Formula and no manifest) it warns and creates no tag.
- When another run of the same release created the tag a moment before,
  the action keeps it if it names a publication of the release, and fails
  otherwise.

## A dry run

`dry-run: true` runs every check and the decision, logs the diff of every
file it would write, and writes and tags nothing. Its `catalog-commit` is
empty when it would publish, the head of `main` when the tap holds the
files already.

## The log

A run logs, in order: the gate, the release and its commit, the diff of
every file it writes, the decision and the tag:

```text
octolab/homebrew-tap admits tool=owner/tool (PUB_TOOL)
owner/tool v1.2.3 (3f9c2d1a0b4e) → octolab/homebrew-tap Formula/tool.rb
Formula/tool.rb:
…
-   version "1.2.2"
+   version "1.2.3"
catalog/tool/index.json:
…
published https://github.com/octolab/homebrew-tap/commit/…
tagged … tool--v1.2.3
decision: publish
```

and writes the step summary and [the outputs](/reference/#outputs).
