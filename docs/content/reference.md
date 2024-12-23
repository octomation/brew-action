---
title: Inputs and outputs
description: The reference of brew-action — the three commands, every input and output, the decisions, the step summary, the exit codes, the commits, the record, the history, the tag, the tokens and the pins.
---

# Inputs and outputs

```yaml
- uses: octomation/brew-action@v0.2.3
  with:
    command: publish
    tag: ${{ needs.tag.outputs.tag }}
    links: ${{ needs.links.outputs.links }}
    token: ${{ steps.token.outputs.token }}
    catalog-repository: octolab/homebrew-tap
    name: tool
    formula: dist/homebrew/Formula/tool.rb
```

One action, three commands, chosen by the input `command`:

| Command | Where it runs | What it does |
|:--|:--|:--|
| `check` | the project's CI, on every pull request and push to `main` | prints the card the tap would get from the working copy, the axes as read, what refuses it and the warnings; writes nothing |
| `publish` | `cd.hub.yml`, after a stable release or by hand | the package file, its record and the file of its version in one commit to the tap, tagged `<name>--vX.Y.Z` |
| `link` | `cd.hub.yml`, before the publications | the link the other hubs keep about the package; reads no tap and writes nothing to it |

[What publish does](/publish/) and [Check before a tag](/check-command/)
describe them. `describe` is no command of the action: it
[fills a tap once](/describe/), locally, with the command line of the
package.

## Inputs

| Input | Commands | Default | |
|:------|:---------|:--------|:--|
| `command` | | `publish` | `check`, `publish` or `link` |
| `catalog-repository` | all | required | the tap, `owner/name`, e.g. `octolab/homebrew-tap`; there is no default tap |
| `token` | `publish`; `check` optionally | | token of the tap, minted without `permission-*` inputs: it writes the commit and the tag (Contents: write) and reads `PUB_BREW`, the organization variable shared with the tap (Variables: read). `check` with a token also asks the gate |
| `formula` | `publish`, `link`: one of the two; `check` optionally | | path of the Formula, relative to the workspace, e.g. `dist/homebrew/Formula/<name>.rb`. `publish` reads it when the artifact is there, else takes the tap's file of the version; `link` reads only its path, for the kind and the name; `check` compares the declared kind with it, else with the tap's file of the name |
| `cask` | like `formula` | | path of the Cask, e.g. `dist/homebrew/Casks/<name>.rb` |
| `name` | all | file name | the package's name: `Formula/<name>.rb` or `Casks/<name>.rb`, `catalog/<name>/`, `history/<name>/`, the key in `PUB_BREW`, the tag `<name>--vX.Y.Z`; one kebab-case word of at most 100 characters |
| `tag` | `publish`, `link` | | the released tag, `vX.Y.Z`, of the workflow's repository. Empty: the latest stable `vX.Y.Z` release, neither a draft nor a prerelease (a run by hand). Replaces `source-tag` of v0.1.0 |
| `links` | `publish` | | the output `links` of the job `links` of `cd.hub.yml`, `{ "<channel>": <link> }`; the record keeps the declared neighbours as `neighbors`, by the rules of [the record](/record/). Empty, not JSON or not an object: no `neighbors`, a warning |
| `link-file` | `link` | | the file to write the link to, e.g. `.hub-links/brew.json`; no file when there is no link |
| `service-url` | `publish`, `check`, `link` | | the address of the local service, `http://<name>.localhost:<port>/`, when the `caveats` of the Formula do not name it; it overrides the one in `caveats`. A Formula with a `service do` block only |
| `service-open` | `publish`, `check` | | the command that opens the service when its plain address shows nothing, e.g. `maintainer service open`; a Formula with a `service do` block only |
| `github-token` | all | `github.token` | token that reads the source repository: its metadata and topics, the release, its checksums, the commit of the tag, and `README.md` and `docs/public/` at the tag |
| `dry-run` | `publish` | `false` | decide and log every change, write nothing and tag nothing |

An input a command does not take is a usage error: `check` takes no
`tag`, `links`, `link-file` or `dry-run`, `publish` no `link-file`, and
`link` no `links`, `dry-run` or `service-open`. `source-tag` is no input
any more: the action does not read it, GitHub warns
`Unexpected input(s) 'source-tag'`, and the skill rewrites it to `tag`.
Nothing describes the card: no input sets the description,
the picture or the release note. They come from the repository; see
[the record](/record/#what-a-project-provides).

## Outputs

| Output | Commands | |
|:-------|:---------|:--|
| `decision` | all | `publish`: `publish` (the run wrote, or in a dry run would write), `history` (a tag older than the tap's package: the file of its version only), `unchanged` (a publish again with nothing changed: no commit) or `skip` (a prerelease tag, or a release marked a draft or a prerelease: nothing to do). `check`: `pass` or `refuse` (a refusal fails the step). `link`: `link` or `none` |
| `changed` | all | `true` when this run wrote a commit to the tap; `false` for `check` and `link` |
| `catalog-commit` | `publish` | the tap's commit this run wrote; empty when it wrote none (`unchanged`, `skip`, a dry run) |
| `catalog-tag` | `publish` | the tap's tag of the release, `<name>--vX.Y.Z`; empty for `skip` and `history` |
| `name` | `publish`, `check` | the package's name in the tap |
| `version` | `publish` | the release tag, `vX.Y.Z` |
| `link` | `link` | the link as one line of JSON; empty when there is none |

## The decisions

| State of the tap | `publish` decides |
|:--|:--|
| a prerelease tag | `skip`, before anything is read |
| a release marked a draft or a prerelease | `skip`, after the gate, nothing written |
| no package of the name, an older release, a derived record, or the same package with another record | `publish` |
| a package of a newer release than the tag | `history`: the file of the tag's version only |
| the same files, or the published record of this release by a newer brew-action | `unchanged` |
| the same version with other content, a package or record of another repository, the other kind of the same name, anything else than a file at a path | the step fails |

[What publish does](/publish/#the-decision) has every state.

## The step summary

`publish` and `check` add one table under `### <tap> · <command>`:

```markdown
### octolab/homebrew-tap · publish

| Package | Release | Decision | Tag | Install |
|:--|:--|:--|:--|:--|
| Formula/tool.rb | v1.2.3 | publish | tool--v1.2.3 | brew install --formula octolab/tap/tool |
```

A dry run says `publish (dry run)`; `check` gives the number of refusals
and warnings. `link` logs the link, or `no link:` and the reason.

## Exit codes

| Code | |
|:-----|:--|
| 0 | done: published, passed, linked, or nothing to do; no link is no failure |
| 1 | refused, or the API failed: one `::error::` line says why |
| 2 | a usage error: an input is missing or wrong |

Warnings (`::warning::`) and notices (`::notice::`) never fail the step.
Whatever the project gets wrong in its card is a warning for `publish`,
and the field is `null`; `check` refuses on the form
errors among them, so they are fixed before the tag.
[Troubleshooting](/troubleshooting/) quotes every message.

## The commits

A publication:

```text
chore(<name>): publish vX.Y.Z

Source: <owner>/<repo>@<commit of the tag>
Publisher: octomation/brew-action@vX.Y.Z
```

A publication of a tag older than the tap's package writes the file of
its version only, with the headline `chore(<name>): record vX.Y.Z` and
the same trailers.

Each is one commit on `main` of the tap through GraphQL
`createCommitOnBranch`, signed by GitHub as the token's App. A
publication adds or replaces the package, `catalog/<name>/index.json`,
`thumb.png`, `icon.svg` and `history/<name>/vX.Y.Z.json`, and deletes
whatever else is in `catalog/<name>/`.

## The record

`catalog/<name>/index.json` follows `schema/brew.cue` and
[`CONTRACT.md`](https://github.com/octomation/brew-action/blob/v0.2.3/CONTRACT.md),
the card of schema 1: the core every OctoLab hub shares, the neighbours,
the fields of the tap, `package` and `service`, the facts of the package
file, and the card's own `link`. `publish` checks every record with
`cue vet -c -d '#Record'` (cue v0.18.0) before it writes.

```text
schema  profile  publisher  repository_id  repository  tag  sha
published_at  slogan  links { release }
project { name title about description emoji url kind theme family status
          archived fork upstream license }
thumb  icon  neighbors { install skills vanity changelog }?
package  service { url open } | null
platforms  binaries  apps  version_command  macos
link { url  install [{ id command }]  life [{ role command }] }
```

[The catalog record](/record/) says where each field comes from.

## The history

`history/<name>/<tag>.json`, one per version the tap has held, `#Version`
of `schema/brew.cue`:

```text
schema  repository_id  tag  sha  published_at  listed_at  slogan
links { release }  notes { url slogan }?  profile  publisher  package
install [{ id command }] | null
```

`publish` writes the file of its tag in the commit of the record;
`listed_at` stays as first written. `install` is the card's command while
the tap holds the version, and `null` for every other: Homebrew installs
only the current file. See
[the record](/record/#the-history).

## The link

`link` prints one JSON object, the link the other hubs keep about the
package:

```json
{"url":"https://brew.octolab.org/tool/","install":[{"id":"brew","command":"brew install --formula octolab/tap/tool"}],"life":[{"role":"upgrade","command":"brew upgrade --formula octolab/tap/tool"},{"role":"remove","command":"brew uninstall --formula octolab/tap/tool"},{"role":"start","command":"brew services start octolab/tap/tool"},{"role":"stop","command":"brew services stop octolab/tap/tool"}],"name":"tool","service":true,"service_url":"http://tool.localhost:8080/"}
```

`url`, `install` and `life` are the card's own `link`, from the same
code: the card of the package in the tap's catalog, by the rule
`https://brew.octolab.org/<name>/` for octolab/homebrew-tap; `brew
install --formula octolab/tap/<name>`, or `--cask` for a Cask; upgrade and
remove in the same form, and `brew services` start and stop when the
package is a service. `name`,
`service` and `service_url` come from `.goreleaser.yml` at the tag (the
`brews` or `homebrew_casks` entry of the name) and the input
`service-url`; a fact that can't be read is left out. There is no link
for a prerelease tag, a release marked a draft or a prerelease, a private
repository, or a tap without a known catalog site: `decision` is `none`,
the output is empty and no file is written.

## The tag

A lightweight tag `<name>--vX.Y.Z` on the publication commit, created
with `POST /repos/<tap>/git/refs`. It is created once and never moved,
and only on a publication: a commit GitHub verifies, with the
publication's headline and trailers. A tag that names anything else fails
the run. A publication by hand of a tag already published, and the file
of an older version, create no tag.

## The tokens

| Token | Reads | Writes |
|:--|:--|:--|
| `token` | the tap's `main`, its files, commits and tags; the organization variables shared with the tap, `PUB_BREW` among them | the commit and the tag |
| `github-token` | the source repository (its id, description, homepage, topics, license, flags and parent), its tags, the release, its checksums file, the commit of the tag, and `README.md`, `docs/public/thumb.png` and `docs/public/icon.svg` at it | nothing |

For octolab/homebrew-tap, `token` is the OctoLab Releaser App's
installation token for `homebrew-tap`, minted with `owner: octolab` and
`repositories: homebrew-tap` and without `permission-*` inputs, so that it
inherits the App's **Contents: write** (the commit and the tag) and
**Variables: read** (the gate). `actions/create-github-app-token` v3.4.0
has no `permission-variables` input, and `permission-contents` would
narrow the token to contents: the gate would refuse every run. The token
gets every permission of the App's installation on the tap; the owner
accepts that risk.

## The pins

Every `uses:` the skill writes is pinned by
the commit SHA of a released tag, with the version in a comment:

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

The skill pins brew-action itself the same way: it resolves the tag of
its version (an annotated tag peeled to its commit) when it connects a
project, and pins the tag, marked `# pin: sha after release` on the same
line and with a note, when there is no network or no such tag yet; a
later run with the network replaces it by the SHA. The snippets here show
the version. Dependabot updates the pins of `uses:`, with the comment; it
does not update the tag of `npx github:octomation/brew-action#v0.2.3`.
