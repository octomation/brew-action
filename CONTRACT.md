# brew-action · the contract of the tap record

This text is the contract of the record brew-action writes into the tap. It rests on the core specification every OctoLab hub shares. The schema is `schema/brew.cue`, a file of this package. The commands `check`, `publish`, `link` and the local `describe` and `rewrite` implement this text. The inputs and outputs are in `action.yml` beside it.

## 1. The record and its place

- `catalog/<name>/index.json` beside `Formula/<name>.rb` or `Casks/<name>.rb`; the version files are `history/<name>/<tag>.json` (§13).
- Beside the record, at most two files: `thumb.png` and `icon.svg`, checked copies of the project's files at the tag. There is no fallback `og.png`.
- The record is the card, `schema: 1`, the one number of the card of every OctoLab hub. The forms a tap may have held before:

| Form | Who wrote it | State |
| --- | --- | --- |
| the card, `schema: 1` with `link` and the facts of the package file | brew-action from v0.2.3: `publish` (profile `published`), the local `describe` (profile `derived`) and the local `rewrite` | current |
| `schema: 2`, without `link` and the facts | brew-action v0.2.0 to v0.2.2 | refused by the check, with the fix: publish again, or `brew-action rewrite --hub .`, which rewrites the cards and the files of the history in place (§7) |
| `schema: 1` with `name` at the top and no `project` | brew-action v0.1.0 through hub-kit | read by nothing; refused by the check; `describe` replaces it with a derived card (case 3) |

A card is told from the record of v0.1.0 by its `project` object. A record of `schema: 2` whose `publisher` is not one of v0.2.0 to v0.2.2, and a record of a schema above 2, is a newer schema: passed (case 2).

## 2. The fields of the card and their sources

The sources: 1 is the artifact and the release, 2 the repository metadata, 4 the files at the tag, 5 an input of the action. The core rules are not repeated here.

| Field | Source in `publish` | Source in `describe` (derived record) |
| --- | --- | --- |
| `schema` | 1 | 1 |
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
| `platforms` | 1: the Go `os/arch` pairs the package file downloads for, sorted: each `url` by the blocks around it (`on_macos`, `on_linux`, `on_arm`, `on_intel`, `if Hardware::CPU.arm?`/`.intel?`, `OS.mac?`/`.linux?`, both joined by `&&` naming both, `else` of a condition of one part); a condition with `||`, a negation (`if !…`) or `unless` is not read, and no `url` in its block counts; an os they don't name is that of `depends_on :macos`/`:linux`, else `darwin` for a Cask and both for a Formula; an arch they don't name is that of `depends_on arch:`, else both. The `url` of a `livecheck`, a `resource` or a `patch` block and heredocs are no downloads. A card needs one platform at least: a package file that gives none is refused by `check` and by the check of the tap | the same |
| `binaries` | 1: what the package puts on `PATH`, sorted: `bin.install` of a Formula (the target of a rename), `binary` of a Cask (its `target:`) | the same |
| `apps` | 1: the `app` stanzas of a Cask, sorted; `[]` for a Formula | the same |
| `version_command` | 1: the first `system` call of the Formula's `test do` block when it is `"#{bin}/<binary>"` with one version flag (`version`, `--version`, `-version`, `-v`, `-V`), written `<binary> <flag>`; the binary must be one of `binaries`; `null` for a Cask, without a test block, or when the call runs anything else | the same |

A fact that is not in the form the schema holds it to (an app with a double space, a `macos` name that is not a Homebrew symbol, a binary with a path) is not said clearly and is omitted, never guessed and never written to fail the schema.
| `macos` | 1: the lowest macOS release the package asks for, as Homebrew names it (`depends_on macos: :tahoe` or `">= :tahoe"`); else `null` | the same |
| `link` | the rule of addresses (`scripts/address.mjs`) for the tap of `catalog-repository`, the name and the kind: `url`, `install`, `life` (below) | the same, for the tap of `--catalog` |

No core field is declared by an input. The facts above are read from the text of the package file and never guessed: what it does not say plainly is left out. The license and `desc` stay out of the card; the catalog reads them from its own package file.

**The link of the card.** One code path writes it, the same as the output of `link` (§11):

```json
"link": {
  "url": "https://brew.octolab.org/pulse/",
  "install": [{ "id": "brew", "command": "brew install --formula octolab/tap/pulse" }],
  "life": [
    { "role": "upgrade", "command": "brew upgrade --formula octolab/tap/pulse" },
    { "role": "remove", "command": "brew uninstall --formula octolab/tap/pulse" },
    { "role": "start", "command": "brew services start octolab/tap/pulse" },
    { "role": "stop", "command": "brew services stop octolab/tap/pulse" }
  ]
}
```

- `url` is the card's page, `<site><name>/`; the site of a tap is a table of this package (`SITES`: `octolab/homebrew-tap` → `https://brew.octolab.org/`). A tap without a site gets no card: `publish`, `describe` and `rewrite` refuse, `check` refuses.
- `install` is one command, the kind explicit: `brew install --formula <tap>/<name>` or `brew install --cask <tap>/<name>`, where `<tap>` is the tap as `brew` names it, `owner/name` without `homebrew-`, in lower case.
- `life` is upgrade and remove in the same form, then `brew services start` and `stop` only for a Formula with a service. The name is checked (kebab-case, as in the tap) before any command is written.
- The schema holds every command to its exact pattern, the name and the kind of the card included: a card of another command is refused, and a reader runs the commands as they are, deriving none.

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

- Reads the repository metadata and topics through the API, `README.md` and `docs/public/` from the working copy as they are, and prints a preview: `repository_id`, `repository`, `project.*`, `thumb`, `icon`, `package`, `service`, the facts of the package file and `link`. It has no `profile`, `publisher`, `tag`, `sha`, `published_at`, `slogan`, `links.release` or `neighbors`; without a package file the facts and `link` are `null`.
- Prints the axes it read (`note: axes: kind service, theme dev-workflow, …`) and the values outside the tap's vocabularies (not a refusal: the values are open).
- Refuses on: a form error of the core rules or of the axes (below); a declared kind against the fact of the channel; an invalid `thumb.png` or `icon.svg`; a name `PUB_BREW` doesn't admit (when a token is given); a `repository_id` other than `GITHUB_REPOSITORY_ID`; a tap without a site (§2). Before a refusal for the topics it prints how many of the 20 places are taken.
- The fact of the channel comes from the package file of the input `formula` or `cask` (the build snapshot), else from the tap's file of this name; with neither, the check of the kind is skipped with a warning.

### Axes

An axis topic is `<axis>--<value>`, the value `^[a-z0-9]+(-[a-z0-9]+)*$`, the axes `kind`, `theme`, `family`, `status`; the values are open, the vocabularies of `schema/brew.cue` are for reference. Without a `kind--` topic a template repository (`is_template`) is `kind: template`, without a `status--` topic the status is `active`; archived is the repository's flag, the field `project.archived`, never a status. The codes `multiple-values` (two values of one axis), `empty-value`, `invalid-value`, `template-without-flag` (`kind--template` without the flag), `kind-against-template-flag`, `archived-is-a-flag` (`status--archived` in the topics) are form errors: `check` refuses, `publish` writes `null` with a warning; `no-declaration` is a warning. Topics of the old form `kind-cli` are no axis.

### `publish`: at the publisher, in `cd.hub.yml`, after the release or by hand

- **The tag.** The input `tag`; empty (a manual run without a tag), the tag of the latest stable `vX.Y.Z` release of the repository by `GET /repos/<repo>/releases`, neither a draft nor a prerelease; a tag without its release, as after a release workflow that failed, is passed over. A prerelease (`vX.Y.Z-…`), or a tag whose GitHub release is a draft or a prerelease, gives the decision `skip`, a notice and a green step; nothing is written.
- **Refused, nothing written:** a name `PUB_BREW` doesn't admit; a `repository_id` other than `GITHUB_REPOSITORY_ID`; no GitHub release for the tag; a package file that fails the rules of `docs/content/formula.md` (URLs, sums, version = the tag without `v`); the tap holds a package file of the same version with other content (the artifact of a version never changes); the tap's version file names another `sha` for the tag.
- **The package file.** From the input `formula`/`cask` (the `homebrew` artifact of the release run). When the working copy has no file (a manual run: there is no artifact, the download has `continue-on-error`), the tap's file of the same version is taken; another version in the tap is a refusal.
- **A tag older than the tap's package** needs a card of `schema: 1` (else a refusal: the current version is published first); only `history/<name>/<tag>.json` is written or updated, with `install: null`; the record, the package file and the tap's tags don't change; the commit is `chore(<name>): record <tag>`; the decision is `history`. The package file of that version isn't needed for it: Homebrew installs only the current one, and the version file is a list of publications. When the record lags behind the package and is itself of this tag, the version file repeats the record, `install` aside, which is `null`: the tap installs another version. The next publication of the current version updates both. A record of this tag with another `sha` is a refusal, with no version file.
- **Otherwise** one commit: the package file, the record, the version file, `thumb.png` and `icon.svg` when they pass, and the removal of everything else from `catalog/<name>/` (the `og.png` of v0.1.0). The version file carries the card's `link.install`; the file of the version the package replaces turns to `install: null` in the same commit. The tag `<name>--vX.Y.Z` is set once and never moves. The publication replaces a derived card, a card of v0.2.0 to v0.2.2 and a v0.1.0 record of the same name, and a `derived` version file with a `published` one.
- A form error gives `null` in the field and a warning; a declared kind against the fact of the channel keeps the declared value, with a warning.
- The decision: `publish` (a commit with the package and its record, or the record changed on a publish again), `unchanged` (a publish again with nothing changed: no commit), `history` (a tag older than the tap's: only its version file) or `skip` (a tag the tap does not publish). `catalog-commit` is the commit this run wrote, empty when it wrote none.

### Publishing again

A manual run of `cd.hub.yml` (`workflow_dispatch`, the input `tag`, empty for the latest stable release). Every job checks out the tag. The artifact doesn't change: the package file is the tap's file of the same version. The repository metadata, the release, the files at the tag and the neighbours are read again; the record changes only where the data changed, and a repeat with no change makes no commit (`unchanged`). The tap's tag is not set again and never moves. The version file's `listed_at` doesn't change; `publisher`, `notes`, `published_at`, `slogan`, `links.release` are updated.

### `link`: in the `links` job of the `cd.hub.yml` skeleton

§11.

### `describe`: locally, once, when the tap is prepared

Not a command of the action: `node <package>/bin/brew-action.mjs describe --hub <tap working copy> [--catalog <owner>/<tap>] [--links <channel>=<file>]… [--name <name>] [--dry-run]`, with `GITHUB_TOKEN` to read the repositories. It writes into the working copy, and the result is committed as an ordinary change of the tap; it commits and pushes nothing itself. No `PUB_BREW` admission is needed: a derived record doesn't need it, and `describe` doesn't touch `published` records.

For each `Formula/*.rb` and `Casks/*.rb` file, in order:
- case 2, a record of a newer schema (§1): skipped (`skipped`), before the package file is parsed;
- a `published` card: left as it is (`kept`); its `tag` lagging behind the package file is a warning; a `published` card of v0.2.0 to v0.2.2 is kept too, with the warning to rewrite the cards first;
- a revoked package (§13): skipped;
- a package file without a `vX.Y.Z` tag in its URLs: refused for this entity;
- case 3, no record, a record of v0.1.0, or an earlier derived card of either schema: the whole derived card anew (§2, right column); for the record of v0.1.0, `og.png` is removed; `neighbors` from the `--links` files. The derived version files (§13) are written too, from the versions of the package file in the tap's git history and the tags `<name>--v*`, each with `install` for the version the package file holds and `null` for every other.

Refused for one entity while the others go on: the version tag is not in the repository; the package file's URLs lead to different repositories or tags; a repository with another id or not visible to the token (`other-repository`); an API error. Before writing, all records pass the check of §7 in a separate directory, with a package file without a card and a card behind its package file as warnings (the check of the tap refuses them; the warning says so). Case 1 (reading a `published` record again) is gone: a record is brought up to date by publishing again.

### `rewrite`: locally, once per change of the card

Not a command of the action: `node <package>/bin/brew-action.mjs rewrite --hub <tap working copy> [--catalog <owner>/<tap>]` (`octolab/homebrew-tap` by default), without the network and without a token. It moves the cards and the history of a tap to the form of this version in place and prints the paths it wrote; the result is committed as an ordinary change of the tap, together with the move of its pin.

- A card of v0.2.0 to v0.2.2, or a card of `schema: 1`, gets `schema: 1`, the facts of its package file and its `link` by the rule of addresses; every other field stays, the `publisher` and the `profile` included. Each `history/<name>/<tag>.json` of a card it wrote gets `install`: the card's for the version the package file holds, `null` for every other. The bytes are canonical; a file already in the form is not written, so a second run writes nothing.
- Left as it is and named, exit 1: a card whose tag is not the version of its package file (its facts would not be of its tag: publish it again, or `describe` writes a derived card), a record of v0.1.0 or of a newer schema, a card of another name than its directory, a card without its package file or with both a Formula and a Cask, a directory that is not a package name, and anything that is not a regular file or a directory.
- It follows no symbolic link, the root included, so it writes nothing outside the working copy; the package files stay byte for byte. Run the check of §7 after it: `rewrite` writes the form, the check judges the tap.

### The fact of the channel and the channel's warnings

- The kind against the fact, only for a declared kind other than `template`: a `service do` block in a Formula ↔ `kind--service`; a Cask with `app` ↔ `kind--app`. A mismatch either way is a refusal of `check` and a warning of `publish` and `describe`.
- A Formula `license` other than `project.license` is a warning.
- A service block without a URL (neither the input nor a URL in `caveats`) is a warning.
- The input `service-open` or `service-url` for a package without a service block is a refusal of `check` and `publish`.

## 5. The admission `PUB_BREW`

An organization variable open to the tap: a JSON object `{ "<name in the tap>": <repository_id> }`. `publish` is admitted when the value under the name equals the `repository_id` of the source repository; the gate is checked first, before the release is read, except for a prerelease tag (`skip`); a release marked a draft or a prerelease is a `skip` after the gate. Several names may lead to one id. The v0.1.0 variables `PUB_<NAME>` are not read. The value for the owner is `gate.example.json`. A revocation removes the name (§13).

## 6. The channel fields in the tap's index row

The source of `package` and `service` is the package file (source 1). With a card, the values come from it, together with its `tag`. Without a card, from the file. `service_url` comes only from the card. The commands, the platforms, the binaries, the apps, the version command and `macos` are the card's: the catalog shows them as they are and derives none.

| Row field | Fact of the package file | In the record |
| --- | --- | --- |
| `package` | `Formula/` or `Casks/` | `package` |
| `service` | a `service do` block in the Formula | `service != null` |
| `service_url` | — | `service.url`; without a record or a URL, `null` |
| `link` | — | `link`: `url`, `install`, `life` |
| `platforms`, `binaries`, `apps`, `version_command`, `macos` | read again by the check, which refuses a card that disagrees | the same fields |

## 7. The check of the tap's records

One command from the tap's root, the package being the action at the pinned commit (it needs `node` 22+; the command installs `cue` itself):

```sh
node <package>/scripts/catalog-check.mjs .
```

The findings are errors (exit 1) and warnings (printed, the exit code unchanged).

Errors:
- a card fails `cue vet -c -d '#Record'` against `schema/brew.cue`; a record of a newer schema is passed to the schema, which takes it (case 2);
- a card of v0.2.0 to v0.2.2 (`schema: 2`): refused with the fix, `publish <name> again, or rewrite the cards and the files of the history: brew-action rewrite --hub .`, with `--catalog <owner>/<tap>` added only when the links of the cards name another tap than `octolab/homebrew-tap`; a record of v0.1.0: refused, `describe` writes a derived card in its place;
- `catalog/<name>/` holds anything but exactly `index.json` and the files the record names, or `project.name` differs from the directory's name;
- `catalog/` or `history/` holds anything but directories, a symbolic link included (a name with a leading dot, such as `.DS_Store`, is no entry);
- in a tap (a root with `Formula/` or `Casks/`), a card without its package file `Formula/<name>.rb` or `Casks/<name>.rb`; a root of cards alone, such as the stubs of a site, has no package files to judge by;
- `link.url` is not the page of the name at a site this package knows, or `link` is not the one the rule of addresses gives for the name, the kind and the service of the card in that tap; the cards of one tap point at more than one tap;
- a fact (`platforms`, `binaries`, `apps`, `version_command`, `macos`) other than its package file says, a package file that gives no platform, or `service` against the service block of the Formula;
- a `history/<name>/*.json` file fails `#Version`, its `tag` differs from the file's name, its `repository_id` differs from the record's; `history/<name>/` without a card;
- the file of the record's current tag differs from the record in any of `repository_id`, `tag`, `sha`, `published_at`, `slogan`, `links.release`, `profile`, `publisher`, `package` (a field absent on both sides is a match; on one side only, a difference), or its `notes` differ from `{url, slogan}` of the record's `changelog` neighbour (no neighbour, no `notes`);
- `install` of a version file is neither `null` nor exactly the command of the rule of addresses for the card's kind, name and tap, whatever the version; with the package file there, it is `null` for the version the package file holds and the card's tag, or not `null` for every other version (Homebrew installs only the current file);
- the record's `package` differs from the directory of the package file;
- a package file without a card and without the sign of a revocation (the project publishes it, or `describe` writes a derived one); a package file version other than the card's `tag`, a card behind its package (publish it again, its Hubs workflow by hand, or `describe` writes a derived card of it); both were warnings before v0.2.3;
- a revoked package (§13) that still has `catalog/<name>/` or `history/<name>/`.

Warnings: a `published` card without the file of its tag (a record written by a publisher on an old pin; the next publication clears it).

No `catalog/` or no records: exit 0; no root at all: a refusal, exit 1. `cue` is the pinned v0.18.0 from `PATH` or downloaded and checked against its sha256 (`scripts/cue.mjs`); with neither a network nor `cue`, the check prints the reason and exits with 1.

## 8. Examples

`tests/fixtures/records/` holds records of real projects of the tap, as the action writes them: `published` (maintainer v0.6.2 with its pictures and version file), `mixed` (the published reminders and pulse beside the derived cards of the tap), `neighbors` (maintainer with the neighbours from `neighbors.links.json` and `notes` in its version file), `derived` (the derived records of `describe`). These are golden fixtures: the tests (`tests/e2e-hub.test.mjs`) run `publish` and `describe` and compare the result byte for byte; `UPDATE_FIXTURES=1` updates them. The tap keeps a copy for its catalog.

## 9. Workflows

At the publisher, the layout the skill installs (`skills/brew-action/scripts/workflows.mjs`); the templates are in `skills/brew-action/workflows/`, and what the skill writes into a new project and over an old layout is in the golden fixtures `tests/fixtures/skill/{new,legacy}/out/`, which `tests/skill.test.mjs` compares with the skill's output (the tap keeps a copy):
- `cd.hub.yml`, one workflow for all the hubs: `workflow_call` and `workflow_dispatch` with the input `tag`; the `links` job (regions `# hub:link:<channel> v1`) and the publication job (regions `# hub:publish:<channel> v1`), the regions in the alphabetical order of the channels. The tap's `link` region: a `link` step with `link-file`. The `publish` region: a checkout of the tag, the download of the `homebrew` artifact (`continue-on-error`: a manual run has none), the App token, `publish` with `tag` and `links`.
- the `hub` job in the release workflow after the job that makes the release: `needs:` it, the condition `!cancelled() && needs.<job>.result == 'success' && startsWith(github.ref, 'refs/tags/')`, `uses: ./.github/workflows/cd.hub.yml` with the tag; without a release workflow, a minimal `cd.yml`.
- the `hub-check` job with the region `# hub:check:brew v1` in the pull request workflow, else `ci.hub.yml`.
- in the release job, a step that keeps `dist/homebrew` as the `homebrew` artifact on stable tags.

Removed: `publisher.yml` (the publisher's old `brew.yml`), `describe.yml` (the tap's scheduled `describe`), `build.example.yml` (build settings for the sake of `describe.yml`). The tap's build keeps one command, the check of §7; `repository_dispatch` and turning the schedule back on are not needed.

Pins: each `uses:` is `<action>@<sha> # vX.Y.Z`; the brew-action skill resolves the tag of its own version to a commit SHA when it connects a project (an annotated tag is dereferenced) and writes `octomation/brew-action@<sha> # v0.2.3`; without a network or the tag, `octomation/brew-action@v0.2.3` with a note, and connecting again sets the SHA; in the action's own repository, `uses: ./`. The `Publisher:` trailer and the `publisher` field come from `version` in `package.json`, not from the ref.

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

A link is one JSON object: the card's own `link` (§2), the same code path, with the facts for the neighbours after it:

```json
{"url":"https://brew.octolab.org/maintainer/","install":[{"id":"brew","command":"brew install --formula octolab/tap/maintainer"}],"life":[{"role":"upgrade","command":"brew upgrade --formula octolab/tap/maintainer"},{"role":"remove","command":"brew uninstall --formula octolab/tap/maintainer"},{"role":"start","command":"brew services start octolab/tap/maintainer"},{"role":"stop","command":"brew services stop octolab/tap/maintainer"}],"name":"maintainer","service":true,"service_url":"http://maintainer.localhost:17841/"}
```

**The rule of card URLs.** The catalog of the tap `octolab/homebrew-tap` shows the package `<name>` at `https://brew.octolab.org/<name>/`; `<name>` is the name in the tap (`Formula/<name>.rb`, `Casks/<name>.rb`). The URL is derived from the input `catalog-repository` and the name; the hub is not read for it. For a tap this rule doesn't cover, the URL is unknown and there is no link. The catalog keeps the package's card at this URL; a change of the URL changes this rule and `SITES` in `scripts/address.mjs` in one change of the contract.

**The rule of commands.** `install` is one command, `id` = `brew`, the kind explicit: `brew install --formula <tap>/<name>` or `brew install --cask <tap>/<name>`; `<tap>` is `catalog-repository` without the prefix `homebrew-`, in lower case (`octolab/tap`). `life` is upgrade and remove in the same form, and `brew services start`/`stop` only when the link knows the package is a service: a Formula whose `brews` entry has a `service` key. The commands install the tap's current version, with no tag: Homebrew doesn't install old versions from a tap.

**The facts** (each may be absent):

| Fact | Source |
| --- | --- |
| `name` | the input `name`, else the name of the `formula` or `cask` input file without `.rb`, as for `publish` |
| `service` | a Cask, `false`; a Formula, whether the `brews` entry of this name in `.goreleaser.yml` at the tag has a non-empty `service` key; no such entry or file, no fact |
| `service_url` | the input `service-url`; else the first `http://<name>.localhost:<port>/` in the `caveats` of the same `brews` entry (`{{ .ProjectName }}` substituted, any other template gives no fact); with `service: false`, none |

The source of the facts is `.goreleaser.yml` (or `.goreleaser.yaml`) of the working copy at the tag, not the package file from `dist`: it is there on a manual publication again too, when there is no build artifact. `link` doesn't read the `formula`/`cask` input file; its path gives only the kind and the name. The name of a `brews` entry is `name`, by default `project_name`, by default the repository's name. A link that differs from the tap's record (say, another `service-url` for `publish`) is allowed by promise 2.

**No link** (`decision: none`, an empty output, no `link-file`, a green step, the reason in the log): the tag is a prerelease, or its GitHub release is a draft or a prerelease (the tap publishes only stable `vX.Y.Z`); an empty `tag` and no stable release; the repository is not public or `github-token` can't read it; the tap is not covered by the rule of URLs. A link gives `decision: link`. The network calls read the repository and its releases.

**The inputs of `link`** are those of `publish`: `catalog-repository`, `formula` or `cask`, `name`, `service-url`, `tag` (empty: the latest stable release), `github-token`; plus `link-file`, where to write the link. The output `link` is the same JSON line, or empty. Locally: `npx … link --formula dist/homebrew/Formula/<name>.rb --tag vX.Y.Z [--service-url …] [--dir <working copy>]`.

**`link --hub <tap working copy>`** prints `{ "<repository_id>": { "repository": "owner/name", <link> } }` from the cards in `catalog/*/index.json`: `name` is the name of the record's directory, `service` is `service != null`, `service_url` is `service.url` when there is one; the kind is the record's `package`. Skipped, with a note: anything but a card of schema 1 (a card of v0.2.0 to v0.2.2, a record of v0.1.0 or of a newer schema), packages without a file, revoked ones (§13). The tap has no private packages: a record is written only about a repository the token can read. Several packages of one repository: the main package gives the link, the one named after the repository (case aside), else the one with the newest tag, else the first by name; a note on stderr names the others.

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
- `install` is an optional list of `{ id, command }`; an element without a string `id` is dropped with a warning; `id` in the open list `brew`, `curl`, `wget`, `go-install`, `go-get`, `claude`, `codex`, `skills`, `binary`: a command of another `id` is skipped silently; a command of a known `id` whose `command` is not one non-empty line of at most 512 characters is dropped with a warning; the others stay, none left means no `install`; not a list, `install` is dropped with a warning;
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
| `install` | the card's `link.install` when the tap can install this version, the version its package file holds; `null` for every other: Homebrew installs only the current package file |

For `derived` only `schema`, `repository_id`, `tag`, `profile`, `publisher`, `package` and `install` are required: what the first filling doesn't know has no field. A version file is a list of publications; its `install` says whether the tap installs that version now. A publication that replaces the package turns the file of the replaced version to `null` in the same commit; `rewrite` and `describe` write the same.

**The sign of a revocation** of a package whose file stays in the tap: a `disable!` or `deprecate!` call in the package file (on one line, or continued after a comma or inside parentheses) whose `because:` is a string starting with the word `revoked`, for example `deprecate! date: "2026-12-06", because: "revoked: <reason>"`. The record `catalog/<name>/` and `history/<name>/` are removed on revocation. By the sign: the catalog doesn't show the package; `describe` and the check of the tap don't count it as a "package without a record" and write no derived record; `link --hub` skips it. A `disable!`/`deprecate!` with another reason is an ordinary package.
