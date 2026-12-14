// Certification 005 probe: reproduces 005-B on a QA package ZIP without hooks (works on the baseline too).
// Usage: node scripts/probe005.mjs <zip>   (Chromium via Playwright; synthetic demo book; loopback server)
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const zip = process.argv[2], SCOPE = '/wealth-os/app-qa/'
const root = mkdtempSync(join(tmpdir(), 'probe005-'))
execFileSync('unzip', ['-q', zip, '-d', root])
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const server = createServer((req, res) => { const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (path.endsWith('/index.html') && path !== '/index.html') { res.writeHead(308, { location: path.slice(0, -10) }); return res.end() }
  try { res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html', 'cache-control': 'no-cache' }); res.end(readFileSync(join(root, path.endsWith('/') ? path + 'index.html' : path))) } catch { res.writeHead(404); res.end() } })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const app = `http://127.0.0.1:${server.address().port}${SCOPE}`
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
const open = async () => {
  const page = await context.newPage()
  page.unhandled = []
  await page.exposeFunction('__probeLog', text => page.unhandled.push(text)).catch(() => {})
  await page.addInitScript(() => addEventListener('unhandledrejection', e => globalThis.__probeLog?.('unhandledrejection ' + (e.reason?.code ?? e.reason))))
  await page.goto(app); await page.waitForSelector('.worth', { timeout: 60000 })
  return page
}
const out = {}

// 005-A is superseded by the session model of Certification 006: see scripts/probe006.mjs.

// 005-B: the refresh after a message from another tab meets an aborted read (first readonly read of `control`).
for (const variant of ['home', 'conti-draft']) {
  const a = await open(), b = await open()
  if (variant === 'conti-draft') {
    await a.click('[data-tab=accounts]')
    const host = a.locator('.phase02-host')
    await host.locator('.account-row', { hasText: 'Conto principale' }).first().click()
    await host.getByRole('button', { name: 'Sposta denaro' }).click()
    await host.locator('[name=amount]').fill('123')
  }
  const before = await a.evaluate(async () => (await new Promise(r => { const q = indexedDB.open('wealth-os-v5'); q.onsuccess = () => r(q.result) })).name)
  await a.evaluate(() => {
    const get = IDBObjectStore.prototype.get; globalThis.__armed = true
    IDBObjectStore.prototype.get = function (...args) {
      const request = get.apply(this, args)
      if (globalThis.__armed && this.name === 'control' && this.transaction.mode === 'readonly') { globalThis.__armed = false; this.transaction.abort() }
      return request
    }
  })
  // Tab B records an expense: tab A receives the BroadcastChannel message.
  await b.click('[data-action=quick]')
  await b.waitForSelector('.quick[role=dialog]')
  for (const k of ['7']) await b.click(`[data-key="${k}"]`)
  await b.click('[data-action=confirm]')
  if (!await b.waitForSelector('.quick.done', { timeout: 3000 }).catch(() => null)) { await b.click('[data-action=confirm]'); await b.waitForSelector('.quick.done') } // duplicate warning: tap again
  await a.waitForTimeout(1500)
  const alert = await a.getByRole('alert').filter({ hasText: 'Non riesco a leggere i dati' }).count()
  const draft = variant === 'conti-draft' ? await a.locator('.phase02-host [name=amount]').inputValue().catch(() => null) : null
  let retried = null
  if (alert) { await a.click('[data-action=retry]'); retried = await a.locator('.worth').waitFor({ timeout: 10000 }).then(() => 'Home reopened').catch(() => 'no') }
  out['005-B ' + variant] = { unhandled: a.unhandled, alertWithRiprova: alert, retry: retried, draft, verdict: a.unhandled.length ? 'REPRODUCED: unhandled rejection' : 'FIXED: no unhandled rejection' }
  await a.close(); await b.close()
}
console.log(JSON.stringify(out, null, 1))
await browser.close(); server.close()
