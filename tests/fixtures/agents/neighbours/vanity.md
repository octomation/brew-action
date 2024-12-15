<!-- hub:vanity v1 -->
### Go module catalog

The release workflow publishes this Go module to the module catalog with `octomation/vanity-action` (`command: publish`), in a job of its own after the release, on stable tags only. The catalog serves the import path `go.octolab.org/...` and shows a card for the module.

- Keep `go.mod` at the repository root with a `go.octolab.org/...` module path, and tag releases `vX.Y.Z`, annotated and signed; from v2 on the module path ends in `/vN`.
- Set inputs only when needed: `name` (the module's name in the catalog when it is not the repository name: kebab-case segments joined by `/`, such as `ecosystem/tablo`) and `packages` (`all`, `root`, or `auto`: all in a public repository, the root only otherwise).
- A command lives in the module root or in `cmd/<name>`: the card lists those packages named `main`.
- When `publish` is refused because the catalog does not admit the name, its message carries the command for an owner of the catalog's organization (`PUB_VANITY`). Once it has run, rerun the failed job.
<!-- /hub:vanity -->
