---
title: Get started
description: Publish the Formula of a GoReleaser release to octolab/homebrew-tap with brew-action, step by step — the GoReleaser setting, the artifact, the secrets, the gate, the job and the first release.
---

# Get started

A project releases with GoReleaser in its own repository; the tap
[octolab/homebrew-tap](https://github.com/octolab/homebrew-tap) holds what
`brew` reads. brew-action is the job in between: after the release, it
checks the Formula GoReleaser wrote and commits it to the tap with the
package's catalog record. Six steps get a project there.

## 1. Let GoReleaser keep the Formula

In `.goreleaser.yml`, `brews` writes the Formula and no longer pushes it:

```yaml
brews:
  - name: tool
    # the brew job publishes dist/homebrew/Formula/tool.rb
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

A Cask works the same way: `homebrew_casks` with `skip_upload: true` writes
`dist/homebrew/Casks/<name>.rb`, and the job passes it as `cask`.

## 2. Keep it as an artifact of the release job

Right after GoReleaser, upload `dist/homebrew` for a stable tag:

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

The brew job runs on another machine: the artifact carries the Formula
there, and a rerun of the brew job finds it again without running
GoReleaser.

## 3. Admit the project in GitHub

The tap admits a publisher with one organization variable, `PUB_<NAME>`,
whose value is `<name>=<owner>/<repo>`, shared with the tap. The owner of
octolab creates it once and opens it to each hub that admits the project:

```bash
gh api -X POST orgs/octolab/actions/variables -f name=PUB_TOOL -f value=tool=owner/tool -f visibility=selected
gh api -X PUT orgs/octolab/actions/variables/PUB_TOOL/repositories/$(gh api repos/octolab/homebrew-tap -q .id)
```

Skip it and the first run fails with these two commands in its error;
nothing is written until the variable is there. See
[the gate](/publish/#the-gate).

The job also needs the secrets of the OctoLab Releaser App,
`OCTOLAB_RELEASER_CLIENT_ID` and `OCTOLAB_RELEASER_KEY`, as organization or
repository secrets, and the App installed on octolab/homebrew-tap with the
repository permissions **Contents: write** and **Variables: read**. The
token step below asks for no `permission-*` input, so that the token
inherits both: a token that can't read the variables fails the job.

## 4. Add the brew job

In the workflow that runs on the release tag, after the release job:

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
```

The job that publishes the installer to install.octolab.org lists `brew` in
its `needs`: the installer's site names `brew install` only once the
Formula is in the tap.

## 5. Describe the package

Add `.github/card.json` to the project: what every OctoLab hub shows about
it, with a section per hub. The action reads it at the release tag and
writes `catalog/<name>/` with the Formula:

```json
{
  "schema": 1,
  "title": "Tool",
  "tagline": "What it does, in one line.",
  "summary": "What it does, for whom, in two or three sentences.",
  "site": "https://tool.octolab.org/",
  "changelog": "https://tool.octolab.org/changelog/v{version}/",
  "kind": "tool",
  "status": "active",
  "icon": "docs/public/icon.svg",
  "og": "docs/public/og.png",
  "hubs": { "tap": {} }
}
```

Without it the Formula is published all the same and the tap shows the
package from the Formula alone. [The catalog record](/record/) has every
field.

## 6. Release

Tag and push as usual. The release job publishes the release and uploads
the Formula; the brew job writes `Formula/tool.rb` and `catalog/tool/` to
the tap in one commit, `chore(tool): publish vX.Y.Z`, and tags it
`tool--vX.Y.Z`. Its step summary says what it did:

| Package | Release | Decision | Tag | Install |
|:--|:--|:--|:--|:--|
| Formula/tool.rb | v1.2.3 | publish | tool--v1.2.3 | brew install octolab/tap/tool |

A rerun of the job is safe: the same files write nothing. Before the first
release, `dry-run: true` decides and logs the commit without writing it,
and [the check command](/check-command/) checks the Formula on your
machine.
