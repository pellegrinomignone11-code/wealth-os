// Certification 006 probe: global errors during, between and after the rows of a QA Center session, on a QA package ZIP,
// without hooks (works on the baseline too). Usage: node scripts/probe006.mjs <zip>   (Chromium via Playwright; synthetic demo book; loopback server)
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const zip = process.argv[2], SCOPE = '/wealth-os/app-qa/'
const root = mkdtempSync(join(tmpdir(), 'probe006-'))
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

// 006-A1: an error that does not come from the running row (a timer armed outside the rows, firing while S02 runs).
// 006-A2: an error after the last row (late) and one after the end of the run: they must still decide the result.
const page = await open()
await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(async () => { await page.reload(); await page.waitForSelector('.worth') })
await page.reload(); await page.waitForSelector('.worth')
await page.click('[data-tab=more]'); await page.click('[data-action=qa-center]'); await page.waitForSelector('.qa-center')
const finish = () => page.waitForFunction(() => !document.querySelector('[data-qa=stop]') && /Isolamento del libro attivo: (PASS|FAIL)/.test(document.body.textContent), null, { timeout: 300000, polling: 200 })
const run = async arm => {
  await page.evaluate(arm)
  await page.click('[data-qa=quick]')
  await page.waitForSelector('[data-qa=stop]', { timeout: 30000 }).catch(() => {})
  await finish()
  return page.evaluate(() => window.WEALTH_QA_CENTER.report())
}
const outcome = r => ({ verdict: r.verdict ?? '(nessun esito di sessione)', S02: r.tests.find(t => t.id === 'S02').status,
  rowsFAIL: r.tests.filter(t => t.status === 'FAIL').map(t => t.id), sessionErrors: r.session?.errors?.map(e => `${e.message} @${e.phase}/${e.rowInProgress}`) ?? null,
  unattributed: r.unattributedErrors ?? null })
const clean = await run(() => {})
out.clean = outcome(clean)
// A1: the timer is armed by the page (not by S02) and fires during S02: its origin is not S02.
out['006-A1 foreign error during S02'] = outcome(await run(() => {
  const databases = indexedDB.databases.bind(indexedDB); let armed = true
  indexedDB.databases = (...args) => { if (armed) { armed = false; queueMicrotask(() => setTimeout(() => { throw new Error('PROBE-FOREIGN-ERROR') }, 0)) } return databases(...args) }
}))
// A2: an error a moment after the run's last row and one after the run has ended.
const late = await run(() => { window.__lateArmed = true })
await page.evaluate(() => setTimeout(() => { throw new Error('PROBE-ERROR-AFTER-RUN') }, 0))
await page.waitForTimeout(600)
out['006-A2 error after the run'] = outcome(await page.evaluate(() => window.WEALTH_QA_CENTER.report()))
for (const [name, r] of Object.entries(out)) if (name !== 'clean') {
  const cleanRows = JSON.stringify(out.clean.rowsFAIL), rows = JSON.stringify(r.rowsFAIL)
  const verdict = r.verdict?.status
  r.assessment = rows !== cleanRows ? 'REPRODUCED: a row was charged with an error it did not cause'
    : verdict !== 'FAIL' ? 'REPRODUCED: the result does not show the error' : 'FIXED: rows unchanged, session verdict FAIL'
}
console.log(JSON.stringify(out, null, 1))
await browser.close(); server.close()
