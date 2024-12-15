# Repository snapshots

Snapshot date: 2026-12-05 (the time of each is `taken_at` in `files.json`): the main snapshots at 16:11–16:16 UTC, the `head/` variants at 16:55–16:59 UTC, the `tags/<tag>/` variants at 17:01 UTC. The snapshots were taken once by a snapshot script through `gh api`, with GET requests only, and are never refreshed: they are immutable input on which implementations of the rules of the shared core (edition 6) are checked. A second run leaves an existing snapshot alone; it can be taken again only with `--force`, and then `expected.json` and the stubs are rebuilt.

The set is `repos.txt`: 24 public vanity repositories and 11 tap repositories without duplicates, 29 in all. The set holds no private repositories; the script refuses to snapshot a repository with `private: true`.

## Three kinds of snapshot

A snapshot is one of three states of the release fields (section 2.1), and each repository has two or three of them in the set:

| Directory | State | Where the files come from | Block name in `stubs/core/` |
| --- | --- | --- | --- |
| `<owner>__<name>/` | main snapshot: a tag with a GitHub release for 18 repositories; no version for the 11 that have no releases | the tag of the latest stable release; without releases, the default branch | `<owner>__<name>` |
| `<owner>__<name>/head/` | no version: `release.json` is `null` | the default branch; its commit is `ref_sha` in `files.json` | `<owner>__<name>--head` |
| `<owner>__<name>/tags/<tag>/` | a snapshot at a named tag; in the set, a tag without a GitHub release for four repositories | the named tag | `<owner>__<name>--<tag>` |

Every one of the 29 repositories has a `head/` variant; a tag variant exists for octolab/pkg (`v0.12.2`), octolab/cli (`v0.6.4`), octolab/config (`v0.0.5`) and octolab/protocol (`v0.1.0`). Each variant is a full snapshot with its own `repo.json`, and an implementation reads its directory as it reads a main snapshot. The API response about the repository was taken again for the variants and matched the main snapshot byte for byte for all 29, so the fields of sections 2.2–2.4 are the same in the blocks of one repository.

The README on the default branch differs from the README at the release tag in six repositories: octolab/try, octomation/go-module, octomation/go-service, octopot/forma, octopot/guard, octopot/passport; `title` and `description` are not affected. In octolab/protocol the heading at the tag `v0.1.0` differs from the branch: `title` is `toolkit/protocol` against `protocol 🛰`.

## What a snapshot directory holds

| File | What it is |
| --- | --- |
| `repo.json` | a subset of the response of `GET /repos/{owner}/{repo}`: `id`, `full_name`, `description`, `homepage`, `topics`, `is_template`, `archived`, `fork`, `parent.full_name`, `license.spdx_id`, `default_branch`, `private` |
| `release.json` | the release: `tag_name`, `name`, `published_at`, `prerelease`, `sha` (the tag's commit after dereferencing), `tag_object` (`annotated` or `lightweight`), `selection` (how the release was chosen). No version: `null`. For a tag without a GitHub release `name`, `published_at` and `prerelease` are `null`, while `tag_name` and `sha` are filled in |
| `tags.json` | the repository's tag names, the first page of the API (up to 100): needed to see tags without a release and tags without `v`. Main snapshot only |
| `README.md` | the file `README.md` from the root at the snapshot's ref. Bytes as in the repository |
| `files.json` | `ref` and `ref_kind`: the ref the files were read from (`tag` or `default_branch`), plus `ref_sha` for the `head/` variant; `taken_at`; presence and size of `README.md`, `docs/public/thumb.png`, `docs/public/og.png`, `docs/public/icon.svg`; width and height for PNG |
| `thumb.png`, `og.png`, `icon.svg` | the files themselves, if they exist at this ref |
| `expected.json` | not part of the snapshot: the expected core (`core`) and the list of warnings and form errors (`diagnostics`) that a build script derives from the snapshot |

## How the release of a main snapshot is chosen

Of the published releases (drafts don't count), the stable one with the latest `published_at` is taken. If there are no stable releases but there are pre-releases, the latest pre-release is taken, with `"prerelease": true` in its `release.json`. `selection.github_latest` records the tag that `GET /repos/{owner}/{repo}/releases/latest` returns: for all 17 projects with a stable release it matched the chosen one.

## What is in the set

| What | How many | Repositories |
| --- | --- | --- |
| Stable release | 17 | the rest |
| Pre-release only | 1 | octomation/go-service (`v1.0.0-rc1`) |
| No releases, tags present | 4 | octolab/pkg (59 tags, latest `v0.12.2`), octolab/cli (28, `v0.6.4`), octolab/protocol (24, `v0.1.0`), octolab/config (5, `v0.0.5`) |
| Neither releases nor tags | 7 | octolab/breakit, octolab/parallel, octolab/propaganda, octomation/go-tool, octomation/tuna, octopot/fiddle, octopot/telemost |
| Release tag without `v` | 4 | octopot/forma (`2.2.3`), octopot/guard (`1.3.2`), octopot/passport (`1.1.0`), octolab/try (`4.0.2`) |
| Lightweight release tag, not annotated | 6 | octolab/testit, octolab/try, octopot/forma, octopot/guard, octopot/passport, octopot/tablo |
| Release name of the form `<tag> — <slogan>.` | 6 | lifeosm/harness, octomation/maintainer, octomation/pulse, octopot/indexit, octopot/sushi, tact-app/reminders |
| `docs/public/thumb.png` | 1 | lifeosm/harness (1200×630) |
| `docs/public/og.png` | 5 | octomation/maintainer, octomation/pulse, octopot/indexit, octopot/sushi (1733×908); tact-app/reminders (1200×630) |
| `docs/public/icon.svg` | 5 | lifeosm/harness, octomation/maintainer, octomation/pulse, octopot/indexit, octopot/sushi |
| Fork | 3 | kamilsk/godownloader, kamilsk/go-tools, kamilsk/golangci-lint; the default branch of each is `extended` |
| Template (`is_template`) | 3 | octomation/go-module, octomation/go-service, octomation/go-tool |

For the 11 repositories without a release the main snapshot is taken from the default branch, and the core carries `null` in `tag`, `sha`, `published_at`, `slogan` and `links.release`. Four of them have version tags: their core at the latest tag is a separate `tags/<tag>/` variant in the state "tag without a release".
