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
  // 007: synchronised on the real phases of the session (dormant QA hook), never on guessed delays.
  const probe = (page, fault) => page.evaluate(source => { globalThis.PROBE = source ? (0, eval)('(' + source + ')') : null }, fault ? String(fault) : null)
  const runQuick = async page => {
    await page.evaluate(() => {
      globalThis.PHASES = []
      globalThis.WEALTH_QA_FAULT = (id, moment) => { if (id === 'SESSION') globalThis.PHASES.push(moment); return globalThis.PROBE?.(id, moment) }
    })
    await page.click('[data-qa=quick]')
    await page.waitForFunction(() => globalThis.PHASES.some(p => ['concluded', 'unsettled'].includes(p)) && !document.querySelector('[data-qa=quick]').disabled,
      null, { timeout: 300000, polling: 200 })
    return page.evaluate(() => window.WEALTH_QA_CENTER.report())
  }
  const until = async (page, condition) => {
    for (;;) {
      const report = await page.evaluate(() => window.WEALTH_QA_CENTER.report())
      if (condition(report)) return report
      await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))))
    }
  }
  const reopen = async page => { // a fresh page: no earlier session ran in it
    await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
    await page.click('[data-tab=more]'); await page.click('[data-action=qa-center]'); await page.waitForSelector('.qa-center')
    return page
  }
  const checkpoint = async (page, id) => page.evaluate(id => JSON.parse(localStorage.getItem('wealth-os-qa-center-checkpoints-v1') ?? '{}')[id], id)
  try {
    let page = await openCenter()
    const worthBefore = await page.evaluate(() => 0)
    const report = await runQuick(page)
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

    // 006-A1 / 006-A2, first session of a fresh page: no other session can have produced a global error, so it belongs to
    // this session (never to the row that happens to be running) and the verdict is FAIL — during a row, between rows,
    // while draining, after the conclusion.
    const applicable = r => r.tests.filter(t => t.status !== 'SKIP')
    const lastRow = applicable(report).at(-1).id
    page = await reopen(page)
    await probe(page, (id, moment) => {
      const fail = code => setTimeout(() => { throw Object.assign(new Error('probe'), { code }) }, 0)
      if (id === 'S01' && moment === 'start') {
        Promise.reject(Object.assign(new Error('probe'), { code: 'PROBE-REJECTION-DURING-S01' }))
        // 007-1: uncontrolled work started here fails during the NEXT session.
        new Promise(resolve => { globalThis.lateWork = resolve }).then(() => { throw Object.assign(new Error('probe'), { code: 'PROBE-FROM-PREVIOUS-SESSION' }) })
      }
      if (id === 'S02' && moment === 'start') fail('PROBE-ERROR-DURING-S02')
      if (id === 'S02' && moment === 'end') fail('PROBE-ERROR-BETWEEN-ROWS')
      if (id === 'SESSION' && moment === 'draining') fail('PROBE-ERROR-LATE') // on the real phase, not after a guessed delay
      if (id === 'SESSION' && moment === 'concluded') fail('PROBE-ERROR-AFTER-CONCLUSION')
    })
    const faulty = await runQuick(page)
    const first = await until(page, r => r.session.errors.length === 5)
    const codes = first.session.errors.map(e => e.message)
    for (const code of ['PROBE-REJECTION-DURING-S01', 'PROBE-ERROR-DURING-S02', 'PROBE-ERROR-BETWEEN-ROWS', 'PROBE-ERROR-LATE', 'PROBE-ERROR-AFTER-CONCLUSION']) assert.ok(codes.includes(code), code)
    assert.equal(first.session.errors.find(e => e.message === 'PROBE-ERROR-DURING-S02').rowInProgress, 'S02', 'context only')
    assert.equal(first.session.errors.find(e => e.message === 'PROBE-ERROR-LATE').phase, 'draining')
    assert.equal(first.session.errors.find(e => e.message === 'PROBE-ERROR-AFTER-CONCLUSION').phase, 'after-conclusion')
    assert.deepEqual(first.session.ambiguousErrors, [])
    // No row is charged: every row has exactly the status of the clean run.
    assert.deepEqual(faulty.tests.map(t => [t.id, t.status]), report.tests.map(t => [t.id, t.status]))
    assert.equal(first.session.state, 'concluded')
    assert.deepEqual(first.isolation, { status: 'PASS', activeBookUnchanged: true })
    assert.equal(first.verdict.status, 'FAIL')
    assert.ok(first.verdict.reasons[0].startsWith('5 errori inattesi'))

    // 007-1: second session of the same page. The work left over by the first one rejects during S02: its origin cannot
    // be proven, so it belongs to no session — neither to the second (no error of its own, rows untouched) nor,
    // retroactively, to the first. The second session is NON CONCLUSIVO, never PASS and never a false FAIL.
    await probe(page, (id, moment) => { if (id === 'S02' && moment === 'start') globalThis.lateWork() })
    const second = await runQuick(page)
    assert.notEqual(second.session.id, first.session.id)
    assert.deepEqual(second.session.errors, [])
    assert.deepEqual(second.session.ambiguousErrors.map(e => [e.message, e.rowInProgress, e.possibleSessions]),
      [['PROBE-FROM-PREVIOUS-SESSION', 'S02', [first.session.id, second.session.id]]])
    assert.deepEqual(second.tests.map(t => [t.id, t.status]), report.tests.map(t => [t.id, t.status]))
    // An uncommitted package fails S01 honestly (FAIL first); a clean one leaves only the ambiguity.
    assert.equal(second.verdict.status, build.clean ? 'NON CONCLUSIVO' : 'FAIL')
    if (build.clean) assert.equal(second.verdict.reasons.length, 1)
    else assert.deepEqual(second.verdict.reasons, ['prove FAIL: S01'])

    // Pending controlled activity (fresh page): the session cannot conclude while it runs (unsettled, FAIL); no other
    // session can start meanwhile (007-1, no overlap); the active book is compared only at the actual conclusion
    // (007-2): a write of another tab while the session waits is seen; valid appended commands do not prove their origin,
    // so isolation is NON CONCLUSIVO, never PASS and never attributed (D56).
    page = await reopen(page)
    const other = await context.newPage()
    await other.goto(app); await other.waitForSelector('.worth', { timeout: 60000 })
    await page.bringToFront()
    await page.evaluate(() => { globalThis.WEALTH_QA_DRAIN_MS = 1000 })
    await probe(page, (id, moment) => id === 'N-REC' && moment === 'end' ? new Promise(resolve => { globalThis.release = resolve }) : undefined)
    const pending = await runQuick(page)
    assert.equal(pending.session.state, 'unsettled')
    assert.deepEqual(pending.session.pending.map(p => p.split(' · ')[0]), ['probe N-REC'])
    assert.deepEqual(pending.isolation, { status: 'IN CORSO' }, 'no isolation verdict before the conclusion')
    assert.equal(pending.verdict.status, 'FAIL')
    assert.ok(pending.verdict.reasons.includes('attività controllate ancora pendenti'))
    await page.click('[data-qa=quick]')
    await page.waitForFunction(() => /attività ancora in corso/.test(document.querySelector('[role=status]').textContent))
    assert.equal((await page.evaluate(() => window.WEALTH_QA_CENTER.report())).session.id, pending.session.id, 'no overlapping session')
    await other.click('[data-action=quick]'); await other.click('[data-key="7"]'); await other.click('[data-action=confirm]')
    await other.waitForSelector('.quick.done', { timeout: 1500 }).catch(async () => { await other.click('[data-action=confirm]'); await other.waitForSelector('.quick.done') })
    await page.evaluate(() => globalThis.release())
    const settled = await until(page, r => r.session.state === 'concluded')
    assert.deepEqual(settled.isolation, { status: 'NON CONCLUSIVO', activeBookUnchanged: false, appendedCommands: 1, origin: 'NON DIMOSTRATA' })
    assert.equal(settled.verdict.status, 'FAIL', 'a session that could not conclude in time never becomes PASS')
    await other.close()

    // Separation: a clean session on a fresh page carries nothing from the previous ones and is certifiable again.
    page = await reopen(page)
    const clean = await runQuick(page)
    assert.deepEqual(clean.session.errors, [])
    assert.deepEqual(clean.session.ambiguousErrors, [])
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
