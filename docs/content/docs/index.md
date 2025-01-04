---
title: Get started
description: Publish the Formula of a GoReleaser release to a Homebrew tap such as octolab/homebrew-tap with brew-action, step by step — the GoReleaser setting, the card from the repository, the gate and the secrets, cd.hub.yml and the job that calls it, the check in CI, and the first release.
---

# Get started

A project releases with GoReleaser in its own repository; the tap
[octolab/homebrew-tap](https://github.com/octolab/homebrew-tap) holds what
`brew` reads. brew-action is the job in between: after the release, it
checks the Formula GoReleaser wrote and commits it to the tap the job
names, with the package's record built from the repository. The steps
below publish to octolab/homebrew-tap; another tap takes its own name in
the same places. Six steps get a project there.

## The skill does most of it

`skills/brew-action/` is an agent skill that connects a project: it puts
the hub blocks into the project's `AGENTS.md`, adds the workflows of steps
4 and 5 with `scripts/workflows.mjs --catalog <owner/name> --name <name>`,
names what the owner of the tap does and runs the check of step 6. It asks
for the tap once and reads it back from its areas on a later run.
The skills hub serves it as a plugin once a release of the action
publishes it there; until then copy it from a tag:

```bash
gh api repos/octomation/brew-action/tarball/v0.5.0 | tar -xz --strip-components=2 --wildcards '*/skills/brew-action'
```

The steps below are what it does, and what it leaves to you.

## 1. Let GoReleaser keep the Formula

In `.goreleaser.yml`, `brews` writes the Formula and no longer pushes it:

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

- `skip_upload: true` replaces `skip_upload: auto`: GoReleaser writes
  `dist/homebrew/Formula/tool.rb` for every run and pushes nothing.
- `repository` stays: without its `name` GoReleaser skips the Formula
  altogether. Its `token` and `commit_author` go, and so does the
  `HOMEBREW_TAP_TOKEN` of the release step.
- `directory: Formula` puts the file under `dist/homebrew/Formula/`.
- A service: a `service do` block, and its address
  `http://<name>.localhost:<port>/` in `caveats`; the record takes it from
  there.

A Cask works the same way: `homebrew_casks` with `skip_upload: true` writes
`dist/homebrew/Casks/<name>.rb`, and the job passes it as `cask`.

## 2. Describe the project

The tap shows a card for each package, and the action builds it from the
repository, not from a file of its own:

- the description of the repository, `<emoji> <what it is>.`, and an
  https homepage:

  ```bash-template
  gh repo edit owner/tool --description "🧰 What the tool does." --homepage https://tool.octolab.org/
  ```

- the topics `kind--…` and `theme--…`, such as `kind--cli` and
  `theme--dev-workflow`, and `family--…` and `status--…` where they apply;
- a `README.md` that opens with `# Name` and a paragraph saying what it
  is;
- `docs/public/thumb.png`, a PNG of 2400×1260 or 1200×630 of at most
  2 MiB, the `og:image` of the project's site too, and
  `docs/public/icon.svg`, an SVG of at most 64 KiB;
- releases titled `<tag> — Slogan.`, such as `v1.2.3 — Room to breathe.`.

A project can also declare a [series and guides](/record/#series-and-guides).
Upgrade both readers in the tap first. Run `check` to see the card and
fix any invalid declarations before publishing.

## 3. Admit the project in GitHub

The tap admits a repository with one organization variable, `PUB_BREW`:
a JSON object of repository id to `owner/repo`, such as
`{"123456789": "owner/tool"}`, shared with the tap alone. One key admits
every Formula and Cask of the repository. The owner of octolab adds the
pair: the command reads the variable, adds the id of the repository with
its `owner/repo`, writes it back and reads it again:

```bash-template
id="$(gh api repos/owner/tool -q .id)" \
  && v="$(gh variable get PUB_BREW --org octolab)" \
  && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r owner/tool 'if type == "object" and (keys | all(test("^[1-9][0-9]*$"))) and all(.[]; type == "string") then . + {($id): $r} else error("PUB_BREW is not in the form {\"<repository id>\": \"owner/repo\"}") end')" \
  && gh api -X PATCH orgs/octolab/actions/variables/PUB_BREW -f value="$v" >/dev/null \
  && gh variable get PUB_BREW --org octolab | jq -e --arg id "$id" '.[$id] != null'
```

Skip it and the first `publish` fails with this command in its error,
written for the project and the tap. For a tap without `PUB_BREW` yet, the
error names the command that shares an existing variable with the tap and
the one that creates it with the first repository; the latter never
overwrites a variable the organization has. Nothing is written until the
key is there, and a renamed or moved repository keeps its id. The name
of the package is the tap's to judge, not the gate's: a name another
repository holds in the tap is refused. See [the gate](/publish/#the-gate).

The tap itself carries `hugs.json` at its root, the configuration of a
showcase of Hugs: `{"schema": 1, "type": "brew", "site": "https://<host>"}`.
`publish` reads it before anything else and refuses a tap without it, of
another type, or that takes a contract older than 1.

The workflow also needs the secrets of the OctoLab Releaser App,
`OCTOLAB_RELEASER_CLIENT_ID` and `OCTOLAB_RELEASER_KEY`, as organization or
repository secrets, and the App installed on octolab/homebrew-tap with the
repository permissions **Contents: write** and **Variables: read**. The
token step asks for no `permission-*` input, so that the token inherits
both: a token that can't read the variable fails the job.

## 4. Add cd.hub.yml

`.github/workflows/cd.hub.yml` publishes to every hub the project is
connected to. Its skeleton is shared by the skills of the hub actions;
each skill puts only its own areas between the `# hub:` markers, in the
order of the channels, and never touches text outside them. The skill
writes it from the
[skeleton](https://github.com/octomation/brew-action/blob/v0.5.0/skills/brew-action/templates/cd.hub.yml)
and puts the tap's areas into it;
[the result for a new project](https://github.com/octomation/brew-action/blob/v0.5.0/tests/fixtures/skill/new/out/.github/workflows/cd.hub.yml)
is a fixture the tests compare with the skill's output. It has three jobs:

- **tag**: the tag of the call, or of the run by hand; empty, the latest
  stable `vX.Y.Z` of the repository;
- **links**: checks out the tag and runs the `link` step of every hub,
  each with `continue-on-error`: what the tap tells the other hubs about
  the package, and they about theirs. A step that fails or gives nothing
  stops no publication. The job merges the link files into one list,
  `jq -c -s '.'` over `.hub-links/*.json` (none: `[]`; a broken file fails the step), its output `links`;

  ```yaml
        # hub:link:brew v1
        - name: Link brew
          continue-on-error: true
          uses: octomation/brew-action@v0.5.0
          with:
            command: link
            tag: ${{ needs.tag.outputs.tag }}
            link-file: .hub-links/brew.json
            catalog-repository: octolab/homebrew-tap
            name: tool
            formula: dist/homebrew/Formula/tool.rb
        # /hub:link:brew
  ```

- **brew**: checks out the tag, downloads the artifact `homebrew` of the
  release run (a run by hand has none, and `publish` takes the file of the
  same version from the tap), mints the tap token and publishes, with the
  links of the other hubs:

  ```yaml
        - uses: octomation/brew-action@v0.5.0
          with:
            command: publish
            tag: ${{ needs.tag.outputs.tag }}
            links: ${{ needs.links.outputs.links }}
            token: ${{ steps.token.outputs.token }}
            catalog-repository: octolab/homebrew-tap
            name: tool
            formula: dist/homebrew/Formula/tool.rb
            # cask: dist/homebrew/Casks/tool.rb  # a Cask instead
            # service-open: tool service open    # when the address alone shows nothing
  ```

  The token step before it mints the token of the tap with `owner:
  octolab` and `repositories: homebrew-tap`.

Inputs are only for what the repository can't tell: `service-open` when
the service's address alone shows nothing, `service-url` when `caveats`
do not name the address. `catalog-repository` names the tap and has no
default: the action knows no tap of its own. Every `uses:` is pinned by its commit SHA with the version in a
comment, `@<sha> # vX.Y.Z`; the skill resolves brew-action's tag to its
commit; the snippets here show the version.

## 5. Call it from the release workflow

Right after GoReleaser, in the release job, keep `dist/homebrew` of a
stable tag as an artifact:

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

and after the release job, call `cd.hub.yml` in the same run, whose
artifact it downloads:

```yaml
  hub:
    needs: [ release ]
    if: ${{ !cancelled() && needs.release.result == 'success' && startsWith(github.ref, 'refs/tags/') }}
    uses: ./.github/workflows/cd.hub.yml
    with:
      tag: ${{ github.ref_name }}
    secrets: inherit
```

The condition on the ref keeps a run of the release workflow on a branch
(a snapshot) from publishing. A project without a release workflow, such
as a library released by its tags, gets a minimal
[`cd.yml`](https://github.com/octomation/brew-action/blob/v0.5.0/skills/brew-action/templates/cd.yml):
a job `release` creates the GitHub release of the tag from its annotation
when there is none, then the job `hub` runs. A failed publication is a job of its own: rerun
only it; GoReleaser does not run again, and the links are not computed
again.

The publish job runs on another machine: the artifact carries the Formula
there. It needs no Go and no Ruby: it reads the repository, the release,
the commit of the tag and the files at the tag through the API. A Formula
from another GoReleaser run of the tag is refused, since its archives
carry other checksums.

A job that announces the release (a notice to a chat, the installer's
site) lists `hub` in its `needs`: `brew install` works once the Formula
is in the tap.

## 6. Check in CI, then release

The CI checks the card on every pull request and push to `main`: the job
`hub-check` in the project's CI workflow, or
[`ci.hub.yml`](https://github.com/octomation/brew-action/blob/v0.5.0/skills/brew-action/templates/ci.hub.yml)
when the project has none, with a step per hub:

```yaml
      # hub:check:brew v1
      - name: Check brew
        if: ${{ !cancelled() }}
        uses: octomation/brew-action@v0.5.0
        with:
          command: check
          event-file: ${{ github.event_path }}
          name: tool
      # /hub:check:brew
```

It makes zero network calls, prints the card, and fails on what would be a
form error of the record, so it is fixed before the tag. The same check
runs on your machine:

```bash
gh api repos/<owner>/<repo> | npx --yes github:octomation/brew-action#v0.5.0 check --repository-file - --name tool
```

See [Check before a tag](/check-command/). Then tag and push as usual. The
release job publishes the release and uploads the Formula; the brew job
writes `Formula/tool.rb`, `catalog/tool/` and `history/tool/v1.2.3.json`
to the tap in one commit, `chore(tool): publish v1.2.3`, and tags it
`tool--v1.2.3`. Its step summary says what it did:

| Package | Release | Decision | Tag |
|:--|:--|:--|:--|
| Formula/tool.rb | v1.2.3 | publish | tool--v1.2.3 |

A rerun of the job is safe: the same files write nothing. A prerelease tag
is a `skip`: the job stays green and writes nothing. To bring the card up
to date without a release, [publish again](/publish/#publish-again):
**Actions → Hubs → Run workflow**, with the tag or empty for the latest.
