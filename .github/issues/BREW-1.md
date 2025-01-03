---
code: BREW-1
id: I_kwDOWCkIs88AAAABkJTE_Q
databaseId: 6720636157
number: 1
url: https://github.com/octomation/brew-action/issues/1
title: "publish: write the Formula and its catalog record after the gate"
issueType: Feature
labels:
  - "effort: medium"
  - "impact: high"
  - "scope: code"
  - "scope: docs"
  - "scope: test"
  - "type: feature"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: CLOSED
stateReason: COMPLETED
duplicateOf: null
createdAt: 2026-12-01T12:45:16Z
updatedAt: 2026-12-25T11:04:11Z
lastEditedAt: 2026-12-25T11:04:11Z
closedAt: 2026-12-07T10:21:08Z
---

# publish: write the Formula and its catalog record after the gate

## Motivation

About twenty projects publish their Formula to octolab/homebrew-tap with GoReleaser's own push. The push writes `Formula/<name>.rb` and nothing else: what a person reads about the package lives in the tap's `docs/catalog.json`, written by hand, and the tap's site failed on every push from the first release of harness on 2026-11-28 to the entry added after Tact Reminders v0.1.0 on 2026-11-30 (octolab/homebrew-tap#12). Any App token can push any Formula, so the tap can't tell a publication from a bypass, and a failed push can only be retried by running the whole release again.

The hub contract (skills, tap, install, vanity) gives every hub the same three things: a gate in GitHub that says which repository may publish which name, a record `catalog/<name>/` that comes from the project's `.github/card.json` in the same commit as the artifact, and a tag `<name>--vX.Y.Z` with `Source:` and `Publisher:` trailers on the commit. skills-action, install-action and vanity-action get them in their next releases; the tap needs a publisher of its own.

## PoC

```yaml
# .goreleaser.yml: brews keeps skip_upload: true, the release job uploads dist/homebrew
brew:
  needs: [ release ]
  if: startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')
  steps:
    - uses: actions/download-artifact@v8.0.2
      with: { name: homebrew, path: dist/homebrew }
    - uses: octomation/brew-action@v0.1.0
      with:
        token: ${{ steps.tap.outputs.token }}
        formula: dist/homebrew/Formula/reminders.rb
```

```text
octolab/homebrew-tap admits reminders=tact-app/reminders (PUB_REMINDERS)
published https://github.com/octolab/homebrew-tap/commit/…   chore(reminders): publish v0.1.1
tagged … reminders--v0.1.1
decision: publish
```

## Acceptance criteria

- [ ] The gate comes first: a project the tap does not admit fails before anything is read from it, with the variable `PUB_<NAME>` and the two commands that admit it; an API failure while reading the variables is a warning and the publication goes on.
  **Deferred:** v0.1.0 warned on transient and rate-limit errors, but refused API 401/403 when they meant missing gate permissions. v0.2.0 moved to fail-closed admission.
- [ ] The Formula (or Cask) is checked before anything is written: its class or cask token is the name, its version is the release tag, every download is an asset of this release of the calling repository and every sha256 one of its checksums; a prerelease, a draft and a downgrade of what the tap holds are refused.
  **Deferred:** v0.1.0 validated the asset and its hash, but did not require a checksum file on releases without one.
- [x] One commit, signed by GitHub, writes `Formula/<name>.rb` (or `Casks/<name>.rb`) with `catalog/<name>/index.json` in the canonical form of the hub contract, and `icon.svg` and `og.png` when they pass their checks; the message is `chore(<name>): publish vX.Y.Z` with the `Source:` and `Publisher:` trailers.
- [ ] Without `.github/card.json` at the tag, the Formula is published alone with a warning; the tap's site shows it under "Just published".
  **Deferred:** v0.1.0 tested Formula publication without a manifest. The exact historical Just published rendering for that case could not be independently verified before the later catalog redesign.
- [x] The commit is tagged `<name>--vX.Y.Z`; a rerun with the same files writes nothing and never moves the tag, a lost tag is put back on the publication commit.
- [x] A rerun of the brew job never runs GoReleaser: the README shows the whole workflow, from `brews` with `skip_upload: true` to the brew job.
- [x] `hub-kit.mjs` and its fixtures are vendored byte for byte; unit tests and an end-to-end test against a fake GitHub cover every decision.

## Out of scope

- Rendering a Formula from GoReleaser's `artifacts.json` instead of `brews`: only if GoReleaser drops `brews`.
- The tap's side: tolerance of publisher errors, reading `catalog/`, the provenance check (octolab/homebrew-tap#12).
- Moving the projects to the brew job, and the variables `PUB_<NAME>` themselves.

<!-- 2026-12-07T10:21Z https://github.com/octomation/brew-action/issues/1#issuecomment-7478948884
Shipped in v0.1.0. v0.2.0 changed parts of it: the gate is `PUB_BREW` of the tap's organization and fails closed, the record of schema 2 is built from the repository instead of `.github/card.json`, and `thumb.png` replaces `og.png`; [CONTRACT.md](https://github.com/octomation/brew-action/blob/v0.2.1/CONTRACT.md) describes the current behaviour.
-->
