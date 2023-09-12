---
title: The catalog record
description: How brew-action writes catalog/<name>/ into octolab/homebrew-tap from the project's .github/card.json — the fields, the tap's section, the icon and the preview, and what happens without a manifest.
---

# The catalog record

What a person reads about a package on `brew.octolab.org` — its title,
tagline, summary, site, icon — comes with its publication. The project
keeps it in one manifest, `.github/card.json`, which every OctoLab hub
reads; each publication writes the hub's record from it, in the same
commit as the package.

## The manifest

```json
{
  "schema": 1,
  "title": "Tact Reminders",
  "emoji": "📅",
  "tagline": "See every deadline coming.",
  "summary": "Keep reminders as Markdown notes with a window from start to due, see what is hot on one timeline and let your agent propose a change you apply.",
  "site": "https://reminders.octolab.org/",
  "changelog": "https://reminders.octolab.org/changelog/v{version}/",
  "kind": "service",
  "status": "active",
  "icon": "docs/public/icon.svg",
  "og": "docs/public/og.png",
  "hubs": {
    "tap": { "local": "http://reminders.localhost:17843/", "open": true },
    "install": { "check": "remindersctl version" }
  }
}
```

| Field | |
|:--|:--|
| `title`, `tagline`, `summary` | required: at most 60, 80 and 400 characters |
| `emoji` | optional, a short string |
| `site` | optional, an https URL |
| `changelog` | optional, an https URL with `{version}` in it |
| `kind` | `service`, `tool`, `library` or `template` |
| `status` | `active`, `experimental`, `template`, `legacy`, `fork`, `archived` or `personal` |
| `icon`, `og` | optional, paths in the project: an `.svg` and a `.png` |
| `hubs.tap.local` | a local service's address, `http://<name>.localhost:<port>/` |
| `hubs.tap.open` | `true`: the tap's page opens the local address; needs `local` |
| `hubs.tap.upstream` | `owner/name` of the project a fork follows |

The action reads the manifest at the release tag through the API, with
`github-token`: what the tag says is what the tap shows, and a new
tagline needs a release, not a pull request to the tap.

## The record

`catalog/<name>/index.json` holds the common fields, the tap's section as
`hub`, the repository and the publisher, in the one canonical form of the
hub contract: a fixed key order, nested keys sorted, two-space JSON,
everything beyond ASCII escaped, a final newline.

```json
{
  "schema": 1,
  "name": "reminders",
  "repository": "tact-app/reminders",
  "title": "Tact Reminders",
  "emoji": "📅",
  …
  "icon": "icon.svg",
  "og": "og.png",
  "hub": {
    "local": "http://reminders.localhost:17843/",
    "open": true
  },
  "publisher": "octomation/brew-action@v0.1.0"
}
```

Versions, dates and history are not in the record: the tap reads them
from the package and from the tags `<name>--vX.Y.Z`.

## The icon and the preview

`icon.svg` and `og.png` sit next to the record when the manifest names
them and they pass their checks: an SVG of at most 64 KiB with no script,
no event handler, no external reference; a PNG of at least 600×315 and at
most 2 MiB. A file that fails is left out with a warning, and the record
says `null` for it. When a later release drops one, the commit that
writes the record takes the old file away.

## Without a manifest

A project without `.github/card.json` at the tag publishes its package all
the same: no record is written, a warning says so, and the tap shows the
package from the Formula alone, under "Just published". The same goes for
a manifest that fails its check: the warning lists every problem, and a
record from an earlier release stays as it was.

## One implementation

`scripts/hub-kit.mjs` is the hub contract's one implementation: the same
bytes in every OctoLab action and hub, with its fixtures in
`tests/fixtures/hub-kit/`. It checks the manifest, builds and checks the
record, writes its canonical form, checks the icon and the preview, and
holds the gate and the trailers. Never edit the copy here: a change goes
to the master copy and then to every copy at once.
