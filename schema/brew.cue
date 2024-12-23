// The schema of a package record of the tap, the card of a package: what a
// catalog shows about it, written as catalog/<name>/index.json next to
// Formula/<name>.rb or Casks/<name>.rb, with its picture and its icon next
// to it.
//
//   cue vet -c -d '#Record' schema/brew.cue catalog/*/index.json
//
// One form: schema 1, the number of the card of every hub. The shape grows
// within schema 1 by fields a reader of schema 1 may ignore; a number above
// 1 is a change of the shape every hub makes together. brew-action v0.2.0
// to v0.2.2 wrote the same card, without its link and its facts, as schema
// 2: #Record refuses that card, and the check of the tap names the fix
// (publish again, or brew-action rewrite).
//
// The common core (repository_id … project.license, thumb, icon) is the
// core of the hub records, version 1, defined here after the specification
// the hubs share: the definitions below are this package's own, nothing
// imports a shared file. The fields of the channel are package and
// service, the facts of the package file (platforms, binaries, apps,
// version_command, macos) and the card's own link.
//
// What CUE cannot see, a tap checks across its files: the directory is
// catalog/<name>/ and holds index.json and at most thumb.png and icon.svg;
// thumb and icon name a file that is there, and a file that is there is
// named; the package file of the record exists, its kind is the record's
// package, its version is the tag without the leading v, and its facts are
// the record's; the link is the one the rule of addresses gives for the
// name in the tap of its own url, every card of one tap; one name belongs
// to one repository_id; a published record's name is admitted to its
// repository_id by the tap's PUB_BREW.
package brew

import (
	"list"
	"strings"
	"time"
)

// A record of the tap: the card, or a record of a schema newer than this
// package knows: describe leaves such a record as it is, and the check
// passes it, since a tap updates its pinned package before a publisher can
// write the newer schema. The branch is chosen by schema rather than by a
// disjunction, so that an error names the field at fault and not the
// schema number.
#Record: {
	schema!: int & >=1
	if schema == 1 {#Card}
	if schema > 1 {#Newer}
}

// A schema above 1 that this package does not know. Schema 2 of
// brew-action v0.2.0 to v0.2.2 is not one: this package knows it, and
// refuses it.
#Newer: {
	schema!: int & >1
	if schema == 2 {
		publisher?: !~"^octomation/brew-action@v0\\.2\\.[0-2]$"
	}
	...
}

// ---------------------------------------------------------------------------
// The card, schema 1: the common core, the fields of the channel and the
// card's own link.

#Card: {
	_core

	// The number of the card of every hub.
	schema!: 1
	// the core's, named here for the link below
	project!: _
	// published: written by publish in the workflow of the publisher, about
	// its release. derived: written by describe in the tap for a package with
	// no record of this contract for the version the tap holds.
	profile!: "published" | "derived"
	// The action and its version, in both profiles:
	// "octomation/brew-action@v0.2.3".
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

	// The facts of the package file at the tag, as the catalog shows them.
	// The platforms its downloads are for, os/arch with Go's names, sorted.
	platforms!: [...#Platform] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The commands it puts on PATH: bin.install of a Formula, binary of a
	// Cask; sorted, empty for a Cask of an app alone.
	binaries!: [...#Binary] & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The apps a Cask installs, sorted; empty for a Formula.
	apps!: [...#App] & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The command that prints the installed version: the first system call
	// of the test block of a Formula when it runs one of binaries with one
	// version flag (version, --version, -version, -v, -V); null when there
	// is none, when the call runs anything else, and for a Cask.
	version_command!: (=~"^[A-Za-z0-9._+-]+( [A-Za-z0-9._+=:/@-]+)*$" & strings.MaxRunes(128)) | null
	// The lowest macOS release the package asks for, as Homebrew names it
	// (depends_on macos: :tahoe); null when it asks for none.
	macos!: =~"^[a-z]+(_[a-z]+)*$" | null

	if package == "formula" {
		apps!: []
	}
	if package == "cask" {
		version_command!: null
	}
	if version_command != null {
		// the command is one of binaries
		_command: list.Contains(binaries, strings.Split(version_command, " ")[0]) & true
	}

	// The card's own link, by the rule of addresses of the tap: the page of
	// the package in the catalog and the commands of its life, each whole
	// and explicit about the kind. What link prints for the neighbours is
	// the same url and commands.
	link!: #CardLink & {
		url!:     =~"/\(project.name)/$"
		install!: [{id!: "brew", command!: =~"^brew install --\(package) \(_tap)/\(project.name)$"}]
		life!: [
			{role!: "upgrade", command!: =~"^brew upgrade --\(package) \(_tap)/\(project.name)$"},
			{role!: "remove", command!: =~"^brew uninstall --\(package) \(_tap)/\(project.name)$"},
			if service != null {{role!: "start", command!: =~"^brew services start \(_tap)/\(project.name)$"}},
			if service != null {{role!: "stop", command!: =~"^brew services stop \(_tap)/\(project.name)$"}},
		]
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

// The link of a card, the shape every hub shares: url, the page of the
// project in the catalog; install, the ways to install the current version,
// each a whole command line; life, the commands of an installed package by
// their role. #Card holds each command of the tap to its one form:
//
//   url      <site><name>/
//   install  brew install --formula <tap>/<name>    (--cask for a Cask)
//   life     upgrade  brew upgrade --formula <tap>/<name>
//            remove   brew uninstall --formula <tap>/<name>
//            start    brew services start <tap>/<name>    a service only
//            stop     brew services stop <tap>/<name>     a service only
#CardLink: {
	url!:     #URL
	install!: [#Command, ...#Command]
	life?: [...{
		role!:    "upgrade" | "remove" | "start" | "stop"
		command!: #Line & strings.MaxRunes(512)
	}]
}

// A tap as brew names it, owner/name without the prefix homebrew-, in
// lower case.
_tap: "[a-z0-9-]+/[a-z0-9._-]+"

// os/arch, with Go's names: darwin/arm64, linux/amd64.
#Platform: =~"^[a-z0-9]+/[a-z0-9]+$"

// The name of a command or an app, no path.
#Binary: =~"^[A-Za-z0-9._+-]+$" & !="." & !=".."
#App:    #Line & strings.MaxRunes(256) & !~"/"

// The common core of a hub record, version 1, as this
// package defines it: everything of a record but schema, profile, publisher
// and the fields of the channel. project.name is in it, its form is the
// tap's. #CoreFields checks these fields of a record of the tap and lets other fields
// be; #Card embeds _core and closes the record. It is not the core of every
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

// A command of a neighbour: its id (brew, curl, wget, go-install, go-get,
// claude, codex, skills, binary today; the list is open) and the line to run.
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
	// The field of the channel: which file of the tap installed it.
	package!: "formula" | "cask"
	// The commands that install exactly this version: the card's, when the
	// tap's package file holds this version; null when it does not, since
	// Homebrew installs only the current file of a tap and keeps no other
	// version. publish of a newer version turns the file of the version it
	// replaces to null in its commit.
	//
	//   brew install --formula <tap>/<name>    (--cask for a Cask)
	install!: [{id!: "brew", command!: =~"^brew install --\(package) \(_tap)/[a-z0-9]+(-[a-z0-9]+)*$"}] | null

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
