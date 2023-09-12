# brew-action documentation

An English site for brew-action v0.1.0: a landing page that plays one release from the tag to `brew upgrade`, the guides of a project’s release workflow, the reference and the changelog. Nextra 4 on Next.js, the stack and layout shared with octomation/install-action, octomation/vanity-action, octomation/skills-action, octopot/indexit, octomation/maintainer and octopot/sushi.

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
| `components/brew.jsx` | The landing’s illustrations: the release stage, the job, the gate, the decision and the record. The Formula of octomation/maintainer v0.6.2 is `tests/fixtures/tap/maintainer.rb`, the hashes and the tagline are made up; the checks, decisions, messages, the commit and the tag are the action’s own |
| `components/reveal.jsx` | Fades a block in when it scrolls into view |
| `content/quick-start.md` | Get started: the GoReleaser setting, the artifact, the gate and the secrets, the job, the manifest, the first release |
| `content/publish.md` | The steps of a publication, the gate, the decision table, the commit, the tag, a race on main, a dry run, the log |
| `content/formula.md` | The Formula and the Cask: what is read and every rule with its message; `scripts/package.mjs` names it as its contract |
| `content/record.md` | The manifest `.github/card.json`, the record `catalog/<name>/`, the icon and the preview, no manifest |
| `content/decisions.md` | Why it works this way: a job after the release, GoReleaser’s file, the gate, one commit, tags that never move, the checksums, the Publisher |
| `content/reference.md` | Inputs, outputs, the step summary, the exit codes, the commit, the tag and the tokens |
| `content/check-command.md` | The `check` command for maintainers |
| `content/troubleshooting.md` | Every warning, notice and refusal of the action and the check command, quoted, with its fix |
| `content/changelog/index.mdx` | Release overview |
| `content/changelog/v0.1.0.md` | The release notes, also the GitHub release body (no front matter: `cd.yml` reads its first line) |
| `content/**/_meta.js` | Navigation order and labels |
| `navigation.mjs` | Release groups in the sidebar; keeps published release URLs unchanged |
| `app/globals.css` | Shared styles, byte-identical to octopot/indexit |
| `app/brand.css` | brew-action’s tokens over the shared styles: ivory paper, malt ink, amber, a little gold |
| `app/landing.css` | The landing page and its consoles, dark in either theme; the blocks of install-action’s landing, renamed `ba-` |
| `app/layout.jsx` | Site identity and Nextra theme |
| `app/[[...mdxPath]]/page.jsx` | Page titles and social metadata |
| `public/icon.svg` | The favicon: a gold mug with its foam on amber |
| `public/og.png` | The social preview of the home page, 1733×908 (see [below](#social-preview-image)) |
| `scripts/og.html`, `scripts/og.mjs` | The source of `og.png` and its renderer |

The public origin in metadata comes from `SITE_URL` (see `site.mjs`). Internal links use Next.js/Nextra and keep the configured base path. Get started lives at `/quick-start/`; the guides stay at the top level, such as `/publish/` and `/formula/`. The changelog is a section of the same sidebar, with All releases first; `navigation.mjs` groups release pages into `v0.1.x` and later branches, newest first. Add each release note and its label to `content/changelog/_meta.js`; keep the notes at `content/changelog/{tag}.md`, without front matter, so published links and `cd.yml` stay valid.

Until v0.1.0 is tagged, its changelog card says `UPCOMING`, the landing’s pill “Upcoming release” and its release band “THE UPCOMING RELEASE”. The release commit that the tag points at turns them into `LATEST`, “Latest release” and “THE LATEST RELEASE”, as AGENTS.md describes for every release.

The guides restate the action’s contract: when an input, an output, a decision or a message changes in `action.yml` or `scripts/`, change the page that quotes it, and the illustrations in `components/brew.jsx` that show it.

## Social preview image

`public/og.png`, 1733×908 RGB, is the social preview of the home page; other pages share a link without an image (`app/[[...mdxPath]]/page.jsx`). On ivory paper with a faint grid, it shows the `🍻 brew-action` wordmark, the slogan "Ship the release. brew upgrade picks it up." with the second sentence in amber, the monospaced line "One Formula in. One commit with its record out." and the version label at the bottom left. On the right are two panes of the landing’s release stage, held at the end of the run: the checks of the action with its decision, and the signed tap commit with its diff and the release tag.

`scripts/og.html` uses the styles of `app/brand.css` and `app/landing.css`. Render it with headless Chrome, with a copy of `playwright-core` the script can import:

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core/index.js npm run og
```

The version label `v0.1.0` is set in `ui-monospace` (Menlo on macOS), weight 600, 26 px, colour `#9a4f0e`; its box is x 96, y 818, 94×26 px. A release changes only the text of `.version` in `og.html` and renders again; the script prints the box of the label. Compare the result with the previous image: only the pixels inside that box may change.

## Change the domain

The site is served from the custom domain `brew-action.octolab.org`, recorded as `pages.cname` in [`.github/settings.json`](../.github/settings.json), with HTTPS enforced; `octomation.github.io/brew-action/` redirects to it, keeping the path. The build bakes the domain into asset paths and metadata, and changing it in Settings → Pages triggers no rebuild. To change it:

1. Change Settings → Pages → Custom domain, and keep Enforce HTTPS on once the certificate is issued.
2. Update `pages.cname` to match (remove it for the default domain), and the places that spell the domain out: the build command here, `site.mjs`, `AGENTS.md`, the root `README.md`, and `tests/pages.test.mjs`, which asserts `pages.cname`. Push to main: a change to `.github/settings.json` runs [`cd.docs.yml`](../.github/workflows/cd.docs.yml), which rebuilds and deploys the site; otherwise run `gh workflow run cd.docs.yml -f reason="domain change"`.

The daily [`doctor.yml`](../.github/workflows/doctor.yml) compares the Pages configuration with `.github/settings.json`, HTTPS enforcement included, and checks the live site.
