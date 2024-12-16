# brew-action documentation

An English site for brew-action v0.2.0: a landing page that plays one release from the tag to `brew upgrade`, the guides of a project’s release workflow, the reference and the changelog. Nextra 4 on Next.js, the stack and layout shared with octomation/install-action, octomation/vanity-action, octomation/skills-action, octopot/indexit, octomation/maintainer and octopot/sushi.

## Run locally

Use Node 24 (the CI version). From `docs/`:

```sh
npm ci
npm run dev
```

Open the local URL printed by Next.js, normally <http://localhost:3000>.

## Build

For GitHub Pages, from `docs/`:

```sh
npm ci
TARGET=static SITE_URL=https://brew-action.octolab.org/ npm run build
```

This is everything CI needs: no install in the repository root. Static output is written to `docs/dist/`. `SITE_URL` is required; add `BASE_PATH=/brew-action` only when hosting under a path, as on the default `octomation.github.io/brew-action/`. The [Pages workflow](../.github/workflows/cd.docs.yml) supplies both: from the Pages configuration on main, from `.github/settings.json` for pull requests.

For a production server: `npm run build`, then `npm start`.

## Edit the content

| Location | Purpose |
| --- | --- |
| `content/index.mdx` | The landing page: the hero, the release stage, one section per idea, the release workflow, the release band, the install band |
| `components/brew.jsx` | The landing’s illustrations: the release stage, the job, the gate, the decision and the record. The Formula of octomation/maintainer v0.6.2 is `tests/fixtures/tap/maintainer.rb` and the record is the one the check command prints for it; the hashes are made up; the checks, decisions, messages, the commit and the tag are the action’s own |
| `components/reveal.jsx` | Fades a block in when it scrolls into view |
| `content/quick-start.md` | Get started: the skill, the GoReleaser setting, the card, the gate and the secrets, `cd.hub.yml` and the job `hub` that calls it, the check in CI, the first release |
| `content/publish.md` | The steps of a publication, the gate, the record, its neighbours and its schema, the decision table, the commit, the history, the tag, a race on main, publishing again by hand, a dry run, the log |
| `content/formula.md` | The Formula and the Cask: what is read and every rule with its message; `scripts/package.mjs` names it as its contract |
| `content/record.md` | The record `catalog/<name>/index.json` and its fields, the card from the repository (description, website, topics `<axis>--<value>`, README, `thumb.png`, `icon.svg`), the neighbours, the history `history/<name>/<tag>.json`, a revoked package, the schema `schema/brew.cue`, what a project and a tap provide, a record of v0.1.0 |
| `content/decisions.md` | Why it works this way: a job after the release, GoReleaser’s file, one variable keyed by repository id that fails closed, the tap the caller names, the schema the action owns, the card from the description, the promises of the catalog, one record per package and a file per version, neighbours the publisher reports, one workflow for every hub, one commit, tags that never move, the checksums, pins by SHA, the Publisher |
| `content/reference.md` | The three commands, inputs, outputs, the decisions, the step summary, the exit codes, the commits, the record, the history, the link, the tag, the tokens and the pins |
| `content/check-command.md` | The command line: `check` before a tag (the card the tap would get, the axes, its refusals and warnings), `check --release`, `link` and `link --hub` |
| `content/describe.md` | The `describe` command: the first filling of a tap, once and locally; its cases, the neighbours from `link --hub`, the history, the check before it writes |
| `content/migration.md` | From v0.1.0: what the tap and a project change |
| `content/troubleshooting.md` | Every warning, notice and refusal of the action, the command line, the check of the tap and `describe`, quoted, with its fix |
| `content/changelog/index.mdx` | Release overview |
| `content/changelog/{tag}.md` | The release notes, also the GitHub release body and the announcement of changelog-action: the heading `# vX.Y.Z — Slogan.` with a slogan of at most 48 characters, and in the front matter, if any, a one-line `description` of at most 400 |
| `content/**/_meta.js` | Navigation order and labels |
| `navigation.mjs` | Release groups in the sidebar; keeps published release URLs unchanged |
| `app/globals.css` | Shared styles, byte-identical to octopot/indexit |
| `app/brand.css` | brew-action’s tokens over the shared styles: ivory paper, malt ink, amber, a little gold |
| `app/landing.css` | The landing page and its consoles, dark in either theme; the blocks of install-action’s landing, renamed `ba-` |
| `app/layout.jsx` | Site identity and Nextra theme |
| `app/[[...mdxPath]]/page.jsx` | Page titles and social metadata |
| `public/icon.svg` | The favicon: a gold mug with its foam on amber |
| `public/thumb.png` | The picture of the project, 2400×1260: the `og:image` of the home page and the picture of every release announcement (see [below](#the-picture)) |
| `scripts/thumb.html`, `scripts/thumb.mjs` | The source of `thumb.png` and its renderer |

The public origin in metadata comes from `SITE_URL` (see `site.mjs`). Internal links use Next.js/Nextra and keep the configured base path. Get started lives at `/quick-start/`; the guides stay at the top level, such as `/publish/` and `/formula/`. The changelog is a section of the same sidebar, with All releases first; `navigation.mjs` groups release pages into `v0.1.x` and later branches, newest first. Add each release note and its label to `content/changelog/_meta.js`; keep the notes at `content/changelog/{tag}.md`, so published links and `cd.yml` stay valid. `cd` checks the note and the picture with `.github/scripts/release-note.mjs` before the release exists: what changelog-action would refuse never gets a release.

The newest release's changelog card says `LATEST`, the landing’s pill “Latest release” and its release band “THE LATEST RELEASE”; the release commit of the next version moves them to it, as AGENTS.md describes for every release.

The guides restate the action’s contract: when an input, an output, a decision or a message changes in `action.yml` or `scripts/`, change the page that quotes it, and the illustrations in `components/brew.jsx` that show it.

## The picture

`public/thumb.png`, 2400×1260 RGB, is the picture of brew-action: the `og:image` of the home page (other pages share a link without an image, `app/[[...mdxPath]]/page.jsx`) and the picture changelog-action shows with every release; `cd` checks its size before a release. On ivory paper with a faint grid, it shows the `🍻 brew-action` wordmark, the slogan "Ship the release. brew upgrade picks it up." with the second sentence in amber, the monospaced line "One Formula in. One commit with its record out." and the version label at the bottom left. On the right are two panes of the landing’s release stage, held at the end of the run: the checks of the action with its decision, and the signed tap commit with its diff and the release tag.

`scripts/thumb.html` uses the styles of `app/brand.css` and `app/landing.css`, laid out at 1733×910 CSS pixels and zoomed to a 1200×630 viewport rendered at a device scale of 2. Render it with headless Chrome, with a copy of `playwright-core` the script can import:

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core/index.js npm run thumb
```

The version label `v0.2.0` is set in `ui-monospace` (Menlo on macOS), weight 600, 26 CSS px, colour `#9a4f0e`; its box in the image is x 133, y 1136, 130×36 px. A release changes only the text of `.version` in `thumb.html` and renders again; the script prints the box of the label in image pixels. Compare the result with the previous image: only the pixels inside that box may change.

## Change the domain

The site is served from the custom domain `brew-action.octolab.org`, recorded as `pages.cname` in [`.github/settings.json`](../.github/settings.json), with HTTPS enforced; `octomation.github.io/brew-action/` redirects to it, keeping the path. The build bakes the domain into asset paths and metadata, and changing it in Settings → Pages triggers no rebuild. To change it:

1. Change Settings → Pages → Custom domain, and keep Enforce HTTPS on once the certificate is issued.
2. Update `pages.cname` to match (remove it for the default domain), and the places that spell the domain out: the build command here, `site.mjs`, `AGENTS.md`, the root `README.md`, and `tests/pages.test.mjs`, which asserts `pages.cname`. Push to main: a change to `.github/settings.json` runs [`cd.docs.yml`](../.github/workflows/cd.docs.yml), which rebuilds and deploys the site; otherwise run `gh workflow run cd.docs.yml -f reason="domain change"`.

The daily [`doctor.yml`](../.github/workflows/doctor.yml) compares the Pages configuration with `.github/settings.json`, HTTPS enforcement included, and checks the live site.
