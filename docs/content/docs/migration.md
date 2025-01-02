---
title: From v0.1.0
description: Move a project and a tap from brew-action v0.1.0 to v0.2.0 — the record of schema 2 and its history, the card from the repository instead of .github/card.json, PUB_BREW, cd.hub.yml called by the release with check in CI, the input tag instead of source-tag, and the tap filled once by describe.
---

# From v0.1.0

v0.2.0 changes what a workflow passes, how the tap admits a project and
what the record holds. The tap reads both forms of the record while it
moves, so the tap moves first and the projects follow, each at its next
release.

Since v0.2.4 the record is the card of contract 1 of Hugs, and nothing
reads the record of v0.1.0 any more: a tap still on v0.1.0 moves straight
to v0.2.4, adds `hugs.json` at its root
(`{"schema": 1, "type": "brew", "site": "https://<host>"}`), fills itself
once with `describe` of v0.2.4 (step 4), and only then moves the pin of
its check. A tap on v0.2.0 to v0.2.3 moves as its projects publish again,
or by `describe`: see
[the record](/record/#from-brew-action-v023).

## What changes

| | v0.1.0 | v0.2.0 |
|:--|:--|:--|
| The tap | `octolab/homebrew-tap` by default | `catalog-repository`, required |
| The gate | a variable per package, `PUB_<NAME>` = `<name>=<owner/repo>` | one organization variable, `PUB_BREW`, name to repository id, and since v0.3.0 repository id to `owner/repo`; it fails closed |
| The card | `.github/card.json` at the tag, with its icon and preview | the repository: description, homepage, topics `kind--…`, README, `docs/public/thumb.png`, `docs/public/icon.svg`, the release's name |
| The record | `"schema": 1`, with `icon.svg` and `og.png` | `"schema": 2`, profile `published` or `derived`, with `thumb.png`, `icon.svg` and `neighbors`; a file per version in `history/<name>/` |
| The commands | publish | `check`, `publish`, `link` |
| The tag input | `source-tag` | `tag`; empty is the latest stable release |
| A prerelease | refused | `skip`, green |
| The workflows | a brew job in the release workflow | the job `hub` of the release workflow calls `cd.hub.yml`; `hub-check` in CI, or `ci.hub.yml` |
| Bringing a card up to date | — | publish again: `cd.hub.yml` by hand |
| The maintainer's check | `check --formula FILE [--release] [--card FILE]` | `check [--name NAME] [--formula FILE]` for the card, `check --release` for the package |

## The tap, first

1. **`PUB_BREW`.** The owner of the organization creates the variable,
   shared with the tap alone, with a pair for every repository that
   publishes, in the form of the current version:
   `{"123456789": "owner/tool"}`, the id from
   `gh api repos/owner/tool -q .id`; one key admits every package of the
   repository. The variables `PUB_<NAME>` admit
   nothing any more and can go once every project has moved.
2. **The App.** The Releaser App needs the repository permission
   **Variables: read** on the tap, besides Contents: write; the owner
   accepts it on the installation.
3. **The check.** The tap's build checks the records and their history
   with the action at the tag it pins:

   ```bash
   node <brew-action>/scripts/catalog-check.mjs .
   ```

   v0.2.0 to v0.2.2 accept a record of v0.1.0 as it is, so the tap passes
   before anything is rewritten; v0.2.3 and later refuse it, so the first
   filling comes before the move of the pin.
4. **The first filling.** Once, locally, on a working copy of the tap:
   [`describe`](/describe/) replaces every record of v0.1.0 with a
   derived card and removes its `og.png`, writes a derived
   record for every package without one, with the neighbours of the other
   hubs' link files, and the history of the versions the tap has held.
   Commit the result as a change of the tap. Nothing runs it again: a
   project publishes again to bring its record up to date.

## A project, at its next release

1. **The admission.** The id of its repository is a key of `PUB_BREW`. Without it, the first `publish` fails with the command
   that adds it.
2. **The card.** Set the description of the repository to
   `<emoji> <what it is>.` and an https homepage, add the topics
   `kind--…` and `theme--…`, open the README with `# Name` and a
   paragraph, add `docs/public/thumb.png` and `docs/public/icon.svg`, and
   name releases `<tag> — Slogan.`. Then delete `.github/card.json`, its
   icon and its preview: nothing reads them. An `og.png` of 1733×908 is
   not a `thumb.png`: render the picture at 2400×1260 or 1200×630.
3. **The workflows.** Replace the brew job of the release workflow with
   the job `hub`, which calls `.github/workflows/cd.hub.yml` from
   [the quick start](/quick-start/#4-add-cdhubyml):

   ```yaml
     hub:
       needs: [ release ]
       if: ${{ !cancelled() && needs.release.result == 'success' && startsWith(github.ref, 'refs/tags/') }}
       uses: ./.github/workflows/cd.hub.yml
       with:
         tag: ${{ github.ref_name }}
       secrets: inherit
   ```

   The step that keeps `dist/homebrew` as the artifact `homebrew` stays.
   `cd.hub.yml` names the tap, `catalog-repository: octolab/homebrew-tap`,
   passes the tag as `tag` (it was `source-tag`) and the links of the
   other hubs as `links`, and only what the repository can't tell:
   `service-open`, and `service-url` when `caveats` do not name the
   address. Add the job `hub-check` to the CI, or `ci.hub.yml`.
4. **The check.** Open the pull request: `hub-check` runs `check` on it,
   and fails on what would be a form error of the card. Fix it before the
   tag.

The skill [`skills/brew-action`](/quick-start/#the-skill-does-most-of-it)
does steps 2 to 4 in the project's checkout: it puts the blocks into
`AGENTS.md`, adds the workflows with `scripts/workflows.mjs`, renames
`source-tag` to `tag` in any step of brew-action, removes the `brew.yml`
an earlier version of the skill added, and runs the check.

The first publication with v0.2.0 replaces the derived record with a
published one, in the same commit as the Formula and the file of its
version. A project still on v0.1.0 asks the old gate, `PUB_<NAME>`, while
those variables exist, and writes no history file; the check of the tap
warns about it until the project publishes on v0.2.0. Move it before the
variables go.
