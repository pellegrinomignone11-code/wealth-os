import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

const [repo, p05, p06, version] = process.argv.slice(2)
const { chromium } = createRequire(resolve(repo, 'package.json'))('playwright')
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1/').pathname
  const root = path.startsWith('/wealth-os/app-p06-qa/') ? p06 : p05
  try {
    const file = join(root, path.endsWith('/') ? path + 'index.html' : path)
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch()
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-12-20T10:30:00+01:00'))
  const ready = async () => {
    await page.waitForSelector('.home-links, [data-action=legacy-ok]')
    const notice = page.locator('[data-action=legacy-ok]')
    if (await notice.isVisible()) await notice.click()
    await page.waitForSelector('.home-links')
  }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  for (const phase of ['05', '06']) {
    await page.goto(`http://127.0.0.1:${server.address().port}/wealth-os/app-p${phase}-qa/`)
    await ready()
    await page.waitForFunction(p => navigator.serviceWorker.controller?.scriptURL.endsWith(`/app-p${p}-qa/sw.js`), phase)
  }
  const state = await page.evaluate(async () => ({
    databases: (await indexedDB.databases()).map(x => x.name).sort(),
    caches: (await caches.keys()).sort(),
    scopes: (await navigator.serviceWorker.getRegistrations()).map(r => new URL(r.scope).pathname).sort(),
  }))
  assert.deepEqual(state.databases, ['wealth-os-p05-qa', 'wealth-os-p06-qa'])
  assert.deepEqual(state.caches, ['wealth-os-app-p05-qa-' + (process.env.P05_VERSION ?? '7205af6'), `wealth-os-app-p06-qa-${version}`])
  assert.deepEqual(state.scopes, ['/wealth-os/app-p05-qa/', '/wealth-os/app-p06-qa/'])
  await context.setOffline(true)
  await page.reload()
  await ready()
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ ...state, offlineReload: 'PASS' }, null, 2))
} finally {
  await browser?.close()
  server.close()
}
