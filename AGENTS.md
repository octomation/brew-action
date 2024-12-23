# Agent guide

This repository is a publisher of Homebrew taps: the action that a
project's `cd.hub.yml` calls after the release, or by hand to publish a tag
again, to write the Formula or Cask GoReleaser left in `dist/homebrew` with
the package's record and the file of its version into the tap the caller
names (`publish`); that tells the other hubs where the package is
(`link`); and that a project's CI runs before a tag to see the card the tap
would get (`check`). `describe` fills a tap once, locally, from the command
line; `rewrite` moves a tap's cards and history to the form of this
version in place. The action owns the record format,
`schema/brew.cue`; a tap pins it and builds its site from the packages in
`Formula/` and `Casks/` and the records in `catalog/`. The first tap is
[octolab/homebrew-tap](https://github.com/octolab/homebrew-tap) behind
`brew.octolab.org`. Read this before changing anything.

## Layout

```text
action.yml                node24 action: inputs, outputs
scripts/action.mjs        the action's entry point: the command, inputs, outputs, step summary
bin/brew-action.mjs       the command line (npx): check, link, describe, rewrite
scripts/cli.mjs           the command line: flags and sources
scripts/core.mjs          the core every hub shares: description, homepage, topics, README, release, thumb.png, icon.svg
scripts/source.mjs        the source repository: what the core reads at a tag, through the API
scripts/channel.mjs       the facts of the package file: package, service, app, license; kind against fact;
                          the facts of the card: platforms, binaries, apps, version_command, macos
scripts/package.mjs       the Formula and the Cask: what is read, every rule a package must pass
scripts/check.mjs         check: the preliminary view, refusals and warnings
scripts/publish.mjs       publish: tag, gate, release, package, record, neighbours, decision, history, commit, tag
scripts/address.mjs       the rule of addresses: the site of a tap, the page, install and life of a package;
                          the one code path of every command, the card's link and link alike
scripts/link.mjs          link and link --hub: the link of a package for the other hubs,
                          .goreleaser.yml read at the tag, the revoke sign, the neighbours of a record
scripts/history.mjs       history/<name>/<tag>.json: the file of a version, #Version
scripts/describe.mjs      describe: the first filling of a working copy of a tap, records and history, checked first
scripts/rewrite.mjs       rewrite: the cards and the history of a working copy of a tap in the form of this version, in place
scripts/gate.mjs          PUB_BREW: parsing, decisions, the command that admits a package
scripts/record.mjs        the card of schema 1, its path and its canonical bytes, the trailers, the tag
scripts/catalog.mjs       the check of a tap's records: schema, files next to each, names, history, revoked packages
scripts/catalog-check.mjs the one command a tap runs on its records
scripts/tap.mjs           the tap through the API: head, files, the commit, retries
scripts/offline.mjs       the mode without the network: snapshots as the API, a directory as the tap
scripts/log.mjs           the log and the words of every diagnostic
scripts/cue.mjs           cue v0.18.0, from PATH or downloaded and checked by sha256; the same file in every hub action
scripts/schema.mjs        schema/brew.cue: the vet of a record, and cue as the commands take it
scripts/github.mjs        REST, GraphQL and release assets on fetch
scripts/dev/              dry-run.mjs and core-out.mjs: the records and cores of the end-to-end check
schema/brew.cue           the contract: the card of a package in a tap, schema 1 with its link and facts, #Version
CONTRACT.md               the contract in prose: every field, its source, the commands, the gate, the check
skills/brew-action/       the skill that connects a project: AGENTS.md blocks, the workflows, the check
skills/brew-action/scripts/agents.mjs     the hub blocks of AGENTS.md, the old picture's name → thumb.png
skills/brew-action/scripts/workflows.mjs  cd.hub.yml, the job hub, hub-check or ci.hub.yml: the areas of brew
skills/brew-action/scripts/revoke.mjs     takes packages out of the tap: PUB_BREW, then one checked commit
skills/brew-action/workflows/             the verbatim skeletons: cd.hub.yml, cd.yml, ci.hub.yml, the jobs
tests/                    unit tests, the hub's reference cases, the publication on a fake GitHub,
                          the end-to-end check without the network, the skill, a real GoReleaser run
tests/fixtures/hub/       the reference cases and snapshots of the hubs, copied as data (EDITION)
tests/fixtures/project/   a Go project whose .goreleaser.yml writes a Formula and a Cask with skip_upload
tests/fixtures/dist/      the Formula, the Cask and the checksums GoReleaser v2.20.3 wrote for it
tests/fixtures/tap/       packages of the live tap: maintainer v0.6.2 (GoReleaser), sushi v0.3.1 (by hand)
tests/fixtures/record/    the card of the fixture Formula and its picture
tests/fixtures/homebrew-tap/  the packages of the live tap, its cards as v0.2.2 left them, and stubs
tests/fixtures/records/   golden: the records and files of versions publish and describe write
tests/fixtures/skill/     golden: what the skill writes into a new project and over the earlier layout
tests/golden.mjs          compares output with a golden fixture; UPDATE_FIXTURES=1 rewrites it
docs/                     the site at brew-action.octolab.org: Nextra, see docs/README.md
docs/content/changelog/   the release notes, also the bodies of the GitHub releases
docs/public/thumb.png     the picture of the project, rendered from docs/scripts/thumb.html
.github/scripts/pages.mjs  the Pages guardrails of cd.docs and doctor
.github/settings.json     the Pages domain, with HTTPS enforced; SHA pins required for Actions
```

No npm dependencies and no build: the runner runs the sources on its own
Node.js 24, so there is no `dist/` to keep in step. The site in `docs/` has
dependencies of its own, in `docs/package.json`; the action never loads
them. The npm package, which a tap installs from a tag for the schema and
`npx` for the check command, ships `bin/`, `scripts/` and `schema/`. Node
22 or later locally, with cue v0.18.0 on `PATH` (or `CUE_BIN` naming it); if it is missing, the
tests download it like the action does.

The action publishes the file a project hands it and never renders one:
GoReleaser's `brews` (or `homebrew_casks`) with `skip_upload: true` writes
it, the release job uploads `dist/homebrew` as the artifact `homebrew`,
and the job `hub` calls the project's `cd.hub.yml`, whose brew job
downloads it and runs the action; a prerelease tag ends in `skip`. A rerun
never runs GoReleaser again; a run of `cd.hub.yml` by hand has no artifact
and takes the tap's file of the same version. The file is read as text, never run;
`docs/content/formula.md` states what is read and every rule, and
`tests/package.test.mjs` pins them on GoReleaser's own output and on
packages of the live tap.

## The contract

`schema/brew.cue` is the contract with every tap and every project, the
same form as changelog-action's: the action owns it, a tap pins it.
`README.md` holds the project's side ("What a project provides") and the
tap's side ("What a tap provides"); change them together with the schema
and the code. A change that a tap must follow (a new required field, a
narrower rule, a new type) is named as breaking, by the rule of Versions
below. What the
action does around it:

- **The repository, then the gate.** The source repository is read with
  `github-token` for its id, then `admitted()` reads `PUB_BREW` of the tap
  with `token`, before the release is read and anything is written. The
  gate fails closed: a refusal, a token that can't read the variables or
  any other failure to read them fails the run, with the reason; the
  refusal ends with the command that admits the package. It is not an
  access boundary: anyone who can mint a token for the tap writes past it.
- **The schema before the write.** The record is built from the
  repository (its metadata and topics), the release, `README.md`,
  `docs/public/thumb.png` and `docs/public/icon.svg` at the tag, the
  package file and the inputs: the card, schema 1, the one number of the
  card of every hub, with the facts read from the package file
  (`platforms`, `binaries`, `apps`, `version_command`, `macos`) and its
  own `link` by the rule of addresses (`scripts/address.mjs`, the same
  code as `link`): `brew install --formula|--cask`, upgrade, remove, and
  `brew services` start and stop for a service. The tap's site comes from
  `SITES` by `catalog-repository`; a tap without one is refused. Then
  `cue vet -c -d '#Record'` with cue
  v0.18.0; a record that fails stops the run. What the project presents
  never stops a release: a field that breaks its rule is `null`, with a
  warning. Only identity, admission and the artifact refuse.
- **One record per package, one file per version.**
  `catalog/<name>/index.json` with `thumb.png` and `icon.svg` next to it,
  rewritten by each publication, and `history/<name>/<tag>.json`, the
  file of each published version (`#Version`), whose `install` is the
  card's for the version the tap holds and `null` for every other:
  Homebrew installs only the current file, so a publication that replaces
  the package turns the file of the replaced version to `null` in the same
  commit. The record carries the
  `neighbors` the other hubs' `link` steps passed (`links` input). The
  bytes are canonical: two runs of one release write the same bytes,
  which a test keeps.
- **One commit.** The package, the record, the file of the version and
  the picture, with the trailers `Source:` and `Publisher:`; the message
  is `chore(<name>): publish vX.Y.Z`. It removes whatever else is in
  `catalog/<name>/`, such as the preview picture of a v0.1.0 record. A tag older
  than the tap's package writes only its file of the version,
  `chore(<name>): record vX.Y.Z`, with no tag.
- **describe** is no command of the action: the first filling of a tap,
  run once, locally, on its working copy (`bin/brew-action.mjs describe
  --hub`). It writes derived records and files of versions, never
  touches a published record, checks everything before writing and
  commits nothing.
- **The tag.** `releaseTag(name, version)` on that commit, once; it never
  moves. It names publications only: a commit verified by GitHub with the
  publication's headline and trailers (`notPublication()`). A tag on
  anything else fails the run before it writes, and a run with nothing to
  write never tags a commit someone else pushed: it warns.
- **The checksums.** Each `url` is bound to the one `sha256` of its own
  block, and that sum must be the release's checksum of the very file the
  url downloads.
- **The Publisher** is `octomation/brew-action@v` + the `version` of
  `package.json`, whatever ref a workflow pins (the schema takes no other):
  `cd` refuses a tag that `package.json` disagrees with.
- **The check of a tap** is `node scripts/catalog-check.mjs <root>`:
  every card with the schema, a newer schema passed, the files next to
  each card, the link the rule of addresses gives and one site for every
  card, the facts against the package file, the history against its card
  (`#Version`, the id, every field of the card for the current tag,
  `install`) and revoked packages. A package file without a card, and a
  card behind its package file, are refusals. The card of v0.2.0 to v0.2.2,
  schema 2, is refused with the fix: publish again, or `brew-action
  rewrite --hub .`, which rewrites the cards and
  the files of the history in place, offline, and leaves the package files
  byte for byte; the record of v0.1.0 is read by nothing. A root that is not there refuses. The
  tap checks out this repository at one commit, pinned by SHA with the
  version in a comment, and runs that command.
- **The skill** `skills/brew-action/` ships self-contained: its
  `scripts/agents.mjs` puts the common block `hub:presentation` word for
  word and the block `hub:brew` into a publisher's AGENTS.md by the hubs'
  exact algorithm, the same in every hub action. Its frontmatter follows
  the skills hub (`metadata.tool`, `version`, `tool-version-range`,
  `summary`, `platforms`): bump `version` and the range with every release.
  `scripts/workflows.mjs` puts the tap's areas into `cd.hub.yml`, the job
  `hub` and `hub-check` by the hubs' layout, and migrates the earlier
  `brew.yml` and `source-tag`; `scripts/revoke.mjs` takes a package out
  of the tap under the owner's `gh`.
- **A renamed repository** keeps its id: the gate admits it, and the record
  of its last publication names its former name, so the package in the
  tap that downloads from that name is taken over, not refused.

## A tap refused the publication

The message ends with the command that admits the package to `PUB_BREW`.
It needs an owner of the tap's organization, using their own `gh`. Print
it, and run it only with the owner's OK in the conversation. Then rerun the
failed job and nothing else: `gh run rerun <run-id> --failed`.

## Checks

```sh
npm test
actionlint
(cd docs && npm ci && TARGET=static SITE_URL=https://brew-action.octolab.org/ npm run build)
```

The hubs' reference cases and snapshots are data in `tests/fixtures/hub/`
(`EDITION` names the edition of the core they follow); `HUB_FIXTURES`
points the tests at another copy, `HUB_PRESENTATION` at the hubs'
canonical common block, which the skill's block must equal byte for byte.
`tests/e2e-hub.test.mjs` runs the commands without the network: the
source API answers from the snapshots and the tap is a directory
(`BREW_ACTION_*`, README "Without the network"); `scripts/dev/dry-run.mjs`
and `scripts/dev/core-out.mjs` write the same records and cores to a
directory.

The GoReleaser test needs `goreleaser`, `go` and `git` on `PATH`: it builds
`tests/fixtures/project` with GoReleaser once per run, compares its Formula
and Cask with `tests/fixtures/dist` (the checksums aside: GoReleaser packs
the time into its archives) and publishes both on the fake GitHub; without
GoReleaser it skips, with `CI` set it fails. A GoReleaser release that
changes the Formula shows up there first; refresh the fixture from that
run, and `tests/fixtures/dist/checksums.txt` with its sums.

The records in `tests/fixtures/records/` and the projects in
`tests/fixtures/skill/*/out/` are golden fixtures: the tests run
`publish`, `describe` and the skill and compare what they write with them
byte for byte, so a fixture can't drift from the code. A change that
moves them is refreshed in the same commit, and the diff of the fixtures
shows what it does:

```sh
UPDATE_FIXTURES=1 node --test tests/e2e-hub.test.mjs tests/skill.test.mjs
```

`ci` runs actionlint, the tests (they download cue v0.18.0 and check its
sha256) and, on macOS, the check command against
two real releases (octomation/maintainer v0.6.2 and octopot/sushi v0.3.1,
their assets and checksums included) and `brew install` of the maintainer
Formula from a throwaway tap, on every push and pull request, and monthly.
`cd` publishes the release of a version tag after running all of `ci` on
the tag as a reusable workflow, then announces it with changelog-action;
see Releasing. `cd.docs` builds the site on
every change to `docs/`, and on `main` deploys it to GitHub Pages at
`brew-action.octolab.org`: before the build it checks that Pages serves the
domain of `.github/settings.json` with Enforce HTTPS on, after the deploy
that the site serves its pages and assets and that `http://` and the
default `octomation.github.io/brew-action/` redirect to it. `doctor`
repeats both checks daily, since a change in Settings → Pages triggers
nothing.

Maintenance runs on schedule: `cleanup.stale` marks and closes inactive
issues and pull requests daily (`status: pending` exempts one), and
`cleanup.runs` deletes completed workflow runs monthly. Every workflow
reports to Slack through `.github/actions/notify` with the organization
secret `SLACK_WEBHOOK`, except `ci` and `cd.docs` on pull requests; an empty
secret skips the message. Dependabot proposes updates of the actions and of
the site's npm packages in `docs/` weekly, on Monday. Overrides in
`docs/package.json` lift transitive dependencies past their advisories;
`.github/self-control.md` says why each is there and when to drop it.

Workflow rules: `permissions: contents: read` at the top, wider only on the
job that needs it; Node.js, Go and GoReleaser pinned to exact patch
versions; `persist-credentials: false` on every checkout; no `${{ }}`
inside `run:`, values reach the shell through `env:`.

Every `uses:` in the workflows and templates is pinned to a full commit SHA
with the version in a comment (`@<sha> # vX.Y.Z`); `npx
github:owner/repo#<sha>` likewise. Dependabot moves the `uses:` pins; the
connection skill writes the publisher's pins on the action itself.
`.github/settings.json` requires SHA pins for the repository's Actions.

## Versions

A release is a signed tag `vX.Y.Z`, never moved or deleted. Consumers pin
the commit of the tag by SHA, with the version in a comment: the skill
writes that pin when it connects a project, and Dependabot proposes the
next one. Tag every change that consumers should get, and only those. No
floating major tag: nothing pins it.

The version describes the contract for the workflows that call the action:
its inputs, outputs, what it writes to the tap and what it accepts. The
series starts at `v0.1.0`: the contract is not stable until it has been
proven in practice, and 1.0.0 is a separate decision.

| Change | v0.2, now | After 1.0 | Examples |
|:-------|:----------|:----------|:---------|
| a fix inside; callers change nothing | patch | patch | retry logic, an error message, a fix of a check |
| something new; existing calls work as before | patch | minor | a new optional input or output, a new kind of package |
| callers must change their workflow, or a release that passed before is now refused | patch, named as breaking | major | an input renamed, removed or made required, a new token permission, a stricter rule, a schema a tap must follow |

The current minor, v0.2, is the series that breaks the contract until it
settles: every release in it is a patch, a breaking one included, and its
release note and tag message name each breaking part plainly, `breaking:`
first. The next minor, or 1.0.0, is a separate decision, taken when the
contract holds.

A new action version rewrites the
record of the next publication, and of a rerun: its `publisher` changes.

## Releasing

<!-- hub:presentation v2 -->
### How the hubs present this project

The OctoLab hubs (Go modules, skills, the Homebrew tap, install scripts) build this project's card from what this repository publishes. Nothing is written by hand in the hubs, so keep these in order.

Once:

- **Repository description** — one line, `<emoji> <what it is>.` Every hub shows it.
- **Website** — the https address of the project's site, if it has one.
- **Topics** — declare the axes with topics of the form `<axis>--<value>`: one `kind--<kind>` (a template repository needs none: the Template flag says it), one `theme--<theme>`, at most one `family--<family>`, and `status--<status>` when the project is not active. An archived project is declared by the Archived flag. The prefixes `kind--`, `theme--`, `family--`, `status--` are reserved. Values are open; the ones in use today are:
  - kinds: `cli`, `app`, `action`, `service`, `library`, `research`, `catalog`, `template`, `site`
  - themes: `agents`, `dev-workflow`, `knowledge`, `productivity`, `go-toolkit`, `platform`
  - families: `octolab`, `tact`, `sparkle`, `hugs`, `lifeos`
  - statuses: `experimental`, `legacy`
- **README** — open it with `# Name` and a paragraph about the project before the first subheading. The hubs take the title from that heading and the description from that paragraph. For them to get both: the heading is a `#` line, not `<h1>` and not an underlined title, and not a generic word (`Tool`, `Service`, `Module`, `Library`, `Template`, `Project`); the paragraph stands outside a quote, is not set wholly in bold or italics, and is at most 400 characters. A quote, badges and a bold line in the header are fine, but none of them becomes the description.
- **`docs/public/thumb.png`** — PNG, 2400×1260 or 1200×630, at most 2 MiB. Use the same file as the site's `og:image`.
- **`docs/public/icon.svg`** — a square mark, at most 64 KiB, no scripts and no external references.

For every release:

- If the project publishes a GitHub release, title it `<tag> — Slogan.` with a slogan of at most 48 characters, the same as the heading of the release note. The hubs show the slogan as "what is new". A project released by a tag alone needs nothing here.
- Before creating the tag, run `command: check` of every hub action this repository uses and fix what it refuses; read its warnings.
- The release publishes to every hub this repository uses in one run: `cd.yml` calls `.github/workflows/cd.hub.yml` after the release is built. The `check` steps run in CI on every pull request and push to `main`.

Between releases the hubs do not follow this repository: a change of the description, website or topics reaches them only when the project publishes again. To update the cards without a new release, run the `Hubs` workflow (`.github/workflows/cd.hub.yml`) by hand; an empty tag means the latest stable release.
<!-- /hub:presentation -->

<!-- hub:skills v2 -->
### Agent skills

This project's agent skills are published to the skills hub with `octomation/skills-action`: the `skills` job of `.github/workflows/cd.hub.yml` publishes the released tag, the step `Link skills` there gives the other hubs the link to the tool's card, and the `Check skills` step of the CI job `hub-check` checks every pull request. The hub serves the skills as a Claude Code plugin marketplace and shows a card per tool.

- Keep the skill in `skills/<tool>/SKILL.md`, extra skills in `skills/<name>/`; `metadata.version` equals the release tag without `v`, and `metadata.tool-version-range` names the tool versions the skill works with.
- Give every skill `metadata.summary`: one line of at most 160 characters for people, next to the description for agents; and `metadata.platforms` (`macos linux windows`, separated by spaces): the tool's platforms for the main skill, the same or fewer for an extra skill.
- The inputs of the channel (`extra-skills`, `platforms`, `embedded` with `binary`, `mcp`, `guide`) are the same in `Check skills`, `Link skills` and the `skills` job; change them in all three.
- A release that was published keeps its skills: to change them, release a new version. Running `Hubs` by hand with the tag of the current release writes the card again from the repository; with an older tag it adds that version to the history of the hub.
- When `publish` is refused because the hub does not admit the name, its message carries the command for an owner of the hub's organization (`PUB_SKILLS`). Once it has run, rerun the failed job.
<!-- /hub:skills -->

Immutable releases are on for the repository: while a published release
exists its tag can't be moved or deleted, and it gets a release attestation
from GitHub. Deleting the release unlocks the tag, but its name can never be
used again; our own rule is stricter: releases and tags stay.

1. `ci` is green on `main`.
2. Write `docs/content/changelog/vX.Y.Z.md`: the heading
   `# vX.Y.Z — Slogan.` (the slogan at most 48 characters), optionally
   front matter with a one-line `description` of at most 400 characters,
   and what changes for the workflows that call the action. What follows
   the heading becomes the release body, Dependabot quotes it in its pull
   requests, and the announcement takes the slogan and the description.
   Set `version` in `package.json` to `X.Y.Z`: it is the Publisher of every
   commit the action writes, and `cd` refuses a tag it disagrees with.
   `npm test` checks that the label of the picture names the newest note;
   the note and the picture themselves are checked by changelog-action in
   `cd`, before the release. Bring
   the site along: the note's label in `docs/content/changelog/_meta.js`, a
   card on top of `docs/content/changelog/index.mdx` (the previous one
   becomes `STABLE`), the label of `docs/public/thumb.png` (see
   `docs/README.md`), and every pin of the previous version; only old
   notes and changelog cards may keep it:

   ```sh
   grep -rn 'vX\.Y\.W' README.md docs/README.md docs/content docs/components docs/scripts
   ```

   Pages that describe a changed input, output, decision or message change
   with it. Commit it, run the Checks above on this commit, the docs build
   included, and keep the commit local until step 4: on `main`,
   `cd.docs` deploys the site, which would advertise a tag that doesn't exist.
3. Write the tag annotation to a file outside the repository, following the
   previous tag (`git tag -l --format='%(contents)' vX.Y.W`): the heading,
   one or two sentences, lowercase imperative bullets, and
   `Release notes: docs/content/changelog/vX.Y.Z.md`.
4. Tag, and push the note's commit together with the tag; `cd` checks the
   tag (signed and verified by GitHub, on `main`, with the version of
   `package.json`), runs every job of `ci` on it, checks the note and the
   picture with changelog-action (`command: check`, the pin of the
   announcement), publishes the release with the title and the body that
   check gives, and then announces it:

   ```sh
   git tag -s vX.Y.Z -F "$annotation"
   git tag -v vX.Y.Z
   git push --atomic origin main vX.Y.Z
   ```

   For a tag pushed before `cd` existed, or after it failed:
   `gh workflow run cd.yml -f tag=vX.Y.Z`. The release job checks out the
   tag and reads its note; a tag already released is not checked again, so
   a dispatch for v0.1.0, which has no picture, only announces it.
5. `cd` is green: the release job checks that the release is immutable
   and `gh release verify vX.Y.Z` passes, and the `changelog` job has
   written the record of the release into octopot/kamil.samigullin.info
   with octomation/changelog-action. Nobody announces a release by hand.
   Without the organization secrets `OCTOLAB_RELEASER_*` the `changelog`
   job of a tag fails, so a release is never left unannounced in silence;
   a dispatch only warns. If the announcement fails after the release is out, rerun its job alone
   (`gh run rerun <run-id> --failed`), or dispatch `cd` with the tag
   (`gh workflow run cd.yml -f tag=vX.Y.Z`): the announcement then runs
   with the workflow of `main`, and `-f dry-run=true` checks it without
   writing.
6. Move the SHA pin in the projects' workflows (the skill run again, or
   Dependabot), and the SHA pin of the check in the taps. A release that
   changes the card moves the tap first: rewrite its cards with the new
   version, then move its pin, in one commit, so its check passes.

Until `cd` publishes the release, the tag is not locked: if `cd` fails, fix
the cause and dispatch it again, or delete the tag before anyone pins it.
