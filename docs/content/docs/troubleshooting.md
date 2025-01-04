---
title: Troubleshooting
description: Every warning, notice and refusal of brew-action's check, publish and link, of hugs.json of the tap, of the check of the tap and of describe, quoted, with what causes it and how to fix it.
---

# Troubleshooting

A refusal is one `::error::` line, and the step exits 1; a usage error
exits 2. Nothing is written to the tap before the last check has passed,
so after a fix, rerun the failed job: `gh run rerun <run-id> --failed`.
It reads the artifact of the same run, and GoReleaser does not run again.
Once the artifact has expired, publish by hand: **Actions → Hubs → Run
workflow** with the tag, and `publish` takes the package file of that
version from the tap, if it holds one.

## The tap is not a showcase of contract 1

`publish` reads `hugs.json` at the root of the tap before the gate, and
writes nothing when it refuses:

| Message | Fix |
|:--|:--|
| `octolab/homebrew-tap has no hugs.json: it is not a showcase of Hugs; its owner adds the configuration of a tap, {"schema": 1, "type": "brew", "site": "https://<host>"}` | the owner of the tap adds the file at its root |
| `octolab/homebrew-tap: hugs.json is not JSON; its owner fixes it`, `… is not a JSON object; …` | the file must be one JSON object |
| `octolab/other is a showcase of type "skills", not brew: brew-action publishes into a tap; name the tap in catalog-repository` | `catalog-repository` names another showcase |
| `octolab/homebrew-tap: hugs.json names no contract number (schema); its owner fixes it` | `schema` is an integer, `1` |
| `octolab/homebrew-tap accepts contract 0, and this action writes contract 1: the tap moves to a version of Hugs that accepts 1 first` | the tap moves first, then the projects publish |

## The tap does not admit the repository

```text
octolab/homebrew-tap does not admit owner/tool (repository 123456789). The owner admits it: id="$(gh api repos/owner/tool -q .id)" && v="$(gh variable get PUB_BREW --org octolab)" && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r owner/tool 'if type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string") then . + {($id): $r} else error("PUB_BREW is not in the form {\"<repository id>\": \"owner/repo\"}") end')" && gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null && gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'. Then run the job again.
```

`PUB_BREW` has no key for the id of the repository. The owner of the
tap's organization runs the command: it reads the variable, adds the id
of the repository with its `owner/repo`, writes the value back, and reads
it again to see the key is there. Every step must succeed before the next,
so an empty read never overwrites the registry, and the write changes the
value alone: the taps the variable is shared with stay as they are. One
key admits every package of the repository. Then rerun the job.
`publish` asks this gate before reading the release or writing anything.

```text
octolab/homebrew-tap has no PUB_BREW shared with it, so it admits no repository. The owner of octolab shares the variable with the tap, if the organization has one: gh api -X PUT orgs/octolab/actions/variables/PUB_BREW/repositories/$(gh api repos/octolab/homebrew-tap -q .id); or creates it with the first repository: gh api orgs/octolab/actions/variables/PUB_BREW 2>&1 >/dev/null | grep -q 'HTTP 404' && id="$(gh api repos/owner/tool -q .id)" && v="$(jq -cn --arg id "$id" --arg r owner/tool '{($id): $r}')" && gh variable set PUB_BREW --org octolab --visibility selected --repos homebrew-tap --body "$v" && gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'. Then run the job again.
```

The tap sees no `PUB_BREW`: the organization has none yet, or has one
that is not shared with this tap. The action can't tell the two apart, so
the message names both commands. The first shares an existing variable of
selected visibility with one more tap, keeping the others; the second
creates the variable with this repository, and refuses to run when the
organization has one already, so it never overwrites a registry the tap
can't see.

The messages of a variable not of the form `{"<repository id>": "owner/repo"}`
are fixed: none of them quotes a key or a value of it.

| Message | Fix |
|:--|:--|
| `octolab/homebrew-tap: PUB_BREW is not valid JSON; the owner fixes the variable` | the variable must be a JSON object |
| `octolab/homebrew-tap: PUB_BREW is not a JSON object; the gate is {"<repository id>": "owner/repo"}; the owner fixes the variable` | an array or a scalar: make it `{"123456789": "owner/tool"}` |
| `octolab/homebrew-tap: PUB_BREW: a key is not a repository id; the gate is {"<repository id>": "owner/repo"}; the owner fixes the variable` | every key is the decimal id of a repository, such as `"123456789"`; a gate of the earlier form, package name to id, is rewritten with one key for each publishing repository |
| `octolab/homebrew-tap: PUB_BREW: a value is not an owner/repo string; the gate is {"<repository id>": "owner/repo"}; the owner fixes the variable` | every value is the repository as `owner/repo`, a string |

A warning titled `PUB_BREW`, not a failure: `octolab/homebrew-tap admits owner/tool by its
id, but the value of its key in PUB_BREW does not name owner/tool; the
owner may bring it up to date: …`. The repository was moved or renamed;
the id still admits it, and the command writes its `owner/repo` as the
value.

A name another repository holds in the tap is not the gate's refusal:
both repositories may be admitted. The tap refuses it by the card of the
name, its history or its package file (see [the tap](#the-tap) below).

## The gate cannot be read

The gate fails closed: every failure to read it fails the job, and
nothing is written.

```text
octolab/homebrew-tap: the token cannot read the organization variables shared with it (403); grant the App the repository permission Variables: read and mint the token without permission-* inputs, or wait out a rate limit, then run the job again
```

The variables answered 401 or 403. Either the App lacks the repository
permission **Variables: read** (the owner grants it in the App's settings
and accepts it on the installation), or the token step narrows the token
with a `permission-*` input, such as `permission-contents: write`: remove
every `permission-*` input and keep `owner` and `repositories`. A 403 of
a rate limit passes with time.

| Message | Fix |
|:--|:--|
| `octolab/homebrew-tap: the organization variables are not readable (404); install the App on it, then run the job again` | the App is not installed on the tap, or `catalog-repository` names another repository |
| `octolab/homebrew-tap: the organization variables could not be read (500); run the job again` | a server error or the network (`no response`): rerun the job |

## The repository

| Message | Fix |
|:--|:--|
| `owner/tool: the repository is not readable with the github-token` | `github-token` can't read the workflow's repository |
| `owner/tool has id 123456789, but the workflow runs in repository 987654321` | the name now leads to another repository than the one the workflow runs in, such as after a transfer or a rename: run the job in the repository that holds the name |

## The release

| Message | Fix |
|:--|:--|
| `::notice::the release v1.2.3 is marked a prerelease: the tap publishes stable releases only; nothing to do` | a green `skip`: the tag is stable, the release is marked a prerelease (or a draft); unmark it and run `Hubs` by hand, or publish the next stable release |
| `owner/tool has no stable vX.Y.Z release to publish again` | a run by hand with an empty `tag`, in a repository without a published stable release |
| `no Formula of v1.2.3: the artifact of the release run is not here and octolab/homebrew-tap has no Formula/tool.rb; publish from the release run` | a run by hand publishes again only a version the tap holds; rerun the release run's `hub` job while its artifact lives |
| `octolab/homebrew-tap holds Formula/tool.rb of v1.2.3 with other content: the artifact of a version never changes; a maintainer has to look at it` | the artifact of another GoReleaser run of the tag, or a Formula edited in the tap: a version is published once |
| `octolab/homebrew-tap: tool v1.2.4 was published meanwhile, newer than v1.2.3; run it again to write the file of v1.2.3 only` | a newer release came first: rerun, and the run writes only the history file of v1.2.3 |
| `octolab/homebrew-tap: history/tool/v1.2.3.json names …, but v1.2.3 points at …; a version never changes its commit` | the tag was moved after its publication: a maintainer has to look at it |
| `owner/tool: no published release v1.2.3; run the brew job after the release is published` | `needs: [ release ]`; a draft release counts as none |
| `owner/tool: no tag v1.2.3, or it names no commit` | the release has no tag of that name, or the tag points at no commit; the action reads the tag itself, never a branch of the same name |
| `owner/tool v1.2.3 points at <sha>, but the workflow runs on <sha>` | the brew job runs on the tag, but the tag was moved since: publish the release the tag names now, or run the job from a branch |
| `owner/tool v1.2.3: checksums.txt could not be downloaded` | `github-token` can't read the release's assets |
| `owner/tool v1.2.3: the checksums files of the release disagree on tool_1.2.3_linux-arm64.tar.gz` | two checksums files list two sums for one file: keep one checksums file |

## The package

Every problem of the file comes on one line, after its path:

```text
dist/homebrew/Formula/tool.rb: version "1.2.4" is not the release v1.2.3; it must say version "1.2.3"
```

| Problem | Cause and fix |
|:--|:--|
| `it is a Cask, not a Formula; pass it as cask` | the file is passed as the other kind |
| `no "class <Name> < Formula" line: not a Formula` | the file is not a Formula |
| `class Tool does not match the name tool-cli: Formula/tool-cli.rb defines class ToolCli` | the `name` input, or `brews[].name`, names another package |
| `cask "tool-app" does not match the name tool: Casks/tool.rb is cask "tool"` | the same, for a Cask |
| `version "1.2.4" is not the release v1.2.3; …` | the Formula of another release: the artifact of another run, or `tag` |
| `no version line; …`, `version :latest is not a fixed version; …` | the package must say its version |
| `url … does not download from the releases of owner/tool` | a download from elsewhere: a package publishes its own release only |
| `url … downloads from the release v1.2.2, not v1.2.3` | the Formula of another release |
| `url …: the release v1.2.3 has no asset tool_1.2.3_linux-arm64.tar.gz` | GoReleaser didn't upload it, or the release lost it |
| `url …: sha256 … is not the checksum of tool_1.2.3_linux-arm64.tar.gz in the release v1.2.3 (…); the Formula was written for other archives` | the Formula of another GoReleaser run of the tag, or a sum of another platform: upload `dist/homebrew` from the run that published the release |
| `url …: tool_1.2.3_linux-arm64.tar.gz is not in the checksums of the release v1.2.3` | the release's checksums file does not list the file |
| `url … has no sha256 in its block`, `url … has 2 sha256 lines in its block; give each download a block of its own` | each `url` needs exactly one `sha256` beside it, as GoReleaser writes them |
| `url … interpolates more than #{version}; spell the rest out` | a Cask template: write the URL with `#{version}` only |
| `url URL is not a string the action can check` | a URL computed in Ruby |
| `sha256 :no_check: every download needs its checksum` | give every download its sha256 |
| `the Formula is empty`, `… is larger than 1024 KiB`, `… is not text` | not a Formula |

`brew-action verify-release` prints the same problems on a maintainer's
machine: see [Check before a tag](/check-command/#a-package-against-its-release).

## The service

| Message | Fix |
|:--|:--|
| `service-url: the Formula has no service block; the input does not apply` | the Formula runs no `brew services`: drop the input, or add the `service do` block |
| `service-open: a Cask runs no service; the input does not apply` | drop `service-url` and `service-open` for a Cask |
| `service-url https://tool.octolab.org/ is not http://<name>.localhost:<port>/` | the local address of the service |
| `service-open: one line of text with single spaces` | a command such as `tool service open` |

The first two refuse `publish` and `check` alike, the last two are usage
errors. A Formula with a service block and no address, neither in
`caveats` nor in `service-url`, is published with `service.url: null` and
a warning:

```text
tool: the service has no address: neither the service-url input nor the caveats name http://<name>.localhost:<port>/
```

## The tap

| Message | Fix |
|:--|:--|
| `octolab/homebrew-tap holds tool 1.3.0, newer than v1.2.3; refusing to downgrade it` | a patch of an older line stays a GitHub release |
| `octolab/homebrew-tap: Formula/tool.rb installs from someone/tool, not from the releases of owner/tool; set the name input, or a maintainer moves it` | the name belongs to another repository: choose another `name`. A renamed repository is not another: the action knows it by its id, from its record in the tap or from GitHub's redirect of the former name |
| `octolab/homebrew-tap holds Casks/tool.rb: a name is either a Formula or a Cask; a maintainer moves it first` | a maintainer removes the other kind first, with a migration in `tap_migrations.json` or `cask_renames.json` |
| `tool is revoked in the tap; a maintainer lifts the revocation first` | the package file carries the sign of a revocation: its next release does not bring it back, admitted or not. A maintainer removes the sign by hand if the owner decides so |
| `octolab/homebrew-tap: catalog/tool/index.json is not a JSON object; a maintainer has to look at it` (or `names no repository_id of a repository`) | a damaged card never lets the name go: a maintainer restores it |
| `octolab/homebrew-tap: history/tool/v1.2.3.json names no repository_id of a repository; a maintainer has to look at it` (or `is not a file of a version`) | every file of the history of the name is read, and a damaged one never lets the name go: a maintainer looks at it |
| `octolab/homebrew-tap: Formula/tool.rb is not a file; a maintainer has to look at it` | a directory or a link where the Formula goes, or in `catalog/tool/` |
| `octolab/homebrew-tap: no main branch, or the token can't read it` | the token is not installed on the tap |
| `main of octolab/homebrew-tap kept moving; 5 attempts failed, run it again` | many publications at once: rerun the job |
| `graphql: 200 [{"type":"FORBIDDEN",…}]`, `POST /repos/octolab/homebrew-tap/git/refs: 403 …` | the token can't write the tap: the App needs Contents: write and its installation on the tap |
| `octolab/homebrew-tap: tool--v1.2.3 already tags a commit that is not a publication of tool v1.2.3 by brew-action (…: its headline is "…", …); a tag never moves, a maintainer has to look at it` | someone tagged another commit: a maintainer checks it and removes the tag, then rerun |

## ownership.yml

`publish` reads the tap's `ownership.yml` at the head it builds on, after
the gate, and writes nothing when it refuses:

| Message | Fix |
|:--|:--|
| `tool is held by someone/tool (repository 123456789) in ownership.yml; choose another name, or a maintainer moves the line` | the name is another repository's, by its line: choose another `name`, or a maintainer moves the line in a commit of the tap |
| `octolab/homebrew-tap: ownership.yml is missing; every showcase holds its names in it` | the tap has no `ownership.yml`: a maintainer adds it, a line per name its records hold |
| `octolab/homebrew-tap: ownership.yml:3: expected <name>: {"<repository id>": "owner/repo"}` | line 3 is not of the form: no comments, blank lines, indentation or other keys |
| `octolab/homebrew-tap: ownership.yml:3: tool is out of order; lines are sorted by name`, `…: tool appears twice` | a maintainer sorts the lines bytewise and keeps each name once |
| `octolab/homebrew-tap: catalog/tool/index.json: repository 987654321 does not hold tool; ownership.yml gives it to owner/tool (123456789)` (also a file of `history/tool/`) | a record of another repository than the line's: the tap is inconsistent, a maintainer fixes the record or the line |
| `octolab/homebrew-tap: catalog/tool/index.json is of repository 987654321, and ownership.yml has no line of tool; the tap is inconsistent, a maintainer fixes it` (or `is of a repository named only by name`, a record of v0.1.0) | a first publication never claims over records of another repository: a maintainer adds the line of their repository, or removes the records |
| `octolab/homebrew-tap: Formula/tool.rb is in the tap, and neither ownership.yml nor a card of this repository says whose tool is; the tap is inconsistent, a maintainer fixes it` (or `Casks/tool.rb`) | the name has no line and its package file installs from another repository's releases (or from none): a maintainer adds the line of the repository that holds the name, or removes the file |

| Notice | |
|:--|:--|
| `::notice::tool: claimed in ownership.yml for owner/tool (repository 123456789)` | the first publication of the name wrote its line, in the commit of the record |
| `::notice::tool: the line of ownership.yml named owner/old-tool, now owner/tool (repository 123456789); rewritten` | the repository was renamed or moved: the label follows it, the id stays |

## The card

What the project presents never refuses `publish`: the field
says `null`, and a warning names the field, its class and the reason. In a
run of the action each warning starts with the package's name:

```text
::warning title=Brew::tool: project.emoji: warning, the description of the repository does not start with an emoji; the field is null
```

`check` refuses on a **form error** and warns about the rest.

| Field and reason | Class | Fix |
|:--|:--|:--|
| `project.about: … the repository has no description` | warning | `gh repo edit --description "🧰 What the tool does."` |
| `project.emoji: … the description of the repository does not start with an emoji` | warning | put one emoji in front, followed by text; ℹ️ is a letter to Unicode and is no emoji here |
| `project.about: … the description of the repository is not one line of text` | warning | one line, no control characters |
| `project.url: … the homepage of the repository is not a plain https URL (…)` | warning | an https homepage, or none |
| `project.kind: … no kind--… topic: add one, e.g. kind--cli, kind--app, kind--service` | warning | add one `kind--…` topic |
| `project.theme: … no theme--… topic: add one, e.g. theme--agents, theme--dev-workflow` | warning | add one `theme--…` topic |
| `project.kind: … more than one kind--… topic` (and `theme`, `family`, `status`) | form error | one value per axis |
| `project.kind: … the topic kind-- has no value` | form error | `kind--<value>` |
| `project.kind: … the kind--… value is not lowercase letters and digits with single hyphens` | form error | a value of the form `[a-z0-9]+(-[a-z0-9]+)*` |
| `project.kind: … kind--template, but the repository is not a template`, `… the repository is a template, but a kind--… topic declares another kind` | form error | `kind--template` exactly on a template repository |
| `project.status: … status--archived: an archived project is declared by the Archived flag` | form error | drop the topic and archive the repository |
| `project.title: … no README.md`, `… README.md has no level-one heading` | warning | a README that opens with `# Name` |
| `project.title: … the heading of README.md is a generic word` | warning | the project's own name, not `Tool` or `Service` |
| `project.description: … README.md has no paragraph of prose after its heading` | warning | a paragraph right after the heading |
| `project.description: … the first paragraph of README.md is longer than 400 characters` | warning | shorten it |
| `thumb: … no docs/public/thumb.png` | warning | add the picture at the tag |
| `thumb: form error, wrong-size (1733x908)`, `too-large (…)`, `not-png` | form error | a PNG of 2400×1260 or 1200×630, at most 2 MiB |
| `icon: … no docs/public/icon.svg` | warning | add the icon at the tag |
| `icon: form error, too-large (…)`, `not-xml (…)`, `root-not-svg (…)`, `forbidden-element (script)`, `event-attribute (onload)`, `external-reference (…)`, … | form error | an SVG of at most 64 KiB, without scripts, event attributes or references outside the file |
| `slogan: … the name of the release does not read "<tag> — <Slogan>."` | warning | name the release `v1.2.3 — Slogan.`, the slogan at most 48 characters |
| `published_at: … the tag has no GitHub release` | warning | `describe` only: a tag without a release |

Before a refusal for the topics, `check` says how full they are:

```text
topics: 20 of 20 places taken; 1 short of what the axes need
```

GitHub keeps 20 topics: make room for `kind--…` and `theme--…`. The
older form `kind-cli` is not read at all: rename such topics.

A value outside the ones in use is no error; `check` names it in a note,
so a typo shows:

```text
note: kind--clii: not among the values in use (cli, app, action, service, library, research, catalog, template, site); the catalog shows it as it is
```

The package and the repository may disagree too. Each is a warning for
`publish`, which keeps the declared kind, and a refusal of `check`:

| Message | Fix |
|:--|:--|
| `the Formula runs a service (service do), but the topics declare kind--cli` | `kind--service`, or no service block |
| `the topics declare kind--service, but the Formula has no service block` | the service block, or another kind |
| `the Cask installs an app, but the topics declare kind--cli` | `kind--app` |
| `the topics declare kind--app, but the Formula installs no app` | another kind |

A license is a warning everywhere:
`the Formula's license Apache-2.0 is not the repository's MIT`.

## The schema

A record the schema refuses is a refusal of `publish`, before anything is
written:

```text
the record of tool does not pass the contract (#BrewRecord):
project.about: invalid value …
```

with what `cue vet` reports: the field and why. Since every value the
project presents is checked before, this means a value the action does
not expect; report it. cue itself can fail too:

| Message | Fix |
|:--|:--|
| `cue v0.18.0 has no pinned build for win32/x64; run the job on Linux or macOS` | `runs-on: ubuntu-24.04` |
| `downloading cue_v0.18.0_linux_amd64.tar.gz: 503` | GitHub's release downloads failed: rerun the job |
| `cue_v0.18.0_linux_amd64.tar.gz: sha256 … is not the pinned …` | the download is not the pinned release: rerun, and report it if it stays |

## The neighbours

`publish` reads the input `links` before the record is checked. No
neighbour is no error:

| Message | Class | Fix |
|:--|:--|:--|
| `links: none given; the record has no neighbours` | warning | pass `${{ needs.links.outputs.links }}` |
| `links: the input is not JSON; it is the list of the links of the release, jq -s . .hub-links/*.json`, `… is not a JSON list; …` | refusal | the job `links` merges with `jq -c -s '.'` over `.hub-links/*.json` (none: `[]`; a broken file fails the step): run the skill of v0.2.4, which moves an old object merge to the list |
| `links[2]: not an object, a link of the contract` | refusal | a link file of another form |
| `links[3]: a second link of skills into octolab/skills (the first is links[1]); a record keeps one link of a type into a showcase` | refusal | two link steps of one hub: keep one |
| `tool: links: a link of no form of the contract (#Neighbor):` and what cue reports | refusal | a link step of a hub on a version before contract 1: move its pin |

The link into the tap itself is left out without a word.

`link` gives no link, exits 0 and logs `no link:` with the reason:

| Reason | |
|:--|:--|
| `v1.2.3-rc.1 is a prerelease: the tap publishes stable releases only` | as intended |
| `the release v1.2.3 is marked a draft: the tap publishes stable releases only` | as intended; also `a prerelease` |
| `owner/tool has no stable vX.Y.Z release` | an empty `tag` in a repository without a published stable release |
| `owner/tool is not public: its links stay out of the neighbours' records` | as intended |
| `owner/tool is not readable with the github-token` | the token |

and notes `no .goreleaser.yml at the tag: service is false` or
`.goreleaser.yml has no brews entry tool: service is false` when it can't
read the service of a Formula.

## The check of the tap

`node <brew-action>/scripts/catalog-check.mjs .` prints every problem and
exits 1 on any; warnings pass. It reads no organization variable: a tap's
CI needs no access to `PUB_BREW`. Which repository a name belongs to is
its line of `ownership.yml`, and a line without records is a
reservation.

| Problem | Fix |
|:--|:--|
| `catalog/tool/index.json: a record of the contract before number 1 (it names its writer in publisher): publish tool again with brew-action v0.2.4 or later, or describe writes a derived card in its place` | a record brew-action v0.1.0 to v0.2.3 wrote; the sign may also be `it carries a link` or `it has no type` |
| `catalog/tool/index.json: platforms […], Formula/tool.rb says […]` (also `binaries`, `apps`, `version_command`, `macos`, `service`) | the package file changed without the action: publish again |
| `catalog/tool/index.json: no Formula/tool.rb or Casks/tool.rb; a card goes with its package file, …` | a package file removed by hand: restore it, or revoke the package |
| `catalog/tool: not a directory; a card and its history are directories of the tap` | a symbolic link or a stray file in `catalog/` or `history/`: remove it |
| `Formula/tool.rb: its platforms are not said clearly: …` | no `url` the blocks of the file place: GoReleaser writes them; a hand-made file names its downloads in `on_macos`, `on_arm` and the like |
| `Formula/tool.rb: no card catalog/tool/index.json; the project publishes it with brew-action, or describe writes a derived one` | a package nobody published yet; a warning before v0.2.3 |
| `catalog/tool/index.json: the card is of v1.2.2, Formula/tool.rb is at 1.2.3; publish tool v1.2.3 again (its Hubs workflow by hand), or describe writes a derived card of it` | the Formula was updated without the action; a warning before v0.2.3 |
| `history/tool/v1.2.3.json: a file of the contract before number 1 (it names its writer in publisher): publish tool again with brew-action v0.2.4 or later, or describe writes the history anew` | the file of a version v0.2.0 to v0.2.3 wrote |
| `history/tool/: no card catalog/tool/index.json of contract 1; a revocation removes both` | remove the history, or restore the card |
| `history/tool/v1.2.3.json: its tag is "v1.2.4", the file name v1.2.3.json` | the file is named by its tag |
| `ownership.yml is missing; every showcase holds its names in it` | every tap holds the file, an empty one when it holds no names: a maintainer adds it, or `describe` writes it, seeded from the records |
| `ownership.yml:3: expected <name>: {"<repository id>": "owner/repo"}` (or `… is out of order; lines are sorted by name`, `… appears twice`) | the form of [ownership.yml](/publish/#ownershipyml); a last line without its newline is not of the form either |
| `tool has records but no line in ownership.yml` | a name with a package file, a card or a history needs its line: a maintainer adds it; a revoked package keeps its line too |
| `catalog/tool/index.json: repository 987654321 does not hold tool; ownership.yml gives it to owner/tool (123456789)` (also a file of `history/tool/`) | a name belongs to one repository, the line's: the record or the line is wrong |
| `Casks/tool.rb: Formula/tool.rb holds the name too; a name is either a Formula or a Cask` | Formulae and Casks share one namespace: a maintainer removes one, with a migration in `tap_migrations.json` or `cask_renames.json` |
| `history/tool/v1.2.3.json: slogan "…", the record's "…"` (any common field, `written_by`, `package`) | the file of the record's tag says what the record says: publish again |
| `history/tool/v1.2.3.json: notes …, the record's changelog neighbour gives …` | `notes` is `{ url, slogan }` of the card's `changelog` neighbour, or `null`: publish again |
| `Formula/tool.rb: revoked, but catalog/tool/ or history/tool/ is still there` | a revocation removes both: run `revoke.mjs` again |

| Warning | |
|:--|:--|
| `catalog/tool/index.json: version v1.2.3 has no file history/tool/v1.2.3.json; the next publication writes it` | a publisher on an old pin of the action: the next publication writes it |
| `catalog/tool/index.json: contract 2, newer than 1, which this check knows; left to the check of that version` | a newer action wrote it: the tap moves its pin |

## describe

[`describe`](/describe/) runs locally. A package it can't describe keeps
what it has and is listed with the reason; the others go on.

| Reason | Fix |
|:--|:--|
| `revoked: the package file carries the sign of a revocation` | as intended: a revoked package gets no record |
| `owner/tool has no tag v1.2.3` | the package file names a version the repository has no tag of |
| `repository 123456789 is not visible to the token`, `owner/tool is not visible to the token` | a private or deleted repository |
| `the downloads come from several releases: …`, `the download … is not one of a GitHub release`, `the package file downloads nothing` | the package file of the tap: one release of one repository |
| `the downloads come from the release v1.2.2, not v1.2.3 of the version line` | the package file disagrees with itself |
| `Formula/tool.rb has no version line` | the package file must say its version |
| `the tap holds both Formula/tool.rb and Casks/tool.rb` | a maintainer removes one |
| `contract 2 is newer than 1, which this action writes` | a newer action wrote the record: run the newer action |
| `tool is held by someone/tool (repository 123456789) in ownership.yml; choose another name, or a maintainer moves the line` | the line of the name is another repository's than the record's: a maintainer fixes the line or the record |

Warnings of a run:

| Warning | |
|:--|:--|
| `tool: stale record: the published record is of v1.2.2, the package file of 1.2.3; the next publication fixes it` | a published card is kept; the next publication fixes it, and the check of the tap refuses it until then |
| `tool: a published record of the contract before number 1: a derived card takes its place; the project publishes again with brew-action v0.2.4 or later for the published one` | a warning: describe writes a derived card and the files of its versions anew; the next publication writes the published card |
| `Formula/tool.rb: no card catalog/tool/index.json; …; the check of the tap refuses it` | describe did not write a card of it (a refusal above); the check of the tap refuses it |
| `tool: the package downloads from owner/old-tool, the repository 123456789 is now owner/tool: renamed` | the record follows the new name; the Formula keeps the old URLs until the next release |
| `tool: catalog/tool/index.json is not JSON; it is replaced` | |
| `tool has records but no line in ownership.yml; the check of the tap refuses it` | describe claimed no line for a package it did not describe (a revoked one, a refusal above): a maintainer adds the line |

A package it describes or keeps whose name has no line in
`ownership.yml` gets one for the repository of its record, the file made,
seeded from the records, if the working copy has none: `tool: claimed in ownership.yml for
owner/tool (repository 123456789)` follows its line in the log.

| Refusal of the whole run | Fix |
|:--|:--|
| `the working copy describe would leave does not pass the check of the tap; nothing is written:` and the problems | the problems name the records and the history files |
| `describe needs --hub DIR, a working copy of the tap` | name the working copy |
| `describe needs --catalog OWNER/NAME, the tap the working copy is of` | name the tap |
| `ownership.yml:3: expected <name>: {"<repository id>": "owner/repo"}; nothing is written` (or another problem of its form) | the working copy's `ownership.yml` breaks its form: fix it first |
| `--links FILE: not an object keyed by repository_id` | pass the output of `link --hub` of another showcase; the form `<channel>=<file>` is gone |
| `--links: links[1]: a second link of skills into octolab/skills …` | a package with two links of one type into one showcase: fix the link files |

## The tag is not created

```text
::warning title=Brew::octolab/homebrew-tap holds tool v1.2.3, but no publication commit of brew-action wrote it (…: its headline is "Brew formula update for tool version v1.2.3", it has no Publisher trailer of octomation/brew-action, …); tool--v1.2.3 is not created: it tags publications only
```

The tap holds exactly what the run would write, the record included, but
a commit someone else pushed wrote it. The tag names publications only:
the next publication of the package writes its commit and its tag.

## Notices

```text
::notice::catalog/tool/index.json of v1.2.3 was written by octomation/brew-action@v0.4.0, newer than octomation/brew-action@v0.2.4; nothing to do
```

A rerun with an older pin of the action keeps what a newer one wrote.

## Usage errors

| Message | Fix |
|:--|:--|
| `command must be one of check, publish, link, not deploy` | |
| `describe is no command of the action any more: it fills a tap once, locally (npx … describe --hub <tap>); a project publishes again by hand instead (cd.hub.yml)` | drop the step: run `cd.hub.yml` by hand to publish again |
| `check does not take the input(s): catalog-repository` (or `token`, `tag`, `dry-run`, `links`, `link-file`) | `check` is pure and makes zero network calls; each command takes its own inputs: see [the reference](/reference/#inputs) |
| `one of event-file or repository-file is required`, `event-file and repository-file exclude each other` | pass exactly one of `event-file` (e.g. `${{ github.event_path }}`) or `repository-file` to `check` |
| `the action needs the input catalog-repository` | name the tap: `catalog-repository` has no default |
| `publish needs the input token` | pass the token of the tap |
| `one of the inputs formula or cask is required, e.g. formula: dist/homebrew/Formula/<name>.rb` | pass the file |
| `formula and cask exclude each other` | pass one |
| `formula dist/homebrew/Formula/tool.rb: no such file; download the artifact of the release job first` | the download step, or the path |
| `formula …: a Ruby file, <name>.rb` | pass the `.rb` file |
| `Unexpected input(s) 'source-tag'` (a warning of GitHub) | `source-tag` is `tag` since v0.2.0 and is not read: rename it, or let the skill do it |
| `tag main: release tags look like vX.Y.Z` | pass the released tag as `tag`, or leave it empty for the latest stable release |
| `name "Tool": kebab-case, at most 100 characters, e.g. maintainer` | the `name` input, or the file name |
| `dry-run must be true or false, not yes` | |
| `catalog-repository … is not owner/name: name the tap, e.g. acme/homebrew-tap` | |
| `link does not take the input(s): service-url` | `link` gives `service` as a fact; drop the input from the link step |

## The check and verify-release commands

`brew-action check` makes zero network calls and prints the notes as
`note: …`, the warnings as `warning: …` and the refusals as `refused: …`
on stderr, the verdict last, and these of its own:

| Message | Fix |
|:--|:--|
| `one of event-file or repository-file is required`, `event-file and repository-file exclude each other` | pass exactly one of `--event-file` or `--repository-file` (or `-` for stdin) |
| `event-file …: event payload has no repository object` | the event JSON has no top-level `.repository` object |
| `repository-file …: id must be a positive safe integer` (or `full_name`, `topics`, `is_template`, `archived`, `fork`) | the repository JSON is missing a required field or has the wrong type |
| `--release is gone from check; use brew-action verify-release instead` | use `brew-action verify-release` to check a package file against a published release |
| `--catalog: not with check; check makes no network calls and reads no tap` | drop `--catalog` from `check`; `PUB_BREW` is checked by `publish` before any write, and `ownership.yml` by `publish` and `catalog-check` |
| `the repository (unknown) is not owner/name`, `--repository: unknown is not owner/name` | pass a valid `owner/name` to `--repository` |
| `name "": kebab-case, at most 100 characters, e.g. maintainer` | pass `--name`, or a package file |
| `--formula dist/homebrew/Formula/tool.rb: no such file`, `formula …: no such file` | the path, from the current directory or `--dir` |
| `--tag: only with verify-release and link; check runs before the tag` | `--tag` belongs to `verify-release` and `link` |
| `--catalog, --service-url: not with verify-release` | the card's flags don't apply to `verify-release` |
| `link needs --catalog OWNER/NAME, the tap the channel publishes into` | `link` and `link --hub` name the tap |
| `one of --formula or --cask is required`, `--formula and --cask exclude each other` | `verify-release` checks one file |
| `--tag (none): release tags look like vX.Y.Z` | pass `--tag`, or a file with a `version` |
| `note: package not checked: no formula or cask input; pass one to compare the declared kind and read package facts` | informational note (`package-checked: false`): pass `--formula` or `--cask` to verify package facts locally |
| `note: project.upstream is null: repository is a fork, but parent.full_name is not in the input; publish reads it from the GitHub API` | GitHub webhook event payloads omit `.repository.parent`; `publish` reads it from the API |
| `Unknown option '--card'` | the `--card` of v0.1.0 is gone: the card comes from `--event-file`/`--repository-file` and the working copy |
