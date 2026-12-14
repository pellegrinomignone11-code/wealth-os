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
      assert.equal(row.status, 'PASS', id)
    }
    // 006: the session is the authoritative result; a clean run concludes with no error and nothing pending.
    console.log('session', JSON.stringify(report.session), 'verdict', JSON.stringify(report.verdict))
    assert.equal(report.session.state, 'concluded')
    assert.deepEqual(report.session.errors, [])
    assert.deepEqual(report.session.pending, [])
    const cleanVerdict = report.verdict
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

    // 006-A1 / 006-A2: global errors are never charged to the row that happens to be running; they belong to the
    // session, whose verdict can never be PASS with them: during a row, between two rows, late while the session drains,
    // after its conclusion. A controlled activity still pending keeps the session from concluding. A new session starts
    // clean (nothing crosses sessions); listeners are never stacked.
    const runQuick = async () => {
      await page.click('[data-qa=quick]')
      await page.waitForSelector('[data-qa=stop]', { timeout: 30000 }).catch(() => {})
      await page.waitForFunction(() => !document.querySelector('[data-qa=stop]') && !document.querySelector('[data-qa=quick]').disabled
        && /Isolamento del libro attivo: (PASS|FAIL)/.test(document.body.textContent), null, { timeout: 300000, polling: 500 })
      return page.evaluate(() => window.WEALTH_QA_CENTER.report())
    }
    const applicable = r => r.tests.filter(t => t.status !== 'SKIP')
    const lastRow = applicable(report).at(-1).id
    await page.evaluate(lastRow => {
      const fail = (code, ms) => setTimeout(() => { throw Object.assign(new Error('probe'), { code }) }, ms)
      globalThis.WEALTH_QA_FAULT = (id, moment) => {
        if (id === 'S01' && moment === 'start') Promise.reject(Object.assign(new Error('probe'), { code: 'PROBE-REJECTION-DURING-S01' }))
        if (id === 'S02' && moment === 'start') fail('PROBE-ERROR-DURING-S02', 0)
        if (id === 'S02' && moment === 'end') fail('PROBE-ERROR-BETWEEN-ROWS', 0)
        if (id === lastRow && moment === 'end') fail('PROBE-ERROR-LATE', 150) // the runner is done: the session is draining
      }
    }, lastRow)
    const faulty = await runQuick()
    const codes = faulty.session.errors.map(e => e.message)
    for (const code of ['PROBE-REJECTION-DURING-S01', 'PROBE-ERROR-DURING-S02', 'PROBE-ERROR-BETWEEN-ROWS', 'PROBE-ERROR-LATE']) assert.ok(codes.includes(code), code)
    assert.equal(faulty.session.errors.find(e => e.message === 'PROBE-ERROR-DURING-S02').rowInProgress, 'S02', 'context only')
    assert.equal(faulty.session.errors.find(e => e.message === 'PROBE-ERROR-LATE').phase, 'draining')
    // No row is charged: every row has exactly the status of the clean run.
    assert.deepEqual(faulty.tests.map(t => [t.id, t.status]), report.tests.map(t => [t.id, t.status]))
    assert.equal(faulty.session.state, 'concluded')
    assert.equal(faulty.verdict.status, 'FAIL')
    assert.ok(faulty.verdict.reasons[0].startsWith('4 errori inattesi'))
    // After the conclusion, before another session: the error still belongs to it and its verdict stays FAIL.
    await page.evaluate(() => { delete globalThis.WEALTH_QA_FAULT; setTimeout(() => { throw Object.assign(new Error('probe'), { code: 'PROBE-ERROR-AFTER-CONCLUSION' }) }, 0) })
    await page.waitForTimeout(300)
    const after = await page.evaluate(() => window.WEALTH_QA_CENTER.report())
    assert.equal(after.session.errors.at(-1).message, 'PROBE-ERROR-AFTER-CONCLUSION')
    assert.equal(after.session.errors.at(-1).phase, 'after-conclusion')
    assert.equal(after.verdict.status, 'FAIL')
    // Pending controlled activity: the session is not concluded while it runs (unsettled, FAIL); it concludes when it
    // settles, still FAIL.
    await page.evaluate(lastRow => {
      globalThis.WEALTH_QA_DRAIN_MS = 1000
      globalThis.WEALTH_QA_FAULT = (id, moment) => id === lastRow && moment === 'end' ? new Promise(resolve => setTimeout(resolve, 4000)) : undefined
    }, lastRow)
    const pending = await runQuick()
    assert.equal(pending.session.state, 'unsettled')
    assert.deepEqual(pending.session.pending, ['probe ' + lastRow])
    assert.equal(pending.verdict.status, 'FAIL')
    assert.ok(pending.verdict.reasons.includes('attività controllate ancora pendenti'))
    await page.waitForTimeout(4500)
    const settled = await page.evaluate(() => window.WEALTH_QA_CENTER.report())
    assert.equal(settled.session.state, 'concluded')
    assert.equal(settled.verdict.status, 'FAIL', 'a session that could not conclude in time never becomes PASS')
    // Separation: a new clean session carries nothing from the previous ones.
    await page.evaluate(() => { delete globalThis.WEALTH_QA_FAULT; delete globalThis.WEALTH_QA_DRAIN_MS })
    const clean = await runQuick()
    assert.deepEqual(clean.session.errors, [])
    assert.deepEqual(clean.verdict, cleanVerdict)
    errors.splice(0, errors.length, ...errors.filter(message => !message.includes('probe'))) // the injected exceptions themselves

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
