# brew-action · the contract of the tap record

This text is the contract of the record brew-action writes into the tap. It rests on the core specification every OctoLab hub shares. The schema is `schema/brew.cue`, a file of this package. The commands `check`, `publish`, `link` and the local `describe` implement this text. The inputs and outputs are in `action.yml` beside it.

## 1. The record and its place

- `catalog/<name>/index.json` beside `Formula/<name>.rb` or `Casks/<name>.rb`; the version files are `history/<name>/<tag>.json` (§13).
- Beside the record, at most two files: `thumb.png` and `icon.svg`, checked copies of the project's files at the tag. There is no fallback `og.png`.
- Two forms, both accepted by the check:

| `schema` | Who writes it | State |
| --- | --- | --- |
| 2 | brew-action from v0.2.0: `publish` (profile `published`) and the local `describe` when the tap is first filled (profile `derived`) | current |
| 1 | brew-action v0.1.0 through hub-kit; the tap held one such record, `catalog/harness/` (with `icon.svg` and `og.png`), and holds none now | released; read as it is and checked against `#V1`, the first filling replaces it with a derived record of `schema: 2` (case 3) |

## 2. The fields of a `schema: 2` record and their sources

The sources: 1 is the artifact and the release, 2 the repository metadata, 4 the files at the tag, 5 an input of the action. The core rules are not repeated here.

| Field | Source in `publish` | Source in `describe` (derived record) |
| --- | --- | --- |
| `schema` | 2 | 2 |
| `profile` | `published` | `derived` |
| `publisher` | `octomation/brew-action@v` + `version` from the package's `package.json` | the same; only `profile` tells the profiles apart |
| `repository_id` | 1: the repository `id` from the API, checked against `GITHUB_REPOSITORY_ID` | 1: `id`; the repository is found by the `repository_id` of the previous record, and without one by `owner/name` from the URLs of the package file |
| `repository` | 1: `full_name` | 1: `full_name` |
| `tag` | 1: the input `tag`, a stable `vX.Y.Z`; empty, the tag of the latest stable release of the repository (§4) | 1: the tag from the package file's URLs `…/releases/download/<tag>/` (`#{version}` substituted); it must be `v<version>` |
| `sha` | 1: the commit of the tag, dereferenced | the same |
| `published_at`, `links.release`, `slogan` | 1: the release of the tag, by the core rule | the same; a tag without a release gives `null` in all three |
| `project.name` | 1: the package file's name without `.rb`; the input `name` overrides it | 1: the package file's name in the tap |
| `project.title`, `project.description` | 4: `README.md` at the tag, by the core rule | the same |
| `project.emoji`, `project.about` | 2: the repository description, by the core rule | the same |
| `project.url`, `project.license`, `project.archived`, `project.fork`, `project.upstream` | 2: by the core rule | the same |
| `project.kind`, `project.theme`, `project.family`, `project.status` | 2: topics of the form `<axis>--<value>` and `is_template` (§4, "Axes") | the same |
| `thumb` | 4: `docs/public/thumb.png` at the tag, by the core rule | the same |
| `icon` | 4: `docs/public/icon.svg` at the tag, by the core rule | the same |
| `neighbors` | 5: the input `links`, §12 | 5: link files `--links channel=file` (the neighbours' `link --hub`), §12 |
| `package` | 1: `formula` or `cask`, by the input | 1: the directory of the file in the tap |
| `service` | 1: an object when the Formula has a `service do` block, else `null`; always `null` for a Cask | the same |
| `service.url` | 5: the input `service-url`; without it 1: the first `http://<name>.localhost:<port>/` in the Formula's `caveats`; else `null` | 1: the URL from `caveats`; else `null` |
| `service.open` | 5: the input `service-open`; else `null` | `null` |

No core field is declared by an input. The facts of the package file stay out of the record, except `package` and `service`: the platforms, the binaries, `app`, the test command, the license and `desc` the catalog reads from its own package file.

## 3. Inputs

Only what is specific to the channel.

| Input | Commands | What it is |
| --- | --- | --- |
| `command` | all | `check`, `publish` (the default), `link` |
| `catalog-repository` | all | the tap, `owner/name` |
| `token` | `publish`; `check` optionally | the tap token: writes the commit and the tag, reads `PUB_BREW` |
| `formula`, `cask` | `publish`, `link`: one of the two; `check` optionally | the path of the package file in the working copy; for `link`, only the kind and the name |
| `name` | all | the name in the tap; the file's name by default |
| `tag` | `publish`, `link` | the release tag; empty, the latest stable release of the repository (§4) |
| `links` | `publish` | the output of the `links` job of the `cd.hub.yml` skeleton: `{ "<channel>": <link> }` (§12) |
| `link-file` | `link` | where to write the link |
| `service-url` | `publish`, `link` | the service URL, when `caveats` doesn't name it |
| `service-open` | `publish` | the command that opens the service; only a Formula with a service block |
| `github-token` | all | reads the source repository |
| `dry-run` | `publish` | decide and print, write nothing |

**A breaking change from v0.1.x.** The input `source-tag` is renamed to `tag`. A workflow with `source-tag` on a pin of v0.2.0 or later gets the runner's warning about an unknown input and an empty `tag`: `publish` then takes the latest stable release, not the tag of the run. The v0.2.0 skill (`workflows.mjs`), once the `hub` job is in place, rewrites `source-tag:` to `tag:` in the brew-action steps, moves such a step to the v0.2.0 pin, and removes the old `brew.yml` together with the job that calls it (`needs:` names `hub` in both forms). When the job that makes the release can't be found unambiguously, the old layout stays as it is and keeps publishing. The input `gate` and the output `skipped` went away with `describe` from the action.

## 4. Commands

The behaviour common to the hub actions follows the core. What is specific to the tap:

### `check`: at the publisher, before the tag, on the working copy; in CI, the job `hub-check`

- Reads the repository metadata and topics through the API, `README.md` and `docs/public/` from the working copy as they are, and prints a preview: `repository_id`, `repository`, `project.*`, `thumb`, `icon`, `package` and `service`. It has no `profile`, `publisher`, `tag`, `sha`, `published_at`, `slogan`, `links.release` or `neighbors`.
- Prints the axes it read (`note: axes: kind service, theme dev-workflow, …`) and the values outside the tap's vocabularies (not a refusal: the values are open).
- Refuses on: a form error of the core rules or of the axes (below); a declared kind against the fact of the channel; an invalid `thumb.png` or `icon.svg`; a name `PUB_BREW` doesn't admit (when a token is given); a `repository_id` other than `GITHUB_REPOSITORY_ID`. Before a refusal for the topics it prints how many of the 20 places are taken.
- The fact of the channel comes from the package file of the input `formula` or `cask` (the build snapshot), else from the tap's file of this name; with neither, the check of the kind is skipped with a warning.

### Axes

An axis topic is `<axis>--<value>`, the value `^[a-z0-9]+(-[a-z0-9]+)*$`, the axes `kind`, `theme`, `family`, `status`; the values are open, the vocabularies of `schema/brew.cue` are for reference. Without a `kind--` topic a template repository (`is_template`) is `kind: template`, without a `status--` topic the status is `active`; archived is the repository's flag, the field `project.archived`, never a status. The codes `multiple-values` (two values of one axis), `empty-value`, `invalid-value`, `template-without-flag` (`kind--template` without the flag), `kind-against-template-flag`, `archived-is-a-flag` (`status--archived` in the topics) are form errors: `check` refuses, `publish` writes `null` with a warning; `no-declaration` is a warning. Topics of the old form `kind-cli` are no axis.

### `publish`: at the publisher, in `cd.hub.yml`, after the release or by hand

- **The tag.** The input `tag`; empty (a manual run without a tag), the tag of the latest stable `vX.Y.Z` release of the repository by `GET /repos/<repo>/releases`, neither a draft nor a prerelease; a tag without its release, as after a release workflow that failed, is passed over. A prerelease (`vX.Y.Z-…`), or a tag whose GitHub release is a draft or a prerelease, gives the decision `skip`, a notice and a green step; nothing is written.
- **Refused, nothing written:** a name `PUB_BREW` doesn't admit; a `repository_id` other than `GITHUB_REPOSITORY_ID`; no GitHub release for the tag; a package file that fails the rules of `docs/content/formula.md` (URLs, sums, version = the tag without `v`); the tap holds a package file of the same version with other content (the artifact of a version never changes); the tap's version file names another `sha` for the tag.
- **The package file.** From the input `formula`/`cask` (the `homebrew` artifact of the release run). When the working copy has no file (a manual run: there is no artifact, the download has `continue-on-error`), the tap's file of the same version is taken; another version in the tap is a refusal.
- **A tag older than the tap's package** needs a `schema: 2` record (else a refusal: the current version is published first); only `history/<name>/<tag>.json` is written or updated; the record, the package file and the tap's tags don't change; the commit is `chore(<name>): record <tag>`; the decision is `history`. The package file of that version isn't needed for it: Homebrew installs only the current one, and the version file is a list of publications. When the record lags behind the package and is itself of this tag, the version file repeats the record; the next publication of the current version updates both. A record of this tag with another `sha` is a refusal, with no version file.
- **Otherwise** one commit: the package file, the record, the version file, `thumb.png` and `icon.svg` when they pass, and the removal of everything else from `catalog/<name>/` (the `og.png` of v0.1.0). The tag `<name>--vX.Y.Z` is set once and never moves. The publication replaces a derived record and a v0.1.0 record of the same name, and a `derived` version file with a `published` one.
- A form error gives `null` in the field and a warning; a declared kind against the fact of the channel keeps the declared value, with a warning.
- The decision: `publish` (a commit with the package and its record, or the record changed on a publish again), `unchanged` (a publish again with nothing changed: no commit), `history` (a tag older than the tap's: only its version file) or `skip` (a tag the tap does not publish). `catalog-commit` is the commit this run wrote, empty when it wrote none.

### Publishing again

A manual run of `cd.hub.yml` (`workflow_dispatch`, the input `tag`, empty for the latest stable release). Every job checks out the tag. The artifact doesn't change: the package file is the tap's file of the same version. The repository metadata, the release, the files at the tag and the neighbours are read again; the record changes only where the data changed, and a repeat with no change makes no commit (`unchanged`). The tap's tag is not set again and never moves. The version file's `listed_at` doesn't change; `publisher`, `notes`, `published_at`, `slogan`, `links.release` are updated.

### `link`: in the `links` job of the `cd.hub.yml` skeleton

§11.

### `describe`: locally, once, when the tap is prepared

Not a command of the action: `node <package>/bin/brew-action.mjs describe --hub <tap working copy> [--links <channel>=<file>]… [--name <name>] [--dry-run]`, with `GITHUB_TOKEN` to read the repositories. It writes into the working copy, and the result is committed as an ordinary change of the tap; it commits and pushes nothing itself. No `PUB_BREW` admission is needed: a derived record doesn't need it, and `describe` doesn't touch `published` records.

For each `Formula/*.rb` and `Casks/*.rb` file, in order:
- case 2, a record with a schema newer than 2: skipped (`skipped`), before the package file is parsed;
- a `published` record: left as it is (`kept`); its `tag` lagging behind the package file is a warning;
- a revoked package (§13): skipped;
- a package file without a `vX.Y.Z` tag in its URLs: refused for this entity;
- case 3, no record, a `schema: 1` record, or an earlier derived one: the whole derived record anew (§2, right column); for `schema: 1`, `og.png` is removed; `neighbors` from the `--links` files. The derived version files (§13) are written too, from the versions of the package file in the tap's git history and the tags `<name>--v*`.

Refused for one entity while the others go on: the version tag is not in the repository; the package file's URLs lead to different repositories or tags; a repository with another id or not visible to the token (`other-repository`); an API error. Before writing, all records pass the check of §7 in a separate directory. Case 1 (reading a `published` record again) is gone: a record is brought up to date by publishing again.

### The fact of the channel and the channel's warnings

- The kind against the fact, only for a declared kind other than `template`: a `service do` block in a Formula ↔ `kind--service`; a Cask with `app` ↔ `kind--app`. A mismatch either way is a refusal of `check` and a warning of `publish` and `describe`.
- A Formula `license` other than `project.license` is a warning.
- A service block without a URL (neither the input nor a URL in `caveats`) is a warning.
- The input `service-open` or `service-url` for a package without a service block is a refusal of `check` and `publish`.

## 5. The admission `PUB_BREW`

An organization variable open to the tap: a JSON object `{ "<name in the tap>": <repository_id> }`. `publish` is admitted when the value under the name equals the `repository_id` of the source repository; the gate is checked first, before the release is read, except for a prerelease tag (`skip`); a release marked a draft or a prerelease is a `skip` after the gate. Several names may lead to one id. The v0.1.0 variables `PUB_<NAME>` are not read. The value for the owner is `gate.example.json`. A revocation removes the name (§13).

## 6. The channel fields in the tap's index row

The source of `package` and `service` is the package file (source 1). With a `schema: 2` record, the values come from it, together with its `tag`. Without a record, from the file. `service_url` comes only from the record.

| Row field | Fact of the package file | In the record |
| --- | --- | --- |
| `package` | `Formula/` or `Casks/` | `package` |
| `service` | a `service do` block in the Formula | `service != null` |
| `service_url` | — | `service.url`; without a record or a URL, `null` |

## 7. The check of the tap's records

One command from the tap's root, the package being the action at the pinned commit (it needs `node` 22+; the command installs `cue` itself):

```sh
node <package>/scripts/catalog-check.mjs .
```

The findings are errors (exit 1) and warnings (printed, the exit code unchanged).

Errors:
- a record fails `cue vet -c -d '#Record'` against `schema/brew.cue` (`schema: 2`, or the `schema: 1` of v0.1.0 as `#V1`); a record of a schema newer than 2 is skipped (case 2);
- `catalog/<name>/` holds anything but exactly `index.json` and the files the record names, or `project.name` differs from the directory's name;
- a `history/<name>/*.json` file fails `#Version`, its `tag` differs from the file's name, its `repository_id` differs from the record's; `history/<name>/` without a record;
- the file of the record's current tag differs from the record in any of `repository_id`, `tag`, `sha`, `published_at`, `slogan`, `links.release`, `profile`, `publisher`, `package` (a field absent on both sides is a match; on one side only, a difference), or its `notes` differ from `{url, slogan}` of the record's `changelog` neighbour (no neighbour, no `notes`);
- the record's `package` differs from the directory of the package file;
- a revoked package (§13) that still has `catalog/<name>/` or `history/<name>/`.

Warnings: a `published` record without the file of its tag (a record written by a publisher on an old pin; the next publication clears it); a package file without a record and without the sign of a revocation (the first filling writes a derived one); a package file version other than the record's `tag`, an "outdated record", cleared by the next publication.

No `catalog/` or no records: exit 0; no root at all: a refusal, exit 1. `cue` is the pinned v0.18.0 from `PATH` or downloaded and checked against its sha256 (`scripts/cue.mjs`); with neither a network nor `cue`, the check prints the reason and exits with 1.

## 8. Examples

`tests/fixtures/records/` holds records of real projects of the tap, as the action writes them: `published` (maintainer v0.6.2 with its pictures and version file), `mixed` (the tap's `schema: 1` harness beside the published reminders and pulse), `neighbors` (maintainer with the neighbours from `neighbors.links.json` and `notes` in its version file), `derived` (the derived records of `describe`). These are golden fixtures: the tests (`tests/e2e-hub.test.mjs`) run `publish` and `describe` and compare the result byte for byte; `UPDATE_FIXTURES=1` updates them. The tap keeps a copy for its catalog.

## 9. Workflows

At the publisher, the layout the skill installs (`skills/brew-action/scripts/workflows.mjs`); the templates are in `skills/brew-action/workflows/`, and what the skill writes into a new project and over an old layout is in the golden fixtures `tests/fixtures/skill/{new,legacy}/out/`, which `tests/skill.test.mjs` compares with the skill's output (the tap keeps a copy):
- `cd.hub.yml`, one workflow for all the hubs: `workflow_call` and `workflow_dispatch` with the input `tag`; the `links` job (regions `# hub:link:<channel> v1`) and the publication job (regions `# hub:publish:<channel> v1`), the regions in the alphabetical order of the channels. The tap's `link` region: a `link` step with `link-file`. The `publish` region: a checkout of the tag, the download of the `homebrew` artifact (`continue-on-error`: a manual run has none), the App token, `publish` with `tag` and `links`.
- the `hub` job in the release workflow after the job that makes the release: `needs:` it, the condition `!cancelled() && needs.<job>.result == 'success' && startsWith(github.ref, 'refs/tags/')`, `uses: ./.github/workflows/cd.hub.yml` with the tag; without a release workflow, a minimal `cd.yml`.
- the `hub-check` job with the region `# hub:check:brew v1` in the pull request workflow, else `ci.hub.yml`.
- in the release job, a step that keeps `dist/homebrew` as the `homebrew` artifact on stable tags.

Removed: `publisher.yml` (the publisher's old `brew.yml`), `describe.yml` (the tap's scheduled `describe`), `build.example.yml` (build settings for the sake of `describe.yml`). The tap's build keeps one command, the check of §7; `repository_dispatch` and turning the schedule back on are not needed.

Pins: each `uses:` is `<action>@<sha> # vX.Y.Z`; the brew-action skill resolves the tag of its own version to a commit SHA when it connects a project (an annotated tag is dereferenced) and writes `octomation/brew-action@<sha> # v0.2.1`; without a network or the tag, `octomation/brew-action@v0.2.1` with a note, and connecting again sets the SHA; in the action's own repository, `uses: ./`. The `Publisher:` trailer and the `publisher` field come from `version` in `package.json`, not from the ref.

The skill delivers the action's own release: the `skills` job in this repository's `.github/workflows/cd.hub.yml` (skills-action pinned by SHA) publishes it to the skills hub (§10).

## 10. The connection skill and its delivery

The skill is `skills/brew-action/` in the action's repository, in the layout and with the front matter the skills hub requires of a publisher. It:
- inserts the shared block `hub:presentation` v2 into AGENTS.md word for word, and the block `hub:brew` v2 (`blocks/brew.md`), by the shared algorithm of the presentation block (`scripts/agents.mjs`); every `og.png` on a line outside the `hub:` blocks, fenced code included, is replaced with `thumb.png`, and the diff is printed; contradicting sizes are only named;
- installs the layout of §9 (`scripts/workflows.mjs`) and migrates the old one (§3);
- names the tap owner's step (`PUB_BREW`) and runs `check`;
- revokes a package at the owner's request (`scripts/revoke.mjs <name>... --reason <text> [--hub <dir>] [--dry-run] [--no-push]`, §13; `--dry-run` prints the plan and writes nothing). The check of the tap before the push needs the action package (`--package`, a checkout at the tap's pin); without it the script stops before any change. An interrupted run is finished by running it again: uncommitted changes of the same names are taken as they are, any other change of the clone is a refusal.

Running it again changes nothing. The main delivery path is the skills hub (the `skills` job in `cd.hub.yml` of the action's repository); the fallback is a copy from the tag with one command from the README.

## Promises and trade-offs

1. The tap does not follow the repository: a change of the description, topics, website, archived flag, name or release text reaches the card only when the project publishes again (the `Hubs` workflow by hand, an empty tag for the latest stable release; §4).
2. What the record says about the neighbours is what the publisher passed at the time of publishing; it may differ from the neighbour's catalog (a publish failed there, the neighbour was revoked). Publishing again fixes it.
3. No data about a neighbour, no neighbour block: a missing link is not an error for the record, the build or the publish.
4. A revoked package disappears from the catalog; what was already installed is revoked by Homebrew's own means (`disable!`, §13).
5. The App token of the publish step is minted without `permission-*` and gets all the permissions of the App installation: it needs them to read the admission variable `PUB_BREW`. The risk is accepted: every publisher is in the owner's own organizations.

## 11. The tap's link for the neighbours: `link` and `link --hub`

A link is one JSON object of the lean form:

```json
{"url":"https://brew.octolab.org/maintainer/","install":[{"id":"brew","command":"brew install octolab/tap/maintainer"}],"name":"maintainer","service":true,"service_url":"http://maintainer.localhost:17841/"}
```

**The rule of card URLs.** The catalog of the tap `octolab/homebrew-tap` shows the package `<name>` at `https://brew.octolab.org/<name>/`; `<name>` is the name in the tap (`Formula/<name>.rb`, `Casks/<name>.rb`). The URL is derived from the input `catalog-repository` and the name; the hub is not read for it. For a tap this rule doesn't cover, the URL is unknown and there is no link. The catalog keeps the package's card at this URL; a change of the URL changes this rule and `SITES` in `scripts/link.mjs` in one change of the contract.

**The rule of commands.** One command, `id` = `brew`: `brew install <tap>/<name>` for a Formula, `brew install --cask <tap>/<name>` for a Cask; `<tap>` is `catalog-repository` without the prefix `homebrew-` (`octolab/tap`). The command installs the tap's current version, with no tag: Homebrew doesn't install old versions from a tap.

**The facts** (each may be absent):

| Fact | Source |
| --- | --- |
| `name` | the input `name`, else the name of the `formula` or `cask` input file without `.rb`, as for `publish` |
| `service` | a Cask, `false`; a Formula, whether the `brews` entry of this name in `.goreleaser.yml` at the tag has a non-empty `service` key; no such entry or file, no fact |
| `service_url` | the input `service-url`; else the first `http://<name>.localhost:<port>/` in the `caveats` of the same `brews` entry (`{{ .ProjectName }}` substituted, any other template gives no fact); with `service: false`, none |

The source of the facts is `.goreleaser.yml` (or `.goreleaser.yaml`) of the working copy at the tag, not the package file from `dist`: it is there on a manual publication again too, when there is no build artifact. `link` doesn't read the `formula`/`cask` input file; its path gives only the kind and the name. The name of a `brews` entry is `name`, by default `project_name`, by default the repository's name. A link that differs from the tap's record (say, another `service-url` for `publish`) is allowed by promise 2.

**No link** (`decision: none`, an empty output, no `link-file`, a green step, the reason in the log): the tag is a prerelease, or its GitHub release is a draft or a prerelease (the tap publishes only stable `vX.Y.Z`); an empty `tag` and no stable release; the repository is not public or `github-token` can't read it; the tap is not covered by the rule of URLs. A link gives `decision: link`. The network calls read the repository and its releases.

**The inputs of `link`** are those of `publish`: `catalog-repository`, `formula` or `cask`, `name`, `service-url`, `tag` (empty: the latest stable release), `github-token`; plus `link-file`, where to write the link. The output `link` is the same JSON line, or empty. Locally: `npx … link --formula dist/homebrew/Formula/<name>.rb --tag vX.Y.Z [--service-url …] [--dir <working copy>]`.

**`link --hub <tap working copy>`** prints `{ "<repository_id>": { "repository": "owner/name", <link> } }` from the `schema: 2` records in `catalog/*/index.json`: `name` is the name of the record's directory, `service` is `service != null`, `service_url` is `service.url` when there is one; the kind is the record's `package`. Skipped: `schema: 1` records (they have no `repository_id`), packages without a file, revoked ones (§13). The tap has no private packages: a record is written only about a repository the token can read. Several packages of one repository: the main package gives the link, the one named after the repository (case aside), else the one with the newest tag, else the first by name; a note on stderr names the others.

## 12. The neighbours in the record: the input `links` and the field `neighbors`

The tap's catalog shows the neighbours and takes these fields from them:

| Neighbour (key) | Fields |
| --- | --- |
| `install` | `url`, `install`, `since` |
| `skills` | `url`, `skills` |
| `vanity` | `url`, `install` |
| `changelog` | `url`, `slogan` |

`publish` takes the input `links` (the output of the `links` job of the `cd.hub.yml` skeleton: `{ "<channel>": <link> }`) and puts `neighbors` into the record, by the rules every hub shares:

- empty, not JSON or not an object: a record without `neighbors` and one warning;
- its own link (`brew`) and undeclared neighbours are dropped silently; an unknown field, silently;
- `url` is required: an `https://` URL on one line, at most 2048 characters; missing or bad, the whole link is dropped with a warning;
- `install` is an optional list of `{ id, command }`; an element without a string `id` is dropped with a warning; `id` in the open list `brew`, `curl`, `go-install`, `go-get`, `claude`, `codex`, `skills`, `binary`: a command of another `id` is skipped silently; a command of a known `id` whose `command` is not one non-empty line of at most 512 characters is dropped with a warning; the others stay, none left means no `install`; not a list, `install` is dropped with a warning;
- the facts, each optional, a bad one dropped alone with a warning: `since` a stable tag `vX.Y.Z` without leading zeros; `platforms` a non-empty list of `<os>/<arch>` without duplicates; `skills` a non-empty list of skill names without duplicates (at most 64 characters each, as the schema allows), the first the main one; `name` a tap package name; `service` a boolean; `service_url` one line of at most 512 characters; `slogan` one line of 1 to 48 characters, not ending in a single `.`;
- then the link is cut to the fields of the table; no neighbour left: a record without `neighbors`, no warning (promise 3). The schema is `#Neighbors` in `schema/brew.cue`; the example is `tests/fixtures/records/neighbors/catalog/maintainer/index.json`. The order of keys in the record: `install`, `skills`, `vanity`, `changelog`; the fields in the order of the table.

Publishing the same tag again recomputes `neighbors` (§4, "Publishing again"); the record changes only when something changed.

## 13. The version history and the sign of a revocation

**A version file** is `history/<name>/<tag>.json` at the tap's root, outside `catalog/`; the schema is `#Version` in `schema/brew.cue` (`schema: 1`), the check is `cue vet -c -d '#Version' schema/brew.cue history/*/*.json`; the examples are `tests/fixtures/records/{published,mixed,neighbors}/history/`.

| Field | Value |
| --- | --- |
| `schema` | 1 |
| `repository_id` | as in the record |
| `tag`, `sha` | the version and its commit; for `published`, a stable tag and `sha` are required |
| `published_at` | the release date or `null` |
| `listed_at` | the date of the tap's tag `<name>--<tag>`; no tag, no field |
| `slogan`, `links.release` | as in the record; without a release, `null` |
| `notes` | `{ url, slogan }` of the `changelog` link of this publication; none, no field |
| `profile` | `published` or `derived` |
| `publisher` | `octomation/brew-action@vX.Y.Z` that wrote the file |
| `package` | `formula` or `cask`, the channel field |

For `derived` only `schema`, `repository_id`, `tag`, `profile`, `publisher`, `package` are required: what the first filling doesn't know has no field. Homebrew installs only the current package file, so an old version has no install command: it is a list of publications, not a promise of installation.

**The sign of a revocation** of a package whose file stays in the tap: a `disable!` or `deprecate!` call in the package file (on one line, or continued after a comma or inside parentheses) whose `because:` is a string starting with the word `revoked`, for example `deprecate! date: "2026-12-06", because: "revoked: <reason>"`. The record `catalog/<name>/` and `history/<name>/` are removed on revocation. By the sign: the catalog doesn't show the package; `describe` and the check of the tap don't count it as a "package without a record" and write no derived record; `link --hub` skips it. A `disable!`/`deprecate!` with another reason is an ordinary package.
