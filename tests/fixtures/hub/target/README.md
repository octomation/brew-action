# The overlay of the target

Copied 2026-12-05 from the hub package, `shared/stage-3/stubs/core/`: `overlay-target.json` (data: the topics of the axes each project adds, and which projects get `thumb.png`) and `media/<block>/thumb.png` (the pictures it puts in place of `docs/public/thumb.png`). The `icon.svg` files of `media/` are the snapshots' own and are not copied.

The replay client applies it with `BREW_ACTION_OVERLAY=<this directory>` (`scripts/offline.mjs`): `add_topics` are added to the topics of every variant of the project, and a variant with `media/<its block>/thumb.png` answers that file for `docs/public/thumb.png`. With it, publish and describe build the core of `stubs/core/target/`, the core of the examples and of the stubs target and mixed. The reference tools of the package that build `stubs/core/target/` were not read or copied.
