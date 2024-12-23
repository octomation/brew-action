// The rule of addresses and commands of a tap, the one code path of every
// link the action writes or checks: the link of a card, the link link
// prints for the other hubs, the command of a file of the history, the
// install output of publish, and the check of a tap (CONTRACT.md 11).
//
//   url      <site><name>/                      the card in the tap's catalog
//   install  brew install --formula <tap>/<name>
//            brew install --cask <tap>/<name>
//   life     brew upgrade --formula <tap>/<name>      (or --cask)
//            brew uninstall --formula <tap>/<name>    (or --cask)
//            brew services start <tap>/<name>         a Formula with a service
//            brew services stop <tap>/<name>
//
// <tap> is the tap repository without the prefix homebrew-, as brew names
// it (octolab/homebrew-tap is octolab/tap); <site> is the catalog site of
// the tap by SITES. Every command names the kind and the whole name: brew
// installs the tap's own package and nothing of the same name elsewhere.

import { checkName, KINDS, REPOSITORY, UsageError } from './package.mjs'

// SITES is the public rule of the card addresses: the catalog built from a
// tap shows the package <name> at <site><name>/. A tap not listed here has
// no known catalog: link gives no link for it, and publish, describe and
// rewrite refuse it, since a card carries its link.
export const SITES = { 'octolab/homebrew-tap': 'https://brew.octolab.org/' }

// siteOf is the catalog site of a tap, or null.
export const siteOf = (catalog) => SITES[String(catalog).toLowerCase()] ?? null

// tapOfSite is the tap a catalog site shows, or null.
export const tapOfSite = (site) => Object.keys(SITES).find((k) => SITES[k] === site) ?? null

// checkTap returns a tap repository, owner/name, or throws a UsageError.
export function checkTap(catalog) {
  if (typeof catalog !== 'string' || !REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${JSON.stringify(catalog ?? null)} is not owner/name: name the tap, e.g. octolab/homebrew-tap`)
  return catalog
}

const checkKind = (kind) => {
  if (!Object.hasOwn(KINDS, kind)) throw new UsageError(`kind ${JSON.stringify(kind ?? null)}: formula or cask`)
  return kind
}

// tapName is how brew names a tap repository, in lower case as brew keeps
// it: octolab/homebrew-tap is octolab/tap.
export const tapName = (catalog) => checkTap(catalog).toLowerCase().replace(/\/homebrew-/, '/')

// fullName is the whole name of a package: <tap>/<name>.
export const fullName = (catalog, name) => `${tapName(catalog)}/${checkName(name)}`

// pageOf is the card of a package in the tap's catalog, or null when the
// tap has no known catalog.
export function pageOf(catalog, name) {
  const site = siteOf(checkTap(catalog))
  return site ? `${site}${checkName(name)}/` : null
}

// installOf is the commands that install the current version of a package:
// one, brew, explicit about the kind.
export const installOf = (kind, name, catalog) => [{ id: 'brew', command: `brew install --${checkKind(kind)} ${fullName(catalog, name)}` }]

// lifeOf is the commands of the life of an installed package, in this
// order: upgrade and remove, then start and stop when the package is a
// service (a Formula with a service block; a Cask never is).
export function lifeOf(kind, name, catalog, service) {
  const full = fullName(catalog, name)
  const k = checkKind(kind)
  const life = [
    { role: 'upgrade', command: `brew upgrade --${k} ${full}` },
    { role: 'remove', command: `brew uninstall --${k} ${full}` },
  ]
  if (service === true && k === 'formula') {
    life.push({ role: 'start', command: `brew services start ${full}` }, { role: 'stop', command: `brew services stop ${full}` })
  }
  return life
}

// linkOf is the link of a card: { url, install, life }, the shape every hub
// shares; null when the tap has no known catalog. service: whether the
// package runs a service; not true, no start and stop.
export function linkOf({ catalog, name, kind, service }) {
  const url = pageOf(catalog, name)
  if (!url) return null
  return { url, install: installOf(kind, name, catalog), life: lifeOf(kind, name, catalog, service) }
}

// versionInstallOf is the install of the file of a version: the card's
// commands when the version is the one the tap's package file holds, null
// when it is not: Homebrew installs only the current file of a tap.
export const versionInstallOf = ({ catalog, name, kind, current }) => (current ? installOf(kind, name, catalog) : null)
