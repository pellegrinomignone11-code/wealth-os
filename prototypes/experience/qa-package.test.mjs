// The iPhone QA package, as deployed: start, offline use and update to a new deployment, with the book in IndexedDB.
// Builds the real ZIP (qa-package.mjs), serves it under /wealth-os/experience-qa/ and drives it in Chromium.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('.', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' }
const euro = text => Math.round(Number(text.replace(/[^\d,−-]/g, '').replace('−', '-').replace(/\./g, '').replace(',', '.')) * 100)

function unpack() {
  const dir = mkdtempSync(join(tmpdir(), 'qa-pkg-'))
  execFileSync(process.execPath, [join(here, 'qa-package.mjs'), join(dir, 'p.zip')], { stdio: 'ignore' })
  execFileSync('unzip', ['-q', join(dir, 'p.zip'), '-d', join(dir, 'site')])
  return join(dir, 'site')
}

test('pacchetto QA: avvio, uso offline e aggiornamento a un nuovo deployment senza perdere dati', { timeout: 240000 }, async () => {
  let root = unpack()
  const server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (path.endsWith('/')) path += 'index.html'
    try {
      const body = readFileSync(join(root, path))
      res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(body)
    } catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const app = `http://127.0.0.1:${server.address().port}/wealth-os/experience-qa/`
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(app); await page.waitForSelector('.worth', { timeout: 60000 })
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true, 'the service worker controls the app')
    const income = async () => euro(await page.locator('.flows .money').nth(0).textContent())
    const start = await income()

    // Offline: the app starts from the cache and records into IndexedDB.
    await context.setOffline(true)
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    await page.click('[data-action=quick]'); await page.click('[data-action=mode][data-id=income]')
    for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
    await page.click('[data-key="6"]'); await page.click('[data-action=category][data-id=sale]')
    await page.click('[data-action=pick-merchant]'); await page.fill('[data-field=merchant]', 'Offline QA'); await page.click('.picker [data-action=close-picker]')
    await page.click('[data-action=confirm]'); await page.waitForSelector('.done'); await page.click('.done [data-action=close]')
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    assert.equal(await income() - start, 600, 'recorded offline, still there after an offline restart')

    // A new deployment: different build identity, new cache name. Back online, the app moves to it; the book stays.
    await context.setOffline(false)
    root = unpack()
    const sw = join(root, 'wealth-os/experience-qa/sw.js')
    writeFileSync(sw, readFileSync(sw, 'utf8').replace(/wealth-experience-qa-([^']+)'/, "wealth-experience-qa-$1-next'"))
    const index = join(root, 'wealth-os/experience-qa/index.html')
    writeFileSync(index, readFileSync(index, 'utf8').replace(/"version":"([^"]+)"/, '"version":"$1-next"'))
    let version = ''
    for (let attempt = 0; attempt < 4 && !version.includes('-next'); attempt++) {
      await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r?.update())).catch(() => {})
      await page.waitForTimeout(500)
      version = await page.evaluate(() => window.WEALTH_QA?.version ?? '')
    }
    assert.match(version, /-next$/, 'the new deployment is active after reopening')
    assert.equal(await income() - start, 600, 'the update keeps the IndexedDB book')
    const caches = await page.evaluate(() => caches.keys())
    assert.deepEqual(caches.filter(name => name.startsWith('wealth-experience-qa-')).map(name => name.endsWith('-next')), [true], 'the old cache is removed')
    assert.deepEqual(errors, [])
  } finally { await browser.close(); server.close() }
})
