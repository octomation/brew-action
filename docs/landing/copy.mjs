// Landing copy for octomation/brew-action ("Linear × Stripe — Dichroic Laser Optics").

export const copy = {
  hero: {
    title: 'Your Homebrew tap. Decoupled from builds.',
    lead: 'Verifies GoReleaser Formulae and Casks against release SHA-256 checksums in pure Node.js and commits atomically to your Homebrew tap.',
  },

  pillars: [
    {
      title: 'Decoupled from builds',
      text: 'Rerun tap delivery from workflow artifacts without rebuilding Go binaries.',
    },
    {
      title: 'Zero Ruby runtime',
      text: 'Parses Formulae and Casks as deterministic text contracts on Node.js 24.',
    },
    {
      title: 'Backport-safe',
      text: 'Older patch tags record history without downgrading Formulae on main.',
    },
  ],

  sequence: {
    title: 'Parsed as text. Signed once.',
    lead: 'Inspects GoReleaser output without executing Ruby, matches every download URL and SHA-256 against the release, and signs one tap commit.',
    modes: [
      {
        name: 'Release publish',
        simulated: true,
        command: 'git push origin v1.2.0',
        steps: [
          { gate: 'PUB_BREW', note: 'checks tap hugs.json type=brew and repository ID admission' },
          { gate: 'Formula / Cask', note: 'extracts class or cask name, version, binaries, apps, and service' },
          { gate: 'sha256 sums', note: 'verifies each download URL and digest against release assets' },
          { gate: '#BrewRecord', note: 'validates CUE v1, commits Formula + card, tags rocket--v1.2.0' },
        ],
      },
      {
        name: 'PR preflight',
        template: true,
        command: 'gh api repos/<owner>/<repo> | npx --yes github:octomation/brew-action#vX.Y.Z check --repository-file - --name <name> --dir .',
        steps: [
          { gate: 'zero network', note: 'reads repository metadata from event-file or repository-file only' },
          { gate: 'card preview', note: 'checks description, topics, README, thumb.png, icon.svg and guides' },
          { gate: 'axes check', note: 'validates kind-- / theme-- / family-- and optional local Formula or Cask' },
          { gate: 'package-checked', note: 'reports true or false and surfaces refusals before any tag is cut' },
        ],
      },
      {
        name: 'Preview tap fill',
        template: true,
        command: 'npx --yes github:octomation/brew-action#vX.Y.Z describe --hub /path/to/homebrew-tap --catalog octolab/homebrew-tap --dry-run',
        steps: [
          { gate: 'existing tap', note: 'scans Formula/ and Casks/ of a local tap checkout without writing' },
          { gate: 'derived cards', note: 'previews #BrewRecord and history while preserving published cards' },
          { gate: 'CUE check', note: 'validates every synthesized card against Hugs contract v1' },
        ],
      },
    ],
  },

  lab: {
    eyebrow: 'Tap state, extractor & digest gate',
    title: 'Tap states, Formula mapper & SHA-256 gate.',
    lead: 'Inspect all seven tap transitions, map Ruby declarations to #BrewRecord fields, or test the bottle SHA-256 tamper gate.',
  },

  bridge: {
    contract: '#BrewRecord',
    eyebrow: 'Showcase contract',
    title: 'GoReleaser writes Ruby. Hugs builds the tap.',
    lead: 'Commits Formula/rocket.rb alongside a CUE-validated #BrewRecord in octolab/homebrew-tap.',
    recordPath: 'catalog/rocket/index.json',
    recordJson: `{
  "schema": 1,
  "type": "brew",
  "profile": "published",
  "repository_id": 700000001,
  "repository": "acme/rocket",
  "tag": "v1.2.0",
  "sha": "5b7a9aba9e46ca6d6382553aff33fee77268ddfd",
  "published_at": "2026-11-15T10:30:00Z",
  "slogan": "Launch from anywhere",
  "links": {
    "release": "https://github.com/acme/rocket/releases/tag/v1.2.0"
  },
  "written_by": "octomation/brew-action@vX.Y.Z",
  "project": {
    "name": "rocket",
    "title": "Rocket",
    "about": "Launches local services from the command line.",
    "description": "Rocket starts, watches and stops the services of a project on a laptop, with one command for each.",
    "emoji": "🚀",
    "url": "https://rocket.acme.example/",
    "kind": "cli",
    "theme": "dev-workflow",
    "family": "acme",
    "status": "active",
    "archived": false,
    "fork": false,
    "upstream": null,
    "license": "MIT"
  },
  "neighbors": [
    {
      "type": "install",
      "showcase": "octolab/install",
      "name": "rocket",
      "tag": "v1.2.0",
      "since": "v1.0.0",
      "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"]
    },
    {
      "type": "skills",
      "showcase": "octolab/skills",
      "name": "rocket",
      "tag": "v1.2.0",
      "skills": ["rocket"]
    }
  ],
  "package": "formula",
  "service": {
    "url": "http://rocket.localhost:18080/",
    "open": null
  },
  "platforms": ["darwin/amd64", "darwin/arm64", "linux/amd64", "linux/arm64"],
  "binaries": ["rocket"],
  "apps": [],
  "version_command": "rocket version",
  "macos": null,
  "icon": "icon.svg",
  "thumb": "thumb.png"
}`,
    hugsUrl: 'https://hugs.octolab.net/',
    note: 'Homebrew installs the active Formula on main; pinned historical versions link directly to the paired install script.',
    channels: [
      {
        type: 'brew',
        accent: '#ffb638',
        demo: true,
        name: 'Paired showcase',
        what: 'Formulae, Casks & brew services catalog',
        host: 'brew.octolab.org',
        href: 'https://brew.octolab.org/',
        command: 'brew install --formula octolab/tap/rocket',
      },
      {
        type: 'skills',
        accent: '#d47aff',
        name: 'Bundled agent skill',
        what: 'Migrates GoReleaser taps and wires cd.hub.yml',
        host: 'skills.octolab.org',
        href: 'https://skills.octolab.org/',
      },
      {
        type: 'changelog',
        accent: '#ff6b4a',
        name: 'Release feed',
        what: 'Announces releases with verified neighbor links',
        host: 'changelog.octolab.org',
        href: 'https://changelog.octolab.org/',
      },
    ],
  },

  agents: {
    eyebrow: 'Agent-native setup',
    title: 'Let your agent decouple GoReleaser.',
    lead: 'skills/brew-action/SKILL.md sets skip_upload: true, uploads dist/homebrew, and wires cd.hub.yml under explicit stop_if rules.',
    prompt: 'Connect this repository to octolab/homebrew-tap using octomation/brew-action. Read AGENTS.md and https://brew-action.octolab.org/docs/agents/index.md (including stop_if rules) first, set skip_upload: true in .goreleaser.yml, upload dist/homebrew in cd.yml, wire cd.hub.yml by commit SHA, and run brew-action check.',
  },

  lineup: {
    eyebrow: 'Hugs Actions family',
    title: 'Five independent channels.',
    lead: 'Connect one channel or all five — each owns its showcase while sharing CUE v1 schemas, SHA pins, and idempotent reruns.',
  },
}
