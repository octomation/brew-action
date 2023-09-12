# Agent guide

This repository is the publisher of the
[octolab/homebrew-tap](https://github.com/octolab/homebrew-tap) tap behind
`brew.octolab.org`: the action that a project's release workflow calls, in
a job of its own after the release, to write the Formula or Cask GoReleaser
left in `dist/homebrew` with the package's catalog record, and the `check`
command that checks a Formula for maintainers. The tap holds the packages
in `Formula/` and `Casks/` and the records in `catalog/`, and builds its
site from them. Read this before changing anything.

## Layout

```text
action.yml                node24 action: inputs, outputs
scripts/action.mjs        the action's entry point: inputs, outputs, step summary
bin/brew-action.mjs       the check command for maintainers (npx)
scripts/cli.mjs           the check command: flags and sources
scripts/package.mjs       the Formula and the Cask: what is read, every rule a package must pass
scripts/publish.mjs       the publication through the GitHub API: gate, release, record, decision, commit, tag
scripts/github.mjs        REST, GraphQL and release assets on fetch
scripts/hub-kit.mjs       the hub contract, vendored byte for byte: never edit it here
tests/                    unit tests, the publication on a fake GitHub, the action and a real GoReleaser run
tests/fixtures/project/   a Go project whose .goreleaser.yml writes a Formula and a Cask with skip_upload
tests/fixtures/dist/      the Formula, the Cask and the checksums GoReleaser v2.20.3 wrote for it
tests/fixtures/tap/       packages of the live tap: maintainer v0.6.2 (GoReleaser), sushi v0.3.1 (by hand)
tests/fixtures/card/      a project's .github/card.json, its icon and preview, and the record they give
tests/fixtures/hub-kit/   the fixtures of the hub contract, vendored byte for byte
docs/                     the site at brew-action.octolab.org: Nextra, see docs/README.md
docs/content/changelog/   the release notes, also the bodies of the GitHub releases
.github/scripts/pages.mjs  the Pages guardrails of cd.docs and doctor
.github/settings.json     the Pages domain, with HTTPS enforced
```

No npm dependencies and no build: the runner runs the sources on its own
Node.js 24, so there is no `dist/` to keep in step. The site in `docs/` has
dependencies of its own, in `docs/package.json`; the action never loads
them. Node 22 or later locally.

The action publishes the file a project hands it and never renders one:
GoReleaser's `brews` (or `homebrew_casks`) with `skip_upload: true` writes
it, the release job uploads `dist/homebrew` as an artifact, and the brew
job, on stable tags only, downloads it and runs the action. A rerun of the
brew job never runs GoReleaser again. The file is read as text, never run;
`docs/content/formula.md` states what is read and every rule, and
`tests/package.test.mjs` pins them on GoReleaser's own output and on
packages of the live tap.

## The hub contract

`scripts/hub-kit.mjs` and `tests/fixtures/hub-kit/` are copies of the one
implementation of the OctoLab hub contract (the gate, the manifest, the
record, the icon and preview checks, the trailers, the tags), identical in
every action and hub; `tests/hub-kit.test.mjs` differs from the master test
only in its import path. Never patch the copies: a change goes to the
master copy and then to every copy at once, and the release plan checks
them by sha256. What the action adds around it:

- **The gate first.** `admitted()` against the tap with `token`, before
  anything else is read: `refused` fails with `refusal()` as the error,
  `forbidden` (401, 403: the token can't read the variables) fails with
  its reason, `unverified` (any other API failure) warns and goes on.
- **One commit.** The package, `catalog/<name>/index.json` and the icon
  and preview that pass their checks, with the trailers `Source:` and
  `Publisher:`; the message is `chore(<name>): publish vX.Y.Z`.
- **The tag.** `releaseTag(name, version)` on that commit, once; it never
  moves. It names publications only: a commit verified by GitHub with the
  publication's headline and trailers (`notPublication()`). A tag on
  anything else fails the run before it writes, and a run with nothing to
  write never tags a commit someone else pushed: it warns.
- **The checksums.** Each `url` is bound to the one `sha256` of its own
  block, and that sum must be the release's checksum of the very file the
  url downloads.
- **The Publisher** is `octomation/brew-action@v` + the `version` of
  `package.json`, whatever ref a workflow pins: `cd` refuses a tag that
  `package.json` disagrees with.

## Checks

```sh
npm test
actionlint
(cd docs && npm ci && TARGET=static SITE_URL=https://brew-action.octolab.org/ npm run build)
```

The end-to-end test needs `goreleaser`, `go` and `git` on `PATH`: it builds
`tests/fixtures/project` with GoReleaser once per run, compares its Formula
and Cask with `tests/fixtures/dist` (the checksums aside: GoReleaser packs
the time into its archives) and publishes both on the fake GitHub; without
GoReleaser it skips, with `CI` set it fails. A GoReleaser release that
changes the Formula shows up there first; refresh the fixture from that
run, and `tests/fixtures/dist/checksums.txt` with its sums.

`ci` runs actionlint, the tests and, on macOS, the check command against
two real releases (octomation/maintainer v0.6.2 and octopot/sushi v0.3.1,
their assets and checksums included) and `brew install` of the maintainer
Formula from a throwaway tap, on every push and pull request, and monthly.
`cd` publishes the release of a version tag after running all of `ci` on
the tag as a reusable workflow; see Releasing. `cd.docs` builds the site on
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
job that needs it; actions pinned to exact patch versions, Node.js, Go and
GoReleaser too; `persist-credentials: false` on every checkout; no `${{ }}`
inside `run:`, values reach the shell through `env:`.

## Versions

A release is a signed tag `vX.Y.Z`, never moved or deleted. Consumers pin the
tag and Dependabot proposes the next one, so tag every change that consumers
should get, and only those. No floating major tag: nothing pins it.

The version describes the contract for the workflows that call the action:
its inputs, outputs, what it writes to the tap and what it accepts. The
series starts at `v0.1.0`: the contract is not stable until it has been
proven in practice, and 1.0.0 is a separate decision.

| Change | Before 1.0 | After 1.0 | Examples |
|:-------|:-----------|:----------|:---------|
| a fix inside; callers change nothing | patch | patch | retry logic, an error message, a fix of a check |
| something new; existing calls work as before | patch | minor | a new optional input or output, a new kind of package |
| callers must change their workflow, or a release that passed before is now refused | minor | major | an input renamed, removed or made required, a new token permission, a stricter rule |

Before 1.0 this is the OctoLab rule: every `0.Y.*` release is compatible, a
breaking change is the next minor. A new action version rewrites the
record of the next publication, and of a rerun: its `publisher` changes.

## Releasing

Immutable releases are on for the repository: while a published release
exists its tag can't be moved or deleted, and it gets a release attestation
from GitHub. Deleting the release unlocks the tag, but its name can never be
used again; our own rule is stricter: releases and tags stay.

1. `ci` is green on `main`.
2. Write `docs/content/changelog/vX.Y.Z.md`: a heading `# vX.Y.Z — Slogan.`
   and what changes for the workflows that call the action, with no front
   matter: `cd` reads its first line. It becomes the release body, and
   Dependabot quotes it in its pull requests. Set `version` in
   `package.json` to `X.Y.Z`: it is the Publisher of every commit the
   action writes, and `cd` refuses a tag it disagrees with. Bring the site
   along: the note's label in `docs/content/changelog/_meta.js`, a card on
   top of `docs/content/changelog/index.mdx` (the previous one becomes
   `STABLE`), the label of `docs/public/og.png` (see `docs/README.md`), and
   every pin of the previous version; only old notes and changelog cards
   may keep it:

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
   tag (signed and verified by GitHub, on `main`, with its note and the
   version of `package.json`), runs every job of `ci` on it and publishes
   the release, with the note's heading as the title and the rest as the
   body:

   ```sh
   git tag -s vX.Y.Z -F "$annotation"
   git tag -v vX.Y.Z
   git push --atomic origin main vX.Y.Z
   ```

   For a tag pushed before `cd` existed, or after it failed:
   `gh workflow run cd.yml -f tag=vX.Y.Z`.
5. `cd` is green: its last step checks that the release is immutable and
   `gh release verify vX.Y.Z` passes.
6. Update the pin in the projects' workflows, or let Dependabot do it.
7. Add a row for "Latest contributions" in the
   [kamilsk/kamilsk](https://github.com/kamilsk/kamilsk) profile README, in
   the checkout `~/Development/public/kamilsk/kamilsk`, as octopot/indexit's
   AGENTS.md shows: newest first, one row per release day, the reference
   label `oba` + version digits (`oba010` for v0.1.0), and a short phrase on what
   the projects get. Another project released the same day keeps its row
   under the date's first one, with `↳` in place of the date. Stage it and
   hand over its `git contrib` with a message that tells the release:

   ```text
   chore: add brew-action vX.Y.Z to contribution log

   Announce vX.Y.Z, "Slogan.": what the user gets from the release, in one
   or two sentences of the note's scope, wrapped at 72 columns.

   Other changes of the table, if any, such as a row grouped under its date.

   Release notes: https://github.com/octomation/brew-action/releases/tag/vX.Y.Z
   ```

Until `cd` publishes the release, the tag is not locked: if `cd` fails, fix
the cause and dispatch it again, or delete the tag before anyone pins it.
