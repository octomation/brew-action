#!/usr/bin/env node
// brew-action check: the check of the action on a working copy, before the
// tag; with --release, a Formula or a Cask against its published release.
// For maintainers. See scripts/cli.mjs.
//
//   npx --yes github:octomation/brew-action#vX.Y.Z check --name <name>

import { cli } from '../scripts/cli.mjs'

process.exitCode = await cli(process.argv.slice(2))
