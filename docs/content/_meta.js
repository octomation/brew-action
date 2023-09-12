export default {
  '*': { theme: { timestamp: false } },
  index: {
    title: 'Home', type: 'page', display: 'hidden',
    theme: { layout: 'full', sidebar: false, toc: false, breadcrumb: false, pagination: false, copyPage: false },
  },
  documentation: { title: 'Documentation', type: 'page', href: '/quick-start/' },
  releases: { title: 'Changelog', type: 'page', href: '/changelog/' },
  'quick-start': 'Get started',
  publish: 'What the action does',
  formula: 'The Formula and the Cask',
  record: 'The catalog record',
  decisions: 'Why it works this way',
  referenceGroup: { title: 'Reference', type: 'separator' },
  reference: 'Inputs and outputs',
  'check-command': 'Check a Formula',
  troubleshooting: 'Troubleshooting',
  releaseHistory: { title: 'Changelog', type: 'separator' },
  // release breadcrumbs link to routes without the trailing slash of the export
  changelog: { title: 'Changelog', display: 'children', theme: { pagination: false, breadcrumb: false } },
}
