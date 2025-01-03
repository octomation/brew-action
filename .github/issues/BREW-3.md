---
code: BREW-3
id: I_kwDOWCkIs88AAAABmt-y6w
databaseId: 6893318891
number: 9
url: https://github.com/octomation/brew-action/issues/9
title: "record: write the card in schema 1, the one schema of every hub"
issueType: Feature
labels:
  - "effort: medium"
  - "scope: code"
  - "scope: docs"
  - "type: feature"
  - "impact: medium"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: OPEN
stateReason: null
duplicateOf: null
createdAt: 2026-12-09T10:41:06Z
updatedAt: 2026-12-25T11:04:18Z
lastEditedAt: 2026-12-25T11:04:18Z
closedAt: null
---

# record: write the card in schema 1, the one schema of every hub

## Motivation

Since v0.2.0 `publish` writes the card of a package, `catalog/<name>/index.json`, as `schema: 2`, and the check of the tap (CONTRACT.md §7) still reads `schema: 1` as `#V1`, the record of v0.1.0, and skips a card of a schema above 2 as newer. No catalog holds a record of the old form any more: [octolab/homebrew-tap](https://github.com/octolab/homebrew-tap) has eleven records, all of `schema: 2`.

The hubs of the line read one another's records, and [octolab/hugs](https://github.com/octolab/hugs) builds its pages from all of them. Today the number says different things in different hubs: [vanity-action](https://github.com/octomation/vanity-action) and [changelog-action](https://github.com/octomation/changelog-action) write `schema: 1`, the common core of the hubs is labelled version 1 in every schema that carries it, while install-action, brew-action and skills-action write the same core as `schema: 2`. Every reader then keeps a table of which number means what in which hub. The line moves to one rule: the card of every hub is `schema: 1`, and a number above 1 means a real change of the shape that every hub makes together. The move also adds fields: the shape of the card grows within schema 1, by fields that a reader of schema 1 may ignore.

The catalog sites of the line also move onto one build, the build of octolab/hugs, and that build knows no hub by name: what a page of a catalog shows comes from the records. Today the build repeats the rule of addresses and commands of every hub, and the copies already drift: the command of brew is written with `--formula` by the sites and without it by brew-action, the command of the skills binary differs between skills-action and the build, and the `wget` way of install exists only in the build. The action already computes the link of a release for its neighbours with `link`; the card now carries that link for itself, and the file of a version carries the command that installs that version. A record that the action can see is behind its source stops the catalog's check instead of being shown softly.

## PoC

```console
$ jq .schema catalog/maintainer/index.json
1
$ node <package>/scripts/catalog-check.mjs .
```

## Acceptance criteria

- [x] `publish` writes the card as `schema: 1` with the fields of today's `schema: 2`; `schema/brew.cue` names one form of the card, and CONTRACT.md, the documentation, the skill and the release note say so.
- [x] The form of v0.1.0 (`#V1`) is gone from the action: no reader, no schema definition, no fixture of it. A record of that form, if a catalog still holds one, is either removed or rewritten in the new form, and the release note says which.
- [x] The check of §7 accepts a card of `schema: 1`, refuses a card of `schema: 2` with a message that names the fix, and keeps the rule for a schema newer than the pinned package, now for a number above 1.
- [x] The eleven cards of octolab/homebrew-tap move to `schema: 1` in one commit, and the catalog site of the tap (`docs/hub/model.mjs` and its tests) reads them; its check in CI passes with the new release pinned.
- [x] The build of octolab/hugs expects `schema: 1` for the brew records, and its copy of the records is taken again after the move.
- [x] The Formulae and Casks stay the same byte for byte; only `index.json` and the files of `history/` change.
- [ ] The move lands together with the same move in vanity-action (https://github.com/octomation/vanity-action/issues/9), install-action (https://github.com/octomation/install-action/issues/11) and skills-action (https://github.com/octomation/skills-action/issues/11), so that no catalog site reads two meanings of one number.
- [x] The card carries its own link: `url` of the page and the commands of the life of the package, each whole and explicit about what the package is: `brew install --formula octolab/tap/<name>` or `brew install --cask octolab/tap/<name>` by how the package is built, upgrade and remove the same way, start and stop when the package is a service. The commands `link` gives the neighbours follow the same form.
- [x] The card carries the facts the page shows, read from the Formula or the Cask at the tag: the platforms, the binaries and the command that prints the installed version.
- [x] `history/<name>/<tag>.json` carries the command that installs that version when the tap can install it, and says so when it cannot.
- [x] `check` turns the two warnings of the contract about a record out of step with the tap into refusals: a Formula or Cask without a record, and a record whose tag is behind its file.

## Out of scope

- The number of the files of `history/<name>/`: they are `schema: 1` already.
- The names of the new fields: the action chooses and documents them; the build of octolab/hugs reads what the action documents.
- The build of octolab/hugs and the catalog sites: they move in their own repositories once the records carry the link.
- vanity-action and changelog-action: they write `schema: 1` already.
