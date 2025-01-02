---
title: What publish does
description: The steps of a brew-action publication — the inputs, hugs.json of the tap, the gate, the release, the package, the record, its neighbours and its schema, the decision against the tap, the history, the commit, the tag, a race on main, a publication by hand, a dry run and the log.
---

# What publish does

One run of `command: publish` (the default) publishes one package of one
release: the Formula or Cask a project's release job left in
`dist/homebrew`, with the package's record and the file of its version,
into `main` of the tap the job names. Every check comes before the first write; the order below is the
order of `scripts/publish.mjs`.

It refuses, and writes nothing, only on the tap, the identity, the
admission and the artifact: a tap whose `hugs.json` does not take
contract 1, a repository `PUB_BREW` does not admit or that is not
the one the workflow runs in, a name the tap holds for another
repository, a tag that is not a published stable
release, a package file that breaks [the rules](/formula/), a service
input for a package without a service, `links` that are not links of the
contract. Anything wrong with what the
project presents — the description, the topics, the README, the picture,
the icon — is a warning, and the record says `null` for it; a kind the
package contradicts and a license other than the Formula's are warnings
too, and the record keeps the repository's values. None of it stops a
release.

## 1. The inputs

Exactly one of `formula` and `cask`, a path to a `.rb` file relative to the
workspace; `token`; `catalog-repository`, the tap as `owner/name`, which
has no default; and `tag`, a stable `vX.Y.Z`. An empty `tag` is the
latest stable `vX.Y.Z` release of the repository, neither a draft nor a
prerelease: a run by hand publishes it again. A tag whose release
workflow failed has no release and is passed over. `links` is the output of the job `links` of
`cd.hub.yml`, the list of the links of the release,
`jq -s . .hub-links/*.json`. The name is the file
name without `.rb` unless `name` sets it: one kebab-case word, the
package's name in the tap and its record. `service-url` is
`http://<name>.localhost:<port>/`, and `service-open` one line of text. A
usage error exits 2, before anything is read.

A prerelease tag, `vX.Y.Z-…`, is a `skip` here, before anything is read;
a tag whose GitHub release is marked a draft or a prerelease is a `skip`
too, right after the gate: the tap takes stable releases only, so the run
writes nothing, says so in a notice and stays green. `service-url` and `service-open` for a package
without a `service do` block are refused: a Cask runs no service.

## The tap

Then, before the gate, the action reads `hugs.json` at the root of the tap
through the contents API with `token`: the configuration of a showcase of
Hugs, such as

```json
{"schema": 1, "type": "brew", "site": "https://<host>"}
```

A tap without it, of another `type` than `brew`, without an integer
`schema`, or with a `schema` below 1 is refused before anything is
written: the action writes contract 1 only. It reads nothing else of the
file: the site is the tap's, and the action knows no site and no
address.

## The gate

Then the action asks the tap whether the project may publish there. It
reads the workflow's repository with `github-token` for its id, refused
when the repository is not readable or its id is not the one the workflow
runs in. Then, with `token`, it reads the organization variables shared
with the tap,
`GET /repos/<tap>/actions/organization-variables`, and takes `PUB_BREW`:
a JSON object of repository id to `owner/repo`, such as
`{"123456789": "owner/tool"}`. It admits publishers and nothing else; it
holds no package names.

- **Admitted**: the id of the repository is a key. The log says
  `octolab/homebrew-tap admits owner/tool`, and the run goes on. One key
  admits every Formula and Cask of the repository. A renamed or moved
  repository keeps its id and stays admitted, and takes over its package
  in the tap; when the value of its key no longer names it, a warning
  titled `PUB_BREW` carries the command that brings the value up to date.
- **Refused**: the id is not a key. The run fails with the command the
  owner runs: it reads the variable, adds the pair `{($id): "owner/repo"}`,
  writes it back and reads it again to see the key (see
  [troubleshooting](/troubleshooting/#the-tap-does-not-admit-the-repository)).
  A tap without `PUB_BREW` gets the command that creates it with the first
  repository. A variable not of this form — not JSON, not an object, a key
  that is not a repository id, a value that is not an `owner/repo` string,
  a gate of names of the earlier form — is refused with a fixed message,
  the owner's to fix.
- **Not readable**: the token may not read the variables (401, 403), the
  tap answers 404, or the request fails otherwise. The run fails too: the
  gate fails closed, nothing unchecked is written, and the job is safe to
  rerun.

Nothing of the release has been read and nothing has been written before
the gate admits the repository. Which repository a name belongs to is
not the gate's question but the tap's: its `ownership.yml` (below), and a
publication from another repository, admitted or not, is refused before
anything is written. GitHub lists the endpoint under the
repository permission **Variables: read**. The App behind `token` needs
it, and the tap token is minted without `permission-*` inputs so that it
inherits it, scoped to the tap by `owner` and `repositories`. The gate
states intent and stops mistakes; it is not an access boundary: anyone who
can mint a token for the tap writes past it.

## ownership.yml

The names the tap holds, one line per name, at the root of the tap and in
its git history, like a `CODEOWNERS` of names:

```yaml
harness: {"1475521890": "lifeosm/harness"}
maintainer: {"325270885": "octomation/maintainer"}
```

- **The form.** `<name>: {"<repository id>": "owner/repo"}` and nothing
  else: no comments, no blank lines, no indentation, no other keys; LF
  line ends and a newline at the end; lines sorted bytewise by name, every
  name once; an empty file holds no names. The name is the bare name of
  the Formula or the Cask, one namespace for both. The file is valid YAML,
  but the action reads it by this line grammar alone, and writes it in
  the same form.
- **Who writes it.** The first publication of a name claims it: the line
  goes into the commit of the record, with a notice. A maintainer may
  reserve a name by hand, a line before any record. The id decides;
  `owner/repo` is for people, and a publication rewrites a stale one in
  its commit, with a notice.
- **What frees a name.** Only removing its line, a maintainer's commit. A
  revocation does not: the revoked package keeps its line, and its sign
  still refuses the next release.
- **What publish refuses**, on every attempt, at the head it builds on: a
  missing or unreadable file (`ownership.yml is missing; every showcase
  holds its names in it`, or the line that breaks the form); a line of
  another repository (`<name> is held by <owner/repo> (repository <id>) in
  ownership.yml; choose another name, or a maintainer moves the line`); a
  card or a file of the history of another repository than the line's;
  and, before claiming a name, any record of it of another repository:
  the tap is inconsistent, a maintainer fixes it.
- **The check of the tap** requires a line for every name with records (a
  package file, revoked or not, a card, a file of its history) and the
  line's id in every card and file of a version; a line without records
  is a reservation.
- **The early check.** `check` with the tap named reads its `ownership.yml`,
  the raw file of a public tap without a token, else through the API with
  the token it has, and says `<name>: yours`, `<name>: free, claimed by the
  first publication; a maintainer can reserve it now`, or refuses
  `<name>: held by <owner/repo> (repository <id>)`. A file it cannot read
  is a warning, `not checked: ownership.yml of <tap> is not readable`,
  never a pass; a readable tap without the file, the warning
  `<tap>: ownership.yml is missing; every showcase holds its names in it`.

The gate never reads the file, and the file admits no one: being in
`ownership.yml` and being admitted by `PUB_BREW` are two questions.

## 2. The release

With `github-token`, the action reads the release of `tag` in the
workflow's repository: it must be published. A release marked a draft or
a prerelease on GitHub is a `skip`, with nothing written. It reads the commit the tag names through the
tag's own ref, an annotated tag dereferenced and never a branch of the same
name, for the record and the commit's `Source:` trailer; when the job runs
on the tag, that commit must be the one it runs on. Then the release's checksums
file (`checksums.txt`, or `<project>_<version>_checksums.txt`), when it
has one: the sha256 of each file of the release. The tag need not be
signed: the gate decides who publishes, and many projects of the tap tag
without a signature.

## 3. The package

The file is the one the job downloaded, the artifact of the release run.
A run by hand has no artifact: then the package is the tap's own file of
the same version, and a tap that holds another version refuses. A file of
the same version with other content than the tap's is refused too: the
artifact of a version never changes.

The file is read as text, never run. A Formula defines the class of its
name, a Cask is `cask "<name>"`; every `version` is the tag's; every `url`
and `mirror` downloads an asset of this release of this repository; every
download has one sha256 in its block, the release's checksum of that
very file. [The Formula and the
Cask](/formula/) has every rule and its message. A package that breaks one
is refused.

## 4. The record

The action builds `catalog/<name>/index.json`, profile `published`, from
what it has read:

- **the release**: the repository, its id, the tag, its commit, the date
  and the page of the release, and the slogan of its name,
  `<tag> — <Slogan>.`;
- **the repository**: the emoji and the text of its description, its
  homepage, the topics `kind--…`, `theme--…`, `family--…`, `series--…` and
  `status--…`, the flags, the parent of a fork and the license;
- **the files at the tag**: the heading and the first paragraph of
  `README.md`, and `docs/public/thumb.png` and `docs/public/icon.svg`
  when they pass their checks;
- **the package**: `formula` or `cask`, and the service of a Formula with
  a `service do` block, its address from `service-url` or the `caveats`
  and its command from `service-open`;
- **the links of the other hubs**: the input `links`, kept as
  [`neighbors`](/record/#neighbors), the list of the links of the other
  showcases: the install script, the skills, the vanity import path and
  the release note of the project. The link into the tap itself goes; the
  rest is sorted by type, `install`, `brew`, `vanity`, `skills`,
  `changelog`, then by showcase. Input that is not a JSON list, two links
  of one type into one showcase, and a link of no form of the contract
  (`#Neighbors`, checked with cue) are refused. Without `links` the record
  has `neighbors: []`, and a warning says so: no neighbour is no error.

The [series and guides](/record/#series-and-guides) are optional.
Publication reads `.github/hugs.json` at the release commit. An invalid
series or declaration stops publication. A missing or invalid value for
most other card fields gives a warning and `null`. A declared kind the package contradicts (a service
block without `kind--service`, or the reverse) is a warning too, and the
record keeps the declared kind; so is a Formula `license` other than the
repository's, and a service without an address.

The record is `#BrewRecord` of contract 1: with the core and the
neighbours come the facts of the package file, read from its text (the
platforms, the binaries, the apps of a Cask, the command its test runs to
print the version, the lowest macOS). It holds no page address and no
command: the site of the tap makes them. Then the record must pass the
package `hugs` of the contract in `dist/schema/hugs/`, with
`cue vet -c -d '#BrewRecord'`, and the file of the version
`#BrewVersion`: cue v0.18.0, from the runner's `PATH` or downloaded and
checked against its pinned sha256. A record that fails stops the run
before anything is written. [The record](/record/) has every field.

## The decision

Then the action reads the tap's `main`: the package's path, the other
kind's path of the same name, the record and the files beside it.

| State of the tap | Decision |
|:--|:--|
| a prerelease tag | `skip`: decided before the gate, nothing read |
| a release marked a draft or a prerelease | `skip`: decided after the gate, nothing written |
| no `Formula/<name>.rb` | `publish`: the package and its record |
| the package of an older release | `publish` |
| a derived card, or a record of the contract before number 1 (brew-action v0.1.0 to v0.2.3) | `publish`: the published card; whatever else is in `catalog/<name>/` goes, `og.png` included |
| the same package; the record differs or is missing | `publish`: only what differs, e.g. the record of a Formula GoReleaser pushed before, or a new description |
| the same files, the record included | `unchanged`: success, nothing written |
| the published record of this release written by a newer brew-action | `unchanged`: success, a notice, nothing written |
| the package of a newer release | `history`: the file of the tag's version only; the package, the record and the tags stay |
| the package of the same version with other content than the artifact | failure: the artifact of a version never changes |
| no artifact, and the tap holds no package of the tag's version | failure: publish from the release run |
| a package that downloads from another repository | failure: set `name`, or a maintainer moves it |
| the name's line of `ownership.yml` is another repository's | failure: `<name> is held by …; choose another name, or a maintainer moves the line` |
| no line of the name | the line is claimed in the same commit, with a notice |
| this repository's line under an old `owner/repo` | the label is rewritten in the same commit, with a notice |
| no `ownership.yml`, or one that breaks its form | failure: the tap's maintainer fixes it |
| a package file with the sign of a revocation | failure: the package is revoked in the tap, admitted or not; a maintainer lifts the revocation first |
| a card or a file of `history/<name>/` of another repository than the line's, or than this one when no line is there yet | failure: the tap is inconsistent, a maintainer fixes it |
| a card or a file of `history/<name>/` that is not JSON or names no repository id | failure: a maintainer has to look at it |
| `Casks/<name>.rb` beside a Formula of that name, or `Formula/<name>.rb` beside a Cask | failure: a name is either a Formula or a Cask |
| a directory or anything else than a file at the path | failure: a maintainer has to look at it |

A Formula GoReleaser pushed to the tap before the project moved to
brew-action is the same file the brew job writes: the first run adopts it
and writes only the record, the file of the version and the tag. A record compares by its values:
key order and escapes aside.

## The commit

The changes go to the tap in one commit made with GraphQL
`createCommitOnBranch`, so GitHub signs it as the token's App:

```text
chore(tool): publish v1.2.3

Source: owner/tool@3f9c2d…
Publisher: octomation/brew-action@v0.3.3
```

The tap tells a publication from any other commit by these trailers. The
Publisher is the action's own version from its `package.json`, whatever
ref a workflow pins it by; the record says the same in its `written_by`.

The commit adds or replaces the package, `index.json`, `thumb.png`,
`icon.svg` and `history/<name>/vX.Y.Z.json`, and deletes everything else
in `catalog/<name>/`: a picture or an icon that no longer passes, the
`og.png` of a record of v0.1.0. The commit expects the `main` the
decision was made on; when another publication moved it meanwhile, the
action reads the tap again, decides again and retries, up to five times.

## The history

Each version the tap has held has a file `history/<name>/<tag>.json`,
`#BrewVersion` of the contract: the profile, the repository id, the tag
and its commit, the date and page of the release, `listed_at` (when the
version came to the tap), its slogan, the release note of the
`changelog` neighbour as `notes` (`null` without one), `written_by`, and
`package`, `formula` or `cask`. Every field is there, `null` when it is
not known; no command. `publish` writes the file of its tag in
the same commit as the record. `listed_at` never changes once written; a first
file takes the date of the tap's tag `<name>--vX.Y.Z` when there is one,
else the moment of the publication. A file whose `sha` is not the tag's
commit, or of another repository, is refused: a version never changes
its commit.

A tag older than the tap's package writes or updates only the file of its
version, in a commit `chore(<name>): record vX.Y.Z`; the package, the
record and the tags of the tap stay. Homebrew installs only the current
Formula: the history lists the publications, it does not make an older
version installable.

## The tag

After the commit, the action tags it `<name>--vX.Y.Z` in the tap. The tag
marks a publication and never moves: a later publication of the same
version (a newer action, a new description, a run by hand) writes a
commit and leaves the tag where it is.

A tag names a publication only: a commit GitHub verifies, with the
headline `chore(<name>): publish vX.Y.Z` and the trailers `Source:` of
this repository and `Publisher:` of brew-action.

- A tag that already exists must name such a commit of this package and
  version; when it names anything else, the run fails before it writes.
- A run that finds the files already there and the tag missing puts the
  tag on the publication that wrote the record or the package.
- A Formula GoReleaser pushed is not a publication: the first run writes
  the record in a publication commit and tags that. When the files are all
  there already and another commit wrote them, the run warns and creates
  no tag.
- When another run of the same release created the tag a moment before,
  the action keeps it if it names a publication of the release, and fails
  otherwise.

## Publish again

The catalog does not follow the repositories: a new description, new
topics, a renamed or archived repository, a release note edited after
the publication reach the tap only when the project publishes again.
Run **Actions → Hubs → Run workflow** of `cd.hub.yml` with the tag, or
empty for the latest stable `vX.Y.Z` release:

- every job checks out the tag of the input, not the branch the run
  starts on;
- the run has no artifact of the release run, and `publish` takes the
  package file of that version from the tap; the package never changes;
- the record is rewritten from the repository and the release as they
  are now, with the links of the other hubs computed again; only what
  changed is written, and a run with nothing new makes no commit;
- the tap's tag of the version stays where it is, and `listed_at` of the
  file of the version too;
- a tag older than the tap's package writes only the file of its version.

## A dry run

`dry-run: true` runs every check and the decision, logs the diff of every
file it would write, and writes and tags nothing. Its `catalog-commit` is
empty when it would publish, the head of `main` when the tap holds the
files already.

## The log

A run logs, in order: the tap, the gate, the release and its commit, the warnings
about the record, the diff of every file it writes and the size of the
picture and the icon, the commit, the tag and the decision:

```text
octolab/homebrew-tap is a tap of contract 1 and later
octolab/homebrew-tap admits owner/tool
owner/tool v1.2.3 (3f9c2d1a0b4e) → octolab/homebrew-tap Formula/tool.rb
::warning title=Brew::tool: slogan: warning, the name of the release does not read "<tag> — <Slogan>."; the field is null
Formula/tool.rb:
…
-   version "1.2.2"
+   version "1.2.3"
catalog/tool/index.json:
…
-   "tag": "v1.2.2",
+   "tag": "v1.2.3",
…
catalog/tool/thumb.png: replaced, 412803 bytes
published https://github.com/octolab/homebrew-tap/commit/…
tagged … tool--v1.2.3
decision: publish
```

and writes the step summary and [the outputs](/reference/#outputs).
