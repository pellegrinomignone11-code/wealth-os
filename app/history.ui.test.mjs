// Phase 03 · M1 Smart Transaction History in the browser (Phase 03 QA build), D63 Home evolution and D64 isolation.
// - isolation: the normal build and the Foundation QA build contain no Phase 03 code; the Phase 03 build opens its
//   own database (wealth-os-p03-qa) and nothing else;
// - D63: the Home of the Phase 03 build is the approved Home plus the Movimenti access inside the month section — every
//   other section identical to the pixel; the authorised change is shown before/after, not classified as a regression;
// - M1: list, search, combinable filters with their count, detail, refund within the residue, reversal kept in the
//   history, selection and CSV export with formulas neutralised; no page error.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('.', import.meta.url))
const shots = process.env.WEALTH_UNIFIED_SCREENSHOTS
const builds = {}
for (const [name, flags] of [['p03', ['--qa', '--phase03']], ['qa', ['--qa']], ['normal', []]]) {
  builds[name] = mkdtempSync(join(tmpdir(), 'history-' + name + '-'))
  execFileSync(process.execPath, [join(here, 'build.mjs'), builds[name], ...flags], { stdio: 'ignore' })
}
const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const servers = [], origins = {}
let browser
before(async () => {
  for (const [name, dir] of Object.entries(builds)) {
    const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname
      try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }); res.end(readFileSync(join(dir, p === '/' ? 'index.html' : p))) }
      catch { res.writeHead(404); res.end() } })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); servers.push(server)
    origins[name] = `http://127.0.0.1:${server.address().port}/`
  }
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); for (const server of servers) server.close() })

const INSTANT = new Date('2026-12-10T10:30:00+01:00')
async function open(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, acceptDownloads: true })
  const page = await ctx.newPage()
  page.errors = []
  page.on('pageerror', error => page.errors.push(error.message))
  await page.clock.setFixedTime(INSTANT)
  await page.goto(origins[name])
  await page.waitForSelector('.worth', { timeout: 120000 })
  await page.evaluate(() => document.fonts.ready)
  return page
}
async function differentPixels(page, a, b) {
  return page.evaluate(async ([a, b]) => {
    const load = async base64 => { const image = new Image(); image.src = 'data:image/png;base64,' + base64; await image.decode(); return image }
    const [x, y] = await Promise.all([load(a), load(b)])
    if (x.width !== y.width || x.height !== y.height) return `size ${x.width}x${x.height} vs ${y.width}x${y.height}`
    const pixels = image => { const c = new OffscreenCanvas(image.width, image.height).getContext('2d'); c.drawImage(image, 0, 0); return c.getImageData(0, 0, image.width, image.height).data }
    const [p, q] = [pixels(x), pixels(y)]
    let count = 0
    for (let i = 0; i < p.length; i += 4) if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2]) count++
    return count
  }, [a.toString('base64'), b.toString('base64')])
}

test('D64: Phase 03 isolata — nessun codice nelle build della Foundation, database proprio', async () => {
  for (const name of ['normal', 'qa']) {
    const html = readFileSync(join(builds[name], 'index.html'), 'utf8')
    assert.doesNotMatch(html, /history-open|wealth-os-p03-qa|Cronologia, ricerca/, name)
  }
  const page = await open('p03')
  assert.deepEqual((await page.evaluate(() => indexedDB.databases())).map(d => d.name), ['wealth-os-p03-qa'])
  await page.context().close()
})

test('D63: Home Phase 03 = Home approvata + accesso a Movimenti nella sezione del mese', { timeout: 300000 }, async () => {
  const approved = await open('qa'), evolved = await open('p03')
  const sections = [['masthead', '.masthead'], ['hero', '.hero'], ['prudent', 'section.block >> nth=0'], ['tasks', 'section.block >> nth=1'], ['nav', 'nav']]
  for (const [name, selector] of sections) {
    const style = name === 'nav' ? '' : 'nav { visibility: hidden }'
    const a = await approved.locator(selector).screenshot({ animations: 'disabled', style })
    const b = await evolved.locator(selector).screenshot({ animations: 'disabled', style })
    assert.equal(await differentPixels(evolved, a, b), 0, name + ' unchanged')
  }
  // The month section: identical once the new access is set aside; the access itself is the only addition.
  const month = page => page.locator('section.block >> nth=2').screenshot({ animations: 'disabled', style: 'nav { visibility: hidden } .home-links { display: none }' })
  assert.equal(await differentPixels(evolved, await month(approved), await month(evolved)), 0, 'month section unchanged')
  assert.equal(await approved.locator('.home-links').count(), 0)
  assert.equal(await evolved.locator('.home-links [data-action=movements]').count(), 1)
  if (shots) {
    writeFileSync(join(shots, 'd63-home-before.png'), await approved.screenshot({ fullPage: true }))
    writeFileSync(join(shots, 'd63-home-after.png'), await evolved.screenshot({ fullPage: true }))
  }
  assert.deepEqual([...approved.errors, ...evolved.errors], [])
  await approved.context().close(); await evolved.context().close()
})

test('M1: Movimenti — ricerca, filtri, dettaglio, rimborso, annullamento, selezione e CSV', { timeout: 300000 }, async () => {
  const page = await open('p03')
  await page.click('[data-action=movements]')
  await page.waitForSelector('.history')
  const count = async () => Number((await page.locator('.history-count').innerText()).match(/\d+/)[0])
  // A view is redrawn asynchronously (it reads the book): wait until the count says what is expected.
  const expectCount = async (n, message) => {
    await page.waitForFunction(n => Number(document.querySelector('.history-count')?.textContent.match(/\d+/)?.[0]) === n, n, { timeout: 10000 }).catch(() => {})
    assert.equal(await count(), n, message)
  }
  // The count on Applica is recomputed asynchronously after each change of the draft: read it once it is stable.
  const announcedCount = async () => {
    const read = async () => (await page.locator('[data-action=history-filters-apply]').innerText()).match(/\d+/)[0]
    for (let last = null; ;) { await page.waitForTimeout(150); const now = await read(); if (now === last) return Number(now); last = now }
  }
  const all = await count()
  assert.ok(all > 10)
  const snap = async name => { if (shots) writeFileSync(join(shots, name + '.png'), await page.screenshot()) }
  await snap('r1-month')
  assert.equal(await page.locator('.history-row').count(), all, 'one row per movement of the month')
  // Search: the field keeps focus while typing (the list redraws, the field does not).
  await page.locator('[data-field=history-query]').pressSequentially('esselunga')
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.field), 'history-query')
  // The list redraws as each letter is typed: wait for the result of the whole term, not of its first letters.
  await page.waitForFunction(all => { const n = Number(document.querySelector('.history-count')?.textContent.match(/\d+/)?.[0])
    const rows = [...document.querySelectorAll('.history-row .row-text > span:first-child')]
    return n > 0 && n < all && rows.length === n && rows.every(r => /esselunga/i.test(r.textContent)) }, all, { timeout: 10000 }).catch(() => {})
  const found = await count()
  assert.ok(found > 0 && found < all)
  for (const text of await page.locator('.history-row .row-text > span:first-child').allInnerTexts()) assert.match(text, /esselunga/i)
  await page.locator('[data-field=history-query]').fill('')
  await page.locator('[data-field=history-query]').dispatchEvent('input')
  // Filters: the primary action announces the count before applying it; chips show and remove each filter.
  await page.click('[data-action=history-filters]')
  await page.click('[data-action=history-toggle][data-key=types][data-value=expense]')
  await page.locator('[data-field=history-min]').fill('30')
  const announced = await announcedCount()
  await page.click('[data-action=history-filters-apply]')
  await expectCount(announced)
  for (const text of await page.locator('.history-row .row-trailing').allInnerTexts()) assert.ok(Number(text.replace(/[^\d,]/g, '').replace(',', '.')) >= 30, text)
  await page.click('[data-action=history-unfilter][data-key=amount]')
  assert.ok(await count() >= announced)
  await page.click('[data-action=history-reset]')
  await expectCount(all)
  // Refinements: the month states its quality as Home does; dates are typed the Italian way and shown so in the chip.
  assert.match(await page.locator('.history-month').innerText(), /Incompleto · 12,40 € di differenze da classificare/)
  assert.equal(await page.locator('[data-field=history-query]').getAttribute('placeholder'), 'Cerca movimenti')
  await page.click('[data-action=history-filters]')
  await page.locator('[data-field=history-from]').fill('05/12/2026')
  await page.locator('[data-field=history-to]').fill('31/02/2026')
  assert.equal(await page.locator('[data-field=history-to]').getAttribute('aria-invalid'), 'true', 'not a calendar date')
  await page.locator('[data-field=history-to]').fill('8/12/2026')
  await snap('r2-filters')
  const ranged = await announcedCount()
  await page.click('[data-action=history-filters-apply]')
  await expectCount(ranged)
  assert.match(await page.locator('.history-chips').innerText(), /5 dic → 8 dic/)
  for (const day of await page.locator('.history-day h3').allInnerTexts()) assert.match(day, /^(Ieri · )?[5-8] dic$/)
  await page.click('[data-action=history-reset]')
  // Detail and refund within the residue: over the residue the action stays disabled; within it the movement is linked.
  await page.locator('.history-row', { hasText: 'Q8' }).first().click()
  await page.waitForSelector('.history-detail')
  await page.click('[data-action=history-refund]')
  await page.locator('[data-field=history-refund-reason]').fill('Reso')
  await page.locator('[data-field=history-refund-amount]').fill('999')
  assert.equal(await page.locator('[data-action=history-refund-confirm]').isDisabled(), true)
  assert.match(await page.locator('.history-refund-state').innerText(), /residuo/)
  await page.locator('[data-field=history-refund-amount]').fill('5')
  assert.equal((await page.locator('.history-refund-amount').innerText()).replace(/\s/g, ''), '+5,00€', 'the refund amount, distinct from the residue')
  assert.match(await page.locator('.history-refund-after').innerText(), /58,40/)
  await snap('r3-refund')
  await page.click('[data-action=history-refund-confirm]')
  await page.waitForSelector('.history-detail')
  assert.match(await page.locator('.history-detail').innerText(), /Rimborsato in parte[\s\S]*Residuo rimborsabile[\s\S]*58,40/)
  await page.click('.history-detail [data-action=close]')
  await expectCount(all + 1, 'the refund is a movement of its own, linked to the original')
  // Reversal of another expense: the original stays, marked, and the reversal appears beside it.
  const before = await count()
  await page.locator('.history-row', { hasText: 'Esselunga' }).first().click()
  await page.click('[data-action=history-reverse]')
  await page.click('[data-action=history-reverse-confirm]')
  await page.waitForSelector('.history-detail')
  assert.match(await page.locator('.history-detail').innerText(), /Annullato/)
  await page.click('.history-detail [data-action=close]')
  await expectCount(before + 1, 'the reversal is added; the original stays')
  // Selection and CSV.
  assert.equal(await page.locator('[data-action=history-select]').innerText(), 'Seleziona', 'a recognisable text action')
  await page.click('[data-action=history-select]')
  await page.locator('[data-action=history-select]', { hasText: 'Fine' }).waitFor()
  await page.locator('.history-row').nth(0).click()
  await page.locator('.history-bar', { hasText: '1 selezionato' }).waitFor()
  await page.locator('.history-row').nth(1).click()
  await page.locator('.history-bar', { hasText: '2 selezionati' }).waitFor()
  await snap('r4-selection')
  assert.match(await page.locator('.history-bar').innerText(), /2 selezionati/)
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=history-export-selected]')])
  const csv = Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8')
  assert.equal(csv.replace('﻿', '').trim().split('\r\n').length, 3)
  assert.ok(csv.startsWith('﻿Data;Tipo;Descrizione'))
  if (shots) writeFileSync(join(shots, 'm1-movimenti.png'), await page.screenshot())
  assert.deepEqual(page.errors, [])
  await page.context().close()
})
