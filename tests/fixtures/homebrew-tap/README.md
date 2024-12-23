# The tap and the catalog's stubs

Data, copied 2026-12-05 from the working tree of the tap, `octolab/homebrew-tap` at `2d70b63`:

- `Formula/*.rb`, `Casks/*.rb` — the package files of the tap as they are (committed);
- `catalog/` — the cards of the tap as brew-action v0.2.2 left them: the eleven derived cards of `schema: 2` of `stubs/as-is/` before the card of schema 1, the input of `rewrite` and of the refusals of the check;
- `stubs/{as-is,target,mixed,describe-failed}/catalog/` — the catalog's stubs of the four states (untracked in the tap's tree on that day; the catalog's data, not its code). Their core blocks are those of `tests/fixtures/hub/core/`. Since v0.2.3 they are cards of schema 1, as `rewrite` writes them from the cards of schema 2 and the package files here.

Only data is copied: nothing of the tap's site (`docs/`), its `stubs/compose.mjs` or its workflows was read. Used by `tests/e2e-hub.test.mjs`, `tests/rules-commands.test.mjs` and `scripts/dev/dry-run.mjs`. When the catalog changes a stub, copy the four `stubs/*/catalog/` again.
