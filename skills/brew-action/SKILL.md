---
name: brew-action
description: Connect a project to a Homebrew tap of Hugs through octomation/brew-action, and take a package out of it. Puts the hub blocks into the project's AGENTS.md (the common block on how the hubs present a project and the block of the tap), puts the tap's areas into the shared hub workflow cd.hub.yml, the job hub into the release workflow and the check into CI, migrates the layout of the earlier skill, names what the owner of the tap has to do (PUB_BREW), and runs the check to show what the project lacks for a full card. Revokes a package from the tap on the owner's request. Use when a project should be installable with brew install from the tap, when its brew setup or its AGENTS.md section on releases needs to follow the tap, or when a package must leave the tap.
metadata:
  tool: brew-action
  version: "0.5.0"
  tool-version-range: ">=0.5.0 <0.6.0"
  summary: "Connects a project to a Homebrew tap of Hugs: AGENTS.md blocks, cd.hub.yml, the release and CI jobs, a check of the card; revokes a package."
  platforms: "macos linux"
---

# Connect a project to the Homebrew tap

The tap keeps a card for every package, the facts of contract 1 of Hugs built from the repository itself: its description, website, topics, README, `docs/public/thumb.png`, `docs/public/icon.svg`, the release, the package file, and the links the other showcases give about the project. The site of the tap (Hugs) makes the page and the commands from them. This skill prepares a project for it; the user names the tap (`owner/name`), the skill knows none of its own. It works in the project's checkout and writes nothing to GitHub; only the revocation (section 7) writes, on the owner's request.

`<skill>` below is the directory of this file. The skill keeps only its version, v0.5.0. `workflows.mjs` resolves the tag to its commit (`git ls-remote`, an annotated tag peeled) and pins the action to the commit of that tag, with the version in a comment (`@<sha> # v0.5.0`); without the network or the tag it pins `@v0.5.0 # pin: sha after release` (the mark on the same line), says so, and the next run with the network pins the SHA.

## 1. AGENTS.md

```sh
node <skill>/scripts/agents.mjs AGENTS.md
```

It puts two blocks into the section of AGENTS.md about releases: the common block `hub:presentation` (the same in every hub action's skill, word for word) and the tap's block `hub:brew`. Without such a section it adds `## Before a release` at the end and says so. Blocks already there stay where they are; a block of any other version is replaced with the current one and named (`replaced hub:brew v3 with hub:brew v1`), a block of the same version edited by hand is replaced and its diff printed. The blocks of contract 1 start again at `v1`, so the `hub:brew v3` and `hub:presentation v2` an earlier skill wrote are replaced too. A second run changes nothing, and the skills of the other hubs, in any order, give the same file.

Text outside the markers changes in one way only: every `og.png` on a line outside the blocks, fenced code included, becomes `thumb.png`, and the diff is printed. What else contradicts `thumb.png` there (a size such as `1733×908`, the geometry of an `assert`) is named, not edited: the image and its measurements are the owner's to redo. It writes nothing, names the line and exits 2 (`--check`: 1) when the file has a fenced code block that never closes, a carriage return (CRLF line breaks), a `hub:` marker without its pair, or one block twice: fix that first. `--check` prints what would change and exits 1 if anything would.

Show the user the notes it prints.

## 2. The workflows

1. GoReleaser writes the package file without touching the tap. In `.goreleaser.yml`, `brews` (or `homebrew_casks`) with `skip_upload: true`; `repository` stays, or GoReleaser skips the file. A service: `service:` of the `brews` entry (the Formula's `service do` block), and its address `http://<name>.localhost:<port>/` in `caveats`.
2. Run:

   ```sh
   node <skill>/scripts/workflows.mjs --catalog <owner/name> --name <name> [--cask] [--package dist/homebrew/…/<name>.rb] \
     [--service-url http://<name>.localhost:<port>/] [--service-open '<binary> service open']
   ```

   `--catalog` is the tap, `--name` the package in it; a second run takes both from the areas already there.

   It puts, each part only when missing, and a second run changes nothing:
   - `.github/workflows/cd.hub.yml`, the one workflow of every hub, from its skeleton (`<skill>/templates/cd.hub.yml`), with the tap's areas `hub:link:brew` and `hub:publish:brew`. Other hubs' areas stay; ours goes in alphabetical order of the channel. The step of `hub:link:brew` writes the link to `.hub-links/brew.json`; the job `links` merges the files into one list, `jq -s . .hub-links/*.json`, the input `links` of every `publish`. A skeleton that still merges them into an object, or into a list that hides a broken file, is moved to the skeleton's step; a merge the skill does not know stops it with the line to fix. The token step of `hub:publish:brew` asks for the tap the user named. The workflow runs from the release, or by hand with a tag (section 5).
   - the job `hub` in the release workflow (the one run by pushed tags), after the job that releases: `needs:` it, `uses: ./.github/workflows/cd.hub.yml` with the tag. Without a release workflow it writes the minimal `cd.yml`, the same in every hub action's skill: a job `release` that creates the GitHub release of the tag from its annotation when there is none (`gh release create --verify-tag --notes-from-tag`), then the job `hub` with `needs: [ release ]`. A run by hand with an empty tag takes the latest stable release, so a project tagged without a release could never publish again.
   - the job `hub-check` with the area `hub:check:brew` in the workflow run on pull requests, or `ci.hub.yml` when there is none.
   - the earlier skill's layout migrated, once the job `hub` is in place: its `brew.yml` removed with the job that calls it (`needs:` then names `hub`), and the input `source-tag` of a brew-action step rewritten as `tag`, the step moved to the skill's pin with it. A workflow on v0.2.0 or later with `source-tag` publishes the latest stable release instead of its own: the rename is incompatible. When the job that releases is not found for sure, the earlier layout stays as it is, since it is what still publishes.

   In the action's own repository (`action.yml` at the root, the origin `octomation/brew-action`; `--repository` names it otherwise) the tap's areas call the action as `uses: ./`: a commit can't pin itself, and `./` is the code of the release commit. The other hubs' areas stay pinned by sha.

   When it can't tell which job releases, or the job keeps no artifact `homebrew`, it prints what to add by hand: right after GoReleaser, the step that keeps `dist/homebrew` as the artifact `homebrew`, on stable tags only. It refuses with exit 2 and writes nothing when a hub marker has no pair or an area is there twice. `--check` prints and exits 1 if anything would change. Run `actionlint` after it.
3. Inputs only for what is specific: `service-open` when the address alone shows nothing; `service-url` when `caveats` do not name the address. Nothing else: the card comes from the repository, and the neighbours from the other hubs' `link` steps.

## 3. What the owner of the tap does

The tap publishes only for a repository its organization variable `PUB_BREW` admits: `{"<repository id>": "owner/repo"}`, one key a repository, whatever Formulae and Casks it publishes. Tell the user that an owner of the tap's organization adds the repository once; the first refused `publish` prints the exact command. The value names the repository for people; only the id decides, so a renamed repository stays admitted. Which repository a name belongs to is the tap's own rule, its `ownership.yml`, one line per name: the first publication claims the name, a maintainer may reserve one, and a name another repository's line holds is refused by `publish` before any write, even when both are admitted. A gate of the earlier form, names to ids, refuses every publication with this version; no value is valid for both, so the owner rewrites it together with moving every publisher to this version (the release note of v0.3.0 gives the rewrite). `cd.hub.yml` also needs the organization secrets `OCTOLAB_RELEASER_CLIENT_ID` and `OCTOLAB_RELEASER_KEY`; without them `publish` warns and writes nothing.

The tap takes the records of v0.2.4 only when its `hugs.json` says it is a tap of contract 1 or later (`{"schema": 1, "type": "brew", "site": "https://<host>"}`); `publish` refuses any other tap before it writes. The cards the action wrote before v0.2.4 are of the former contract: the check of the tap names each, and a project publishes again with v0.2.4, or `describe` writes a derived card in its place. The projects bump the pin and run the skill again: the areas change with it.

## 4. The check

```sh
gh api repos/<owner>/<repo> | npx -y github:octomation/brew-action#v0.5.0 check --repository-file - --name <name> [--formula dist/homebrew/Formula/<name>.rb]
```

`check` makes zero network calls: it reads the repository's metadata and topics from `--repository-file` (or `--event-file` in CI, where `hub-check` passes `event-file: ${{ github.event_path }}`) and reads `README.md`, `docs/public/` and `.github/hugs.json` from the working copy, then prints the card as the tap would get it, the axes it read, what refuses it and the warnings. Package facts come only from `--formula` or `--cask`; without either, they are `null` and `package-checked` is `false`. Show the user what the card lacks, field by field, and which step of the common block fixes it: the description line, the website, the topics `kind--…`, `theme--…`, `family--…` (one value each; a value the tap's dictionaries do not know yet is named, not refused), the README header, `thumb.png`, `icon.svg`. A refusal must be fixed before the next tag; warnings are for the user to decide. The same check runs in the job `hub-check` on every pull request. If the project's releases are tagged without a pull request, tell the user that `check` is then theirs to run before every tag, in the working copy of the release commit. A `thumb.png` must have the exact size: an existing `og.png` of another size cannot just be renamed.

## 5. Publishing again

Between releases the tap does not follow the repository. To bring a card up to date without a release (a new description, topics, website, or the neighbours), run the `Hubs` workflow (`cd.hub.yml`) by hand with the tag, or with an empty tag for the latest stable release. The run checks the tag out; it has no artifact, so `publish` takes the package file of that version from the tap. A file of the same version with other content is refused. Only the record changes, where the data changed; a run with nothing new writes nothing (`decision: unchanged`). The tap's tag `<name>--vX.Y.Z` is set once and never moves. A tag older than the tap's writes only its entry in `history/<name>/` (`decision: history`). A prerelease tag, or a tag whose GitHub release is a draft or a prerelease: `publish` ends with `decision: skip`, a green step and nothing written, and `link` gives no link (`decision: none`).

## 6. Promises and trade-offs

Say them to the user when they matter:

1. The tap does not follow the repository: a change of the description, topics, website, archived flag, name or release text reaches the card only when the project publishes again (the `Hubs` workflow by hand, an empty tag for the latest stable release).
2. What the record says about the neighbours is what the publisher passed at the time of publishing; it may differ from the neighbour's catalog (a publish failed there, the neighbour was revoked). Publishing again fixes it.
3. No data about a neighbour, no neighbour block: a missing link is not an error for the record, the build or the publish.
4. A revoked package disappears from the catalog; what was already installed is revoked by Homebrew's own means (`disable!`).
5. The App token of the publish step is minted without `permission-*` and gets all the permissions of the App installation: it needs them to read the admission variable `PUB_BREW`. The risk is accepted: every publisher is in the owner's own organizations.

## 7. Revoke

Only when the owner asks. Under the owner's `gh` login and git credentials for the tap:

```sh
node <skill>/scripts/revoke.mjs <name>... --catalog <owner/name> --reason <text> [--hub <dir>] [--dry-run] [--no-push] [--org <org>]
```

The names are positional, at least one; `--catalog` (the tap) and `--reason` are required. `PUB_BREW` is the variable of the organization that owns the tap, `--org` another one. `--hub` is a local clone of the tap; without it the script clones the tap into a temporary directory. `--dry-run` prints the plan (the files removed, the commit message) and writes nothing; without it the script acts. `--no-push` commits locally and does not push.

The tap's own option: `--package <dir>`, a checkout of `octomation/brew-action` at the version the tap pins: its check of the tap runs before the push. Inside that checkout (`skills/brew-action/`) the skill finds it by itself; a skill installed on its own does not, and the script stops before it changes anything.

In this order, each step skipped when it is done already, so a second run finishes an interrupted one (the uncommitted changes it left to these names are taken as they are; any other change in the clone stops it): in the clone of the tap one commit removes `catalog/<name>/` and `history/<name>/` and puts `disable! date: "<today>", because: "revoked: <reason>"` into the package file, which stays; the check of the tap runs before the push. The message names what is revoked and why: the commit is the audit. The sign `disable!` or `deprecate!` with a `because:` that starts with `revoked` hides the package from the catalog; neither `describe` nor the check of the tap takes it for a package without a record. Neighbours' records keep their links to it until their next publication.

The revocation holds without the gate: `publish` refuses to write over a package file with the sign, so the revoked package does not come back by its next release. The script never changes `PUB_BREW`: the variable admits repositories, not packages, and the repository of a revoked package, if admitted, stays admitted. For the repository of each name (its card or history, in the clone or in the tap's git history) it prints the command that takes the repository's key out of `PUB_BREW`, and does not run it. Tell the user that removing the key is the owner's separate decision, needs `admin:org`, and stops every package of that repository, not only the revoked one. The script does not change the tap's `ownership.yml` either: a revocation does not free the name, its line stays with the repository; only removing the line, a maintainer's commit, frees it.

## Delivery

The skill ships in the repository of the action, `skills/brew-action/`, self-contained: the scripts, the blocks and the templates of the workflows are next to this file, and nothing else is needed but Node.js 22 or later. The skills hub serves it as a plugin once the action's release publishes it there; until then copy it from a tag:

```sh
mkdir -p ~/.claude/skills && curl -sSfL https://github.com/octomation/brew-action/archive/refs/tags/v0.5.0.tar.gz | tar -xz -C ~/.claude/skills --strip-components=2 brew-action-0.5.0/skills/brew-action
```
