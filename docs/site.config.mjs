import { member } from './kit/family.mjs'

export const site = {
  ...member('brew-action'),
  description: 'A Node.js 24 GitHub Action that verifies the Formula or Cask GoReleaser wrote and commits it with its Hugs record to a Homebrew tap such as octolab/homebrew-tap, with zero Ruby.',
  github: 'https://github.com/octomation/brew-action',
  indexDoc: 'quick-start',
  legacyDocs: ['publish', 'describe', 'formula', 'record', 'migration', 'decisions', 'reference', 'check-command', 'troubleshooting'],
  wire: {
    uses: `uses: octomation/brew-action@<sha> # vX.Y.Z\nwith:\n  token: \${{ steps.tap.outputs.token }}\n  catalog-repository: octolab/homebrew-tap\n  formula: dist/homebrew/Formula/<name>.rb`,
    command: 'gh api repos/<owner>/<repo> | npx --yes github:octomation/brew-action#vX.Y.Z check --repository-file - --name <name> --dir .',
    note: 'Replace <sha>, <owner>/<repo> and <name> for your repository. check makes zero network calls from local inputs; admitting a new repository into PUB_BREW requires a tap organization owner.',
  },
}
