// Renders the QA package icons from icon.svg. Run only when the icon changes, then commit the PNGs:
//   node app/qa-icons/render.mjs
// The package copies the committed files and never rasterises at build time: a rasterisation depends on the browser
// version and on the system fonts, so two machines would produce different PNGs (Certification 005, reproducibility).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('.', import.meta.url))
const icon = readFileSync(join(here, 'icon.svg'))
const browser = await chromium.launch()
const page = await browser.newPage()
for (const size of [180, 192, 512]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0}</style><img src="data:image/svg+xml;base64,${icon.toString('base64')}" width="${size}" height="${size}">`)
  await page.screenshot({ path: join(here, `icon-${size}.png`) })
}
await browser.close()
