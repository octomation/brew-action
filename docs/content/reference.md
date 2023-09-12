---
title: Inputs and outputs
description: The reference of brew-action — every input and output, the step summary, the exit codes, the commit, the tag and the tokens.
---

# Inputs and outputs

```yaml
- uses: octomation/brew-action@v0.1.0
  with:
    token: ${{ steps.tap.outputs.token }}
    formula: dist/homebrew/Formula/tool.rb
```

## Inputs

| Input | Default | |
|:------|:--------|:--|
| `token` | required | token of the tap, the Releaser App's, minted without `permission-*` inputs: it writes the commit and the tag and reads the organization variables shared with the tap |
| `formula` | | path of the Formula, relative to the workspace, e.g. `dist/homebrew/Formula/<name>.rb`; one of `formula` or `cask` |
| `cask` | | path of the Cask, e.g. `dist/homebrew/Casks/<name>.rb` |
| `name` | file name | the package's name: `Formula/<name>.rb` or `Casks/<name>.rb`, `catalog/<name>/`, the tag `<name>--vX.Y.Z`; one kebab-case word |
| `source-tag` | `github.ref_name` | release tag, `vX.Y.Z`, of a published release of the workflow's repository |
| `catalog-repository` | `octolab/homebrew-tap` | the tap to publish to |
| `github-token` | `github.token` | token that reads the workflow's repository: the release, its checksums, the commit of the tag, `.github/card.json` and its icon and preview |
| `dry-run` | `false` | decide and log every change, write nothing and tag nothing |

## Outputs

| Output | |
|:-------|:--|
| `decision` | `publish` (the run wrote, or in a dry run would write) or `unchanged` (the tap holds the files already); a refusal fails the step and sets no output |
| `changed` | `true` when this run wrote a commit to the tap |
| `catalog-commit` | the tap's commit that holds the package: the new one, or the head of `main` when unchanged; empty in a dry run that would publish |
| `catalog-tag` | the tap's tag of the release, `<name>--vX.Y.Z` |
| `name` | the package's name in the tap |
| `version` | the release tag, `vX.Y.Z` |

## The step summary

```markdown
### octolab/homebrew-tap

| Package | Release | Decision | Tag | Install |
|:--|:--|:--|:--|:--|
| Formula/tool.rb | v1.2.3 | publish | tool--v1.2.3 | brew install octolab/tap/tool |
```

A dry run says `publish (dry run)`.

## Exit codes

| Code | |
|:-----|:--|
| 0 | published, or nothing to do |
| 1 | refused, or the API failed: one `::error::` line says why |
| 2 | a usage error: an input is missing or wrong |

Warnings (`::warning::`) and notices (`::notice::`) never fail the step.
[Troubleshooting](/troubleshooting/) quotes every message.

## The commit

```text
chore(<name>): publish vX.Y.Z

Source: <owner>/<repo>@<commit of the tag>
Publisher: octomation/brew-action@vX.Y.Z
```

One commit on `main` of the tap through GraphQL `createCommitOnBranch`,
signed by GitHub as the token's App. It adds or replaces the package,
`catalog/<name>/index.json`, `icon.svg` and `og.png`, and deletes an old
`icon.svg` or `og.png` the new record names no more. Nothing else in the
tap changes.

## The tag

A lightweight tag `<name>--vX.Y.Z` on the commit, created with
`POST /repos/<tap>/git/refs`. It is created once and never moved, and only
on a publication: a commit GitHub verifies, with the publication's
headline and trailers. A tag that names anything else fails the run.

## The tokens

| Token | Reads | Writes |
|:--|:--|:--|
| `token` | the tap's `main`, its files, commits and tags; the organization variables shared with the tap | the commit and the tag |
| `github-token` | the release, its checksums file, the commit of the tag and the manifest's files, in the workflow's repository | nothing |

`token` is the OctoLab Releaser App's installation token for
`homebrew-tap`, minted with `owner: octolab` and
`repositories: homebrew-tap` and without `permission-*` inputs, so that it
inherits the App's **Contents: write** (the commit and the tag) and
**Variables: read** (the gate). `actions/create-github-app-token` v3.4.0
has no `permission-variables` input, and `permission-contents` would
narrow the token to contents: the gate would fail as forbidden.
