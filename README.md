# 🍻 Brew action

A GitHub Action that publishes the Formula or Cask of a GoReleaser release
to [octolab/homebrew-tap](https://github.com/octolab/homebrew-tap), the tap
behind `brew.octolab.org`, together with the package's catalog record. The
project lives and releases in its own repository; GoReleaser writes the
Formula and leaves it on the runner, and a job of its own after the release
calls this action, which checks the file, asks GitHub whether the project
may publish to the tap, and writes `Formula/<name>.rb` (or
`Casks/<name>.rb`) with `catalog/<name>/` in one GitHub-signed commit,
tagged `<name>--vX.Y.Z`:

```bash
brew install octolab/tap/maintainer
```

📚 The documentation is at <https://brew-action.octolab.org/>: a quick
start, the guides, the reference and the changelog.
<!-- 🍻 Publish the Formula of a GoReleaser release with its catalog record to the OctoLab tap. -->

## 🚀 Publish from a project

Let GoReleaser write the Formula without pushing it, in `.goreleaser.yml`:
`skip_upload: true`, no token and no commit author; `repository` stays, or
GoReleaser skips the Formula:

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

Keep the Formula of a stable release as an artifact of the release job,
right after GoReleaser:

```yaml
      - name: Keep the Formula for the brew job
        if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
        uses: actions/upload-artifact@v7.0.2
        with:
          name: homebrew
          path: dist/homebrew/
          if-no-files-found: error
          retention-days: 30
```

and add a job to the workflow that already runs on the release tag, after
the release job:

```yaml
  # a job of its own: if publishing fails after the release is out, rerun
  # only this job; GoReleaser does not run again, and the tap takes stable
  # releases only
  brew:
    name: Publishing the Formula
    needs: [ release ]
    if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
    runs-on: ubuntu-24.04
    permissions:
      contents: read

    steps:
      # without the Releaser credentials (a project generated from a template,
      # a private repository on the Free plan) warn and end successfully
      - name: Check the Releaser credentials
        id: preflight
        env:
          OCTOLAB_RELEASER_CLIENT_ID: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          OCTOLAB_RELEASER_KEY: ${{ secrets.OCTOLAB_RELEASER_KEY }}
        run: |
          if [ -n "${OCTOLAB_RELEASER_CLIENT_ID}" ] && [ -n "${OCTOLAB_RELEASER_KEY}" ]; then
            echo 'ready=true' >> "${GITHUB_OUTPUT}"
          else
            echo '::warning title=Brew::OCTOLAB_RELEASER_CLIENT_ID and OCTOLAB_RELEASER_KEY are not available to this repository; set them as organization or repository secrets to publish the Formula to octolab/homebrew-tap. Nothing was published.'
            echo 'ready=false' >> "${GITHUB_OUTPUT}"
          fi
      # no permission-* inputs: the token inherits the App's permissions on
      # the tap, Contents: write for the commit and the tag and Variables:
      # read for the gate; owner and repositories scope it to the tap
      - name: Mint the tap token
        if: steps.preflight.outputs.ready == 'true'
        id: tap
        uses: actions/create-github-app-token@v3.4.0
        with:
          client-id: ${{ secrets.OCTOLAB_RELEASER_CLIENT_ID }}
          private-key: ${{ secrets.OCTOLAB_RELEASER_KEY }}
          owner: octolab
          repositories: homebrew-tap
      - name: Download the Formula
        if: steps.preflight.outputs.ready == 'true'
        uses: actions/download-artifact@v8.0.2
        with:
          name: homebrew
          path: dist/homebrew
      - name: Publish the Formula to octolab/homebrew-tap
        if: steps.preflight.outputs.ready == 'true'
        uses: octomation/brew-action@v0.1.0
        with:
          token: ${{ steps.tap.outputs.token }}
          formula: dist/homebrew/Formula/tool.rb
          # cask: dist/homebrew/Casks/tool.rb # a Cask instead
```

The job needs no checkout, no Go and no Ruby: it reads the release, the
commit of the tag and `.github/card.json` through the API. The job that
publishes the installer to install.octolab.org needs `brew`, so that site
names `brew install` only once the Formula is in the tap.

To publish a tag again, re-run the job: it reads the artifact of the same
run, and GoReleaser does not run again. A Formula from another GoReleaser
run of the tag is refused, since its archives carry other checksums; once
the artifact has expired (30 days here), the next release publishes.

| Input | Default | |
|:------|:--------|:--|
| `token` | | token of the tap: the Releaser App's, minted without `permission-*` inputs; it writes the commit and the tag and reads the gate, see below |
| `formula` | | path of the Formula, e.g. `dist/homebrew/Formula/<name>.rb`; one of `formula` or `cask` |
| `cask` | | path of the Cask, e.g. `dist/homebrew/Casks/<name>.rb` |
| `name` | file name | the package's name: `Formula/<name>.rb` or `Casks/<name>.rb`, `catalog/<name>/`; one kebab-case word |
| `source-tag` | `github.ref_name` | release tag, `vX.Y.Z`, of a published release |
| `catalog-repository` | `octolab/homebrew-tap` | the tap to publish to |
| `github-token` | `github.token` | token that reads the source repository: the release, the tag and the manifest |
| `dry-run` | `false` | decide and log the commit, write nothing and tag nothing |

| Output | |
|:-------|:--|
| `decision` | `publish` or `unchanged`; a refusal fails the step |
| `changed` | whether this run wrote a commit to the tap |
| `catalog-commit` | the tap's commit that holds the package; empty in a dry run that would publish |
| `catalog-tag` | the tap's tag of the release, `<name>--vX.Y.Z` |
| `name` | the package's name in the tap |
| `version` | the release tag, `vX.Y.Z` |

## ⚙️ What the action does

1. Checks the inputs (exit 2 on a usage error) and refuses a prerelease
   tag `vX.Y.Z-…`: the brew job runs on stable tags only.
2. **The gate.** Reads the organization variables shared with the tap,
   with `token`. A variable `PUB_<NAME>` whose value is `<name>=<owner/repo>`
   (any case) admits the project; without one the job fails before
   anything else is read, with the variable and the two commands the
   owner of octolab runs. A token that may not read the variables (401,
   403) fails the job too: the gate is never skipped silently. Any other
   failure to read them (404, 5xx, the network) is a warning that the
   admission is unverified, and the publication goes on.
3. Reads the published release of `source-tag` with `github-token`: a
   draft, a missing release or one GitHub marks as a prerelease fails.
   The tag itself need not be signed: the action trusts the gate and the
   release, and many projects of the tap tag without a signature.
4. Checks the file: a Formula defines the class of the name
   (`golangci-lint` is `GolangciLint`), a Cask is `cask "<name>"`; every
   `version` is the tag's; every `url` and `mirror` (livecheck blocks
   aside) downloads an asset of this release of this repository, with
   `#{version}` filled in; each has one `sha256` in its own block, and when
   the release has a checksums file it is that file's sum of the very
   file the url downloads, so a sum of another platform or another build
   is refused; no `sha256 :no_check`.
5. Reads `.github/card.json` of the project at the tag and builds the
   record `catalog/<name>/index.json`, with `icon.svg` and `og.png` when
   they pass their checks. No manifest, or an invalid one: the package is
   published without a record, with a warning, and a record already in the
   tap stays. An icon or a preview that fails its check is left out with a
   warning.
6. Reads the tap's `main` and decides:

| State of the tap | Result |
|:--|:--|
| no `Formula/<name>.rb` | `publish`: the package and its record |
| the package of an older release | `publish` |
| the same package; the record differs or is missing | `publish`: only what differs, e.g. the record of a Formula GoReleaser pushed before |
| the same files | `unchanged`: success, nothing written |
| the record of this release by a newer action version | `unchanged`: success, a notice, nothing written |
| the package of a newer release | failure: refusing to downgrade it |
| a package downloading from another repository, or a record of one | failure: set `name`, or a maintainer moves it |
| `Casks/<name>.rb` next to a Formula of the same name, or the reverse | failure: a maintainer moves it first |

The commit is made with GraphQL `createCommitOnBranch`, so GitHub signs it
as the token's App: `chore(<name>): publish vX.Y.Z`, with the trailers
`Source: <owner/repo>@<commit of the tag>` and
`Publisher: octomation/brew-action@vX.Y.Z` the hub checks. A record without
an icon or a preview takes the old file away in the same commit. It retries
up to five times when `main` moves meanwhile. Then the action tags the
commit `<name>--vX.Y.Z`. The tag names publications only, commits the
action wrote: verified by GitHub, with the headline
`chore(<name>): publish vX.Y.Z` and the trailers of this repository and
action. A tag that exists never moves, and when it names anything else
the job fails before it writes. A rerun that finds the files without
their tag puts it on the publication that wrote them; a Formula GoReleaser
pushed is adopted with a publication commit of its record, and with
nothing to write the action warns instead of tagging a foreign commit.

## 🔐 The gate

One Actions variable of the organization octolab per publisher,
`PUB_<NAME>` = `<name>=<owner>/<repo>` with access for selected
repositories; the repositories it is shared with are the hubs that admit
the publisher. The action names both commands in its error:

```bash
gh api -X POST orgs/octolab/actions/variables -f name=PUB_TOOL -f value=tool=owner/tool -f visibility=selected
gh api -X PUT orgs/octolab/actions/variables/PUB_TOOL/repositories/$(gh api repos/octolab/homebrew-tap -q .id)
gh run rerun <run-id> --failed
```

The token reads `GET /repos/octolab/homebrew-tap/actions/organization-variables`.
GitHub lists it under the repository permission **Variables: read**: the
OctoLab Releaser App needs it, granted by the owner and accepted on the
octolab installation, and the tap token is minted without any
`permission-*` input, so that it inherits it; `owner` and `repositories`
scope it to the tap (`actions/create-github-app-token` v3.4.0 has no
`permission-variables` input, and a `permission-contents` input would
narrow the token to contents). A token that may not read the variables
fails the job with this advice.

## 🧾 The record

`.github/card.json` in the project describes it once for every OctoLab hub
(title, emoji, tagline, summary, site, changelog, kind, status, icon, og,
and a section per hub); the tap takes `hubs.tap`: `local`, the address of a
local service (`http://<name>.localhost:<port>/`), `open`, and `upstream`.
The action writes `catalog/<name>/index.json` in the canonical form of the
hub contract, with `publisher` set to the action and its version.
`scripts/hub-kit.mjs` is the contract's one implementation, byte for byte
the copy every action and hub vendors.

## 🧑‍🔧 Check a Formula

```bash
npx --yes github:octomation/brew-action#v0.1.0 check \
  (--formula FILE | --cask FILE) [--name NAME] [--tag TAG] \
  [--repository OWNER/NAME] [--release] [--card FILE]
```

checks a Formula or a Cask as the action does, offline or, with
`--release`, against the published release (`GITHUB_TOKEN`, if set, reads
it), and with `--card` prints the record the action would write. Exit
codes: 0 done, 1 refused, 2 usage.

<p align="right">made with ❤️ for everyone by <a href="https://www.octolab.org/">OctoLab</a></p>
