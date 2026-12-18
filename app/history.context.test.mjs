// Phase 03 · M1 hardening — every Movimenti operation stays bound to the financial context (book and activation
// generation) in which it was prepared. Two tabs of the Phase 03 QA build share one database: tab B restores a backup
// and activates it while tab A has Movimenti open or an operation pending.
// - P1: Movimenti never shows the previous book after a change of book;
// - P1: a refund (or a reversal) prepared before the restore is never recorded in the newly active book;
// - Ripeti, selection and export follow the same rule; nothing pending moves to another book;
// - P2: impossible filter dates (99/99/2026) are refused without an exception;
// - D68: in the same book, a confirmation is bound to the economic conditions the person saw (residual, status): if
//   they change before the write, nothing is recorded and a new confirmation is asked; a retry never changes meaning.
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
const dir = mkdtempSync(join(tmpdir(), 'history-context-'))
const out = mkdtempSync(join(tmpdir(), 'history-context-files-'))
execFileSync(process.execPath, [join(here, 'build.mjs'), dir, '--qa', '--phase03'], { stdio: 'ignore' })
const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp' }
let server, origin, browser
before(async () => {
  server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname
    try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }); res.end(readFileSync(join(dir, p === '/' ? 'index.html' : p))) }
    catch { res.writeHead(404); res.end() } })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}/`
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.close() })

const INSTANT = new Date('2026-12-10T10:30:00+01:00')
async function tabs() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true })
  await ctx.clock.setFixedTime(INSTANT)
  const page = async () => {
    const p = await ctx.newPage()
    p.errors = []
    p.on('pageerror', error => p.errors.push(error.message))
    await p.goto(origin)
    await p.waitForSelector('.worth', { timeout: 120000 })
    return p
  }
  const a = await page()
  const b = await page()
  return { ctx, a, b }
}
const tab = (page, id) => page.locator(`nav [data-tab="${id}"]`).click()
const count = async page => Number((await page.locator('.history-count').innerText()).match(/\d+/)[0])
async function movements(page) {
  await tab(page, 'home')
  await page.click('[data-action=movements]')
  await page.waitForSelector('.history')
}
// The whole active book, as the app exports it (Altro → Backup e ripristino).
async function backup(page) {
  await tab(page, 'more')
  await page.getByRole('button', { name: 'Backup e ripristino' }).click()
  const host = page.locator('.phase02-host')
  await host.getByRole('button', { name: 'Prepara copia' }).click()
  const href = await host.getByRole('link', { name: 'Scarica copia' }).getAttribute('href')
  const file = join(out, 'copy-' + Date.now() + '.json')
  writeFileSync(file, await page.evaluate(async url => (await fetch(url)).text(), href))
  await tab(page, 'home')
  return file
}
// Restores `file` and activates it: a new book (new id, next activation generation) with the same event ids. Each call
// activates a fresh copy of the same backup, so the active book always holds what `file` holds.
async function switchBook(page, file) {
  await tab(page, 'more')
  await page.getByRole('button', { name: 'Backup e ripristino' }).click()
  await page.getByLabel(/^Seleziona (una )?copia/).setInputFiles(file)
  await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  await tab(page, 'home')
}
// What the active book holds, read by a fresh tab.
async function activeCount(ctx) {
  const p = await ctx.newPage()
  await p.goto(origin)
  await p.waitForSelector('.worth', { timeout: 120000 })
  await movements(p)
  const n = await count(p)
  const detail = async text => { await p.locator('.history-row', { hasText: text }).first().click(); await p.waitForSelector('.history-detail')
    const t = await p.locator('.history-detail').innerText(); await p.click('.history-detail [data-action=close]'); return t }
  const q8 = await detail('Q8')
  await p.close()
  return { n, q8 }
}
// HISTORY_BASELINE=1 runs the same scenarios on a build without the fix and reports each outcome instead of stopping at
// the first failure (reproduction on the baseline); the notices are then not expected.
const baseline = process.env.HISTORY_BASELINE === '1'
const outcome = (ok, message) => baseline ? console.log(`BASELINE ${ok ? 'PASS' : 'FAIL'} · ${message}`) : assert.ok(ok, message)
// The outcome is checked in the book first (what matters), then the notice that tells the person.
const settle = async page => {
  await page.waitForTimeout(1500)
  // On the baseline the operation may have gone through and left its sheet open: back to the list.
  if (baseline) for (const close of ['.history-detail [data-action=close]', '.quick [data-action=close]', '.quick.done [data-action=close]'])
    if (await page.locator(close).count()) await page.locator(close).first().click()
}
const changed = async page => {
  if (baseline) return
  await page.locator('.history-notice').waitFor({ timeout: 5000 })
  assert.match(await page.locator('.history-notice').innerText(), /libro attivo è cambiato/)
}

test('P1: un rimborso o uno storno preparati prima del ripristino non entrano nel libro appena attivato', { timeout: 300000 }, async () => {
  const { ctx, a, b } = await tabs()
  const file = await backup(b)
  await movements(a)
  const before = await count(a)
  // Refund prepared in tab A on the original book.
  await a.locator('.history-row', { hasText: 'Q8' }).first().click()
  await a.click('[data-action=history-refund]')
  await a.locator('[data-field=history-refund-reason]').fill('Reso')
  await a.locator('[data-field=history-refund-amount]').fill('5')
  await switchBook(b, file) // tab B activates a copy: same event ids, another book
  await a.click('[data-action=history-refund-confirm]')
  await settle(a)
  let active = await activeCount(ctx)
  outcome(active.n === before, `refund: nothing recorded in the newly active book (${active.n} vs ${before})`)
  outcome(/Stato\s+Attivo[\s\S]*Rimborsato\s+0,00[\s\S]*Residuo rimborsabile\s+63,40/.test(active.q8), 'refund: the original in the new book is not refunded (residue 63,40 €)')
  await changed(a)
  if (!baseline) assert.equal(await a.locator('.history-refund').count(), 0, 'the pending refund is withdrawn, not carried over')
  // Reversal prepared before a second change of book: same rule.
  await a.locator('.history-row', { hasText: 'Esselunga' }).first().click()
  await a.click('[data-action=history-reverse]')
  await switchBook(b, file)
  await a.click('[data-action=history-reverse-confirm]')
  await settle(a)
  active = await activeCount(ctx)
  outcome(active.n === before, `reversal: nothing recorded in the newly active book, a fresh copy (${active.n} vs ${before})`)
  await changed(a)
  // In the active book, the same operation, prepared again, works.
  await a.locator('.history-row', { hasText: 'Q8' }).first().click()
  await a.click('[data-action=history-refund]')
  await a.locator('[data-field=history-refund-reason]').fill('Reso')
  await a.locator('[data-field=history-refund-amount]').fill('5')
  await a.click('[data-action=history-refund-confirm]')
  await a.waitForSelector('.history-detail')
  assert.match(await a.locator('.history-detail').innerText(), /Rimborsato in parte/)
  outcome(![...a.errors, ...b.errors].length, 'no page error ' + [...a.errors, ...b.errors].join(', '))
  await ctx.close()
})

test('P1: Movimenti, Ripeti, selezione ed esportazione seguono il libro attivo', { timeout: 300000 }, async () => {
  const { ctx, a, b } = await tabs()
  const file = await backup(b) // the book as it is now
  await movements(a)
  const original = await count(a)
  // Tab A adds a reversal: its book now differs from the copy.
  await a.locator('.history-row', { hasText: 'Esselunga' }).first().click()
  await a.click('[data-action=history-reverse]')
  await a.click('[data-action=history-reverse-confirm]')
  await a.waitForSelector('.history-detail')
  await a.click('.history-detail [data-action=close]')
  await a.waitForFunction(n => Number(document.querySelector('.history-count')?.textContent.match(/\d+/)?.[0]) === n, original + 1)
  // Selection pending in A, then B activates the copy.
  await a.click('[data-action=history-select]')
  await a.locator('.history-row').nth(0).click()
  await a.locator('.history-bar', { hasText: '1 selezionato' }).waitFor()
  await switchBook(b, file)
  let downloads = 0
  a.on('download', () => downloads++)
  await a.click('[data-action=history-export-selected]')
  await settle(a)
  outcome(downloads === 0, 'selection: nothing exported after the change of book')
  outcome(await count(a) === original, `Movimenti shows the active book (${await count(a)} vs ${original})`)
  await changed(a)
  if (!baseline) assert.equal(await a.locator('.history-bar').count(), 0, 'the selection is withdrawn')
  // Any later view reads the active book; a stale read never replaces it.
  await a.click('[data-action=history-month][data-id="-1"]')
  await a.click('[data-action=history-month][data-id="1"]')
  await a.waitForFunction(n => Number(document.querySelector('.history-count')?.textContent.match(/\d+/)?.[0]) === n, original, { timeout: 5000 }).catch(() => {})
  outcome(await count(a) === original, 'Movimenti after a later view shows the active book')
  // Ripeti prepared on one book is not recorded in another.
  await a.locator('.history-row', { hasText: 'Esselunga' }).first().click()
  await a.click('[data-action=history-repeat]')
  await a.waitForSelector('.quick')
  await switchBook(b, file)
  await a.click('.quick [data-action=confirm]')
  await settle(a)
  const repeated = (await activeCount(ctx)).n
  outcome(repeated === original, `Ripeti: nothing recorded in the newly active book (${repeated} vs ${original})`)
  if (!baseline) await a.locator('.toast', { hasText: 'il libro attivo è cambiato' }).waitFor({ timeout: 5000 })
  outcome(![...a.errors, ...b.errors].length, 'no page error ' + [...a.errors, ...b.errors].join(', '))
  await ctx.close()
})

// Refund of `amount` on the first row matching `text`, prepared and confirmed in one tab.
async function refund(page, text, amount) {
  await page.locator('.history-row', { hasText: text }).first().click()
  await page.click('[data-action=history-refund]')
  await page.locator('[data-field=history-refund-reason]').fill('Reso')
  await page.locator('[data-field=history-refund-amount]').fill(amount)
}
const detailOf = async (ctx, text) => {
  const p = await ctx.newPage()
  await p.goto(origin)
  await p.waitForSelector('.worth', { timeout: 120000 })
  await movements(p)
  await p.locator('.history-row', { hasText: text }).first().click()
  await p.waitForSelector('.history-detail')
  const t = (await p.locator('.history-detail').innerText()).replace(/\s+/g, ' ')
  await p.close()
  return t
}

test('D68: la conferma resta legata alle condizioni economiche viste', { timeout: 300000 }, async () => {
  const { ctx, a, b } = await tabs()
  await movements(a)
  await movements(b)
  // A prepares a refund of 5,00 € seeing a residue of 63,40 €; B, same book, refunds 10,00 € first.
  await refund(a, 'Q8', '5')
  assert.match(await a.locator('.history-refund-after').innerText(), /58,40/)
  await refund(b, 'Q8', '10')
  await b.click('[data-action=history-refund-confirm]')
  await b.waitForSelector('.history-detail')
  await a.click('[data-action=history-refund-confirm]')
  await settle(a)
  let q8 = await detailOf(ctx, 'Q8')
  outcome(/Rimborsato 10,00/.test(q8) && /Residuo rimborsabile 53,40/.test(q8), 'refund: not recorded on conditions other than those confirmed · ' + (q8.match(/Rimborsato [\d,]+ €/) ?? [''])[0])
  if (!baseline) {
    // A sees the new conditions and confirms again: then, and only then, the refund is recorded.
    assert.match(await a.locator('.history-refund-state').innerText(), /condizioni sono cambiate/)
    assert.match(await a.locator('.history-lines').innerText(), /53,40[\s\S]*48,40/)
    await a.click('[data-action=history-refund-confirm]')
    await a.waitForSelector('.history-detail')
    q8 = await detailOf(ctx, 'Q8')
    assert.match(q8, /Rimborsato 15,00/)
  }
  // Annulla prepared on a movement that B refunds in the meantime: not recorded, and A is told why.
  await a.click('.history-detail [data-action=close]').catch(() => {})
  await a.locator('.history-row', { hasText: 'Esselunga' }).first().click()
  await a.click('[data-action=history-reverse]')
  await b.click('.history-detail [data-action=close]')
  await refund(b, 'Esselunga', '1')
  await b.click('[data-action=history-refund-confirm]')
  await b.waitForSelector('.history-detail')
  await a.click('[data-action=history-reverse-confirm]')
  await settle(a)
  const esselunga = await detailOf(ctx, 'Esselunga')
  outcome(!/Stornato|Annullato/.test(esselunga), 'reversal: not recorded once the movement has a refund')
  if (!baseline) assert.match(await a.locator('.history-refund-state').innerText(), /condizioni sono cambiate/)
  outcome(![...a.errors, ...b.errors].length, 'no page error ' + [...a.errors, ...b.errors].join(', '))
  await ctx.close()
})

test('P2: date impossibili nei filtri rifiutate senza eccezioni', { timeout: 200000 }, async () => {
  const { ctx, a } = await tabs()
  await movements(a)
  await a.click('[data-action=history-filters]')
  const field = a.locator('[data-field=history-from]')
  for (const [text, invalid] of [['99/99/2026', true], ['00/12/2026', true], ['32/01/2026', true], ['29/02/2025', true],
    ['31/04/2026', true], ['1/13/2026', true], ['01/01/0000', true], ['29/02/2028', false], ['1/1/2026', false], ['31/12/2026', false]]) {
    await field.fill(text)
    outcome(!a.errors.length && await field.getAttribute('aria-invalid') === String(invalid), `date ${text}: ${invalid ? 'refused' : 'accepted'} without exception${a.errors.length ? ' — ' + a.errors.join(', ') : ''}`)
    a.errors.length = 0
  }
  // Gate M1: an invalid or inverted amount bound is shown and never applied.
  await field.fill('')
  const apply = a.locator('[data-action=history-filters-apply]')
  for (const [min, max, text] of [['abc', '', /minimo non valido/], ['50', '10', /supera il massimo/], ['10,999', '', /minimo non valido/]]) {
    await a.locator('[data-field=history-min]').fill(min)
    await a.locator('[data-field=history-max]').fill(max)
    // FLAKY-002: the button is already disabled by the previous invalid bound, so waiting for `disabled` alone could read
    // the explanation before the asynchronous count rewrote it. Wait for this bound's own explanation.
    await a.waitForFunction(source => document.querySelector('[data-action=history-filters-apply]')?.disabled === true &&
      new RegExp(source).test(document.querySelector('.history-filter-state')?.textContent ?? ''), text.source, { timeout: 5000 }).catch(() => {})
    outcome(await apply.isDisabled() && text.test(await a.locator('.history-filter-state').innerText()), `amount ${min}–${max}: not applicable, explained`)
  }
  await a.locator('[data-field=history-min]').fill('10')
  await a.locator('[data-field=history-max]').fill('50')
  await a.waitForFunction(() => document.querySelector('[data-action=history-filters-apply]')?.disabled === false, null, { timeout: 5000 }).catch(() => {})
  outcome(!(await apply.isDisabled()), 'a valid range is applicable')
  assert.deepEqual(a.errors, [])
  await ctx.close()
})
