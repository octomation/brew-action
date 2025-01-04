---
title: Why it works this way
description: The decisions behind brew-action — a job after the release instead of GoReleaser's push, the file GoReleaser wrote instead of a renderer, one variable keyed by repository id that fails closed, the tap the caller names, a schema the action owns, contract 1 of Hugs with facts in the tap and the commands on its site, the card from the repository, a card that never stops a release, the promises of the catalog, one record per package and a file per version, neighbours the publisher reports, one workflow for every hub, one commit, tags that never move, the checksums, pins by SHA, and the Publisher.
---

# Why it works this way

## A job after the release, not GoReleaser's push

GoReleaser can push the Formula itself, and every OctoLab project did. Its
push writes the Formula and nothing else: what a person reads about the
package lived in the tap's own files, by hand, and the tap's site broke
when a release came before its card. A wrapper around goreleaser-action
could add the record, but then a failed publication could only be retried
by running the whole release again, and an immutable release can't be
published twice.

So GoReleaser keeps the Formula (`skip_upload: true`), the release job
uploads it as an artifact, and the brew job of `cd.hub.yml` publishes it.
A rerun of the brew job reads the artifact of the same run: the release
is not touched.

## The file GoReleaser wrote, not one the action renders

GoReleaser knows the archives, the binaries, the `install` block, the
service and the caveats; the action would have to learn each to render a
Formula of its own. It checks what GoReleaser wrote instead, against the
release that is out. `brews` is deprecated upstream since GoReleaser
v2.10; if it goes, the action can render the Formula from
`artifacts.json`, as install-action renders its installer, behind the same
inputs.

## One variable, keyed by repository id

Which repository may publish is decided by the owner of the tap's
organization, in GitHub, without a commit to the tap: one organization
variable, `PUB_BREW`, a JSON object of repository id to `owner/repo`,
shared with the tap alone, such as `{"325270885": "octomation/maintainer"}`.
It admits publishers and does nothing else: a repository whose id is a key
publishes, whatever Formulae and Casks it has, with one key. One variable
is the whole registry, read in one request and edited with one command
that reads it, adds the pair, writes it back and reads it again to see the
key is there. It has the form of changelog-action's `PUB_CHANGELOG`, so an
owner learns it once.

The key is the repository's id, not its name: a transferred or renamed
repository keeps its id and stays admitted, and a new repository that
takes an old name is not. The value names the repository for the people
who read the variable and decides nothing; when it no longer names the
repository, the run goes on with a warning. The action reads the
repository first, for its id, and checks it against the id of the
repository the workflow runs in.

## A name belongs to one repository: the tap says so

The gate holds no package names. Which repository a name belongs to is
the tap's own rule, written down in the tap: `ownership.yml` at its root
holds a line per name, `<name>: {"<repository id>": "owner/repo"}`, in the
tap's git history like a `CODEOWNERS` of names. Deciding the holder from
the records instead (the card, then its history) left a name with no
records free for anyone, made a revocation free the name, and gave a
maintainer no way to keep a name for a project that has not published
yet. With the file, the first publication of a name claims it in the
commit of its record, a maintainer may reserve a name by hand, and only
removing the line frees it. The card and every file of `history/<name>/`
carry the line's id, and Formulae and Casks share one namespace.
`publish` never writes a name another repository's line holds, even when
both repositories are admitted, and never claims over records of another
repository; the check of the tap refuses a name with records and no line,
and a record of another id than its line's. Neither reads an
organization variable, so a tap's CI needs no access to `PUB_BREW`, and
the gate never reads `ownership.yml`.

## The gate fails closed

Any failure to read the gate refuses: a token that may not read the
variables, a 404, a server error, the network. The job is safe to rerun,
and nothing unchecked reaches the tap; a release that waits a rerun for
its Formula costs less than a package nobody admitted. The gate comes
before the release is read and before anything is written, and a refusal
carries the command that fixes it. It states intent and stops mistakes;
it is not an access boundary: anyone who can mint a token for the tap
writes past it.

## The tap the caller names

`catalog-repository` is required and has no default: the workflow names
the tap it publishes to. The action holds nothing of one tap: its gate,
its schema and its checks work for any tap that keeps `Formula/`,
`Casks/` and `catalog/` on `main`, shares a `PUB_BREW` with itself and
installs an App with Contents: write and Variables: read. The OctoLab tap
is one such tap.

## A schema the action owns, a tap that pins it

The record is the contract between the action that writes it and the tap
that shows it, and one side has to own it. The action does:
`schema/brew.cue` sits beside the code that writes the record, changes
with it in one release. A tap pins the action version it follows and
checks every record with it, `node <brew-action>/scripts/catalog-check.mjs .`:
the same schema, and the files beside each record that CUE cannot see. A
record is vetted with cue itself, not with a port of its rules: v0.18.0,
from the runner's `PATH` or downloaded and checked against its pinned
sha256, before anything is written.

Since v0.2.4 the action no longer owns the schema: it copies contract 1 of
Hugs into `dist/schema/hugs/` (below). The tap still pins the action and checks
with it.

## The card carries its commands

A page built from the cards of several hubs used to know each hub's rule
of addresses: how the tap is named, where `--cask` goes, what `brew
uninstall` takes. Each page repeated the rule, and a page that got it
wrong showed a command that does not work. So the card carries its own
`link`: the page and every command a reader runs, written by one module,
`scripts/address.mjs`, the same code that prints `link` for the other
hubs, and held by the schema to its exact form. The kind is always named,
`--formula` or `--cask`: a name that is both a Formula elsewhere and a
Cask here installs what the card shows. The facts a page shows, the
platforms, the binaries, the apps, the command that prints the version,
the lowest macOS, are read once from the package file by the action, and
the check of the tap reads them again: a page derives nothing. The card
of every hub is `schema: 1`, one number for one form of the card.

The cost is a breaking patch, v0.2.3, and one move of the tap: `rewrite`
writes the new fields into every card in place, without the network, and
the Formulae and the Casks keep their bytes.

## Facts in the tap, the commands on its site

v0.2.4 turns the decision above around. The tap, the install script, the
skills, the vanity import path and the changelog are all showcases of
Hugs, and one contract, number 1, now holds their records: the package
`hugs`, which the action copies word for word into `dist/schema/hugs/` instead
of owning a schema of its own. A record keeps facts only: the core of the
repository and the release, the facts of the package file, its type, its
writer in `written_by`, and the links of the other showcases as a list.
The site of the tap, built by Hugs from its `hugs.json` and the lock of
the family, makes the page and every `brew` command from those facts, so
the rule of addresses lives in one place again, and it is not the
action. The action knows no tap and no site: any tap that carries a
`hugs.json` of type `brew` and contract 1 takes the same records, and
`publish` refuses a tap that does not, before it writes.

The link follows: `link` gives a `#BrewRef`, the tap, the name, the tag,
Formula or Cask and whether it runs a service, and no url or command. The
cost is another breaking patch: every record v0.1.0 to v0.2.3 wrote is of
the former contract, and the check of the tap refuses it until its
project publishes again or `describe` writes a derived card. `rewrite`
goes: one move in place per form of the card is a tool nobody needs once
the records hold only facts.

## The card from the repository

A project already says what it is: in the description of its repository,
its homepage, its topics, the heading of its README, the picture of its
site and the name of its release. Every OctoLab hub reads the same, by
the same rules, so one repository gives one card everywhere. A manifest
of its own in each repository would be a second place to keep in step,
and v0.1.0's `.github/card.json` was one. What only the package knows,
the address of a local service and the command that opens it, comes from
the Formula's `caveats` or an input of the job.

## A card never stops a release

A release is out before the brew job runs; refusing it for a missing
emoji or a picture of the wrong size would leave the tap behind the
release for something `brew` never reads. So `publish` refuses only on
who publishes and what is installed: the gate, the repository, the
release, the package file. Anything wrong in the card is `null` and a
warning, and `check` refuses on the same form errors earlier, on the pull
request, when fixing them costs nothing.

## Zero network calls in `check`

Before v0.4.1, `check` made up to six HTTP requests per run — reading the
repository from the GitHub API, fetching the previous release's Formula or
Cask from the tap anonymously (hitting shared runner IP rate limits), and
probing `ownership.yml` and `PUB_BREW`. Reading the previous release's
Formula also produced false refusals whenever a pull request introduced a
`service do` block before the next release existed in the tap.

From v0.4.1 onward, `check` is a pure function of explicit local inputs:
`event-file` (such as `${{ github.event_path }}`) or `repository-file`,
the working copy (`README.md`, `docs/public/`, `.github/hugs.json`), and
an optional local `formula` or `cask` file. It makes zero HTTP requests,
needs no tap or token, reports whether a package file was checked through
the `package-checked` output, and is completely deterministic. Tap write
guarantees are unchanged: `publish` still enforces `PUB_BREW` fail-closed
and `ownership.yml` before any write, and `catalog-check`/`vet` checks the
tap checkout. Release asset verification moved to the dedicated CLI
command `verify-release`.

## The promises of the catalog

The catalog states its contract, and the publisher decides how to meet
it: everything the catalog shows is computed by the action on the
publisher's side, kept in the record, and the record sits in git. The
tap calls no API and rebuilds nothing about the world on a schedule. The
trade-offs that follow, as every OctoLab hub states them:

1. The catalog does not follow the repositories to bring its records up
   to date: a new description, topics, site, the archived flag, a rename,
   a release note edited after the publication do not reach it by
   themselves. The way to bring them is in the contract: publish again,
   the `Hubs` workflow by hand, an empty tag for the latest stable
   release.
2. What a record says about its neighbours is what the publisher passed
   when it published. It may disagree with the neighbouring catalog (a
   publication passed in one channel and failed in another; a neighbour
   was revoked). That is allowed, and publishing again fixes it.
3. No word of a neighbour, no block of it. A missing link is no error,
   for the record, the build or the publication.
4. A revoked package leaves the catalog; what was already installed is
   revoked by the means of its ecosystem: the Formula stays with
   `disable!`, and Homebrew refuses to install it.
5. The App token of the publication step is minted without `permission-*`
   inputs and gets every permission of the App's installation: reading
   the admission variable `PUB_BREW` needs it. The owner accepts the
   risk: every publisher is in the owner's own organizations.

## One record per package, and a file per version

`catalog/<name>/index.json` is the record of the newest publication: each
one replaces the record before it. `brew` installs only the Formula the
tap holds now, and the record describes what it installs. Beside it,
`history/<name>/<tag>.json` is one small file per version the tap has
held, written in the commit of its publication: the tag, its commit, the
day the tap got it, the slogan and the release note. Until v0.2.4 it also
said whether the tap installs it, with the card's command in `install`;
since then it holds no command, and which version the tap installs is the
card's `tag`. The catalog builds
its list of versions from these files, not from the tags of the tap or
the history of git; no copies of cards or package files are kept, and an
older version is listed, not installable.

## Neighbours the publisher reports

A project is in several hubs: the tap, the install script, the skills,
the vanity import path, the changelog. Each hub shows what the others say
about the project, but none reads another: `cd.hub.yml` first runs the
`link` step of every hub, each a thin link of facts of the contract, and
hands the list to every publication as `links`. The record keeps them as
they came, the link into the tap itself aside, in the order of the
types. A link is
computed from the tag and the inputs alone, never from a hub, so a
failed `link` costs a block on a card and nothing else.

## One workflow for every hub

A project's release workflow calls one reusable workflow, `cd.hub.yml`,
in a job `hub` after the release is built: it finds the tag, collects the
links and runs a job per hub. Each hub's skill owns its areas between the
`# hub:` markers and nothing else, so the skills in any order give one
file, and a project's own steps outside the markers stay. The same file
runs by hand with a tag to publish again, without a release; a failed
publication is a job to rerun on its own. `check` belongs to the CI,
where a pull request shows it, not to the release.

## One commit, the package and its record

The Formula and `catalog/<name>/` land in the same commit, so the tap
never shows a package with another release's record, or a record of a
package that isn't there. The commit is made through the
API (`createCommitOnBranch`), not a clone and a push: GitHub signs it as
the App, and it fails instead of overwriting when `main` moved since the
action read it.

## Tags that never move

`<name>--vX.Y.Z` marks the commit that first published a version: the
record is overwritten, the tag stays. The catalog reads the dates of the
versions from the history files, not from the tags. A later publication
of the same version, by a newer action, with a new description or by
hand, is a new commit and keeps the tag where it was. A tag names a commit the action wrote, never
one someone else pushed: what it marks is a publication, with the
trailers the tap reads.

## The checksums of the release

A Formula carries a sha256 for each archive. GoReleaser packs the time
into its archives, so two runs of one tag give two sets of sums; a Formula
of the other run installs nothing, with a checksum mismatch on every
machine. The action binds each url to the sha256 of its own block and
compares it with the release's checksum of that very file, so only the
Formula of the published archives gets to the tap, and no sum of another
platform passes beside a url.

## Stable releases, never a downgrade

`brew upgrade` follows the version in the tap. A prerelease there would
reach every machine that upgrades; an older version would downgrade them.
So a prerelease tag is a `skip`, green and writing nothing, and a tag
older than the tap's package writes only the file of its version in the
history: the Formula, the record and the tags stay. A patch of an older
line is listed, and stays a GitHub release.

## The source tag need not be signed

skills-action and vanity-action require a signed, annotated source tag.
brew-action does not: many projects of the tap tag without a signature,
and what reaches brew is checked otherwise. The gate says which
repository may publish, by its id, the tap's card which repository holds
the name, the Formula must download the assets of
the published release with their own checksums, and the commit names the
tagged commit in its `Source:` trailer.

## The Publisher

Every commit says who wrote it: `Publisher: octomation/brew-action@vX.Y.Z`,
from the action's `package.json`, not from the ref a workflow pins: a pin
by commit SHA names the same version. `cd` refuses to release a tag that
`package.json` disagrees with.

## Pins by SHA

A tag can move; a commit can't. Every `uses:` of the workflows a project
gets, and of the action's own, is pinned by the commit SHA of a released
tag, with the version in a comment for people and for Dependabot, which
updates both. The skill pins brew-action by the commit of the tag of its
own version, resolved when it connects a project (an annotated tag is
peeled: the tag object is no pin); without the network, or before the tag
exists, it pins the tag marked `# pin: sha after release` on the same
line and says so, and a later run with the network pins the SHA. No
patch release is cut for a pin. Dependabot does not update the `npx
github:octomation/brew-action#…` of the maintainer's command line.

## Running from a tag

The action, CLI and tap check run on Node.js 24 without an npm install.
The build takes the project rules and CUE schema from one Hugs revision.
CI rebuilds the three entry points and checks every file in `dist/`.
The action verifies the SHA-256 of the pinned cue release it downloads.
