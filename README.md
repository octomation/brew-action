# 🍻 Brew action

A GitHub Action that publishes the Homebrew Formula or Cask of a
GoReleaser release to a tap, such as
[octolab/homebrew-tap](https://github.com/octolab/homebrew-tap),
together with the package's record and the file of its version: facts by
contract 1 of Hugs, from which the site of the tap makes the page and
every `brew` command.

The project lives and releases in its own repository; GoReleaser writes the
Formula and leaves it on the runner, and `cd.hub.yml`, called after the
release, runs this action. The card of the package in the tap is built from
the repository itself: its description, website, topics, README,
`docs/public/thumb.png`, `docs/public/icon.svg` and the release, with what
the other OctoLab hubs say about the project. Four commands:

- `check`, in the project's CI, on the working copy: the card the tap
  would get, the axes, what refuses it and the warnings;
- `publish`, after a stable release or by hand: reads the tap's
  `hugs.json`, asks the tap's `PUB_BREW` whether the repository may
  publish, checks the file against the release, builds the record and
  checks it against the contract, and writes `Formula/<name>.rb` (or
  `Casks/<name>.rb`) with `catalog/<name>/` and
  `history/<name>/<tag>.json` in one GitHub-signed commit, tagged
  `<name>--vX.Y.Z`;
- `link`: the link the other showcases keep about the package, one
  `#BrewRef`: the tap, the name, the tag, Formula or Cask, and whether it
  runs a service. No address and no command.
- `vet` checks a tap checkout against its package files and records.

```bash
brew install --formula octolab/tap/maintainer
```

📚 The documentation is at <https://brew-action.octolab.org/>: a quick
start, the guides, the reference and the changelog. The contract of the
record is `CONTRACT.md` and the package `hugs` of contract 1 in
`dist/schema/hugs/`.
<!-- 🍻 Publish the Formula of a GoReleaser release with its record to a Homebrew tap. -->

## 🤖 Connect a project with the skill

`skills/brew-action/` is an agent skill that connects a project: it puts
the hub blocks into the project's `AGENTS.md`, adds the workflows below
with `scripts/workflows.mjs --catalog <owner/name> --name <name>` (the tap
is asked once, then read back from the areas), names what the owner of
the tap does and runs `check`. Its `scripts/revoke.mjs` takes a package
out of the tap, at the owner's request. The skills hub serves it as a
plugin once a release of the action publishes it there; until then copy
it from a tag:

```bash
mkdir -p ~/.claude/skills && curl -sSfL https://github.com/octomation/brew-action/archive/refs/tags/v0.4.0.tar.gz | tar -xz -C ~/.claude/skills --strip-components=2 brew-action-0.4.0/skills/brew-action
```

## 🚀 Publish from a project

Let GoReleaser write the Formula without pushing it, in `.goreleaser.yml`:
`skip_upload: true`, no token and no commit author; `repository` stays, or
GoReleaser skips the Formula. A service: a `service do` block, and its
address `http://<name>.localhost:<port>/` in `caveats`:

```yaml
brews:
  - name: tool
    # the brew job publishes dist/homebrew/Formula/tool.rb; GoReleaser never
    # touches the tap, so a rerun of the brew job never runs it again
    skip_upload: true
    directory: Formula
    repository:
      owner: octolab
      name: homebrew-tap
    description: What the tool does
    homepage: https://tool.octolab.org/
    license: MIT
    install: |
      bin.install "tool"
```

In the release workflow, keep the Formula of a stable release as an
artifact right after GoReleaser:

```yaml
      - name: Keep the Formula for the brew job
        if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: homebrew
          path: dist/homebrew/
          if-no-files-found: error
          retention-days: 30
```

and call `.github/workflows/cd.hub.yml` after the release job, in the same
run, whose artifact it downloads:

```yaml
  hub:
    needs: [ release ]
    if: ${{ !cancelled() && needs.release.result == 'success' && startsWith(github.ref, 'refs/tags/') }}
    uses: ./.github/workflows/cd.hub.yml
    with:
      tag: ${{ github.ref_name }}
    secrets: inherit
```

The skill writes `cd.hub.yml` from its
[skeleton](skills/brew-action/templates/cd.hub.yml) with the tap's areas
([the result for a new project](tests/fixtures/skill/new/out/.github/workflows/cd.hub.yml),
a fixture the tests keep equal to the skill's output): the job `tag`
finds the tag, empty meaning the latest stable `vX.Y.Z` release; the job `links`
checks it out, runs the `link` step of every hub the project is in and
merges the link files into one list, `jq -c -s '.'` over `.hub-links/*.json` (none: `[]`; a broken file fails the step); the
job `brew` downloads the artifact, mints a token of the tap with the
organization's Releaser App (`OCTOLAB_RELEASER_CLIENT_ID`,
`OCTOLAB_RELEASER_KEY`, `owner` and `repositories` of the tap) and
publishes, with the links as `links`. Each hub's
skill owns its areas between the `# hub:` markers. A project without a
release workflow gets the minimal
[`cd.yml`](skills/brew-action/templates/cd.yml): a job `release` that
creates the GitHub release of the tag when there is none, then the job
`hub`. The CI runs `check` on every pull
request and push to `main`: the job `hub-check`, or
[`ci.hub.yml`](skills/brew-action/templates/ci.hub.yml).

A failed publication is a job to rerun alone: GoReleaser does not run
again. A prerelease tag, or a release marked a draft or a prerelease, is
a green `skip`. **Actions → Hubs → Run
workflow** publishes a tag again without a release: the run has no
artifact, and `publish` takes the package file of that version from the
tap; the record is rewritten, the tap's tag stays. A Formula from another
GoReleaser run of the tag is refused, since its archives carry other
checksums.

| Input | Commands | Default | |
|:------|:---------|:--------|:--|
| `command` | | `publish` | `check`, `publish` or `link`. Use `vet` to check a showcase checkout |
| `path` | `vet` | `.` | `vet` only. The root of the showcase to check. The check reads local records and writes nothing |
| `event-file` | `check` | | path to a GitHub Actions event payload JSON file (e.g. `${{ github.event_path }}`) whose `.repository` object supplies repository metadata; mutually exclusive with `repository-file` |
| `repository-file` | `check` | | path to a bare GitHub repository JSON object file (e.g. `gh api repos/<owner>/<repo>`); mutually exclusive with `event-file` |
| `catalog-repository` | `publish`, `link` | | the tap, `owner/name`; required for `publish` and `link`, not accepted by `check` |
| `token` | `publish` | | token of the tap, minted without `permission-*` inputs; it writes the commit and the tag and reads `PUB_BREW`, see below; not accepted by `check` |
| `formula` | `publish`, `link`: one of the two; `check` optionally | | path of the Formula, e.g. `dist/homebrew/Formula/<name>.rb` |
| `cask` | like `formula` | | path of the Cask, e.g. `dist/homebrew/Casks/<name>.rb` |
| `name` | `publish`, `link`, `check` | file name | the package's name: `Formula/<name>.rb` or `Casks/<name>.rb`, `catalog/<name>/`, `history/<name>/` |
| `tag` | `publish`, `link` | | the released tag, `vX.Y.Z`; empty: the latest stable release. It was `source-tag` |
| `links` | `publish` | | the output `links` of the job `links`, the list `jq -s . .hub-links/*.json`; kept as `neighbors`; empty: none, a warning; not a JSON list, a link of no form of the contract, or two links of one type into one showcase: refused |
| `link-file` | `link` | | the file to write the link to |
| `service-url` | `publish`, `check` | | the service's address when `caveats` do not name it; it overrides the one in `caveats` |
| `service-open` | `publish`, `check` | | the command that opens the service when its address alone shows nothing |
| `github-token` | `publish`, `link` | `github.token` | token that reads the source repository; ignored by `check`, which makes zero network calls |
| `dry-run` | `publish` | `false` | decide and print, write nothing and tag nothing |

| Output | |
|:-------|:--|
| `decision` | `publish`: `publish`, `history`, `unchanged` or `skip`; `check` and `vet`: `pass` or `refuse` (a refusal fails the step); `link`: `link` or `none` |
| `changed` | whether this run wrote a commit to the tap; `false` for `check`, `link` and `vet` |
| `catalog-commit` | the tap's commit this run wrote; empty when it wrote none |
| `catalog-tag` | `publish`: the tap's tag of the release, `<name>--vX.Y.Z` |
| `name` | the package's name in the tap |
| `version` | `publish`: the release tag, `vX.Y.Z` |
| `link` | `link`: the `#BrewRef` as one line of JSON, empty when there is none |
| `package-checked` | `check`: `true` when a `formula` or `cask` file was checked, `false` when neither was supplied |

Every `uses:` is pinned by the commit SHA of a released tag,
`@<sha> # vX.Y.Z`. The skill pins brew-action the same way: it resolves
the tag of its own version to the commit when it connects a project, and
pins the tag, with a note, when it can't; a later run pins the SHA.

## ⚙️ What the action does

**`publish`** refuses, and writes nothing, only on the tap, identity,
admission and the artifact: the tap has no `hugs.json`, or one of another
type than `brew`, without an integer `schema`, or with a `schema` below 1;
the repository is not admitted by `PUB_BREW`, or is not
the one the workflow runs in; the tap holds the name for another
repository (its line of `ownership.yml`), the file is missing or breaks
its form, or a record of the name is of another repository; the tag is not a published stable release;
the package file breaks the rules of
[the Formula page](https://brew-action.octolab.org/docs/formula/) (the class or
the cask token of the name, every `version` the tag's, every `url` an asset
of this release with the checksum of that very file, no
`sha256 :no_check`), or differs from the tap's file of the same version;
`service-url` or `service-open` is given for a package without a
`service do` block; `links` is not a list of links of the contract.
Anything wrong with what the project presents — the
description, the topics, the README, the picture, the icon — puts `null`
into the field and a warning into the log; a kind the package contradicts
and a license other than the Formula's are warnings too, and the record
keeps the repository's values. None of it stops a release nor splits the
hubs. The tag need not be signed: the action trusts the gate and the
release, whose checksums it compares.

The commit is made with GraphQL `createCommitOnBranch`, so GitHub signs it
as the token's App: `chore(<name>): publish vX.Y.Z`, with the trailers
`Source: <owner/repo>@<commit of the tag>` and
`Publisher: octomation/brew-action@vX.Y.Z`. It holds the package file, the
record, `thumb.png` and `icon.svg` when they pass their checks, and
`history/<name>/vX.Y.Z.json`; whatever else is in `catalog/<name>/` goes
(`og.png` of a record brew-action v0.1.0 wrote). It retries up to five
times when `main` moves meanwhile. Then the action tags the commit
`<name>--vX.Y.Z`. The tag names publications only: a tag that exists never
moves, and when it names anything else the job fails before it writes.

| State of the tap | Result |
|:--|:--|
| a prerelease tag, or a release marked a draft or a prerelease | `skip`: nothing written |
| no `Formula/<name>.rb` | `publish`: the package and its record |
| the package of an older release, a derived record, or a record of the contract before number 1 | `publish` |
| the same package; the record differs or is missing | `publish`: only what differs |
| the same files | `unchanged`: success, nothing written |
| the package of a newer release | `history`: only the file of the tag's version, `chore(<name>): record vX.Y.Z` |
| the same version with other content | failure: the artifact of a version never changes |
| a package downloading from another repository, or a record of one | failure: set `name`, or a maintainer moves it |
| `Casks/<name>.rb` next to a Formula of the same name, or the reverse | failure: a maintainer moves it first |

**`check`** makes zero network calls: it reads the repository's metadata
and topics from an explicit local JSON input (`event-file` for a GitHub
Actions event payload with `.repository`, or `repository-file` for a bare
repository object) and `README.md`, `docs/public/` and `.github/hugs.json`
from the working copy, then prints the card as the tap would get it,
without the release fields, followed by notes, warnings and refusals. It
refuses on what `publish` would only null and warn about: a form error of
an axis (with how many of the 20 topics are taken), a picture, icon or
guide declaration that fails its check, an identity mismatch against
`GITHUB_REPOSITORY` or `GITHUB_REPOSITORY_ID`, and a declared kind a local
`formula` or `cask` file contradicts. Without `formula` or `cask`, package
facts are `null`, `package-checked` is `false`, and a note says so. `check`
rejects `catalog-repository` and `token` and ignores `github-token`.

**`link`** prints one `#BrewRef` of the contract:

```json
{"type":"brew","showcase":"octolab/homebrew-tap","name":"maintainer","tag":"v0.6.2","package":"formula","service":true}
```

`showcase` is `catalog-repository`; `service` is `true` only for a Formula
whose `brews` entry in `.goreleaser.yml` at the tag has a `service` block.
A prerelease, a release marked a draft or a prerelease, or a private
repository give no link (`decision: none`), and no failure.

The catalog does not follow the repositories: a new description or topics
reach the tap when the project publishes again. What the record says about
its neighbours is what the publisher passed, no word of a neighbour is no
block of it, a revoked package leaves the catalog, and the App token of
the publication carries every permission of the App's installation on the
tap: the trade-offs the owner accepts, in
[the decisions](https://brew-action.octolab.org/docs/decisions/).

## 🔐 The gate

One Actions variable of the tap's organization, `PUB_BREW`, admits
publishers and does nothing else: a JSON object of repository id to
`owner/repo`, shared with the tap alone (selected repositories), such as
`{"123456789": "owner/tool"}`. A repository is admitted when its id is a
key: one key admits every Formula and Cask it publishes. The value names
the repository for the people who read the variable and decides nothing: a
moved or renamed repository keeps its id and stays admitted, and a value
that no longer names it brings a warning with the command that brings it up
to date. Anything else — no variable, not a JSON object, a key that is not
a repository id, a value that is not an `owner/repo` string — refuses with
a fixed message; a gate of the earlier form, package name to id, gets
`PUB_BREW: a key is not a repository id; the gate is {"<repository id>":
"owner/repo"}`. The action names the command in its error; it reads the
registry, adds the pair, writes the value back, keeping the taps the
variable is shared with, and reads it again:

```bash
id="$(gh api repos/owner/tool -q .id)" \
  && v="$(gh variable get PUB_BREW --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r owner/tool 'if type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string") then . + {($id): $r} else error("PUB_BREW is not in the form {\"<repository id>\": \"owner/repo\"}") end')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null \
  && gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'
gh run rerun <run-id> --failed
```

Which repository a name belongs to is the tap's own rule, not the gate's:
`ownership.yml` at the root of the tap holds a line per name, and the gate
never reads it.

```yaml
harness: {"1475521890": "lifeosm/harness"}
maintainer: {"325270885": "octomation/maintainer"}
```

One line per name, `<name>: {"<repository id>": "owner/repo"}`, sorted
bytewise by name, nothing else in the file; Formulae and Casks share one
namespace. The first publication of a name claims it, in the commit of
its record; a maintainer may reserve a name by hand; only removing the
line frees a name, and a revocation does not. The id decides, and a
publication rewrites a stale `owner/repo` in its commit. `publish` refuses
a name another repository's line holds, even when both repositories are
admitted, and never claims over records of another repository; the check
of the tap (`catalog-check`) refuses a name with records and no line,
and a record of another id than its line's
([ownership.yml](https://brew-action.octolab.org/docs/publish/#ownershipyml)).

The token reads `GET /repos/<tap>/actions/organization-variables`. GitHub
lists it under the repository permission **Variables: read**: the App
needs it, and the tap token is minted without any `permission-*` input, so
that it inherits it; `owner` and `repositories` scope it to the tap
(`actions/create-github-app-token` v3.4.0 has no `permission-variables`
input, and a `permission-contents` input would narrow the token to
contents). The gate states intent and stops mistakes; it is not an access
boundary: anyone who can mint a token for the tap writes past it.

To revoke a package, the owner asks the agent to run the skill's
`scripts/revoke.mjs <name>... --catalog <owner/name> --reason <text>
[--hub <dir>] [--dry-run] [--no-push] [--org <org>]` under the owner's
`gh` login (`--dry-run` prints the plan and writes nothing): one checked
commit removes
`catalog/<name>/` and `history/<name>/` and keeps the package file with
`disable! date: "…", because: "revoked: <why>"`. The revocation is the
tap's rule and holds without the gate: `publish` refuses to write over a
package file with that sign, so the package does not come back by its
next release. It never changes `PUB_BREW`: the repository, if admitted,
stays admitted. It prints the command that takes the repository's key out
of `PUB_BREW` of the organization that owns the tap (or `--org`), for the
owner to run if they decide so: a separate decision, which stops every
package of the repository, not only the revoked one. It never changes
`ownership.yml` either: a revocation does not free the name, its line
stays; removing the line, a maintainer's commit, frees it.

## 🧾 The record

`catalog/<name>/index.json` is `#BrewRecord` of contract 1 of Hugs: the
package `hugs`, copied word for word into `dist/schema/hugs/`, and
`CONTRACT.md`. It holds facts only: the core every showcase shares, the
neighbours as a list of links, the fields of the tap, `package` and
`service`, and the facts read from the package file. No page address and
no command: the site of the tap makes them from these facts.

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
  "written_by": "octomation/brew-action@v0.4.0",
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

`type` is `brew`; `written_by` is the action and its version;
`profile` is `published` for a record `publish` wrote and `derived` for
one `describe` wrote. Every field is there, `null` when it is not known.
The facts are read from the text of the package
file, never guessed: the Go `os/arch` pairs it downloads for, what it puts
on `PATH`, the apps of a Cask, the command its test runs to print the
version, and the lowest macOS it asks for. Each publication replaces the record of the release
before: the tap shows what it installs. `neighbors` is the list of the
links the other showcases gave, each a `#Neighbor` of the contract, in
the order of the types `install`, `brew`, `vanity`, `skills`,
`changelog`; without links it is `[]`. The versions the tap has held are
files `history/<name>/<tag>.json`, `#BrewVersion`: the tag, its commit,
the day the tap got it, the slogan, the release note as `notes`, the
writer and `package`; no command.

### 📋 What a project provides

The block `hub:presentation` the skill puts into `AGENTS.md` says it once
for every hub: the description of the repository as `<emoji> <what it
is>.`; an https website; topics `kind--…`, `theme--…`, `family--…` and
`status--…`, with open values; a README that opens with `# Name` and a
paragraph; `docs/public/thumb.png` (2400×1260 or 1200×630, at most 2 MiB)
and `docs/public/icon.svg` (square, at most 64 KiB); a GitHub release
titled `<tag> — Slogan.`. And for the tap: admission to `PUB_BREW`, and
the workflows above.

Add a `series--<slug>` topic alongside `family--<family>` to group related
projects. A project can also link to guides for people and agents by
putting `{"guides":{"human":"docs/","agent":"docs/agents/"}}` in
`.github/hugs.json`. Either path can stand alone. Both are relative to the
project's HTTPS website. Run `check` before tagging.

### 🏠 What a tap provides

Upgrade Hugs and the tap's catalog check before publishing a series or
guides. Older readers of contract 1 reject the additional fields.

- **`hugs.json`** at the root, the configuration of a showcase of Hugs,
  which `publish` reads before it writes anything:
  `{"schema": 1, "type": "brew", "site": "https://<host>"}`.
- **A branch `main`** the action commits to, with `Formula/`, `Casks/`,
  `catalog/` and `history/`; a push to it rebuilds whatever the tap
  serves.
- **`ownership.yml`** at the root, the names the tap holds, a line per
  name (above). Every name with records has its line; seed it from the
  records before the first publication with v0.3.0.
- **The check.** One command from the tap's root, with the action at the
  tag the tap pins (`node` 22 or later; cue v0.18.0 is downloaded and
  checked when it is not on `PATH`):

  ```bash
  node <brew-action>/scripts/catalog-check.mjs .
  ```

  Each card against `#BrewRecord` of `dist/schema/hugs/`, the files next to it
  (exactly the ones it names) and its facts against the package file;
  every package file with its card, and no card behind its package file;
  and the history: each file against `#BrewVersion` and its card
  (`written_by`, `notes` and the common fields), no history without a
  card, nothing left of a revoked package. A name belongs to one
  repository, its line of `ownership.yml`: every name with records has
  one, every card and file of its history carries its id, and a name is a
  Formula or a Cask, never both. It reads no organization variable. A record of the contract
  before number 1 (with `publisher` or `link`, or without `type`) is
  refused with the fix; a record of a newer contract is a warning, left to
  that version. It checks no address and no command.
- **The first filling**, once and locally:
  `npx --yes github:octomation/brew-action#v0.4.0 describe --hub <tap> --catalog <owner/name> [--links <file>]…`
  writes a derived record for every package
  without a published one, with the neighbours of the other showcases'
  `link --hub` files, and the history of the versions the tap has held;
  the result is committed as a change of the tap. No workflow runs it.
- **The gate**, `PUB_BREW`, above, and **a GitHub App** installed on the
  tap with Contents: write and Variables: read, whose key the projects
  have as secrets.

## ↪️ From brew-action v0.2.4

Breaking, so v0.3.0 opens a new minor (AGENTS.md, Versions):

- **`PUB_BREW` is `{"<repository id>": "owner/repo"}`**, no longer package
  name to id: one key for each publishing repository, its id, with
  `owner/repo` as the value; a repository that publishes several packages
  needs one key.
- **The switch is one step**: no value is valid for both versions. The
  owner rewrites `PUB_BREW` together with moving every publisher's pin to
  v0.3.0. After the rewrite, v0.2.4 and older refuse with `PUB_BREW holds
  a value that is not a repository id`, a rerun of an old tag on an old
  pin included; before it, v0.3.0 refuses with `PUB_BREW: a key is not a
  repository id; the gate is {"<repository id>": "owner/repo"}`. The
  rewrite of a gate of the earlier form, for an organization `acme`, stops
  at the first failure and keeps the sharing:

  ```bash
  ( set -e; v="$(gh variable get PUB_BREW --org acme)"; printf '%s' "$v" | jq -e 'type == "object" and all(.[]; type == "number")' >/dev/null; n="{}"; for id in $(printf '%s' "$v" | jq -r '[.[]] | unique | .[]'); do r="$(gh api repositories/$id -q .full_name)"; n="$(printf '%s' "$n" | jq -c --arg id "$id" --arg r "$r" '. + {($id): $r}')"; done; gh api -X PATCH orgs/acme/actions/variables/PUB_BREW -f value="$n" >/dev/null; gh variable get PUB_BREW --org acme | jq -e 'keys | all(test("^[1-9][0-9]*$"))' )
  ```
- The refusal that the gate admits a name for a different repository is
  gone: the gate holds no names. A name another repository holds in the
  tap is refused by the tap's own rule, its line of `ownership.yml`.
- **The tap holds `ownership.yml`** before this version publishes into it,
  a line per name, seeded from its records: the card's `repository_id`
  and `repository`. `publish` refuses a tap without it, and
  `catalog-check` refuses a name with records and no line.
- **`revoke.mjs` no longer edits `PUB_BREW`**: the repository, if
  admitted, stays admitted, and the script prints the command that removes
  its key, for the owner to decide. The revoked package does not come back
  by its next release: `publish` refuses to write over the sign of a
  revocation.

## ↪️ From brew-action v0.2.3

Breaking, though v0.2.4 is a patch (AGENTS.md, Versions):

- **The card is `#BrewRecord` of contract 1**: `type: "brew"`,
  `written_by` instead of `publisher`, `neighbors` a list of links, and no
  `link`; the file of a version has `type` and `written_by` too and no
  `install`. The check of the tap refuses every record of v0.1.0 to
  v0.2.3; a tap moves as its projects publish again with v0.2.4, or by
  `describe`, which writes derived cards. `rewrite` is gone.
- **The tap needs `hugs.json`**: `publish` refuses a tap without it.
- **`link` gives a `#BrewRef`** and needs `catalog-repository`; it takes
  no `service-url`. The input `links` of `publish` is a list,
  `jq -s . .hub-links/*.json`, not an object keyed by channel.
- **The action knows no tap and no site**: `link`, `link --hub` and
  `describe` need `--catalog`; `check --catalog` is optional. Run the
  skill of v0.2.4 with `--catalog <owner/name>`: it writes the tap into
  its areas and the token step, and moves the merge of `cd.hub.yml` to
  the list.

## ↪️ From brew-action v0.1.0

- The record of v0.1.0 is read by nothing since v0.2.3: `describe`
  replaces it with a derived card, and the next publication makes the card
  published.
- `.github/card.json` is not read any more: the card comes from the
  repository (the block `hub:presentation`). The record keeps `thumb.png`
  and `icon.svg` next to it; there is no `og.png`. The topics of the axes
  are `kind--cli`, not `kind-cli`.
- `source-tag` is `tag`: the action does not read `source-tag` any more,
  and the skill renames it. New inputs `command`, `links` and `link-file`;
  the gate is still the organization variable `PUB_BREW`. The inputs
  `notes-url` and `thumb` of the unreleased v0.2.0 draft are gone: the
  release note comes as the `changelog` neighbour, the picture from
  `docs/public/thumb.png`.
- The release workflow calls `cd.hub.yml`, which runs `link` and
  `publish`; the CI runs `check`. The skill removes the `brew.yml` an
  earlier version of it added.

## 🧑‍🔧 Check before a tag

```bash
gh api repos/<owner>/<repo> | npx --yes github:octomation/brew-action#v0.4.0 check \
  --repository-file - [--name NAME] [--formula FILE | --cask FILE] \
  [--repository OWNER/NAME] [--service-url URL] [--service-open CMD] [--dir DIR]
npx --yes github:octomation/brew-action#v0.4.0 verify-release (--formula FILE | --cask FILE) \
  [--name NAME] [--tag TAG] [--repository OWNER/NAME] [--dir DIR]
npx --yes github:octomation/brew-action#v0.4.0 link --catalog OWNER/NAME (--formula FILE | --cask FILE) \
  [--tag TAG] [--name NAME] [--repository OWNER/NAME] [--dir DIR]
npx --yes github:octomation/brew-action#v0.4.0 link --hub DIR --catalog OWNER/NAME
```

The first form is `command: check` on a working copy with zero network
calls: the card the tap would get, from `--event-file` or
`--repository-file` (pass `-` for stdin) and `README.md`, `docs/public/`
and `.github/hugs.json` of `--dir`, then the axes, the warnings and the
refusals; package facts come only from `--formula` or `--cask`. The second
(`verify-release`) checks a package file as `publish` does, against the
published release, its assets and checksums. `link` prints the `#BrewRef`
of one package in the tap `--catalog`, `link --hub` the links of every
package of a working copy of the tap, keyed by repository id, each with
its `repository`. Exit codes: 0 done, 1 refused, 2 usage.

## 🧪 Without the network

For the end-to-end tests, the same commands run on saved snapshots of
real repositories (`tests/fixtures/hub/`), and write to a local directory instead of the tap:

| Variable | |
|:--|:--|
| `BREW_ACTION_SNAPSHOTS` | the source API answers from snapshots, `<owner>__<name>[--head\|--<tag>]/` |
| `BREW_ACTION_ASSETS` | release assets, `<owner>__<name>/<tag>/checksums.txt` |
| `BREW_ACTION_OVERLAY` | the target state over the snapshots: `overlay-target.json`, `media/<block>/thumb.png` |
| `BREW_ACTION_TAP_DIR` | the tap as a local directory: commits are files, tags a journal |
| `BREW_ACTION_TAP_JOURNAL` | the journal of commits and tags, `<tap>/.brew-action` by default |
| `BREW_ACTION_PUB_BREW` | the value of `PUB_BREW` for the gate |

```bash
node --test --test-concurrency=1 tests/e2e-hub.test.mjs tests/rules-commands.test.mjs
node scripts/dev/dry-run.mjs <out>    # describe over as-is, publish into target
node scripts/dev/core-out.mjs <out>   # the core of every snapshot
```

<p align="right">made with ❤️ for everyone by <a href="https://www.octolab.org/">OctoLab</a></p>
