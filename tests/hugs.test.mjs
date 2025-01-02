import { test } from 'node:test'
import { checkHugsWiring } from '@octolab/hugs/test'

test('CI checks the example and the updater uses the same pinned action from the base', () => {
  checkHugsWiring(new URL('../', import.meta.url), {
    example: 'tests/fixtures/hugs/example/homebrew-tap',
    showcase: 'octolab/homebrew-tap',
    extra: ['as-is', 'target', 'published', 'neighbors'].map(state => '.brew-replay/' + state),
  })
})
