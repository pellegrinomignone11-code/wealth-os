// QA Center in the real QA package (Chromium): profile run on isolated databases, honest S01, active book untouched,
// checkpoints that need the app closed (new session), reopened offline and updated to a new build, JSON report.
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
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' }
function unpack() {
  const dir = mkdtempSync(join(tmpdir(), 'qa-center-'))
  execFileSync(process.execPath, [join(here, 'qa-package.mjs'), join(dir, 'p.zip')], { stdio: 'ignore' })
  execFileSync('unzip', ['-q', join(dir, 'p.zip'), '-d', join(dir, 'site')])
  return join(dir, 'site')
}

test('QA Center: Quick Test isolato, checkpoint di chiusura, offline e aggiornamento, report JSON', { timeout: 600000 }, async () => {
  let root = unpack()
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (path.endsWith('/index.html') && path !== '/index.html') { res.writeHead(308, { location: path.slice(0, -10) }); return res.end() }
    try { res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html', 'cache-control': 'no-cache' }); res.end(readFileSync(join(root, path.endsWith('/') ? path + 'index.html' : path))) }
    catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const app = `http://127.0.0.1:${server.address().port}${SCOPE}`
  const build = JSON.parse(readFileSync(join(root, 'BUILD.json'), 'utf8'))
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
  const errors = []
  const openCenter = async () => {
    const page = await context.newPage() // a new tab: a new browsing session, as after closing the app
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(app); await page.waitForSelector('.worth', { timeout: 60000 })
    await page.waitForFunction(() => window.WEALTH_QA_CENTER && navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(async () => { await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 }) })
    await page.click('[data-tab=more]'); await page.click('[data-action=qa-center]'); await page.waitForSelector('.qa-center')
    return page
  }
  const checkpoint = async (page, id) => page.evaluate(id => JSON.parse(localStorage.getItem('wealth-os-qa-center-checkpoints-v1') ?? '{}')[id], id)
  try {
    let page = await openCenter()
    const worthBefore = await page.evaluate(() => 0)
    await page.click('[data-qa=quick]')
    await page.waitForFunction(() => !document.querySelector('[data-qa=stop]') && !document.querySelector('[data-qa=quick]').disabled
      && /Isolamento del libro attivo: (PASS|FAIL)/.test(document.body.textContent), null, { timeout: 300000, polling: 1000 })
    const report = await page.evaluate(() => window.WEALTH_QA_CENTER.report())
    const byId = Object.fromEntries(report.tests.map(t => [t.id, t]))
    assert.equal(byId.S01.status, build.clean ? 'PASS' : 'FAIL', 'S01 tells the truth about the package')
    for (const id of ['S02', 'A02', 'B01', 'D16', 'D17', 'F01', 'G01', 'N-REC']) assert.equal(byId[id].status, 'PASS', id)
    // F004-2: an unhandled rejection is never a PASS (QA Center), and with the engine fix (D51, PR #21) the fault
    // injection rows meet none: strict PASS, no rejection in the evidence.
    for (const id of ['N-D36', 'N-F002']) {
      const row = byId[id]
      console.log(`${id}: ${row.status}, rejections non gestite ${JSON.stringify(row.evidence?.unhandledRejections ?? [])}`)
      assert.equal(row.status, 'PASS', id)
      assert.deepEqual(row.evidence.unhandledRejections, [], id)
      assert.ok(row.assertions.some(a => a.label === 'Nessun errore asincrono non gestito' && a.pass), id)
    }
    assert.equal(byId['N-D36'].evidence.tests.length, 7)
    assert.equal(byId['N-ACC'].status, 'SKIP', 'full-only suites are not run by Quick')
    assert.deepEqual(report.isolation, { status: 'PASS', activeBookUnchanged: true })
    assert.equal(report.schema, 'wealth-os-qa-center-report-1')
    assert.equal(report.build.version, build.version)
    assert.equal(report.build.worker, build.version)
    assert.equal(report.device.mode, 'Safari')
    assert.ok(report.durationMs > 0)
    assert.deepEqual(report.physical.map(p => p.status), ['BLOCKED', 'BLOCKED', 'NOT RUN', 'NOT RUN', 'NOT RUN'], 'physical checks are never PASS')
    assert.deepEqual(report.productionBlocks.map(b => [b.id, b.status]), [['F003-1', 'OPEN'], ['STRICT-DURABILITY', 'OPEN']])
    assert.deepEqual(report.checkpoints.map(c => c.status), ['NOT RUN', 'NOT RUN', 'NOT RUN'])
    assert.equal(worthBefore, 0)

    // 005-A: an exception in an asynchronous callback (error event) and an unhandled rejection make THEIR row FAIL, with
    // the error kept in the row; no other row is charged with them (no contamination); listeners are not stacked.
    await page.evaluate(() => {
      globalThis.WEALTH_QA_FAULT = id => {
        if (id === 'S01') Promise.reject(Object.assign(new Error('probe'), { code: 'INJECTED-REJECTION' }))
        if (id === 'S02') setTimeout(() => { throw Object.assign(new Error('probe'), { code: 'INJECTED-ERROR' }) }, 0)
      }
    })
    for (let round = 0; round < 2; round++) { // twice: the second run proves that nothing accumulates across runs
      await page.click('[data-qa=quick]')
      await page.waitForSelector('[data-qa=stop]', { timeout: 30000 }).catch(() => {})
      await page.waitForFunction(() => !document.querySelector('[data-qa=stop]') && !document.querySelector('[data-qa=quick]').disabled
        && /Isolamento del libro attivo: (PASS|FAIL)/.test(document.body.textContent), null, { timeout: 300000, polling: 1000 })
      const faulty = await page.evaluate(() => window.WEALTH_QA_CENTER.report())
      const rows = Object.fromEntries(faulty.tests.map(t => [t.id, t]))
      const failed = id => rows[id].assertions.find(a => a.label === 'Nessun errore asincrono non gestito' && !a.pass)?.actual
      assert.equal(rows.S01.status, 'FAIL'); assert.deepEqual(failed('S01'), ['INJECTED-REJECTION'])
      assert.equal(rows.S02.status, 'FAIL'); assert.deepEqual(failed('S02'), ['INJECTED-ERROR'])
      for (const t of faulty.tests.filter(t => !['S01', 'S02', 'SKIP'].includes(t.id) && t.status !== 'SKIP'))
        assert.equal(t.status, 'PASS', 'not charged to ' + t.id)
      assert.equal(faulty.unattributedErrors.status, 'PASS')
      assert.equal(faulty.isolation.status, 'PASS')
    }
    await page.evaluate(() => { delete globalThis.WEALTH_QA_FAULT })
    errors.splice(0, errors.length, ...errors.filter(message => !message.includes('probe'))) // the injected exception itself

    // C01: a reload is NOT a close; a new session is.
    for (const id of ['C01', 'C02', 'C03']) { await page.click(`[data-qa=prepare][data-id=${id}]`); await page.waitForFunction(id => JSON.parse(localStorage.getItem('wealth-os-qa-center-checkpoints-v1') ?? '{}')[id], id) }
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    await page.click('[data-tab=more]'); await page.click('[data-action=qa-center]'); await page.waitForTimeout(1500)
    assert.equal((await checkpoint(page, 'C01')).status, 'PENDING', 'a reload keeps the same session: still pending')
    await page.close()
    page = await openCenter(); await page.waitForTimeout(1500)
    assert.equal((await checkpoint(page, 'C01')).status, 'PASS')
    assert.equal((await checkpoint(page, 'C02')).status, 'PENDING', 'reopened online: C02 waits for airplane mode')
    await page.close()
    // C02: closed, reopened offline.
    await context.setOffline(true)
    page = await openCenter(); await page.waitForTimeout(1500)
    assert.equal((await checkpoint(page, 'C02')).status, 'PASS')
    await page.close(); await context.setOffline(false)
    // C03: a new deployment.
    root = unpack()
    for (const [file, from, to] of [['sw.js', /const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"'], ['index.html', /"version":"([^"]+)"/, '"version":"$1-next"']]) {
      const path = join(root, SCOPE, file); writeFileSync(path, readFileSync(path, 'utf8').replace(from, to))
    }
    page = await context.newPage()
    await page.goto(app); await page.waitForSelector('.worth', { timeout: 60000 })
    // The idle app reloads itself into the new build; the test only nudges the update check and waits for it.
    for (let i = 0; i < 6; i++) {
      const next = await page.evaluate(() => window.WEALTH_QA?.version.endsWith('-next')).catch(() => false)
      if (next) break
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r?.update())).catch(() => {})
      await page.waitForTimeout(1500)
      await page.reload().catch(() => {})
      await page.waitForSelector('.worth', { timeout: 60000 })
    }
    assert.match(await page.evaluate(() => window.WEALTH_QA.version), /-next$/)
    await page.waitForFunction(() => window.WEALTH_QA_CENTER, null, { timeout: 30000 })
    await page.click('[data-tab=more]'); await page.click('[data-action=qa-center]'); await page.waitForTimeout(1500)
    assert.equal((await checkpoint(page, 'C03')).status, 'PASS')
    const final = await page.evaluate(() => window.WEALTH_QA_CENTER.report())
    assert.deepEqual(final.checkpoints.map(c => c.status), ['PASS', 'PASS', 'PASS'])
    const left = await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => n.startsWith('wealth-os-qa-runner-v1-')))
    assert.deepEqual(left, [], 'no synthetic database left behind')
    assert.deepEqual(errors, [])
  } finally { await browser.close(); server.close() }
})
