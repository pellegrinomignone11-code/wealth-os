// Signature prototype on the integrated candidate. Builds the EXACT bundle of this commit and drives it in Chromium.
// D35: the book lives in IndexedDB (through the engine); confirmation only after the transaction completed.
// Scenarios reproduce the Codex probes on #6 (404640f), #10 (67418aa) and #11 (bcd9881).
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('.', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'experience-'))
execFileSync(process.execPath, [join(here, 'build.mjs'), out, '--qa'], { stdio: 'ignore' })
const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' }
let server, origin, browser
before(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname
    try { res.writeHead(200, { 'content-type': types[extname(path) || '.html'] }); res.end(readFileSync(join(out, path === '/' ? 'index.html' : path))) }
    catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}/`
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.close() })

const euro = text => Math.round(Number(text.replace(/[^\d,−-]/g, '').replace('−', '-').replace(/\./g, '').replace(',', '.')) * 100)
async function open(context = null) {
  const ctx = context ?? await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) }) // F002-4: no favicon 404
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(origin)
  await page.waitForSelector('.worth', { timeout: 60000 })
  return { ctx, page, errors }
}
const figures = async page => ({
  cash: euro(await page.locator('.pair .money').first().textContent()),
  income: euro(await page.locator('.flows .money').nth(0).textContent()),
  expenses: euro(await page.locator('.flows .money').nth(1).textContent())
})
// The row shows the categories most used at this hour of the day; any other category is in "Altre categorie".
async function chooseCategory(page, category) {
  if (await page.locator(`.quick [data-action=category][data-id=${category}]`).count()) await page.click(`.quick [data-action=category][data-id=${category}]`)
  else { await page.click('[data-action=pick-category]'); await page.click(`.picker [data-action=choose-category][data-id=${category}]`) }
}
async function record(page, { kind = 'expense', keys, merchant, category, method = 'cash', opened = false }) {
  if (!opened) await page.click('[data-action=quick]')
  if (kind === 'income') await page.click('[data-action=mode][data-id=income]')
  for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
  for (const key of keys) await page.click(`[data-key="${key}"]`)
  await chooseCategory(page, category)
  await page.click('[data-action=pick-merchant]')
  await page.fill('[data-field=merchant]', merchant)
  await page.click('.picker [data-action=close-picker]')
  await page.click('[data-action=pick-method]')
  await page.click(`.picker [data-action=choose-method][data-id=${method}]`)
  await page.click('[data-action=confirm]')
  if (await page.locator('.warning').count()) { await page.waitForTimeout(700); await page.click('[data-action=confirm]') }
}

test('Home raggiungibile sul candidato integrato, senza errori runtime', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open()
  assert.equal(await page.locator('.section-head h2', { hasText: 'Da verificare' }).count(), 1)
  assert.ok(await page.locator('.rows .row').count() >= 2, 'differenza e preautorizzazione da verificare')
  assert.notEqual(await page.locator('.dominant-value').textContent(), 'N/D')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('entrate e uscite persistite dopo il ricaricamento', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open()
  const start = await figures(page)
  await record(page, { kind: 'income', keys: ['1', '0'], merchant: 'Cliente QA', category: 'refund' })
  await page.waitForSelector('.done'); await page.click('.done [data-action=close]')
  await record(page, { keys: ['3'], merchant: 'Edicola QA', category: 'shopping' })
  await page.waitForSelector('.done'); await page.click('.done [data-action=close]')
  await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
  const end = await figures(page)
  assert.equal(end.income - start.income, 1000)
  assert.equal(end.expenses - start.expenses, 300)
  assert.equal(end.cash - start.cash, 700)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('D35 riapertura: i dati vengono da IndexedDB, localStorage non contiene dati finanziari', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open()
  const start = await figures(page)
  await record(page, { kind: 'income', keys: ['4'], merchant: 'Riapertura QA', category: 'sale' })
  await page.waitForSelector('.done'); await page.click('.done [data-action=close]')
  const stored = await page.evaluate(() => Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]))
  assert.deepEqual(stored.map(([key]) => key), ['wealth-os-experience-ui-v1'], 'only interface preferences in localStorage')
  assert.doesNotMatch(stored[0][1], /Riapertura QA|"minor"/, 'no movement and no amount outside IndexedDB')
  await page.evaluate(() => localStorage.clear()) // losing preferences changes no figure
  await page.close()
  const again = await ctx.newPage(); await again.goto(origin); await again.waitForSelector('.worth', { timeout: 60000 })
  const end = await figures(again)
  assert.equal(end.income - start.income, 400); assert.equal(end.cash - start.cash, 400)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('D35 idempotenza: doppio tocco e ripetizione con lo stesso id registrano un solo movimento', { timeout: 120000 }, async () => {
  const { ctx, page } = await open()
  const start = await figures(page)
  await page.click('[data-action=quick]')
  for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
  await page.click('[data-key="2"]')
  await page.click('[data-action=pick-merchant]'); await page.fill('[data-field=merchant]', 'Doppio QA'); await page.click('.picker [data-action=close-picker]')
  await chooseCategory(page, 'shopping')
  await page.click('[data-action=pick-method]'); await page.click('.picker [data-action=choose-method][data-id=cash]')
  await page.locator('[data-action=confirm]').dblclick()
  await page.waitForSelector('.done'); await page.click('.done [data-action=close]')
  assert.equal((await figures(page)).expenses - start.expenses, 200, 'one expense of 2 €')
  await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
  assert.equal((await figures(page)).expenses - start.expenses, 200)
  await ctx.close()
})

test('D35 errore di storage (quota): nessuna conferma, nulla registrato, cifre invariate anche dopo la riapertura', { timeout: 120000 }, async () => {
  const { ctx, page } = await open()
  const start = await figures(page)
  await page.evaluate(() => {
    window.__original = { add: IDBObjectStore.prototype.add, put: IDBObjectStore.prototype.put }
    for (const name of ['add', 'put']) IDBObjectStore.prototype[name] = function () { throw new DOMException('quota', 'QuotaExceededError') }
  })
  await record(page, { kind: 'income', keys: ['5'], merchant: 'Quota QA', category: 'refund' })
  await page.waitForSelector('.toast', { timeout: 10000 })
  assert.match(await page.locator('.toast').textContent(), /spazio del dispositivo è esaurito/)
  assert.equal(await page.locator('.done').count(), 0, 'no "Registrata" after a storage error')
  assert.equal(await page.locator('.quick').count(), 1, 'the sheet stays open with what was typed')
  await page.evaluate(() => { IDBObjectStore.prototype.add = window.__original.add; IDBObjectStore.prototype.put = window.__original.put })
  await page.click('[data-action=close]')
  assert.deepEqual(await figures(page), start)
  await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
  assert.deepEqual(await figures(page), start, 'the aborted transaction left nothing')
  await ctx.close()
})

test('D35 annullamento: lo storno è durevole e le metriche tornano ai valori iniziali', { timeout: 120000 }, async () => {
  const { ctx, page } = await open()
  const start = await figures(page)
  const worth = euro(await page.locator('.display .money').textContent())
  await record(page, { keys: ['8'], merchant: 'Annulla QA', category: 'shopping' })
  await page.waitForSelector('.done')
  await page.click('.done [data-action=undo]')
  await page.waitForSelector('.worth')
  assert.deepEqual(await figures(page), start)
  assert.equal(euro(await page.locator('.display .money').textContent()), worth)
  await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
  assert.deepEqual(await figures(page), start, 'the reversal survives reopening')
  await ctx.close()
})

test('D35 concorrenza: scheda indietro e conferme simultanee, nessuna perdita e nessun doppione', { timeout: 180000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
  const a = await open(context)
  const start = await figures(a.page)
  const b = await open(context)
  await b.page.click('[data-action=quick]') // B is editing on the old revision
  await record(a.page, { kind: 'income', keys: ['7'], merchant: 'Scheda A', category: 'refund' })
  await a.page.waitForSelector('.done'); await a.page.click('.done [data-action=close]')
  await record(b.page, { kind: 'income', keys: ['9'], merchant: 'Scheda B', category: 'refund', opened: true })
  await b.page.waitForSelector('.done'); await b.page.click('.done [data-action=close]')
  // Both tabs confirm at the same moment.
  for (const [page, key, who] of [[a.page, '3', 'Simultanea A'], [b.page, '6', 'Simultanea B']]) {
    await page.click('[data-action=quick]'); await page.click('[data-action=mode][data-id=income]')
    for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
    await page.click(`[data-key="${key}"]`); await page.click('[data-action=category][data-id=sale]')
    await page.click('[data-action=pick-merchant]'); await page.fill('[data-field=merchant]', who); await page.click('.picker [data-action=close-picker]')
  }
  await Promise.all([a.page.click('[data-action=confirm]'), b.page.click('[data-action=confirm]')])
  await Promise.all([a.page.waitForSelector('.done'), b.page.waitForSelector('.done')])
  await a.page.reload(); await a.page.waitForSelector('.worth', { timeout: 60000 })
  assert.equal((await figures(a.page)).income - start.income, 2500, '7 + 9 + 3 + 6 €, each once')
  assert.deepEqual([...a.errors, ...b.errors], [])
  await context.close()
})

test('liquidità: confermata dal motore, stima separata; riconciliazione classificata senza stati parziali', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open()
  const prudent = euro(await page.locator('.dominant-value').textContent())
  await page.click('[data-action=prudent]')
  // The Q8 charge fits both open debit holds (fuel and hotel) with the same score: the pairing is ambiguous, so it is
  // listed for the user to check but never moves the estimate (Codex review of 67418aa, D28).
  assert.equal(await page.locator('.details .line', { hasText: 'Dopo gli abbinamenti suggeriti' }).count(), 0)
  assert.ok(prudent > 0)
  assert.equal(await page.locator('.rows .row', { hasText: 'Forse già pagata' }).count(), 1, 'still shown as something to check')
  const before = await figures(page)
  await page.click('[data-action=tasks]').catch(() => {})
  await page.click('[data-action=difference]')
  await page.click('.options [data-action=category][data-id=groceries]')
  await page.click('[data-action=classify][data-choice=missing-expense]')
  await page.waitForSelector('.worth')
  const after = await figures(page)
  assert.equal(after.expenses - before.expenses, 1240, 'the 12,40 € become one expense')
  assert.equal(after.cash, before.cash, 'cash does not move again: the balance was already aligned')
  assert.equal(await page.locator('[data-action=difference]').count(), 0)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('F002-2 archivio legacy: conservato intatto, avviso esplicito, nessuna sostituzione silenziosa', { timeout: 120000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, timezoneId: 'Europe/Rome' })
  const legacy = JSON.stringify({ version: 1, revision: 7, backup: '{"synthetic":true}', index: [{ id: 'old', minor: '123' }] })
  await context.addInitScript(value => { if (!localStorage.getItem('wealth-os-experience-v1')) localStorage.setItem('wealth-os-experience-v1', value) }, legacy)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  await page.waitForSelector('[aria-label="Archivio precedente trovato"]', { timeout: 60000 })
  const notice = await page.locator('.quick').innerText()
  assert.match(notice, /wealth-os-experience-v1/)
  assert.match(notice, /non viene letto, modificato né cancellato/)
  assert.match(notice, /nuovo libro dimostrativo/)
  // Closing without acknowledging: the notice comes back at the next start.
  await page.click('[data-action=close]'); await page.waitForSelector('.worth')
  await page.reload(); await page.waitForSelector('[aria-label="Archivio precedente trovato"]', { timeout: 60000 })
  await page.click('[data-action=legacy-ok]'); await page.waitForSelector('.worth')
  await page.reload(); await page.waitForSelector('.worth', { timeout: 60000 })
  assert.equal(await page.locator('[aria-label="Archivio precedente trovato"]').count(), 0, 'acknowledged once, not repeated')
  assert.equal(await page.evaluate(() => localStorage.getItem('wealth-os-experience-v1')), legacy, 'the legacy record is preserved byte for byte')
  assert.deepEqual(errors, [])
  await context.close()
})
