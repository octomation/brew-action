# brew-action · the contract of the tap record

This text is the contract of the record brew-action writes into the tap. It follows contract 1 of Hugs: the CUE package `hugs` of [octolab/hugs](https://github.com/octolab/hugs), copied word for word into `dist/schema/hugs/`; the definitions of the tap are `#BrewRecord` (the card), `#BrewVersion` (the file of a version) and `#BrewRef` (the link). The tap keeps facts only: no address of a page and no command; the site of the tap (Hugs) makes them from the facts. The commands `check`, `publish`, `link` and the local `describe` implement this text. The inputs and outputs are in `action.yml` beside it.

## 1. The record and its place

- `catalog/<name>/index.json` beside `Formula/<name>.rb` or `Casks/<name>.rb`; the version files are `history/<name>/<tag>.json` (§13).
- Beside the record, at most two files: `thumb.png` and `icon.svg`, checked copies of the project's files at the tag. There is no fallback `og.png`.
- The record is the card of contract 1, `schema: 1` and `type: "brew"`, with `null` for unknown required values where allowed. Omit optional `project.series` and `project.guides` when absent. The forms a tap may have held before are of the contract before number 1:

| Form | Who wrote it | State |
| --- | --- | --- |
| the card of contract 1: `type`, `written_by`, `neighbors` a list, no `link` | brew-action from v0.2.4: `publish` (profile `published`) and the local `describe` (profile `derived`) | current |
| `schema: 1` with `publisher`, `link` and the facts of the package file | brew-action v0.2.3 | refused by the check, with the fix: publish again with v0.2.4, or `describe` writes a derived card (§7) |
| `schema: 2`, without `link` and the facts | brew-action v0.2.0 to v0.2.2 | the same |
| `schema: 1` with `name` at the top and no `project` | brew-action v0.1.0 through hub-kit | the same |

A record of the former contract is told by what contract 1 does not have: a `publisher` field, a `link` field, or no `type`. A record with `type` whose `schema` is above 1 is of a newer contract: passed (case 2).

**The tap's configuration.** The tap names its contract in `hugs.json` at its root: `{"schema": 1, "type": "brew", "site": "https://<host>"}`. `publish` reads it first and writes only into a tap of type `brew` that takes contract 1 or later; the site is the tap's, and the action never reads it.

## 2. The fields of the card and their sources

The sources: 1 is the artifact and the release, 2 the repository metadata, 4 the files at the tag, 5 an input of the action. The core rules are not repeated here.

| Field | Source in `publish` | Source in `describe` (derived record) |
| --- | --- | --- |
| `schema`, `type` | 1, `brew` | the same |
| `profile` | `published` | `derived` |
| `written_by` | `octomation/brew-action@v` + `version` from the package's `package.json` | the same; only `profile` tells the profiles apart |
| `repository_id` | 1: the repository `id` from the API, checked against `GITHUB_REPOSITORY_ID` | 1: `id`; the repository is found by the `repository_id` of the previous record, and without one by `owner/name` from the URLs of the package file |
| `repository` | 1: `full_name` | 1: `full_name` |
| `tag` | 1: the input `tag`, a stable `vX.Y.Z`; empty, the tag of the latest stable release of the repository (§4) | 1: the tag from the package file's URLs `…/releases/download/<tag>/` (`#{version}` substituted); it must be `v<version>` |
| `sha` | 1: the commit of the tag, dereferenced | the same |
| `published_at`, `links.release`, `slogan` | 1: the release of the tag, by the core rule | the same; a tag without a release gives `null` in all three |
| `project.name` | 1: the package file's name without `.rb`; the input `name` overrides it | 1: the package file's name in the tap |
| `project.title`, `project.description` | 4: `README.md` at the tag, by the core rule | the same |
| `project.emoji`, `project.about` | 2: the repository description, by the core rule | the same |
| `project.url`, `project.license`, `project.archived`, `project.fork`, `project.upstream` | 2: by the core rule | the same |
| `project.series` | 2, one optional `series--<slug>` within the family | the same |
| `project.guides` | 4, `guides` from `.github/hugs.json` | the same |
| `project.kind`, `project.theme`, `project.family`, `project.status` | 2: topics of the form `<axis>--<value>` and `is_template` (§4, "Axes") | the same |
| `thumb` | 4: `docs/public/thumb.png` at the tag, by the core rule | the same |
| `icon` | 4: `docs/public/icon.svg` at the tag, by the core rule | the same |
| `neighbors` | 5: the input `links`, §12 | 5: the files of `--links` (the other showcases' `link --hub`), §12 |
| `package` | 1: `formula` or `cask`, by the input | 1: the directory of the file in the tap |
| `service` | 1: an object when the Formula has a `service do` block, else `null`; always `null` for a Cask | the same |
| `service.url` | 5: the input `service-url`; without it 1: the first `http://<name>.localhost:<port>/` in the Formula's `caveats`; else `null` | 1: the URL from `caveats`; else `null` |
| `service.open` | 5: the input `service-open`; else `null` | `null` |
| `platforms` | 1: the Go `os/arch` pairs the package file downloads for, sorted: each `url` by the blocks around it (`on_macos`, `on_linux`, `on_arm`, `on_intel`, `if Hardware::CPU.arm?`/`.intel?`, `OS.mac?`/`.linux?`, both joined by `&&` naming both, `else` of a condition of one part); a condition with `||`, a negation (`if !…`) or `unless` is not read, and no `url` in its block counts; an os they don't name is that of `depends_on :macos`/`:linux`, else `darwin` for a Cask and both for a Formula; an arch they don't name is that of `depends_on arch:`, else both. The `url` of a `livecheck`, a `resource` or a `patch` block and heredocs are no downloads. A card needs one platform at least: a package file that gives none is refused by `check` and by the check of the tap | the same |
| `binaries` | 1: what the package puts on `PATH`, sorted: `bin.install` of a Formula (the target of a rename), `binary` of a Cask (its `target:`) | the same |
| `apps` | 1: the `app` stanzas of a Cask, sorted; `[]` for a Formula | the same |
| `version_command` | 1: the first `system` call of the Formula's `test do` block when it is `"#{bin}/<binary>"` or `bin/"<binary>"` with one version flag (`version`, `--version`, `-version`, `-v`, `-V`), written `<binary> <flag>`; the binary must be one of `binaries`; `null` for a Cask, without a test block, or when the call runs anything else | the same |

A fact that is not in the form the schema holds it to (an app with a double space, a `macos` name that is not a Homebrew symbol, a binary with a path) is not said clearly and is omitted, never guessed and never written to fail the schema.
| `macos` | 1: the lowest macOS release the package asks for, as Homebrew names it (`depends_on macos: :tahoe` or `">= :tahoe"`); else `null` | the same |

No core field is declared by an input. The facts above are read from the text of the package file and never guessed: what it does not say plainly is left out. The license and `desc` stay out of the card; the catalog reads them from its own package file.

**No address, no command.** The card has no `link`: the page of a package and every `brew` command a reader runs (install with the kind named, upgrade, remove, `brew services` start and stop for a service) are made by the site of the tap from `package`, `service`, the name and the tap. The keys of the card are in the order of the contract: `schema`, `type`, `profile`, `repository_id`, `repository`, `tag`, `sha`, `published_at`, `slogan`, `links`, `written_by`, `project`, `neighbors`, `package`, `service`, `platforms`, `binaries`, `apps`, `version_command`, `macos`, `icon`, `thumb`.

## 3. Inputs

Only what is specific to the channel.

| Input | Commands | What it is |
| --- | --- | --- |
| `command` | all | `check`, `publish` (the default), `link`, `vet` |
| `path` | `vet` | root of the showcase checkout to validate (`.` by default) |
| `event-file` | `check` | path to a GitHub Actions event payload JSON file (e.g. `${{ github.event_path }}`) whose top-level `.repository` object supplies repository metadata; mutually exclusive with `repository-file` (one of the two is required) |
| `repository-file` | `check` | path to a bare GitHub repository JSON object file (e.g. `gh api repos/<owner>/<repo>`); mutually exclusive with `event-file` (one of the two is required) |
| `catalog-repository` | `publish`, `link` | the tap, `owner/name`: where `publish` writes, the `showcase` of the link; not accepted by `check` |
| `token` | `publish` | the tap token: writes the commit and the tag, reads `PUB_BREW`; not accepted by `check` |
| `formula`, `cask` | `publish`, `link`: one of the two; `check` optionally | the path of the package file in the working copy; for `link`, only the kind and the name; for `check`, optional local file whose presence sets `package-checked: true` |
| `name` | `publish`, `link`, `check` | the name in the tap; takes precedence over the file name, defaults to the file's name without `.rb` |
| `tag` | `publish`, `link` | the release tag; empty, the latest stable release of the repository (§4) |
| `links` | `publish` | the output of the `links` job of the `cd.hub.yml` skeleton: the list `jq -s . .hub-links/*.json` (§12) |
| `link-file` | `link` | where to write the link |
| `service-url` | `publish`, `check` | the service URL, when `caveats` doesn't name it |
| `service-open` | `publish`, `check` | the command that opens the service; only a Formula with a service block |
| `github-token` | `publish`, `link` | reads the source repository; ignored by `check`, which makes zero network calls |
| `dry-run` | `publish` | decide and print, write nothing |

**A breaking change from v0.1.x.** The input `source-tag` is renamed to `tag`. A workflow with `source-tag` on a pin of v0.2.0 or later gets the runner's warning about an unknown input and an empty `tag`: `publish` then takes the latest stable release, not the tag of the run. The v0.2.0 skill (`workflows.mjs`), once the `hub` job is in place, rewrites `source-tag:` to `tag:` in the brew-action steps, moves such a step to the v0.2.0 pin, and removes the old `brew.yml` together with the job that calls it (`needs:` names `hub` in both forms). When the job that makes the release can't be found unambiguously, the old layout stays as it is and keeps publishing. The input `gate` and the output `skipped` went away with `describe` from the action.

## 4. Commands

The behaviour common to the hub actions follows the core. What is specific to the tap:

### `check`: at the publisher, before the tag, on the working copy; in CI, the job `hub-check`

- Pure, zero-network command: makes no HTTP requests, reads no tap, and rejects `catalog-repository` and `token` as usage errors. `github-token` (defaulted by `action.yml`) is ignored.
- Reads repository metadata strictly from exactly one explicit local JSON input (`event-file` for a GitHub Actions event payload with `.repository`, or `repository-file` for a bare repository JSON object; passing neither or both is a usage error, with no implicit fallback to `GITHUB_EVENT_PATH`). Required fields on the repository object (no silent defaults): `id` (positive safe integer), `full_name` (`owner/name`), `topics` (array of strings), `is_template` (boolean), `archived` (boolean), `fork` (boolean). Optional nullable fields: `description`, `homepage`, `license` (`{ spdx_id }`), `parent` (`{ full_name }`). When `fork` is `true` and `parent.full_name` is absent or empty, `project.upstream` is `null` with a note.
- Identity cross-checks and field precedence: repository `id` and `full_name` come from the input file; if `GITHUB_REPOSITORY_ID` is set and differs from `repo.id`, or if `GITHUB_REPOSITORY` (or CLI `--repository`) is set and differs from `repo.full_name` (ASCII case-insensitive), `check` refuses. Package `name` comes from `name` / `--name` first, else `basename(formula|cask, '.rb')` (neither is a usage error). Working-copy files (`README.md`, `docs/public/thumb.png`, `docs/public/icon.svg`, `.github/hugs.json`) come from `cwd` (`GITHUB_WORKSPACE` or `--dir`).
- Package facts come only from the local `formula` or `cask` input (mutually exclusive; a missing named file is a usage error). When supplied, `package-checked` is `'true'` and `check` validates the file kind, platforms, declared kind against the package, and service inputs. When neither is supplied, `package`, `service`, `platforms`, `binaries`, `apps`, `version_command`, and `macos` are `null`, `package-checked` is `'false'`, and a note says the package was not checked (if `service-url` or `service-open` is passed without a package file, a warning says they were not checked).
- Prints a preview (`repository_id`, `repository`, `project.*`, `thumb`, `icon`, `package`, `service` and the facts of the package file; no `profile`, `written_by`, `tag`, `sha`, `published_at`, `slogan`, `links.release` or `neighbors`), the axes it read (`note: axes: kind service, theme dev-workflow, …`), and any values outside the dictionaries in use.
- Refuses on: a form error of the core rules or of the axes (below, preceded by topic occupancy out of 20); an identity mismatch (`GITHUB_REPOSITORY` or `GITHUB_REPOSITORY_ID`); a package file of the wrong kind or with no readable platforms; a declared kind against the fact of the channel; an inapplicable `service-url` or `service-open`; an invalid `thumb.png`, `icon.svg`, or `.github/hugs.json`. Gate admission (`PUB_BREW`) is enforced fail-closed by `publish` before any write; tap ownership (`ownership.yml`) is enforced by `publish` and by `catalog-check`/`vet`.

### Axes

An axis topic is `<axis>--<value>`, the value `^[a-z0-9]+(-[a-z0-9]+)*$`, the axes `kind`, `theme`, `family`, `status`; the values are open (`#AxisValue` of the contract); the values in use are a list of this package (`scripts/core.mjs`), for a note only. Without a `kind--` topic a template repository (`is_template`) is `kind: template`, without a `status--` topic the status is `active`; archived is the repository's flag, the field `project.archived`, never a status. The codes `multiple-values` (two values of one axis), `empty-value`, `invalid-value`, `template-without-flag` (`kind--template` without the flag), `kind-against-template-flag`, `archived-is-a-flag` (`status--archived` in the topics) are form errors: `check` refuses, `publish` writes `null` with a warning; `no-declaration` is a warning. Topics of the old form `kind-cli` are no axis.

### Optional project fields

A series needs one `family--<family>` and one `series--<slug>`, each with a valid axis value. The family and series together identify the group. A new publication of the current tag reads the current topics again.

A guide declaration is a regular UTF-8 JSON file at `.github/hugs.json` of at most 4096 bytes. Its only key is `guides`. Supply `human`, `agent` or both as paths relative to the project's HTTPS website. A path consists of simple segments separated by slashes, with an optional trailing slash. Absolute URLs, leading slashes, dot segments, queries and fragments are invalid.

`check` reads the working copy. `publish` and `describe` read the release commit when building a card. An invalid declaration or series stops publication. An incomplete Git tree cannot establish that the file is absent. The optional fields belong to the card only. Neither changes the version file or the installation command.

### `publish`: at the publisher, in `cd.hub.yml`, after the release or by hand

- **The tag.** The input `tag`; empty (a manual run without a tag), the tag of the latest stable `vX.Y.Z` release of the repository by `GET /repos/<repo>/releases`, neither a draft nor a prerelease; a tag without its release, as after a release workflow that failed, is passed over. A prerelease (`vX.Y.Z-…`), or a tag whose GitHub release is a draft or a prerelease, gives the decision `skip`, a notice and a green step; nothing is written.
- **The tap's configuration** is read first, after a prerelease tag is skipped: `hugs.json` of the tap (§1). A tap without it, of another type than `brew`, or that takes a contract older than 1 is refused before anything else is read or written.
- **Refused, nothing written:** a repository `PUB_BREW` doesn't admit (§5); a package file with the sign of a revocation (§13); a tap without `ownership.yml`, or with one that breaks its form; a name another repository holds by its line of `ownership.yml`; a card of the name or a file under `history/<name>/` that is not JSON, names no repository id, or names another repository than the line's, or than this one when the name has no line yet (§7); a package file that installs from another repository's releases; a `repository_id` other than `GITHUB_REPOSITORY_ID`; no GitHub release for the tag; a package file that fails the rules of `docs/content/docs/formula.md` (URLs, sums, version = the tag without `v`); the tap holds a package file of the same version with other content (the artifact of a version never changes); the tap's version file names another `sha` for the tag; the input `links` is not a list, holds a link of no form of the contract, or two links of one type into one showcase (§12).
- **The package file.** From the input `formula`/`cask` (the `homebrew` artifact of the release run). When the working copy has no file (a manual run: there is no artifact, the download has `continue-on-error`), the tap's file of the same version is taken; another version in the tap is a refusal.
- **A tag older than the tap's package** needs a card of contract 1 (else a refusal: the current version is published first); only `history/<name>/<tag>.json` is written or updated, with `ownership.yml` when the name has no line or a stale label; the record, the package file and the tap's tags don't change; the commit is `chore(<name>): record <tag>`; the decision is `history`. The package file of that version isn't needed for it: the version file is a list of publications. When the record lags behind the package and is itself of this tag, the version file repeats the record. The next publication of the current version updates both. A record of this tag with another `sha` is a refusal, with no version file.
- **Otherwise** one commit: the package file, the record, the version file, `thumb.png` and `icon.svg` when they pass, `ownership.yml` when the publication claims the name or rewrites its label (§7), and the removal of everything else from `catalog/<name>/` (the `og.png` of v0.1.0). The tag `<name>--vX.Y.Z` is set once and never moves. The publication replaces a derived card, a record of the former contract of the same name, and a `derived` version file with a `published` one.
- Except for the optional project fields above, a form error gives `null` in the field and a warning; a declared kind against the fact of the channel keeps the declared value, with a warning.
- The decision: `publish` (a commit with the package and its record, or the record changed on a publish again), `unchanged` (a publish again with nothing changed: no commit), `history` (a tag older than the tap's: only its version file) or `skip` (a tag the tap does not publish). `catalog-commit` is the commit this run wrote, empty when it wrote none.

### Publishing again

A manual run of `cd.hub.yml` (`workflow_dispatch`, the input `tag`, empty for the latest stable release). Every job checks out the tag. The artifact doesn't change: the package file is the tap's file of the same version. The repository metadata, the release, the files at the tag and the neighbours are read again; the record changes only where the data changed, and a repeat with no change makes no commit (`unchanged`). The tap's tag is not set again and never moves. The version file's `listed_at` doesn't change; `written_by`, `notes`, `published_at`, `slogan`, `links.release` are updated.

### `link`: in the `links` job of the `cd.hub.yml` skeleton

§11.

### `describe`: locally, once, when the tap is prepared

Not a command of the action: `node <package>/bin/brew-action.mjs describe --hub <tap working copy> --catalog <owner>/<tap> [--links <file>]… [--name <name>] [--dry-run]`, with `GITHUB_TOKEN` to read the repositories. It writes into the working copy, and the result is committed as an ordinary change of the tap; it commits and pushes nothing itself. No `PUB_BREW` admission is needed: a derived record doesn't need it, and `describe` doesn't touch `published` cards of contract 1.

For each `Formula/*.rb` and `Casks/*.rb` file, in order:
- case 2, a record of a newer contract (§1): skipped (`skipped`), before the package file is parsed;
- a `published` card: left as it is (`kept`); its `tag` lagging behind the package file is a warning; a `published` record of the former contract is no card of this contract: it goes as case 3 below, with the warning that the project publishes again with v0.2.4 or later;
- a revoked package (§13): skipped;
- a package file without a `vX.Y.Z` tag in its URLs: refused for this entity;
- case 3, no record, a derived record of either contract, or a published record of the former contract: the whole derived card anew (§2, right column); for the record of v0.1.0, `og.png` is removed; `neighbors` from the `--links` files, each the output of `link --hub` of another showcase (an object keyed by `repository_id`, every value a link with `repository` beside it), checked as in §12. The derived version files (§13) are written too, from the versions of the package file in the tap's git history and the tags `<name>--v*`; a file of contract 1 already there stays, a file of the former contract is written anew whatever its version, its `listed_at` kept.

`ownership.yml` of the working copy: a package it describes or keeps whose name has no line gets one for the repository of its record (`<name>: claimed in ownership.yml for <owner/repo> (repository <id>)` in the log), the file made when there is none; a line of another repository leaves the package untouched (`held`); a file that breaks its form writes nothing. A revoked package keeps the line it has; without one, the check of the tap refuses it, named as a warning.

Refused for one entity while the others go on: the version tag is not in the repository; the package file's URLs lead to different repositories or tags; a repository with another id or not visible to the token (`other-repository`); an API error. Before writing, all records pass the check of §7 in a separate directory, with a package file without a card and a card behind its package file as warnings (the check of the tap refuses them; the warning says so). Case 1 (reading a `published` record again) is gone: a record is brought up to date by publishing again.

### The fact of the channel and the channel's warnings

- The kind against the fact, only for a declared kind other than `template`: a `service do` block in a Formula ↔ `kind--service`; a Cask with `app` ↔ `kind--app`. A mismatch either way is a refusal of `check` and a warning of `publish` and `describe`.
- A Formula `license` other than `project.license` is a warning.
- A service block without a URL (neither the input nor a URL in `caveats`) is a warning.
- The input `service-open` or `service-url` for a package without a service block is a refusal of `check` and `publish`.

## 5. The admission `PUB_BREW`

An organization variable open to the tap, an admission to publish and nothing else: a JSON object `{"<repository id>": "owner/repo"}`. The key is the decimal id of a publishing repository (`^[1-9][0-9]*$`, a safe integer); the value, an `owner/repo` string, is for the people who read the variable and decides nothing. `publish` is admitted when the `repository_id` of the source repository is a key: that is the whole check, and one key admits every package of the repository. A value that no longer names the repository (moved or renamed, case aside) is a warning titled `PUB_BREW` with the command that brings it up to date, never a refusal. The gate fails closed with fixed messages, no key or value of it in the log: no variable, not JSON, not an object, a key that is not a repository id (a gate of the earlier form, name to id, among them: `PUB_BREW: a key is not a repository id; the gate is {"<repository id>": "owner/repo"}`), a value that is not an `owner/repo` string. The gate is checked first, before the release is read, except for a prerelease tag (`skip`); a release marked a draft or a prerelease is a `skip` after the gate. The command a refusal prints adds `{($id): "owner/repo"}`, `id` from `gh api repos/<owner/repo> -q .id`, and reads the variable back with `.[$id] != null`. It fails, and writes nothing, unless the current value is an object whose keys are all repository ids and whose values are all strings: it never makes a gate of both forms. No value is valid for both the earlier form and this one: the owner rewrites the variable together with moving every publisher to v0.3.0. The v0.1.0 variables `PUB_<NAME>` are not read. The value for the owner is `gate.example.json`. Which repository a name belongs to is not the gate's question but the tap's, its `ownership.yml` (§7), which the gate never reads. A revocation leaves the gate as it is (§13).

## 6. The channel fields in the tap's index row

The source of `package` and `service` is the package file (source 1). With a card, the values come from it, together with its `tag`. Without a card, from the file. `service_url` comes only from the card. The platforms, the binaries, the apps, the version command and `macos` are the card's; the commands are the site's, made from `package`, `service` and the name.

| Row field | Fact of the package file | In the record |
| --- | --- | --- |
| `package` | `Formula/` or `Casks/` | `package` |
| `service` | a `service do` block in the Formula | `service != null` |
| `service_url` | — | `service.url`; without a record or a URL, `null` |
| `platforms`, `binaries`, `apps`, `version_command`, `macos` | read again by the check, which refuses a card that disagrees | the same fields |

## 7. The check of the tap's records

One command from the tap's root, the package being the action at the pinned commit (it needs `node` 22+; the command installs `cue` itself):

```sh
node <package>/scripts/catalog-check.mjs .
```

The findings are errors (exit 1) and warnings (printed, the exit code unchanged).

A name belongs to one repository, and that is the tap's rule, written in `ownership.yml` at the tap's root: one line per name, `<name>: {"<repository id>": "owner/repo"}`, and nothing else (no comments, blank lines, indentation or other keys; LF line ends and a final newline; lines sorted bytewise by name, every name once; an empty file holds no names). The name is the bare name of the Formula or the Cask, one namespace for both; the id is `^[1-9][0-9]*$`, a safe integer; `owner/repo` is a label for people and decides nothing. The file is valid YAML, read by this line grammar alone, without a YAML dependency;  a line that breaks it is `ownership.yml:<n>: expected <name>: {"<repository id>": "owner/repo"}`, `ownership.yml:<n>: <name> is out of order; lines are sorted by name` or `ownership.yml:<n>: <name> appears twice`, the first one only; a last line without its newline is not of the form. The action writes the same form (`JSON.stringify` of the id and the label), so a written file parses back to itself. The first publication of a name claims its line in the commit of the record; a maintainer may reserve a name by hand; only removing the line frees a name, and a revocation does not (§13). The gate never reads the file (§5). `publish` keeps the same rule on the tree it is about to write: at the head it builds on, a missing or unreadable file refuses with the check's message, a line of another id refuses (`<name> is held by <owner/repo> (repository <id>) in ownership.yml; choose another name, or a maintainer moves the line`), a line of this id goes on, its label rewritten in the same commit when the repository's `owner/repo` changed (a notice), and no line is claimed, sorted, in the same commit, unless a record of the name (a card or a file of its history) is of another repository, or names it only by name, or, without a card of this repository, a package file of the name installs from another repository's releases: the tap is inconsistent, a maintainer fixes it. Every card and file of the history is read, fail closed: one that is not JSON or names no repository id refuses.

Errors:
- `ownership.yml` is missing in a root with records (`ownership.yml is missing; every showcase holds its names in it`), or breaks its form;
- a name with records (a package file, revoked or not, `catalog/<name>/`, `history/<name>/`) has no line: `<name> has records but no line in ownership.yml`; a line without records is a reservation, no finding;
- a card or a file of a version names another `repository_id` than its name's line: `<record path>: repository <id> does not hold <name>; ownership.yml gives it to <owner/repo> (<id>)`;
- a card fails `cue vet -c -d '#BrewRecord'` against the package in `dist/schema/hugs/`;
- a name held both as `Formula/<name>.rb` and as `Casks/<name>.rb`;
- a record of the former contract (§1): refused with the fix, `publish <name> again with brew-action v0.2.4 or later, or describe writes a derived card in its place`; a file of a version of the former contract (`publisher`, `install`, no `type`) likewise, its history written anew;
- `catalog/<name>/` holds anything but exactly `index.json` and the files the record names, or `project.name` differs from the directory's name;
- `catalog/` or `history/` holds anything but directories, a symbolic link included (a name with a leading dot, such as `.DS_Store`, is no entry);
- in a tap (a root with `Formula/` or `Casks/`), a card without its package file `Formula/<name>.rb` or `Casks/<name>.rb`; a root of cards alone, such as the stubs of a site, has no package files to judge by;
- a fact (`platforms`, `binaries`, `apps`, `version_command`, `macos`) other than its package file says, a package file that gives no platform, or `service` against the service block of the Formula;
- a `history/<name>/*.json` file fails `#BrewVersion`, its `tag` differs from the file's name; `history/<name>/` without a card;
- the file of the record's current tag differs from the record in any of `tag`, `sha`, `published_at`, `slogan`, `links.release`, `profile`, `written_by`, `package`, or its `notes` differ from `{url, slogan}` of the record's first `changelog` neighbour with `notes` (none, `null`);
- the record's `package` differs from the directory of the package file;
- a package file without a card and without the sign of a revocation (the project publishes it, or `describe` writes a derived one); a package file version other than the card's `tag`, a card behind its package (publish it again, its Hubs workflow by hand, or `describe` writes a derived card of it); both were warnings before v0.2.3;
- a revoked package (§13) that still has `catalog/<name>/` or `history/<name>/`.

Warnings: a `published` card without the file of its tag (the next publication writes it); a record of a newer contract (§1), left to the check of that version with its history.

The check knows no address and no command, and it reads no organization variable: the admission, `PUB_BREW`, is `publish`'s; the names are `ownership.yml`'s.

No `catalog/` or no records: exit 0; no root at all: a refusal, exit 1. `cue` is the pinned v0.18.0 from `PATH` or downloaded and checked against its sha256 (`scripts/cue.mjs`); with neither a network nor `cue`, the check prints the reason and exits with 1.

## 8. Examples

`tests/fixtures/records/` holds records of real projects of the tap, as the action writes them: `published` (maintainer v0.6.2 with its pictures and version file), `mixed` (the published reminders and pulse beside the derived cards of the tap), `neighbors` (maintainer with the neighbours from `neighbors.links.json` and `notes` in its version file), `derived` (the derived records of `describe`). These are golden fixtures: the tests (`tests/e2e-hub.test.mjs`) run `publish` and `describe` and compare the result byte for byte; `npm run fixtures:update` updates them. The tap keeps a copy for its catalog.

## 9. Workflows

At the publisher, the layout the skill installs (`skills/brew-action/scripts/workflows.mjs --catalog <owner/name> --name <name>`); the templates are in `skills/brew-action/templates/`, and what the skill writes into a new project and over an old layout is in the golden fixtures `tests/fixtures/skill/{new,legacy}/out/`, which `tests/skill.test.mjs` compares with the skill's output (the tap keeps a copy):
- `cd.hub.yml`, one workflow for all the hubs: `workflow_call` and `workflow_dispatch` with the input `tag`; the `links` job (regions `# hub:link:<channel> v1`) and the publication job (regions `# hub:publish:<channel> v1`), the regions in the alphabetical order of the channels; the first line of the skeleton is `# hub:cd.hub v1`. The tap's `link` region: a `link` step that writes one link into `.hub-links/brew.json`; the job's step `Merge the links` (`id: merge`) merges every file into a list with `jq -c -s '.'`, `[]` without a file, and a broken file fails the step; its output `links`. The skill moves the earlier merge into an object, or the list that hid a broken file, to this step, and refuses, naming the line, a merge it does not know. The `publish` region: a checkout of the tag, the download of the `homebrew` artifact (`continue-on-error`: a manual run has none), the App token for the tap the user named (its owner and repository), `publish` with `tag` and `links`. Every region names the tap in `catalog-repository`; the skill names none of its own, and reads the tap back from the regions on a second run. A skeleton of the earlier merge into an object is moved to the list.
- the `hub` job in the release workflow after the job that makes the release: `needs:` it, the condition `!cancelled() && needs.<job>.result == 'success' && startsWith(github.ref, 'refs/tags/')`, `uses: ./.github/workflows/cd.hub.yml` with the tag; without a release workflow, a minimal `cd.yml`.
- the `hub-check` job with the region `# hub:check:brew v1` in the pull request workflow, else `ci.hub.yml`.
- in the release job, a step that keeps `dist/homebrew` as the `homebrew` artifact on stable tags.

Removed: `publisher.yml` (the publisher's old `brew.yml`), `describe.yml` (the tap's scheduled `describe`), `build.example.yml` (build settings for the sake of `describe.yml`). The tap's build keeps one command, the check of §7; `repository_dispatch` and turning the schedule back on are not needed.

Pins: each `uses:` is `<action>@<sha> # vX.Y.Z`; the brew-action skill resolves the tag of its own version to a commit SHA when it connects a project (an annotated tag is dereferenced) and writes `octomation/brew-action@<sha> # v0.3.2`; without a network or the tag, `octomation/brew-action@v0.3.2` with a note, and connecting again sets the SHA; in the action's own repository, `uses: ./`. The `Publisher:` trailer and the `written_by` field come from `version` in `package.json`, not from the ref.

The skill delivers the action's own release: the `skills` job in this repository's `.github/workflows/cd.hub.yml` (skills-action pinned by SHA) publishes it to the skills hub (§10).

## 10. The connection skill and its delivery

The skill is `skills/brew-action/` in the action's repository, in the layout and with the front matter the skills hub requires of a publisher. It:
- inserts the shared block `hub:presentation` v1 into AGENTS.md word for word, and the block `hub:brew` v1 (`blocks/brew.md`), the numbers of contract 1, by the shared algorithm of the presentation block (`scripts/agents.mjs`); a block of any other version is replaced with the current one (`replaced hub:brew v3 with hub:brew v1`); every `og.png` on a line outside the `hub:` blocks, fenced code included, is replaced with `thumb.png`, and the diff is printed; contradicting sizes are only named;
- installs the layout of §9 (`scripts/workflows.mjs`) and migrates the old one (§3);
- names the tap owner's step (`PUB_BREW`) and runs `check`;
- revokes a package at the owner's request (`scripts/revoke.mjs <name>... --catalog <owner/name> --reason <text> [--hub <dir>] [--dry-run] [--no-push] [--org <org>]`, §13; `--dry-run` prints the plan and writes nothing). It never changes `PUB_BREW`: for the repository of each card it removes it prints the command that takes the repository's key out of `PUB_BREW` of the organization that owns the tap (unless `--org` names another), and does not run it; that key admits every package of the repository, so removing it is the owner's separate decision. The check of the tap before the push needs the action package (`--package`, a checkout at the tap's pin); without it the script stops before any change. An interrupted run is finished by running it again: uncommitted changes of the same names are taken as they are, any other change of the clone is a refusal.

Running it again changes nothing. The main delivery path is the skills hub (the `skills` job in `cd.hub.yml` of the action's repository); the fallback is a copy from the tag with one command from the README.

## Promises and trade-offs

1. The tap does not follow the repository: a change of the description, topics, website, archived flag, name or release text reaches the card only when the project publishes again (the `Hubs` workflow by hand, an empty tag for the latest stable release; §4).
2. What the record says about the neighbours is what the publisher passed at the time of publishing; it may differ from the neighbour's catalog (a publish failed there, the neighbour was revoked). Publishing again fixes it.
3. No data about a neighbour, no neighbour block: a missing link is not an error for the record, the build or the publish.
4. A revoked package disappears from the catalog; what was already installed is revoked by Homebrew's own means (`disable!`, §13).
5. The App token of the publish step is minted without `permission-*` and gets all the permissions of the App installation: it needs them to read the admission variable `PUB_BREW`. The risk is accepted: every publisher is in the owner's own organizations.

## 11. The tap's link for the neighbours: `link` and `link --hub`

A link is one `#BrewRef` of the contract: the tap, the name, the tag, and two facts. No address, no command: the other showcases' sites make them.

```json
{"type":"brew","showcase":"octolab/homebrew-tap","name":"maintainer","tag":"v0.6.2","package":"formula","service":true}
```

| Field | Source |
| --- | --- |
| `showcase` | the input `catalog-repository`, as given |
| `name` | the input `name`, else the name of the `formula` or `cask` input file without `.rb`, as for `publish` |
| `tag` | the input `tag`; empty, the latest stable release |
| `package` | `formula` or `cask`, by the input |
| `service` | a Cask, `false`; a Formula, `true` when the `brews` entry of this name in `.goreleaser.yml` at the tag has a non-empty `service` key, else `false` (no such entry or file is a note) |

The source of the service is `.goreleaser.yml` (or `.goreleaser.yaml`) of the working copy at the tag, not the package file from `dist`: it is there on a manual publication again too, when there is no build artifact. `link` doesn't read the `formula`/`cask` input file; its path gives only the kind and the name. The name of a `brews` entry is `name`, by default `project_name`, by default the repository's name.

**No link** (`decision: none`, an empty output, no `link-file`, a green step, the reason in the log): the tag is a prerelease, or its GitHub release is a draft or a prerelease (the tap publishes only stable `vX.Y.Z`); an empty `tag` and no stable release; the repository is not public or `github-token` can't read it. A link gives `decision: link`. The network calls read the repository and its releases.

**The inputs of `link`**: `catalog-repository`, `formula` or `cask`, `name`, `tag` (empty: the latest stable release), `github-token`, and `link-file`, where to write the link (`.hub-links/brew.json` in the skeleton). The output `link` is the same JSON line, or empty. Locally: `npx … link --catalog <owner/name> --formula dist/homebrew/Formula/<name>.rb --tag vX.Y.Z [--dir <working copy>]`.

**`link --hub <tap working copy> --catalog <owner/name>`** prints `{ "<repository_id>": { "repository": "owner/name", <link> } }` from the cards in `catalog/*/index.json`: `name` is the name of the record's directory, `tag` the card's, `service` is `service != null`; the kind is the record's `package`. Skipped, with a note: anything but a card of contract 1 (a record of the former contract or of a newer one), packages without a file, revoked ones (§13). The tap has no private packages: a record is written only about a repository the token can read. Several packages of one repository: the main package gives the link, the one named after the repository (case aside), else the one with the newest tag, else the first by name; a note on stderr names the others.

## 12. The neighbours in the record: the input `links` and the field `neighbors`

`publish` takes the input `links`, the output of the `links` job of the `cd.hub.yml` skeleton: the list of the links of the release, one `#…Ref` of the contract per channel (`jq -s . .hub-links/*.json`). It puts `neighbors` into the record:

- empty: `neighbors: []` and one warning;
- not JSON, not a list, an element that is not an object: refused;
- the link into the tap itself (`showcase` the tap, ASCII case aside) is dropped silently;
- two links of one `type` into one `showcase`: refused, a record keeps one link of a type into a showcase;
- the rest must pass `#Neighbors` of the contract with `cue`; a link of no form of the contract (an unknown type or field, a missing field) is refused;
- the order in the record: by type, `install`, `brew`, `vanity`, `skills`, `changelog`, then by showcase.

No link from a neighbour is no error (promise 3): the record keeps what it was given. The example is `tests/fixtures/records/neighbors/catalog/maintainer/index.json`, from `tests/fixtures/records/neighbors.links.json`. Publishing the same tag again recomputes `neighbors` (§4, "Publishing again"); the record changes only when something changed.

## 13. The version history and the sign of a revocation

**A version file** is `history/<name>/<tag>.json` at the tap's root, outside `catalog/`; the schema is `#BrewVersion` of the contract (`schema: 1`, `type: "brew"`), the check is `cue vet -c -d '#BrewVersion' dist/schema/hugs/*.cue history/*/*.json`; the examples are `tests/fixtures/records/{published,mixed,neighbors}/history/`. Every field is there, `null` when it is not known, in this order:

| Field | Value |
| --- | --- |
| `schema`, `type` | 1, `brew` |
| `profile` | `published` or `derived` |
| `repository_id` | as in the record |
| `tag`, `sha` | the version and its commit; for `published`, a stable tag and `sha` are required |
| `published_at` | the release date or `null` |
| `listed_at` | the date of the tap's tag `<name>--<tag>`; no tag, `null` |
| `slogan`, `links.release` | as in the record; without a release, `null` |
| `notes` | `{ url, slogan }` of the first `changelog` neighbour with `notes`: its `notes` and `slogan`; none, `null` |
| `written_by` | `octomation/brew-action@vX.Y.Z` that wrote the file |
| `package` | `formula` or `cask`, the channel field |

The file of a version holds no command: which version the tap installs is the site's to say, from the card's `tag`. A version file is a list of publications.

**The sign of a revocation** of a package whose file stays in the tap: a `disable!` or `deprecate!` call in the package file (on one line, or continued after a comma or inside parentheses) whose `because:` is a string starting with the word `revoked`, for example `deprecate! date: "2026-12-06", because: "revoked: <reason>"`. The record `catalog/<name>/` and `history/<name>/` are removed on revocation. By the sign: the catalog doesn't show the package; `describe` and the check of the tap don't count it as a "package without a record" and write no derived record; `link --hub` skips it. A `disable!`/`deprecate!` with another reason is an ordinary package.

The revocation is the tap's rule and holds without the gate, where the package file carries the sign: `publish` refuses to write over a package file with the sign (`<name> is revoked in the tap; a maintainer lifts the revocation first`), so the revoked package does not come back by its next release, whether its repository is admitted or not. Only the package file holds the sign: a revocation of a name with no package file in the tap leaves no sign, and the next release of an admitted repository publishes it again. A revocation does not free the name: its line of `ownership.yml` stays, and only removing the line, a maintainer's commit, frees it; `revoke.mjs` leaves the file as it is. A revocation leaves `PUB_BREW` as it is: the repository, if admitted, stays admitted. Removing its key is a separate decision of the owner, and it stops every package of that repository; `revoke.mjs` prints the command for it (read from the card or the history of the name, in the clone or in the tap's git history) and does not run it. That command, like the one that admits a repository, fails and writes nothing unless the variable is an object whose keys are all repository ids and whose values are all strings.
