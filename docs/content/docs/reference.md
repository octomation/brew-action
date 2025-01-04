---
title: Inputs and outputs
description: The reference of brew-action — the four commands, every input and output, the decisions, the step summary, the exit codes, the commits, the record, the history, the tag, the tokens and the pins.
---

# Inputs and outputs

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
```

One action, four commands, chosen by the input `command`:

| Command | Where it runs | What it does |
|:--|:--|:--|
| `check` | the project's CI, on every pull request and push to `main` | pure, zero-network preview of the card the tap would get from `event-file` (or `repository-file`) and the working copy, with `package-checked`, refusals and warnings; writes nothing |
| `vet` | the showcase, before building its site | validates the records under `path` without publishing |
| `publish` | `cd.hub.yml`, after a stable release or by hand | the package file, its record and the file of its version in one commit to the tap, tagged `<name>--vX.Y.Z` |
| `link` | `cd.hub.yml`, before the publications | the `#BrewRef` the other showcases keep about the package; reads no tap and writes nothing to it |

[What publish does](/publish/) and [Check before a tag](/check-command/)
describe them. `describe` is no command of the action: it
[fills a tap once](/describe/), locally, with the command line of the
package.

## Inputs

| Input | Commands | Default | |
|:------|:---------|:--------|:--|
| `command` | | `publish` | `check`, `publish` or `link`. Use `vet` to check a showcase checkout |
| `path` | `vet` | `.` | `vet` only. The root of the showcase to check. The check reads local records and writes nothing |
| `event-file` | `check` | | path to a GitHub Actions event payload JSON file, e.g. `${{ github.event_path }}`, whose top-level `.repository` object carries repository metadata; mutually exclusive with `repository-file` (one of the two is required for `check`) |
| `repository-file` | `check` | | path to a bare GitHub repository JSON object file, e.g. `gh api repos/<owner>/<repo>`; mutually exclusive with `event-file` (one of the two is required for `check`) |
| `catalog-repository` | `publish`, `link` | required | the tap, `owner/name`, e.g. `octolab/homebrew-tap`: the showcase of the link and the tap `publish` writes into; there is no default tap. `publish` refuses a tap whose `hugs.json` is missing, of another type than `brew`, or takes a contract older than 1. Not accepted by `check` |
| `token` | `publish` | | token of the tap, minted without `permission-*` inputs: it writes the commit and the tag (Contents: write) and reads `PUB_BREW`, the organization variable shared with the tap (Variables: read), `{"<repository id>": "owner/repo"}`. Not accepted by `check` |
| `formula` | `publish`, `link`: one of the two; `check` optionally | | path of the Formula, relative to the workspace, e.g. `dist/homebrew/Formula/<name>.rb`. `publish` reads it when the artifact is there, else takes the tap's file of the version; `link` reads only its path, for the kind and the name; `check` reads it locally to check kind, platforms and service inputs (without `formula` or `cask`, package facts are `null` and `package-checked` is `false`) |
| `cask` | like `formula` | | path of the Cask, e.g. `dist/homebrew/Casks/<name>.rb` |
| `name` | `publish`, `link`, `check` | file name | the package's name: `Formula/<name>.rb` or `Casks/<name>.rb`, `catalog/<name>/`, `history/<name>/`, the tag `<name>--vX.Y.Z`; takes precedence over the file name; one kebab-case word of at most 100 characters |
| `tag` | `publish`, `link` | | the released tag, `vX.Y.Z`, of the workflow's repository. Empty: the latest stable `vX.Y.Z` release, neither a draft nor a prerelease (a run by hand). Replaces `source-tag` of v0.1.0 |
| `links` | `publish` | | the output `links` of the job `links` of `cd.hub.yml`, the list of the links of the release, `jq -s . .hub-links/*.json`; the record keeps them as `neighbors`, by the rules of [the record](/record/#neighbors). Empty: `neighbors: []`, a warning. Not a JSON list, a link of no form of the contract, or two links of one type into one showcase: refused |
| `link-file` | `link` | | the file to write the link to, e.g. `.hub-links/brew.json`; no file when there is no link |
| `service-url` | `publish`, `check` | | the address of the local service, `http://<name>.localhost:<port>/`, when the `caveats` of the Formula do not name it; it overrides the one in `caveats`. A Formula with a `service do` block only |
| `service-open` | `publish`, `check` | | the command that opens the service when its plain address shows nothing, e.g. `maintainer service open`; a Formula with a `service do` block only |
| `github-token` | `publish`, `link` | `github.token` | token that reads the source repository: its metadata and topics, the release, its checksums, the commit of the tag, and `README.md` and `docs/public/` at the tag. Ignored by `check`, which makes zero network calls |
| `dry-run` | `publish` | `false` | decide and log every change, write nothing and tag nothing |

An input a command does not take is a usage error: `check` takes no
`catalog-repository`, `token`, `tag`, `links`, `link-file` or `dry-run`
(`github-token` is defaulted by `action.yml` and ignored by `check`),
`publish` takes no `event-file`, `repository-file` or `link-file`, and
`link` takes no `event-file`, `repository-file`, `links`, `dry-run`,
`service-url` or `service-open`. `source-tag` is no input
any more: the action does not read it, GitHub warns
`Unexpected input(s) 'source-tag'`, and the skill rewrites it to `tag`.
Nothing describes the card: no input sets the description,
the picture or the release note. They come from the repository; see
[the record](/record/#what-a-project-provides).

## Outputs

| Output | Commands | |
|:-------|:---------|:--|
| `decision` | all | `publish`: `publish` (the run wrote, or in a dry run would write), `history` (a tag older than the tap's package: the file of its version only), `unchanged` (a publish again with nothing changed: no commit) or `skip` (a prerelease tag, or a release marked a draft or a prerelease: nothing to do). `check` and `vet`: `pass` or `refuse` (a refusal fails the step). `link`: `link` or `none` |
| `changed` | all | `true` when this run wrote a commit to the tap; `false` for `check`, `link` and `vet` |
| `catalog-commit` | `publish` | the tap's commit this run wrote; empty when it wrote none (`unchanged`, `skip`, a dry run) |
| `catalog-tag` | `publish` | the tap's tag of the release, `<name>--vX.Y.Z`; empty for `skip` and `history` |
| `name` | `publish`, `check` | the package's name in the tap |
| `version` | `publish` | the release tag, `vX.Y.Z` |
| `link` | `link` | the `#BrewRef` as one line of JSON: `type`, `showcase` (the tap), `name`, `tag`, `package` and `service`; empty when there is none |
| `package-checked` | `check` | `true` when a `formula` or `cask` file was checked, `false` when neither was supplied (package facts are `null`) |

## The decisions

| State of the tap | `publish` decides |
|:--|:--|
| a prerelease tag | `skip`, before anything is read |
| a release marked a draft or a prerelease | `skip`, after the gate, nothing written |
| no package of the name, an older release, a derived record, a record of the contract before number 1, or the same package with another record | `publish` |
| a package of a newer release than the tag | `history`: the file of the tag's version only |
| the same files, or the published record of this release by a newer brew-action | `unchanged` |
| the same version with other content, a package or record of another repository, the other kind of the same name, anything else than a file at a path | the step fails |

[What publish does](/publish/#the-decision) has every state.

## The step summary

Every warning of the run comes first, under `### Needs attention`, one
bullet each, a command the owner runs in a code span; the block is there
whenever the run warned, also when the step fails or has no table:

```markdown
### Needs attention

- **PUB_BREW**: octolab/homebrew-tap admits owner/tool by its id, but the value of its key in PUB_BREW does not name owner/tool; the owner may bring it up to date: `id="$(gh api repos/owner/tool -q .id)" && …`
```

Then `publish` adds one table under `### <tap> · publish` and `check` adds
one table under `### <repository> · check`:

```markdown
### octolab/homebrew-tap · publish

| Package | Release | Decision | Tag |
|:--|:--|:--|:--|
| Formula/tool.rb | v1.2.3 | publish | tool--v1.2.3 |
```

A dry run says `publish (dry run)`; `check` shows the package name,
`package-checked` (`true` or `false`), and the number of refusals and
warnings. `link` logs the link, or `no link:` and the reason.

## Exit codes

| Code | |
|:-----|:--|
| 0 | done: published, passed, linked, or nothing to do; no link is no failure |
| 1 | refused, or the API failed: one `::error::` line says why |
| 2 | a usage error: an input is missing or wrong |

Warnings (`::warning title=…::`) and notices (`::notice::`) never fail the step.
Whatever the project gets wrong in its card is a warning for `publish`,
and the field is `null`; `check` refuses on the form
errors among them, so they are fixed before the tag.
[Troubleshooting](/troubleshooting/) quotes every message.

## Where warnings show

A warning asks the owner or a maintainer to do something; a notice only
informs. Each warning is an annotation titled by its topic: `PUB_BREW` for
the gate, `Brew` for the rest. Annotations stand on the page of the run,
above the logs, and the warnings again in the `Needs attention` block of
the step summary. An agent reads them without the logs:
`gh run view <run-id>` lists the annotations of a run, and
`gh api repos/<owner>/<repo>/check-runs/<check-run-id>/annotations`
returns them as JSON.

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

`catalog/<name>/index.json` is `#BrewRecord` of contract 1 of Hugs, the
package `hugs` in `dist/schema/hugs/`, and
[`CONTRACT.md`](https://github.com/octomation/brew-action/blob/v0.5.0/CONTRACT.md):
the core every showcase shares, the neighbours, the fields of the tap,
`package` and `service`, and the facts of the package file. No address
and no command. `publish` checks every record with
`cue vet -c -d '#BrewRecord'` (cue v0.18.0) before it writes. Every field
is there, `null` when it is not known.

```text
schema  type  profile  repository_id  repository  tag  sha
published_at  slogan  links { release }  written_by
project { name title about description emoji url kind theme family status
          archived fork upstream license }
neighbors [ { type showcase name tag … } ]
package  service { url open } | null
platforms  binaries  apps  version_command  macos  icon  thumb
```

[The catalog record](/record/) says where each field comes from.

## The history

`history/<name>/<tag>.json`, one per version the tap has held,
`#BrewVersion` of the contract:

```text
schema  type  profile  repository_id  tag  sha  published_at  listed_at
slogan  links { release }  notes { url slogan } | null  written_by  package
```

`publish` writes the file of its tag in the commit of the record;
`listed_at` stays as first written. Every field is there, `null` when it
is not known; no command. See [the record](/record/#the-history).

## The link

`link` prints one `#BrewRef` of the contract, the link the other
showcases keep about the package:

```json
{"type":"brew","showcase":"octolab/homebrew-tap","name":"tool","tag":"v1.2.3","package":"formula","service":true}
```

`showcase` is `catalog-repository`; `name` and `tag` are the package's;
`package` is `formula` or `cask`, from the input; `service` is `true` only
for a Formula whose `brews` entry of the name in `.goreleaser.yml` at the
tag has a `service` block, else `false`. It carries no address and no
command: the site of each showcase makes them. There is no link for a
prerelease tag, a release marked a draft or a prerelease, or a private
repository: `decision` is `none`, the output is empty and no file is
written.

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
| `github-token` | `publish` and `link`: the source repository (its id, description, homepage, topics, license, flags and parent), its tags, the release, its checksums file, the commit of the tag, and `README.md`, `docs/public/thumb.png` and `docs/public/icon.svg` at it. Ignored by `check` (zero network calls) | nothing |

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
does not update the tag of `npx github:octomation/brew-action#v0.5.0`.
