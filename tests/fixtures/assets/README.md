# Release assets for the replay

`<owner>__<name>/<tag>/checksums.txt` — the assets the replay client (`scripts/offline.mjs`, `BREW_ACTION_ASSETS`) lists for the release of a tag: every file of `checksums.txt` and `checksums.txt` itself. The snapshots of the hub package hold no release assets, so `publish` offline needs these.

The sums are not taken from the releases: `scripts/dev/assets.mjs` derives them from the package files themselves (2026-12-05), so they only make the package file agree with "its" release:

```sh
node scripts/dev/assets.mjs tests/fixtures/assets tests/fixtures/tap/maintainer.rb tests/fixtures/tap/sushi.rb \
  tests/fixtures/homebrew-tap/Formula/{harness,indexit,pulse,reminders}.rb
```

- `octomation__maintainer/v0.6.2` comes from `tests/fixtures/tap/maintainer.rb` and `octopot__sushi/v0.3.1` from `tests/fixtures/tap/sushi.rb`. `ci` checks both files against the real releases on every run (`check --release`, the job `formula`): their assets and their `checksums.txt` on GitHub. So these two fixtures hold the real names and sums of the archives the files download; the real `checksums.txt` may list more files.
- `lifeosm__harness/v0.2.3`, `octopot__indexit/v0.4.2`, `octomation__pulse/v0.2.1`, `tact-app__reminders/v0.1.0` come from the tap's files in `tests/fixtures/homebrew-tap/Formula/`; nothing checks them against GitHub. They serve the trial records (`scripts/dev/dry-run.mjs`).
