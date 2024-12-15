# Expected core blocks

`as-is/` — the 62 core blocks of the hub package, `shared/stage-3/stubs/core/as-is/`, copied 2026-12-05 (core.md edition 6): one per snapshot variant, named `<owner>__<name>[--head|--<tag>].json`, two-space JSON with `\u` escapes and a final newline. `tests/e2e-hub.test.mjs` checks that `scripts/dev/core-out.mjs` writes them byte for byte, offline, through the replay of `../snapshots/`.
