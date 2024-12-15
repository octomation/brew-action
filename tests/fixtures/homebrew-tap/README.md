# The tap and the catalog's stubs

Data, copied 2026-12-05 from the working tree of the tap, `octolab/homebrew-tap` on the branch `hub-redesign` (`/Users/kamilsk/Sandbox/octolab/homebrew-tap/hub-redesign`, HEAD `2d70b63`):

- `Formula/*.rb`, `Casks/*.rb` — the package files of the tap as they are (committed);
- `catalog/harness/` — the one record of the tap today: `schema: 1`, written by brew-action v0.1.0, with `icon.svg` and `og.png`;
- `stubs/{as-is,target,mixed,describe-failed}/catalog/` — the catalog's stubs of the four states (untracked in the tap's tree on that day; the catalog's data, not its code). Their core is `shared/stage-3/stubs/core/` unchanged.

Only data is copied: nothing of the tap's site (`docs/`), its `stubs/compose.mjs` or its workflows was read. Used by `tests/e2e-hub.test.mjs`, `tests/rules-commands.test.mjs` and `scripts/dev/dry-run.mjs`. When the catalog changes a stub, copy the four `stubs/*/catalog/` again.
