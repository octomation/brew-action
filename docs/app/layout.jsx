import { Footer, Layout, Navbar } from 'nextra-theme-docs'
import { Head } from 'nextra/components'
import { getPageMap } from 'nextra/page-map'
import 'nextra-theme-docs/style.css'
import './globals.css'
import './brand.css'
import './landing.css'
import { siteUrl } from '../site.mjs'
import { groupReleases } from '../navigation.mjs'

export const metadata = {
  title: { default: 'brew-action — Ship the release. brew upgrade picks it up.', template: '%s · brew-action' },
  description: 'A GitHub Action that publishes the Formula or Cask of a GoReleaser release to the OctoLab tap: after the release, one job checks the file GoReleaser wrote and commits it to octolab/homebrew-tap with the package’s catalog record, then tags the release.',
  metadataBase: new URL(siteUrl),
  icons: { icon: `${process.env.BASE_PATH || ''}/icon.svg` },
}

function withExportLinks(items) {
  return items.map(item => ({
    ...item,
    ...('frontMatter' in item && { href: item.href || `${item.route.replace(/\/$/, '')}/` }),
    ...(item.children && { children: withExportLinks(item.children) }),
  }))
}

export default async function RootLayout({ children }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <Head color={{ hue: 28, saturation: 83, lightness: { light: 33, dark: 68 } }} backgroundColor={{ light: 'rgb(251, 248, 243)', dark: 'rgb(22, 18, 14)' }}>
        {/* The site has its own dark theme, and the illustrations their own palette. */}
        <meta name="darkreader-lock" />
      </Head>
      <body>
        <Layout
          navbar={<Navbar logo={<span className="wordmark"><span className="brand-emoji" aria-hidden="true">🍻</span>brew-action</span>} projectLink="https://github.com/octomation/brew-action" />}
          pageMap={withExportLinks(groupReleases(await getPageMap()))}
          docsRepositoryBase="https://github.com/octomation/brew-action/tree/main/docs"
          footer={<Footer><div className="site-footer"><span><b>brew-action</b> <span>Ship the release. brew upgrade picks it up.</span></span><span>MIT © {new Date().getFullYear()} <a href="https://github.com/octolab">OctoLab</a></span></div></Footer>}
          search={null}
          copyPageButton={false}
          feedback={{ content: 'Something unclear?', link: 'https://github.com/octomation/brew-action/issues/new' }}
          nextThemes={{ defaultTheme: 'system' }}
        >
          {children}
        </Layout>
      </body>
    </html>
  )
}
