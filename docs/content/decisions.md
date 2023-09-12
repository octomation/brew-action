---
title: Why it works this way
description: The decisions behind brew-action — a job after the release instead of GoReleaser's push, the file GoReleaser wrote instead of a renderer, a gate in GitHub, one commit with the record, tags that never move, the checksums, and the Publisher.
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
uploads it as an artifact, and the brew job publishes it. A rerun of the
brew job reads the artifact of the same run: the release is not touched.

## The file GoReleaser wrote, not one the action renders

GoReleaser knows the archives, the binaries, the `install` block, the
service and the caveats; the action would have to learn each to render a
Formula of its own. It checks what GoReleaser wrote instead, against the
release that is out. `brews` is deprecated upstream since GoReleaser
v2.10; if it goes, the action can render the Formula from
`artifacts.json`, as install-action renders its installer, behind the same
inputs.

## A gate in GitHub

Which repository may publish which name is decided by the owner of
octolab, in GitHub, without a commit to the tap: one organization variable
per publisher, shared with the hubs that admit it. Adding a hub is one
call, nothing is read first, and two edits of different variables never
collide. The action reads the variables before anything else, with the
token it already holds; a refusal carries the commands that fix it. A
token that may not read the variables fails the job: a gate that can't be
read is a misconfiguration and is never skipped silently. Any other API
failure is a warning, not a refusal: the gate must never stop a release
because GitHub was slow, and the hub checks every publication's
provenance again.

## One commit, the package and its record

The Formula and `catalog/<name>/` land in the same commit, so the tap
never shows a package with another release's description, or a
description of a package that isn't there. The commit is made through the
API (`createCommitOnBranch`), not a clone and a push: GitHub signs it as
the App, and it fails instead of overwriting when `main` moved since the
action read it.

## Tags that never move

`<name>--vX.Y.Z` marks the commit that first published a version: the
hub reads release dates and history from these tags, not from the record.
A later render of the same version, by a newer action or with a newer
record, is a new commit and keeps the tag where it was. A tag names a
commit the action wrote, never one someone else pushed: what it marks is a
publication, with the trailers the hub's provenance check reads.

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
The brew job runs on stable tags, and the action refuses both. A patch of
an older line stays a GitHub release.

## The source tag need not be signed

skills-action and vanity-action require a signed, annotated source tag.
brew-action does not: many projects of the tap tag without a signature,
and what reaches brew is checked otherwise. The gate says which
repository may publish the name, the Formula must download the assets of
the published release with their own checksums, and the commit names the
tagged commit in its `Source:` trailer.

## The Publisher

Every commit says who wrote it: `Publisher: octomation/brew-action@vX.Y.Z`,
from the action's `package.json`, not from the ref a workflow pins: a pin
by commit SHA names the same version. `cd` refuses to release a tag that
`package.json` disagrees with.

## No dependencies

The runner runs the sources on its own Node.js 24: no npm dependencies, no
build, no `dist/` to keep in step. The site in `docs/` has its own.
