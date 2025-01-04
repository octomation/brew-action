#!/usr/bin/env node
// brew-action CLI: pure zero-network check on a working copy before the tag,
// verify-release of a Formula or a Cask against its published release, link,
// and describe. For maintainers. See scripts/cli.mjs.
//
//   gh api repos/<owner>/<repo> | npx --yes github:octomation/brew-action#vX.Y.Z check --repository-file - --name <name>

import { cli } from './cli.mjs'

process.exitCode = await cli(process.argv.slice(2))
