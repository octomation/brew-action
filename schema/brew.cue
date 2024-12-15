// The schema of a package record of the tap: what a catalog shows about a
// package, written as catalog/<name>/index.json next to Formula/<name>.rb or
// Casks/<name>.rb, with its picture and its icon next to it.
//
//   cue vet -c -d '#Record' schema/brew.cue catalog/*/index.json
//
// #Record takes both forms a tap holds while it moves to this contract:
// schema 2, written by brew-action from v0.2.0 on, and schema 1, written by
// brew-action v0.1.0 through hub-kit (catalog/harness/), until the tap's own
// describe replaces it with a derived record. #V2 and #V1 check one form
// each, with plainer messages.
//
// The common core (repository_id … project.license, thumb, icon) is the
// core of the hub records, version 1, defined here after the specification
// the hubs share: the definitions below are this package's own, nothing
// imports a shared file. The fields of the channel are package and
// service.
//
// What CUE cannot see, a tap checks across its files: the directory is
// catalog/<name>/ and holds index.json and at most thumb.png and icon.svg
// (schema 1: icon.svg and og.png); thumb and icon name a file that is there,
// and a file that is there is named; the package file of the record exists,
// its kind is the record's package, and its version is the tag without the
// leading v; one name belongs to one repository_id; a published record's
// name is admitted to its repository_id by the tap's PUB_BREW.
package brew

import (
	"strings"
	"time"
)

// A record of the tap, in either form it may hold, or of a schema newer than
// this package knows: describe leaves such a record as it is, and the check passes it, since a tap updates its pinned package
// before a publisher can write the newer schema.
// The branch is chosen by schema rather than by a disjunction, so that an
// error names the field at fault and not the schema number.
#Record: {
	schema!: int & >=1
	if schema == 2 {#V2}
	if schema == 1 {#V1}
	if schema > 2 {#Newer}
}

#Newer: {
	schema!: int & >2
	...
}

// ---------------------------------------------------------------------------
// Schema 2: the common core and the fields of the channel.

#V2: {
	_core

	// 1 was the record of brew-action v0.1.0, written by hub-kit.
	schema!: 2
	// published: written by publish in the workflow of the publisher, about
	// its release. derived: written by describe in the tap for a package with
	// no record of this contract for the version the tap holds.
	profile!: "published" | "derived"
	// The action and its version, in both profiles:
	// "octomation/brew-action@v0.2.0".
	publisher!: =~"^octomation/brew-action@v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"

	// What the publisher passed about the other hubs at the publication:
	// the neighbours the tap's catalog shows, each cut to the fields
	// the catalog takes. Absent: no neighbour is known, which is no error.
	neighbors?: #Neighbors

	// The fields of the channel.
	// Which file of the tap installs it.
	package!: "formula" | "cask"
	// The local service the Formula runs with brew services: present when the
	// Formula has a service block, null otherwise.
	service!: #Service | null

	if package == "cask" {
		service!: null
	}

	// The tap narrows the core: the tag is the version of the package file,
	// and a published record is about a stable release on GitHub, as the
	// package file's assets are the release's.
	tag!: #Tag
	if profile == "published" {
		tag!:          #Stable
		published_at!: #Time
	}
}

// The common core of a hub record, version 1, as this
// package defines it: everything of a record but schema, profile, publisher
// and the fields of the channel. project.name is in it, its form is the
// tap's. #CoreFields checks these fields of a record of the tap and lets other fields
// be; #V2 embeds _core and closes the record. It is not the core of every
// channel: project.name has the tap's form, and the release link is built
// from the tag without percent-encoding, which is the same for every tag
// #Tag takes.
#CoreFields: {
	_core
	...
}

_core: {
	// The GitHub id of the repository, which survives a transfer or a rename.
	repository_id!: int & >0
	// Its current name.
	repository!: #Repository
	// The release tag as it is in git; the channel narrows its form.
	tag!: (string & =~"^\\S+$") | null
	// The commit the tag points to, after dereferencing.
	sha!: =~"^[0-9a-f]{40}$" | null
	// When GitHub published the release of the tag, UTC to the second; null
	// for a tag that has no GitHub release.
	published_at!: #Time | null
	// What is new, from the name of the release: "<tag> — <Slogan>.".
	slogan!: #Slogan | null
	links!: {
		// The GitHub release of the tag; null with published_at. The tag is
		// percent-encoded in it, which leaves a tag of #Tag as it is.
		release!: #URL | null
	}

	project!: #Project
	// The picture, docs/public/thumb.png at the tag, copied next to the record.
	thumb!: "thumb.png" | null
	// The icon, docs/public/icon.svg at the tag, copied next to the record.
	icon!: "icon.svg" | null

	// No version: no commit and no release.
	if tag == null {
		sha!:          null
		published_at!: null
	}
	if tag != null {
		sha!: string
	}

	// A release has a page and a date, or neither, and no slogan without it.
	if published_at != null {
		links: release!: "https://github.com/\(repository)/releases/tag/\(tag)"
	}
	if published_at == null {
		slogan!: null
		links: release!: null
	}

}

// The card of the project: the common core of version 1; the name is the
// package's in the tap.
#Project: {
	// The package's name in the tap: Formula/<name>.rb or Casks/<name>.rb,
	// catalog/<name>/, and the key of PUB_BREW.
	name!: #Name
	// The name for people, from the first level-one heading of README.md.
	title!: #Line | null
	// What the project is: the description of the repository after its emoji.
	about!: #Line | null
	// The first paragraph of prose of README.md.
	description!: (#Line & strings.MaxRunes(400)) | null
	// The emoji the description of the repository starts with.
	emoji!: #Emoji | null
	// The homepage of the repository, when it is a plain https URL.
	url!: #URL | null
	// The axes, from the topics kind--…, theme--…, family--…, status--… and the
	// template flag; null when undeclared or declared with an error. The
	// values are open: one outside the dictionaries below is kept as it is.
	kind!:   #Axis | null
	theme!:  #Axis | null
	family!: #Axis | null
	// active without a status--… topic; null only for a declaration in error;
	// never archived (the Archived flag says it).
	status!: (#Axis & !="archived") | null
	// The flags of GitHub.
	archived!: bool
	fork!:     bool
	// The parent of a fork.
	upstream!: #Repository | null
	// The SPDX id GitHub found for the repository; never NOASSERTION. The
	// license of the package file is a fact of the channel: a difference is a
	// warning.
	license!: (#Line & !="NOASSERTION") | null

	if !fork {
		upstream!: null
	}
}

#Service: {
	// Where the service listens on the user's machine: the first
	// http://<name>.localhost:<port>/ in the caveats of the Formula, or the
	// service-url input; null when neither names it.
	url!: =~"^http://[a-z0-9]+(-[a-z0-9]+)*\\.localhost:[1-9][0-9]{0,4}/$" | null
	// The command that opens it when the plain address shows nothing, such as
	// "maintainer service open", from the service-open input; null to open
	// the address.
	open!: #Line | null
}

// The value of an axis: open, of the form of a topic after its prefix.
#Axis: =~"^[a-z0-9]+(-[a-z0-9]+)*$"

// The dictionaries in use, for information only: a value outside them is
// valid (check prints it as a note).
#Kind:   "cli" | "app" | "action" | "service" | "library" | "research" | "catalog" | "template" | "site"
#Theme:  "agents" | "dev-workflow" | "knowledge" | "productivity" | "go-toolkit" | "platform"
#Family: "octolab" | "tact" | "sparkle" | "hugs" | "lifeos"
#Status: "active" | "experimental" | "legacy"

// ---------------------------------------------------------------------------
// The neighbours: the thin links of the hubs the tap's catalog
// shows. url is the card in the neighbour's catalog (changelog: the release
// note of the tag); install the neighbour's commands, the first one main.

#Neighbors: {
	install?: {
		url!:     #URL
		install?: [#Command, ...#Command]
		since?:   string & =~"^\\S+$" & strings.MaxRunes(100)
	}
	skills?: {
		url!:    #URL
		skills?: [#SkillName, ...#SkillName]
	}
	vanity?: {
		url!:     #URL
		install?: [#Command, ...#Command]
	}
	changelog?: {
		url!:    #URL
		slogan?: #Line & strings.MaxRunes(48)
	}
}

// A command of a neighbour: its id (brew, curl, go-install, go-get, claude,
// codex, skills, binary today; the list is open) and the line to run.
#Command: {
	id!:      =~"^[a-z][a-z0-9]*(-[a-z0-9]+)*$"
	command!: #Line
}

#SkillName: =~"^[a-z0-9]+(-[a-z0-9]+)*$" & strings.MaxRunes(64)

// ---------------------------------------------------------------------------
// The file of a version: history/<name>/<tag>.json at the root of the
// tap, one per version the tap has held, outside catalog/. publish writes
// the file of its tag in the commit of the record; a publication of an older
// tag writes or updates only its file; the initial filling writes derived
// files for versions the tap already held, with no field it can't know.
//
//   cue vet -c -d '#Version' schema/brew.cue history/*/*.json

#Version: {
	// 1 is this form.
	schema!: 1
	// Whose release: the record's repository_id.
	repository_id!: int & >0
	// The version and its commit; a tag of a derived file may be a
	// prerelease, as the package file was.
	tag!: #Tag
	sha?: =~"^[0-9a-f]{40}$"
	// When GitHub published the release, or null without one.
	published_at?: #Time | null
	// When the version came to the tap: the date of the tap's tag
	// <name>--<tag>; absent without one.
	listed_at?: #Time
	// What is new and the release page, as in the record.
	slogan?: #Slogan | null
	links?: {
		release!: #URL | null
	}
	// The release note of the tag, from the changelog link of the
	// publication; absent without one.
	notes?: {
		url!:    #URL
		slogan?: #Line & strings.MaxRunes(48)
	}
	// published: written by publish of this tag; derived: by the initial
	// filling, from the tap's own past.
	profile!: "published" | "derived"
	// The action and its version that wrote the file.
	publisher!: =~"^octomation/brew-action@v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"
	// The field of the channel: which file of the tap installed it. Homebrew
	// installs only the current file; an older version is listed, not
	// promised to install.
	package!: "formula" | "cask"

	if profile == "published" {
		tag!:          #Stable
		sha!:          string
		published_at!: #Time
		slogan!:       _
		links!:        _
	}
	// No release, no slogan and no page.
	if published_at != _|_ if published_at == null {
		slogan?: null
		links?: release!: null
	}
}

// v<version> of the package file, a pre-release allowed.
#Tag: =~"^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$"

// A stable release.
#Stable: =~"^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"

#Name: =~"^[a-z0-9]+(-[a-z0-9]+)*$" & strings.MaxRunes(100)

// "owner/name".
#Repository: =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$"

// One emoji: 1 to 8 code points, none of them ASCII, a letter, a digit, a
// space or a control.
#Emoji: string & strings.MinRunes(1) & strings.MaxRunes(8) & !~"[\\x00-\\x7f\\p{L}\\p{N}\\p{Z}\\p{Cc}]"

// The headline of a release: one line of at most 48 characters, without a
// closing period (an ellipsis stays).
#Slogan: #Line & strings.MaxRunes(48) & !~"(^|[^.])\\.$"

// A moment in UTC to the second.
#Time: time.Format(time.RFC3339) & =~"^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$"

// An https URL with a host name and plain characters only: no quotes, angle
// brackets, backslashes, spaces, controls or user info.
#URL: =~"^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]+)?([/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$"

// One line of text, trimmed, with single spaces.
#Line: string & =~"^\\S" & =~"\\S$" & !~"[\\p{Cc}\\x{2028}\\x{2029}]" & !~"\\s{2}" & !~"[\\t\\x{85}\\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{202F}\\x{205F}\\x{3000}]"

// ---------------------------------------------------------------------------
// Schema 1: the released record of brew-action v0.1.0, written by hub-kit
// from the project's .github/card.json. Read as it is; describe replaces it
// with a derived record of schema 2. Nothing writes it any more.

#V1: {
	schema!: 1
	name!:   =~"^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$" & strings.MaxRunes(100)
	// null only in a record the maintainer wrote by hand.
	repository!: =~"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$" | null
	title!:      _v1text & strings.MaxRunes(60)
	emoji!:      (_v1text & strings.MaxRunes(16)) | null
	tagline!:    _v1text & strings.MaxRunes(80)
	summary!:    _v1text & strings.MaxRunes(400)
	site!:       _v1url | null
	changelog!:  (_v1url & =~"\\{version\\}") | null
	kind!:       "service" | "tool" | "library" | "template"
	status!:     "active" | "experimental" | "template" | "legacy" | "fork" | "archived" | "personal"
	icon!:       "icon.svg" | null
	og!:         "og.png" | null
	hub!: {
		local?:    =~"^http://[a-z0-9-]+\\.localhost:\\d{2,5}/$"
		open?:     bool
		upstream?: =~"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"
	}
	publisher!: "maintainer" | =~"^octomation/[a-z-]+-action@v\\d+\\.\\d+\\.\\d+$"

	if publisher != "maintainer" {
		repository!: string
	}
	if hub.open != _|_ if hub.open {
		hub: local!: string
	}
}

// The text of hub-kit: not empty and without the white space JavaScript's
// trim() removes at its ends. hub-kit counts lengths in UTF-16 units, CUE in
// code points: a text of astral characters near a limit is a case the two
// may judge apart, and the exact check is hub-kit's (see _v1url).
_v1text: string & =~"^[^\\s\\x{0B}\\p{Zs}\\x{FEFF}\\x{2028}\\x{2029}]" & =~"[^\\s\\x{0B}\\p{Zs}\\x{FEFF}\\x{2028}\\x{2029}]$"

// hub-kit's https URL is what new URL() parses with the https scheme and a
// host, after trim(). WHATWG URL parsing is not a regular expression, and it
// takes more than it seems ("ht\ttps://…" and a leading control character
// among them), so the schema checks the text only. It never refuses a record
// hub-kit took; the exact check of schema 1 is hub-kit's own
// checkRecord, which the file check of the tap runs (CONTRACT.md 7).
_v1url: _v1text
