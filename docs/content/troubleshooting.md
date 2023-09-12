---
title: Troubleshooting
description: Every warning, notice and refusal of brew-action and its check command, quoted, with what causes it and how to fix it.
---

# Troubleshooting

A refusal is one `::error::` line, and the step exits 1; a usage error
exits 2. Nothing is written to the tap before the last check has passed,
so after a fix, rerun the failed job: `gh run rerun <run-id> --failed`.
It reads the artifact of the same run, and GoReleaser does not run again.

## The tap does not admit the project

```text
octolab/homebrew-tap does not admit tool=owner/tool. The owner of octolab admits it: create the variable PUB_TOOL = "tool=owner/tool" with access for selected repositories, if it does not exist (gh api -X POST orgs/octolab/actions/variables -f name=PUB_TOOL -f value=tool=owner/tool -f visibility=selected), then open it to the hub (gh api -X PUT orgs/octolab/actions/variables/PUB_TOOL/repositories/$(gh api repos/octolab/homebrew-tap -q .id)); a 404 while another edit of the same variable runs: wait and repeat. Then run the failed job again.
```

No organization variable shared with the tap says `tool=owner/tool`. The
owner of octolab runs the first command for a new publisher and the
second for every hub that admits it, then reruns the job. A variable
edit is not a commit; nothing is lost when the second command answers 404
while another edit of the same variable runs: wait and repeat it.

## The token cannot read the gate

```text
octolab/homebrew-tap: the token cannot read the organization variables shared with the hub (403). Grant the App the repository permission Variables: read, accept it on the installation, and mint the hub token without permission-* inputs.
```

The variables answered 401 or 403, and the job fails. Either the OctoLab
Releaser App lacks the repository permission **Variables: read** (the
owner grants it in the App's settings and accepts it on the octolab
installation), or the token step narrows the token with a `permission-*`
input, such as `permission-contents: write`: remove every `permission-*`
input and keep `owner: octolab` and `repositories: homebrew-tap`.

## The gate is unverified

```text
::warning::the admission of tool=owner/tool to octolab/homebrew-tap is unverified: octolab/homebrew-tap: the organization variables are not readable (404); publishing anyway
```

Any other failure to read the variables: a 404, a server error, the
network. The run goes on; the hub checks the publication again.

## The release

| Message | Fix |
|:--|:--|
| `v1.2.3-rc.1 is a prerelease: the tap takes stable releases only; run the brew job on vX.Y.Z tags only` | the job's `if:` must skip tags with a `-` |
| `owner/tool: no published release v1.2.3; run the brew job after GoReleaser has published it` | `needs: [ release ]`; a draft release counts as none |
| `owner/tool v1.2.3: GitHub marks the release as a prerelease; the tap takes stable releases only` | the release is marked as a prerelease on GitHub |
| `owner/tool: the tag v1.2.3 names no commit` | the tag is gone or points at no commit |
| `owner/tool v1.2.3: checksums.txt could not be downloaded` | `github-token` can't read the release's assets |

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
| `version "1.2.4" is not the release v1.2.3; …` | the Formula of another release: the artifact of another run, or `source-tag` |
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

`brew-action check` prints the same problems on a maintainer's machine:
see [Check a Formula](/check-command/).

## The tap

| Message | Fix |
|:--|:--|
| `octolab/homebrew-tap holds tool 1.3.0, newer than v1.2.3; refusing to downgrade it` | a patch of an older line stays a GitHub release |
| `octolab/homebrew-tap: Formula/tool.rb installs from someone/tool, not from the releases of owner/tool; set the name input, or a maintainer moves it` | the name belongs to another repository: choose another `name` |
| `octolab/homebrew-tap: catalog/tool/index.json describes someone/tool, not owner/tool; …` | the record belongs to another repository: the same |
| `octolab/homebrew-tap holds Casks/tool.rb: a name is either a Formula or a Cask; a maintainer moves it first` | a maintainer removes the other kind first, with a migration in `tap_migrations.json` or `cask_renames.json` |
| `octolab/homebrew-tap: Formula/tool.rb is not a file; a maintainer has to look at it` | a directory or a link where the Formula goes |
| `octolab/homebrew-tap: no main branch, or the token can't read it` | the token is not installed on the tap |
| `main of octolab/homebrew-tap kept moving; 5 attempts failed, run it again` | many publications at once: rerun the job |
| `graphql: 200 [{"type":"FORBIDDEN",…}]`, `POST /repos/octolab/homebrew-tap/git/refs: 403 …` | the token can't write the tap: the App needs Contents: write and its installation on the tap |
| `octolab/homebrew-tap: tool--v1.2.3 already tags a commit that is not a publication of tool v1.2.3 by brew-action (…: its headline is "…", …); a tag never moves, a maintainer has to look at it` | someone tagged another commit: a maintainer checks it and removes the tag, then rerun |

## The record

These are warnings: the package is published all the same.

| Warning | Fix |
|:--|:--|
| `owner/tool v1.2.3 has no .github/card.json: the package is published without a catalog record, and the tap shows it from the package alone` | add the manifest; the next release writes the record |
| `owner/tool v1.2.3: .github/card.json is not JSON (…); the catalog record is not written` | fix the JSON |
| `owner/tool v1.2.3: .github/card.json: colour is not a field; …; the catalog record is not written` | every problem of the manifest is listed: fix them |
| `owner/tool v1.2.3: icon: no event handler attributes; catalog/tool/icon.svg is left out` | the icon fails its check: no script, no handler, no external reference, at most 64 KiB |
| `owner/tool v1.2.3: og: 300x200 is smaller than 600x315; catalog/tool/og.png is left out` | the preview fails its check |
| `owner/tool v1.2.3: og: docs/public/og.png is not a file at v1.2.3; catalog/tool/og.png is left out` | the manifest names a file the tag doesn't have |

## The tag is not created

```text
::warning::octolab/homebrew-tap holds tool v1.2.3, but no publication commit of brew-action wrote it (…: its headline is "Brew formula update for tool version v1.2.3", it has no Publisher trailer of octomation/brew-action, …); tool--v1.2.3 is not created: it tags publications only
```

The tap holds exactly what the run would write, but a commit someone else
pushed wrote it, such as GoReleaser's own push of the Formula, and the
project has no manifest to write a record from. The tag names publications
only: add `.github/card.json`, and the next release publishes with its tag.

## Notices

```text
::notice::catalog/tool/index.json of v1.2.3 was written by octomation/brew-action@v0.2.0, newer than octomation/brew-action@v0.1.0; nothing to do
```

A rerun with an older pin of the action keeps what a newer one wrote.

## Usage errors

| Message | Fix |
|:--|:--|
| `the action needs the input(s): token` | pass the token of the tap |
| `one of the inputs formula or cask is required, e.g. formula: dist/homebrew/Formula/<name>.rb` | pass the file |
| `formula and cask exclude each other` | pass one |
| `formula dist/homebrew/Formula/tool.rb: no such file; download the artifact of the release job first` | the download step, or the path |
| `formula …: a Ruby file, <name>.rb` | pass the `.rb` file |
| `source-tag main: release tags look like vX.Y.Z` | on a branch, pass the tag as `source-tag` |
| `name "Tool": kebab-case, at most 100 characters, e.g. maintainer` | the `name` input, or the file name |
| `dry-run must be true or false, not yes` | |
| `catalog-repository … is not owner/name` | |
