# 🍻 Brew action

A GitHub Action that publishes the Homebrew Formula or Cask of a
GoReleaser release to a tap, such as
[octolab/homebrew-tap](https://github.com/octolab/homebrew-tap) behind
`brew.octolab.org`, together with the package's record and the file of
its version.

The project lives and releases in its own repository; GoReleaser writes the
Formula and leaves it on the runner, and `cd.hub.yml`, called after the
release, runs this action. The card of the package in the tap is built from
the repository itself: its description, website, topics, README,
`docs/public/thumb.png`, `docs/public/icon.svg` and the release, with what
the other OctoLab hubs say about the project. Three commands:

- `check`, in the project's CI, on the working copy: the card the tap
  would get, the axes, what refuses it and the warnings;
- `publish`, after a stable release or by hand: asks the tap's `PUB_BREW`
  whether the project may publish the package, checks the file against the
  release, builds the record and checks it against the action's schema,
  and writes `Formula/<name>.rb` (or `Casks/<name>.rb`) with
  `catalog/<name>/` and `history/<name>/<tag>.json` in one GitHub-signed
  commit, tagged `<name>--vX.Y.Z`;
- `link`: the link the other hubs keep about the package, its card at
  `https://brew.octolab.org/<name>/` and its `brew` commands, from the
  same code that writes the card's own `link`.

```bash
brew install --formula octolab/tap/maintainer
```

📚 The documentation is at <https://brew-action.octolab.org/>: a quick
start, the guides, the reference and the changelog. The contract of the
record is `CONTRACT.md` and `schema/brew.cue`.
<!-- 🍻 Publish the Formula of a GoReleaser release with its record to a Homebrew tap. -->

## 🤖 Connect a project with the skill

`skills/brew-action/` is an agent skill that connects a project: it puts
the hub blocks into the project's `AGENTS.md`, adds the workflows below
with `scripts/workflows.mjs`, names what the owner of the tap does and
runs `check`. Its `scripts/revoke.mjs` takes a package out of the tap, at
the owner's request. The skills hub serves it as a plugin once a release
of the action publishes it there; until then copy it from a tag:

```bash
mkdir -p ~/.claude/skills && curl -sSfL https://github.com/octomation/brew-action/archive/refs/tags/v0.2.3.tar.gz | tar -xz -C ~/.claude/skills --strip-components=2 brew-action-0.2.3/skills/brew-action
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
[skeleton](skills/brew-action/workflows/cd.hub.yml) with the tap's areas
([the result for a new project](tests/fixtures/skill/new/out/.github/workflows/cd.hub.yml),
a fixture the tests keep equal to the skill's output): the job `tag`
finds the tag, empty meaning the latest stable `vX.Y.Z` release; the job `links`
checks it out and runs the `link` step of every hub the project is in; the
job `brew` downloads the artifact, mints a token of the tap with the
organization's Releaser App (`OCTOLAB_RELEASER_CLIENT_ID`,
`OCTOLAB_RELEASER_KEY`) and publishes, with the links as `links`. Each hub's
skill owns its areas between the `# hub:` markers. A project without a
release workflow gets the minimal
[`cd.yml`](skills/brew-action/workflows/cd.yml): a job `release` that
creates the GitHub release of the tag when there is none, then the job
`hub`. The CI runs `check` on every pull
request and push to `main`: the job `hub-check`, or
[`ci.hub.yml`](skills/brew-action/workflows/ci.hub.yml).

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
| `command` | | `publish` | `check`, `publish` or `link` |
| `catalog-repository` | all | | the tap, `owner/name` |
| `token` | `publish`; `check` optionally | | token of the tap, minted without `permission-*` inputs; it writes the commit and the tag and reads `PUB_BREW`, see below |
| `formula` | `publish`, `link`: one of the two; `check` optionally | | path of the Formula, e.g. `dist/homebrew/Formula/<name>.rb` |
| `cask` | like `formula` | | path of the Cask, e.g. `dist/homebrew/Casks/<name>.rb` |
| `name` | all | file name | the package's name: `Formula/<name>.rb` or `Casks/<name>.rb`, `catalog/<name>/`, `history/<name>/`, the key in `PUB_BREW` |
| `tag` | `publish`, `link` | | the released tag, `vX.Y.Z`; empty: the latest stable release. It was `source-tag` |
| `links` | `publish` | | the output `links` of the job `links`; the declared neighbours kept as `neighbors`; empty or not JSON: none, a warning |
| `link-file` | `link` | | the file to write the link to |
| `service-url` | `publish`, `check`, `link` | | the service's address when `caveats` do not name it; it overrides the one in `caveats` |
| `service-open` | `publish`, `check` | | the command that opens the service when its address alone shows nothing |
| `github-token` | all | `github.token` | token that reads the source repository |
| `dry-run` | `publish` | `false` | decide and print, write nothing and tag nothing |

| Output | |
|:-------|:--|
| `decision` | `publish`: `publish`, `history`, `unchanged` or `skip`; `check`: `pass` or `refuse` (a refusal fails the step); `link`: `link` or `none` |
| `changed` | whether this run wrote a commit to the tap; `false` for `check` and `link` |
| `catalog-commit` | the tap's commit this run wrote; empty when it wrote none |
| `catalog-tag` | `publish`: the tap's tag of the release, `<name>--vX.Y.Z` |
| `name` | the package's name in the tap |
| `version` | `publish`: the release tag, `vX.Y.Z` |
| `link` | `link`: the link as one line of JSON, empty when there is none |

Every `uses:` is pinned by the commit SHA of a released tag,
`@<sha> # vX.Y.Z`. The skill pins brew-action the same way: it resolves
the tag of its own version to the commit when it connects a project, and
pins the tag, with a note, when it can't; a later run pins the SHA.

## ⚙️ What the action does

**`publish`** refuses, and writes nothing, only on identity, admission and
the artifact: the name is not admitted by `PUB_BREW`; the repository is not
the one the workflow runs in; the tag is not a published stable release;
the package file breaks the rules of
[the Formula page](https://brew-action.octolab.org/formula) (the class or
the cask token of the name, every `version` the tag's, every `url` an asset
of this release with the checksum of that very file, no
`sha256 :no_check`), or differs from the tap's file of the same version;
`service-url` or `service-open` is given for a package without a
`service do` block. Anything wrong with what the project presents — the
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
| the package of an older release, or a derived record | `publish` |
| the same package; the record differs or is missing | `publish`: only what differs |
| the same files | `unchanged`: success, nothing written |
| the package of a newer release | `history`: only the file of the tag's version, `chore(<name>): record vX.Y.Z` |
| the same version with other content | failure: the artifact of a version never changes |
| a package downloading from another repository, or a record of one | failure: set `name`, or a maintainer moves it |
| `Casks/<name>.rb` next to a Formula of the same name, or the reverse | failure: a maintainer moves it first |

**`check`** reads the repository's metadata and topics through the API and
`README.md` and `docs/public/` from the working copy, and prints the card
as the tap would get it, without the release fields, then a note with the
axes as read. It refuses on what `publish` would only null and warn about:
a form error of an axis (with how many of the 20 topics are taken), a
picture or an icon that fails its check, and a declared kind the package
contradicts. The rest — no description, no emoji, a README without a
heading or a paragraph — are warnings; a value of an axis outside the
values in use is a note. The package is the `formula` or `cask` input,
else the tap's file of the name.

**`link`** prints `{ url, install, name, service, service_url }`: the card
by the tap's rule of addresses, the `brew install` command, and the facts
of the service from `.goreleaser.yml` at the tag. A prerelease, a release
marked a draft or a prerelease, a private repository or a tap without a
known catalog give no link (`decision: none`), and no failure.

The catalog does not follow the repositories: a new description or topics
reach the tap when the project publishes again. What the record says about
its neighbours is what the publisher passed, no word of a neighbour is no
block of it, a revoked package leaves the catalog, and the App token of
the publication carries every permission of the App's installation on the
tap: the trade-offs the owner accepts, in
[the decisions](https://brew-action.octolab.org/decisions).

## 🔐 The gate

One Actions variable of the tap's organization, `PUB_BREW`: a JSON object
of package name to repository id, shared with the tap alone (selected
repositories), such as `{"tool":123456789}`. A moved or renamed repository
keeps its id and stays admitted, and takes over its package in the tap.
The action names the command in its error; it reads the registry, adds the
pair, writes the value back, keeping the taps the variable is shared with,
and reads it again:

```bash
id="$(gh api repos/owner/tool -q .id)" && v="$(gh variable get PUB_BREW --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg p tool --argjson id "$id" '. + {($p): $id}')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null \
  && gh variable get PUB_BREW --org octolab | jq -e --arg p tool --argjson id "$id" '.[$p] == $id'
gh run rerun <run-id> --failed
```

The token reads `GET /repos/<tap>/actions/organization-variables`. GitHub
lists it under the repository permission **Variables: read**: the App
needs it, and the tap token is minted without any `permission-*` input, so
that it inherits it; `owner` and `repositories` scope it to the tap
(`actions/create-github-app-token` v3.4.0 has no `permission-variables`
input, and a `permission-contents` input would narrow the token to
contents). The gate states intent and stops mistakes; it is not an access
boundary: anyone who can mint a token for the tap writes past it.

To revoke a package, the owner asks the agent to run the skill's
`scripts/revoke.mjs <name>... --reason <text> [--hub <dir>] [--dry-run]
[--no-push]` under the owner's `gh` login (`--dry-run` prints the plan and
writes nothing): the name leaves `PUB_BREW`, and one checked commit removes
`catalog/<name>/` and `history/<name>/` and keeps the package file with
`disable! date: "…", because: "revoked: <why>"`.

## 🧾 The record

`catalog/<name>/index.json` follows `schema/brew.cue`, which this action
owns, and `CONTRACT.md`. It is the card, schema 1, the one number of the
card of every OctoLab hub: the core every hub shares, the neighbours, the
fields of the tap, `package` and `service`, the facts read from the package
file, and the card's `link` with every command a reader runs as it is:

```json
{
  "schema": 1,
  "profile": "published",
  "publisher": "octomation/brew-action@v0.2.3",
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
    "skills": { "url": "https://skills.octolab.org/tools/maintainer/", "skills": ["maintainer", "review"] },
    "vanity": {
      "url": "https://go.octolab.org/toolset/maintainer/",
      "install": [{ "id": "go-install", "command": "go install go.octolab.org/toolset/maintainer@v0.6.2" }]
    }
  },
  "package": "formula",
  "service": { "url": null, "open": "maintainer service open" },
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
      { "role": "remove", "command": "brew uninstall --formula octolab/tap/maintainer" },
      { "role": "start", "command": "brew services start octolab/tap/maintainer" },
      { "role": "stop", "command": "brew services stop octolab/tap/maintainer" }
    ]
  }
}
```

`profile` is `published` for a record `publish` wrote and `derived` for
one `describe` wrote. The facts are read from the text of the package
file, never guessed: the Go `os/arch` pairs it downloads for, what it puts
on `PATH`, the apps of a Cask, the command its test runs to print the
version, and the lowest macOS it asks for. Each publication replaces the record of the release
before: the tap shows what it installs. `neighbors` keeps the declared
neighbours `install`, `skills`, `vanity` and `changelog`, each cut to the
fields the tap shows; without links there is none. The versions the tap
has held are files `history/<name>/<tag>.json`: the tag, its commit, the
day the tap got it, the slogan, the release note, and `install`: the
card's command for the version the tap holds, `null` for every other,
since Homebrew installs only the current file.

### 📋 What a project provides

The block `hub:presentation` the skill puts into `AGENTS.md` says it once
for every hub: the description of the repository as `<emoji> <what it
is>.`; an https website; topics `kind--…`, `theme--…`, `family--…` and
`status--…`, with open values; a README that opens with `# Name` and a
paragraph; `docs/public/thumb.png` (2400×1260 or 1200×630, at most 2 MiB)
and `docs/public/icon.svg` (square, at most 64 KiB); a GitHub release
titled `<tag> — Slogan.`. And for the tap: admission to `PUB_BREW`, and
the workflows above.

### 🏠 What a tap provides

- **A branch `main`** the action commits to, with `Formula/`, `Casks/`,
  `catalog/` and `history/`; a push to it rebuilds whatever the tap
  serves.
- **The check.** One command from the tap's root, with the action at the
  tag the tap pins (`node` 22 or later; cue v0.18.0 is downloaded and
  checked when it is not on `PATH`):

  ```bash
  node <brew-action>/scripts/catalog-check.mjs .
  ```

  Each card against `schema/brew.cue`, the files next to it (exactly the
  ones it names), its link against the rule of addresses and its facts
  against the package file; every package file with its card, and no card
  behind its package file; and the history: each file against `#Version`
  and its card, `install` for the version the tap holds and `null` for
  every other, no history without a card, nothing left of a revoked
  package. A card of v0.2.0 to v0.2.2 (schema 2) is refused with the fix.
- **The move to a new card**, once per change of the card and locally:
  `npx --yes github:octomation/brew-action#v0.2.3 rewrite --hub <tap>`
  rewrites the cards and the history in place, offline, and leaves the
  Formulae and the Casks byte for byte; the tap commits it with the move
  of its pin.
- **The first filling**, once and locally:
  `npx --yes github:octomation/brew-action#v0.2.3 describe --hub <tap> [--links <channel>=<file>]…`
  writes a derived record for every package
  without a published one, with the neighbours of the other hubs'
  `link --hub` files, and the history of the versions the tap has held;
  the result is committed as a change of the tap. No workflow runs it.
- **The gate**, `PUB_BREW`, above, and **a GitHub App** installed on the
  tap with Contents: write and Variables: read, whose key the projects
  have as secrets.

## ↪️ From brew-action v0.2.2

Breaking, though v0.2.3 is a patch (AGENTS.md, Versions):

- **The card is schema 1**, with the facts of the package file and its
  `link`: the check refuses the card of v0.2.0 to v0.2.2 (schema 2), and a
  tap moves with `rewrite` and its pin in one commit (`CONTRACT.md` §4).
- **The install command names the kind**: `brew install --formula`, not
  `brew install`; the output `link` carries `life` too.
- **The history carries `install`**, `null` for a version the tap no
  longer installs.
- **The check refuses** a package file without a card and a card behind
  its package file: both were warnings.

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
npx --yes github:octomation/brew-action#v0.2.3 check [--name NAME] [--formula FILE | --cask FILE] \
  [--repository OWNER/NAME] [--catalog OWNER/NAME] [--service-url URL] [--service-open CMD] [--dir DIR]
npx --yes github:octomation/brew-action#v0.2.3 check --release (--formula FILE | --cask FILE) \
  [--name NAME] [--tag TAG] [--repository OWNER/NAME]
npx --yes github:octomation/brew-action#v0.2.3 link (--formula FILE | --cask FILE) [--tag TAG] [--name NAME] [--dir DIR]
npx --yes github:octomation/brew-action#v0.2.3 link --hub DIR
```

The first form is `command: check` on a working copy: the card the tap
would get, from the repository on GitHub (`GITHUB_TOKEN`) and `README.md`
and `docs/public/` of `--dir`, then the axes, the refusals and the
warnings. The second checks a package file as `publish` does, against the
published release, its assets and checksums. `link` prints the link of one
package, `link --hub` the links of every package of a working copy of the
tap, keyed by repository id. Exit codes: 0 done, 1 refused, 2 usage.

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
