# The tap and the catalog's stubs

Data, copied 2026-12-05 from the working tree of the tap, `octolab/homebrew-tap` at `2d70b63`:

- `Formula/*.rb`, `Casks/*.rb` — the package files of the tap as they are (committed);
- `catalog/` — the cards of the tap as brew-action v0.2.2 left them: the eleven derived cards of `schema: 2` of `stubs/as-is/`, records of the contract before number 1, the input of the refusals of the check and of `describe`;
- `stubs/{as-is,target,mixed,describe-failed}/catalog/` — the catalog's stubs of the four states: the catalog's data, not its code, kept here as the fixtures of this repository. Their core blocks are those of `tests/fixtures/hub/core/`. Since v0.2.4 they are cards of contract 1 of Hugs (`#BrewRecord`), with `written_by` and a list of `neighbors`, and no link.
- `hugs.json` — the tap's configuration of contract 1, added for the gate of `publish`: type `brew`, schema 1; not a copy of the tap.

Only data is copied: nothing of the tap's site or its workflows. Used by `tests/e2e-hub.test.mjs`, `tests/rules-commands.test.mjs` and `scripts/dev/dry-run.mjs`. When the form of a card changes, the stubs move with it in the same change.
