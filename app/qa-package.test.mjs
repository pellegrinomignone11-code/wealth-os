// The iPhone QA package, as deployed (F002-3, F002-4). Builds the real ZIP (qa-package.mjs) and serves it like
// Cloudflare Pages: /index.html and the scope without its trailing slash answer 308. Drives it in Chromium.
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
const SCOPE = '/wealth-os/app-qa/'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' }
const euro = text => Math.round(Number(text.replace(/[^\d,−-]/g, '').replace('−', '-').replace(/\./g, '').replace(',', '.')) * 100)

function unpack() {
  const dir = mkdtempSync(join(tmpdir(), 'qa-pkg-'))
  execFileSync(process.execPath, [join(here, 'qa-package.mjs'), join(dir, 'p.zip')], { stdio: 'ignore' })
  execFileSync('unzip', ['-q', join(dir, 'p.zip'), '-d', join(dir, 'site')])
  return join(dir, 'site')
}
function nextDeployment() {
  const root = unpack()
  const sw = join(root, SCOPE, 'sw.js')
  writeFileSync(sw, readFileSync(sw, 'utf8').replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"'))
  const index = join(root, SCOPE, 'index.html')
  writeFileSync(index, readFileSync(index, 'utf8').replace(/"version":"([^"]+)"/, '"version":"$1-next"'))
  return root
}

// Certification 005, reproducibility: the icons are the committed sources (app/qa-icons), never rasterised at build
// time (a rasterisation depends on the browser version and on the system fonts).
test('pacchetto QA: icone identiche ai sorgenti versionati, indipendenti dalla toolchain', () => {
  const root = unpack()
  for (const name of ['icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'])
    assert.ok(readFileSync(join(root, 'wealth-os/app-qa', name)).equals(readFileSync(join(here, 'qa-icons', name))), name)
  assert.doesNotMatch(readFileSync(join(here, 'qa-package.mjs'), 'utf8'), /from 'playwright'|chromium\./)
})

test('pacchetto QA: URL canonici e 308, controller verificato, offline, aggiornamento che protegge le bozze (Quick Entry e Conti), nessun 404', { timeout: 300000 }, async () => {
  let root = unpack()
  const requests = []
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    requests.push(path)
    // Cloudflare Pages behaviour reproduced by Codex: canonical URLs, 308 for index.html and for the bare scope.
    if (path.endsWith('/index.html')) { res.writeHead(308, { location: path.slice(0, -'index.html'.length) }); return res.end() }
    if (path === SCOPE.slice(0, -1)) { res.writeHead(308, { location: SCOPE }); return res.end() }
    try {
      const body = readFileSync(join(root, path.endsWith('/') ? path + 'index.html' : path))
      res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html', 'cache-control': 'no-cache' }); res.end(body)
    } catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
    const page = await context.newPage()
    const errors = [], failed = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('response', response => { if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`) })
    await page.goto(origin + SCOPE.slice(0, -1)) // bare scope: 308 to the canonical URL
    await page.waitForSelector('.worth', { timeout: 60000 })
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    // Controller check: the worker that controls the page is the build of the page.
    await page.waitForFunction(() => window.WEALTH_QA.worker?.state === 'attivo', null, { timeout: 10000 })
    const qa = await page.evaluate(() => window.WEALTH_QA)
    assert.equal(qa.worker.version, qa.version)
    assert.equal(requests.some(path => path.endsWith('/index.html')), false, 'index.html is never requested: precache uses canonical URLs')
    assert.deepEqual(await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r => new URL(r.url).pathname).filter(p => p.endsWith('.html'))), [])
    await page.click('[data-tab=more]')
    assert.match(await page.locator('.home .more-measure').textContent(), new RegExp(`Service worker: attivo \\(${qa.version}\\)`))
    await page.click('[data-tab=home]')
    const income = async () => euro(await page.locator('.flows .money').nth(0).textContent())
    const start = await income()

    // Offline: navigations (canonical, index.html, bare scope) are answered from the cache; recording goes to IndexedDB.
    await context.setOffline(true)
    for (const path of [SCOPE, SCOPE + 'index.html']) { await page.goto(origin + path); await page.waitForSelector('.worth', { timeout: 60000 }) }
    await page.click('[data-action=quick]'); await page.click('[data-action=mode][data-id=income]')
    for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
    await page.click('[data-key="6"]'); await page.click('[data-action=category][data-id=sale]')
    await page.click('[data-action=pick-merchant]'); await page.fill('[data-field=merchant]', 'Offline QA'); await page.click('.picker [data-action=close-picker]')
    await page.click('[data-action=confirm]'); await page.waitForSelector('.done'); await page.click('.done [data-action=close]')
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    assert.equal(await income() - start, 600, 'recorded offline, still there after an offline restart')
    await context.setOffline(false)

    // New deployment while a draft is open: the new worker waits, the draft stays, nothing reloads.
    root = nextDeployment()
    // F004-1: a draft in Conti e Carte (Sposta denaro) and then its confirmation hold the update too.
    await page.click('[data-tab=accounts]')
    const host = page.locator('.phase02-host')
    await host.locator('.account-row', { hasText: 'Conto principale' }).first().click()
    await host.getByRole('button', { name: 'Sposta denaro' }).click()
    await host.locator('[name=amount]').fill('123')
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()))
    await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(r => Boolean(r?.waiting)), null, { timeout: 30000 })
    await page.waitForTimeout(1500)
    assert.equal(await host.locator('[name=amount]').inputValue(), '123', 'the Conti draft is untouched')
    assert.equal(await page.evaluate(() => window.WEALTH_QA.version.endsWith('-next')), false, 'no reload while a Conti form is being filled')
    await host.getByRole('button', { name: 'Controlla registrazione' }).click()
    await host.locator('[data-preview]').waitFor()
    await page.evaluate(() => dispatchEvent(new Event('wealth:idle')))
    await page.waitForTimeout(1500)
    assert.equal(await host.locator('[data-preview]').count(), 1, 'the confirmation is untouched')
    assert.equal(await page.evaluate(() => window.WEALTH_QA.version.endsWith('-next')), false, 'no reload while a confirmation is on screen')
    // From Conti straight into Quick Entry (Nuovo): still something in progress, still no reload.
    await page.click('[data-action=quick]')
    for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
    await page.click('[data-key="4"]'); await page.click('[data-key="2"]')
    await page.waitForTimeout(1500)
    assert.equal(await page.locator('.quick .entry span').first().textContent(), '42', 'the draft is untouched')
    assert.equal(await page.evaluate(() => window.WEALTH_QA.version.endsWith('-next')), false, 'no reload while a sheet is open')
    // Closing the sheet makes the app idle: the new build takes over and the page reloads into it.
    await Promise.all([page.waitForEvent('load', { timeout: 30000 }), page.click('[data-action=close]')])
    await page.waitForSelector('.worth', { timeout: 60000 })
    assert.match(await page.evaluate(() => window.WEALTH_QA.version), /-next$/)
    await page.waitForFunction(() => window.WEALTH_QA.worker?.state === 'attivo', null, { timeout: 10000 })
    assert.equal(await income() - start, 600, 'the update keeps the IndexedDB book')
    assert.deepEqual((await page.evaluate(() => caches.keys())).filter(name => name.startsWith('wealth-os-app-qa-')).map(name => name.endsWith('-next')), [true], 'the old cache is removed')

    assert.deepEqual(failed, [], 'no 4xx/5xx response (favicon included)')
    assert.deepEqual(errors, [])
  } finally { await browser.close(); server.close() }
})
