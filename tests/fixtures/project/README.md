# hello

The fixture release of the tests: GoReleaser builds it with `brews` and
`homebrew_casks` set to `skip_upload: true`, as a project of the tap does,
and leaves the Formula and the Cask in `dist/homebrew/`. `tests/fake.mjs`
runs it once per test process when GoReleaser is installed; the files it
wrote with GoReleaser v2.20.3 are kept in `tests/fixtures/dist/`.
