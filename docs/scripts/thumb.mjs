// Renders scripts/thumb.html to public/thumb.png (2400×1260: a 1200×630
// viewport at a device scale of 2) with headless Chrome, and prints the box
// of the version label in the pixels of the image. playwright-core is not a
// dependency of the site: point PLAYWRIGHT_CORE at an installed copy, or run
// it where `playwright-core` resolves; PLAYWRIGHT_CHANNEL=chrome uses the
// installed Google Chrome.
import { fileURLToPath } from 'node:url'

const core = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const { chromium } = core.default ?? core
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2, colorScheme: 'light' })
await page.goto(new URL('thumb.html', import.meta.url).href)
await page.waitForLoadState('networkidle')
await page.screenshot({ path: fileURLToPath(new URL('../public/thumb.png', import.meta.url)) })
const box = await page.locator('.version').boundingBox()
const px = (v) => Math.round(v * 2)
console.log('version label:', JSON.stringify({ x: px(box.x), y: px(box.y), width: px(box.width), height: px(box.height) }))
await browser.close()
