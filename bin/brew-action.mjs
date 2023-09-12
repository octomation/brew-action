#!/usr/bin/env node
// brew-action check: checks a Formula or a Cask as the action does before it
// publishes one, and prints the catalog record of a manifest, for
// maintainers. See scripts/cli.mjs.
//
//   npx --yes github:octomation/brew-action#v0.1.0 check --formula dist/homebrew/Formula/<name>.rb

import { cli } from '../scripts/cli.mjs'

process.exitCode = await cli(process.argv.slice(2))
