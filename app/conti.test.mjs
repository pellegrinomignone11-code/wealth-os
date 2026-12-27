// UF1 step 1: the approved Conti e Carte screen inside the unified app is the Phase 02 screen.
// Deterministic visual comparison: the SAME book (the one of the approved Signature screenshot, signature.test.mjs) is
// built in the Phase 02 shell, exported as a backup, restored in the app (normal build, through its own Backup e
// ripristino screen) and both #screen elements are captured at the same viewport. Pixels must match.
// Also: one engine and one book (wealth-os-v5 only), and a Quick Entry expense reaching Conti without duplicates.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from 'playwright'
import { serveAccountsZip } from '../engine/accounts/qa/static-server.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'conti-'))
execFileSync(process.execPath, [join(here, 'build.mjs'), out], { stdio: 'ignore' }) // normal build: no demo seed
const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' }
const shots = process.env.WEALTH_UNIFIED_SCREENSHOTS
let server, origin, browser, phase02
before(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname
    try { res.writeHead(200, { 'content-type': types[extname(path) || '.html'] }); res.end(readFileSync(join(out, path === '/' ? 'index.html' : path))) }
    catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}/`
  phase02 = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.close(); await phase02?.close?.() })

const context = () => browser.newContext({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, defaultBrowserType: 'chromium' })

// The approved Signature book (signature.test.mjs), built in the Phase 02 shell; returns the shell page and the backup.
async function phase02Book(bankLabel = 'Conto principale') {
  const page = await (await context()).newPage()
  await page.goto(phase02.url)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const raw = await page.evaluate(async bankLabel => {
    const qa = await import('../engine/accounts/fixtures.js')
    const { createEngine } = await import('../engine/application/engine.js')
    const { openAccountsIndexedDB } = await import('../engine/persistence/indexed-db.js')
    const port = await openAccountsIndexedDB({ name: 'wealth-os-v5-accounts-qa' })
    const engine = createEngine(port, { accountsEnabled: true, clock: qa.clock })
    await qa.seed(engine)
    await qa.send(engine, qa.command('edit-bank', 'account.edit', { accountId: 'bank', displayName: bankLabel }))
    await qa.send(engine, qa.movement('funds-bank', 'income', { accountId: 'bank', minor: '1390000', categoryId: 'income' }))
    const deposit = qa.openAccount('risparmi', 'deposit', '800000')
    deposit.account.label = 'Risparmi'
    const second = qa.openAccount('second', 'current', '250000')
    second.account.label = 'Conto secondario'
    const cash = qa.openAccount('cash', 'cash', '50000')
    cash.account.label = 'Contanti'
    for (const command of [deposit, second, cash]) await qa.send(engine, command)
    for (const id of ['saving', 'prepaid']) await qa.send(engine, qa.command('archive-' + id, 'account.state', { accountId: id, state: 'archived' }))
    for (const [type, name, digits] of [['debit', 'Carta di debito', '4821'], ['credit', 'Carta di credito', '7290']]) {
      await qa.send(engine, qa.command('open-' + type, 'card.open', {
        contract: { id: type, type, label: name, funding: 'bank', limitMinor: type === 'credit' ? '200000' : null,
          liability: type === 'credit' ? { id: 'credit-debt', openingDate: qa.date } : null },
        instrument: { ...qa.instrument(type + '-card', type, 'physical'), label: name, lastFour: digits },
        openingMinor: '0', equityId: 'equity'
      }))
    }
    await qa.send(engine, qa.movement('demo-spesa', 'expense', { cardId: 'credit-card', categoryId: 'expense', minor: '35000' }))
    const raw = await engine.exportBackup()
    port.close()
    return raw
  }, bankLabel)
  await page.reload()
  await page.locator('p.amount', { hasText: '25.000,00 €' }).first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  return { page, raw }
}

const errorsOf = page => { const errors = []; page.on('pageerror', error => errors.push(error.message)); return errors }
const tab = (page, id) => page.locator(`nav [data-tab="${id}"]`).click()

// Restores `raw` through the app's own Backup e ripristino screen (Altro), then opens Conti.
async function restoreInApp(page, raw) {
  const file = join(out, 'copia.json')
  writeFileSync(file, raw)
  await tab(page, 'more')
  await page.getByRole('button', { name: 'Backup e ripristino' }).click()
  await page.getByLabel('Seleziona una copia').setInputFiles(file)
  const idle = () => page.evaluate(() => globalThis.wealthIdle())
  assert.equal(await idle(), false, 'F004-1: a copy selected for restore holds updates')
  await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara ripristino' }).waitFor()
  assert.equal(await idle(), false, 'F004-1: a restore preview holds updates')
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).waitFor()
  assert.equal(await idle(), false, 'F004-1: a prepared copy waiting for activation holds updates')
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  await tab(page, 'accounts') // reopen Conti as the reference shell shows it: no pending message
  assert.equal(await idle(), true, 'restore done: updates may proceed')
  await page.locator('p.amount', { hasText: '25.000,00 €' }).first().waitFor()
}

// Pixel difference counted by the browser itself (no image dependency): both PNGs decoded on a canvas. `outside`: areas
// (CSS pixels of the element) left out of the count.
async function differentPixels(page, a, b, outside = []) {
  return page.evaluate(async ([a, b, outside]) => {
    const load = async base64 => { const image = new Image(); image.src = 'data:image/png;base64,' + base64; await image.decode(); return image }
    const [x, y] = await Promise.all([load(a), load(b)])
    if (x.width !== y.width || x.height !== y.height) return `size ${x.width}x${x.height} vs ${y.width}x${y.height}`
    const pixels = image => { const c = new OffscreenCanvas(image.width, image.height).getContext('2d'); c.drawImage(image, 0, 0); return c.getImageData(0, 0, image.width, image.height).data }
    const [p, q] = [pixels(x), pixels(y)]
    let count = 0
    const skip = i => { const n = i / 4, px = n % x.width / devicePixelRatio, py = Math.floor(n / x.width) / devicePixelRatio
      return outside.some(r => px >= r.left && px < r.right && py >= r.top && py < r.bottom) }
    for (let i = 0; i < p.length; i += 4) if (!skip(i) && (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2])) count++
    return count
  }, [a.toString('base64'), b.toString('base64'), outside])
}

// V3-M6-01, the only change approved by the PO to the reference of Phase 02: the type of the debit and credit cards in ivory
// and a veil behind the amount to pay of the credit card.
const CONTRAST = `.signature-card[data-type=debit] .card-kind, .signature-card[data-type=credit] .card-kind { color: #E8DFCD }
  .signature-card[data-type=credit]::before { content: ""; position: absolute; inset: 62% 0 0; background: linear-gradient(to top, #080A0D99, #080A0D80 55%, transparent) }
  .signature-card > * { position: relative }`

test('Conti e Carte nell’app unificata: pixel identici alla schermata Phase 02 approvata (contrasto delle carte: V3-M6-01), stesso libro', { timeout: 180000 }, async () => {
  const { page: reference, raw } = await phase02Book()
  const page = await (await context()).newPage()
  const errors = errorsOf(page)
  await page.goto(origin)
  await page.locator('nav [data-tab="accounts"]').waitFor()
  await restoreInApp(page, raw)
  await page.evaluate(() => document.fonts.ready)
  // Same frame for both: the screen element at the same width, scrolled to the top, navigation excluded.
  const untouched = await reference.locator('#screen').screenshot({ animations: 'disabled' })
  const cards = await reference.locator('#screen').evaluate(screen => { const at = screen.getBoundingClientRect()
    return [...screen.querySelectorAll('.signature-card')].map(c => c.getBoundingClientRect()).map(r => ({ left: r.left - at.left, right: r.right - at.left, top: r.top - at.top, bottom: r.bottom - at.top })) })
  assert.equal(cards.length, 2)
  await reference.addStyleTag({ content: CONTRAST })
  const expected = await reference.locator('#screen').screenshot({ animations: 'disabled' })
  const actual = await page.locator('.phase02-host #screen').screenshot({ animations: 'disabled' })
  if (shots) {
    writeFileSync(join(shots, 'conti-phase02.png'), expected)
    writeFileSync(join(shots, 'conti-app.png'), actual)
    await page.screenshot({ path: join(shots, 'conti-app-full.png') })
  }
  assert.equal(await differentPixels(page, untouched, actual, cards), 0, 'outside the two cards nothing changed since Phase 02')
  assert.equal(await differentPixels(page, expected, actual), 0, 'Conti differs from the approved Phase 02 screen')
  // One book: the app's database only; the restore replaced the empty book and kept it as previous copy.
  assert.deepEqual((await page.evaluate(() => indexedDB.databases())).map(db => db.name), ['wealth-os-v5'])
  // Secondary screens (Signature Compact Flat Edition), captured for the integration report.
  if (shots) {
    const host = page.locator('.phase02-host')
    await host.locator('.account-row', { hasText: 'Conto principale' }).click()
    await host.getByRole('heading', { name: 'Conto principale' }).waitFor()
    await page.screenshot({ path: join(shots, 'flat-account.png'), fullPage: true })
    await host.getByRole('button', { name: 'Storico' }).click()
    await host.getByText('Movimenti').waitFor()
    await page.screenshot({ path: join(shots, 'flat-history.png'), fullPage: true })
    await host.getByRole('button', { name: 'Sposta denaro' }).count()
    await tab(page, 'accounts')
    await host.locator('.signature-card').first().click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, 'flat-card.png'), fullPage: true })
    await tab(page, 'more')
    await page.getByRole('button', { name: 'Backup e ripristino' }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, 'flat-backup.png'), fullPage: true })
  }
  assert.deepEqual(errors, [])
})

// Cross-cutting (Unified Foundation): one book for every screen. A Quick Entry expense on a card reaches Conti, the
// account history and Home at once and once only; Quick Entry learns it (D49); the backup carries the whole book.
test('una spesa in Quick Entry aggiorna Conti, storico e Home una sola volta; il backup porta l’intero libro', { timeout: 240000 }, async () => {
  const { raw } = await phase02Book()
  const page = await (await context()).newPage()
  const errors = errorsOf(page)
  await page.goto(origin)
  await page.locator('nav [data-tab="accounts"]').waitFor()
  await restoreInApp(page, raw)
  const host = page.locator('.phase02-host')
  const bankRow = () => host.locator('.account-row', { hasText: 'Conto principale' }).innerText()
  assert.match(await bankRow(), /14\.000,00/)
  await tab(page, 'home')
  const worth = async () => (await page.locator('.worth').innerText()).replace(/\s+/g, ' ')
  const before = await worth()

  // Nuovo (D47): Quick Entry, methods and categories from the book; default method: the debit card of Conti.
  await page.click('[data-action=quick]')
  await page.waitForSelector('.quick[role=dialog]')
  assert.match(await page.locator('.quick .meta').innerText(), /Carta di debito •• 4821/)
  await page.click('[data-action=pick-merchant]')
  await page.fill('input[data-field=merchant]', 'Panificio Aurora')
  await page.click('[data-action=close-picker]')
  await page.locator('.quick .category').first().click()
  for (const key of ['1', '2']) await page.click(`[data-key="${key}"]`)
  await page.click('[data-action=confirm]')
  await page.waitForSelector('.quick.done')
  await page.click('.quick.done [data-action=close]')

  // Home: the net worth moved by the expense, at once.
  await page.locator('.worth').waitFor()
  const after = await worth()
  assert.notEqual(after, before)
  // Conti: the debit card's account went down by 12,00 €, once.
  await tab(page, 'accounts')
  await host.getByText('Conto principale').first().waitFor()
  assert.match(await bankRow(), /13\.988,00/)
  await host.locator('.account-row', { hasText: 'Conto principale' }).click()
  await host.getByRole('button', { name: 'Storico' }).click()
  await host.getByText('Movimenti').waitFor()
  await page.waitForTimeout(300)
  assert.equal(await host.locator('summary', { hasText: 'Spesa' }).filter({ hasText: '12,00' }).count(), 1, 'one expense, no duplicate')
  // D49: Quick Entry now proposes it, once.
  await tab(page, 'home')
  await page.click('[data-action=quick]')
  await page.click('[data-action=pick-merchant]')
  assert.equal(await page.locator('.picker [data-action=choose-merchant][data-id="Panificio Aurora"]').count(), 1)
  await page.click('[data-action=close-picker]')
  await page.click('.quick [data-action=close]')

  // Backup of the whole book, from the app; restored in a new device (empty normal build): same figures, same history.
  await tab(page, 'more')
  await page.getByRole('button', { name: 'Backup e ripristino' }).click()
  await host.getByRole('button', { name: 'Prepara copia' }).click()
  const href = await host.getByRole('link', { name: 'Scarica copia' }).getAttribute('href')
  const copy = await page.evaluate(async url => (await fetch(url)).text(), href)
  const other = await (await context()).newPage()
  const otherErrors = errorsOf(other)
  await other.goto(origin)
  await other.locator('nav [data-tab="accounts"]').waitFor()
  const file = join(out, 'intero-libro.json')
  writeFileSync(file, copy)
  await tab(other, 'more')
  await other.getByRole('button', { name: 'Backup e ripristino' }).click()
  await other.getByLabel('Seleziona una copia').setInputFiles(file)
  await other.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await other.getByRole('button', { name: 'Prepara ripristino' }).click()
  await other.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await tab(other, 'accounts')
  await other.locator('.phase02-host').getByText('Conto principale').first().waitFor()
  assert.match(await other.locator('.phase02-host .account-row', { hasText: 'Conto principale' }).innerText(), /13\.988,00/)
  await tab(other, 'home')
  await other.locator('.worth').waitFor()
  assert.equal((await other.locator('.worth').innerText()).replace(/\s+/g, ' '), after, 'same net worth on the restored book')
  await other.click('[data-action=quick]')
  await other.click('[data-action=pick-merchant]')
  assert.equal(await other.locator('.picker [data-action=choose-merchant][data-id="Panificio Aurora"]').count(), 1, 'Quick Entry history travels with the book')
  if (shots) await page.screenshot({ path: join(shots, 'backup-app.png') })
  assert.deepEqual([...errors, ...otherErrors], [])
})

// D53: the account's own name in Quick Entry, whatever its length, without breaking the layout.
test('D53: nome lungo del conto in Quick Entry senza rompere il layout', { timeout: 180000 }, async () => {
  const long = 'Conto corrente cointestato Banca Popolare di Sondrio — filiale di Milano'
  const { raw } = await phase02Book(long)
  const page = await (await context()).newPage()
  const errors = errorsOf(page)
  await page.goto(origin)
  await page.locator('nav [data-tab="accounts"]').waitFor()
  const file = join(out, 'nome-lungo.json')
  writeFileSync(file, raw)
  await tab(page, 'more')
  await page.getByRole('button', { name: 'Backup e ripristino' }).click()
  await page.getByLabel('Seleziona una copia').setInputFiles(file)
  await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  await tab(page, 'home')
  await page.click('[data-action=quick]')
  await page.getByRole('radio', { name: 'Entrata' }).click() // income: the current account is the default
  const geometry = () => page.evaluate(() => {
    const meta = document.querySelector('.quick .meta').getBoundingClientRect()
    const [method, date] = [...document.querySelectorAll('.quick .meta .pill')]
    const name = method.querySelector('span')
    return { meta: [meta.left, meta.right, meta.height], method: method.getBoundingClientRect().right, date: [date.getBoundingClientRect().left, date.getBoundingClientRect().right],
      clipped: name.scrollWidth > name.clientWidth, oneLine: name.getBoundingClientRect().height < 30, label: method.getAttribute('aria-label'),
      overflow: document.documentElement.scrollWidth > innerWidth }
  })
  const g = await geometry()
  assert.equal(g.label, 'Conto: ' + long, 'the full name for VoiceOver')
  assert.ok(g.clipped && g.oneLine, 'one line, ellipsis')
  assert.ok(g.method <= g.date[0] && g.date[1] <= g.meta[1] + 0.5, 'the date stays in its place')
  assert.ok(!g.overflow, 'no horizontal scroll')
  if (shots) await page.screenshot({ path: join(shots, 'd53-entrata.png') })
  // The picker shows the whole name, wrapped inside the screen.
  await page.click('.quick [data-action=pick-method]')
  const option = page.locator('.option', { hasText: 'Banca Popolare di Sondrio' })
  assert.equal(await option.locator('.row-text > span').first().innerText(), long)
  const box = await option.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390.5, 'inside the screen')
  if (shots) await page.screenshot({ path: join(shots, 'd53-picker.png') })
  assert.deepEqual(errors, [])
})

// D52: the transfer fee is back in Conti e Carte; recorded once, as a real expense on Commissioni; the transfer itself
// is not consumption (Home: month expenses move by the fee only; Quick Entry learns nothing from it).
test('D52: trasferimento con commissione da Conti', { timeout: 180000 }, async () => {
  const { raw } = await phase02Book()
  const page = await (await context()).newPage()
  const errors = errorsOf(page)
  await page.goto(origin)
  await page.locator('nav [data-tab="accounts"]').waitFor()
  await restoreInApp(page, raw)
  const host = page.locator('.phase02-host')
  const row = name => host.locator('.account-row', { hasText: name }).first().innerText()
  assert.match(await row('Conto principale'), /14\.000,00/)
  assert.match(await row('Risparmi'), /8\.000,00/)
  await host.locator('.account-row', { hasText: 'Conto principale' }).click()
  await host.getByRole('button', { name: 'Sposta denaro' }).click()
  await host.locator('[name=amount]').fill('100')
  await host.locator('select[name=to]').selectOption({ label: 'Risparmi' })
  await host.locator('[name=fee]').fill('1,50')
  await host.locator('[name=reason]').fill('Giroconto risparmi')
  if (shots) await page.screenshot({ path: join(shots, 'flat-transfer.png'), fullPage: true })
  await host.getByRole('button', { name: 'Controlla registrazione' }).click()
  await host.getByText('Commissione 1,50 €.').waitFor()
  await host.getByRole('button', { name: 'Conferma registrazione' }).click()
  await tab(page, 'accounts')
  await host.getByText('Conto principale').first().waitFor()
  assert.match(await row('Conto principale'), /13\.898,50/, 'amount and fee leave the account')
  assert.match(await row('Risparmi'), /8\.100,00/, 'the amount only arrives')
  // Commissioni is an expense category of the book, offered by Quick Entry; the transfer is not a suggestion.
  await tab(page, 'home')
  await page.click('[data-action=quick]')
  await page.click('[data-action=pick-category]')
  await page.locator('.picker [data-action=choose-category][data-id=fees]').waitFor()
  await page.click('[data-action=close-picker]')
  await page.click('[data-action=pick-merchant]')
  await page.locator('.picker').waitFor()
  assert.equal(await page.locator('.picker [data-action=choose-merchant][data-id="Giroconto risparmi"]').count(), 0, 'no suggestion from the transfer or its fee')
  assert.deepEqual(errors, [])
})

// F004-3: a read that fails while navigating (here an IndexedDB transaction aborted on the first read of the control
// record, as in the certification probe) never leaves the previous screen in place silently and never escapes as an
// unhandled rejection: a Signature message with Riprova, and Riprova opens the screen once the archive answers again.
test('F004-3: errore di lettura durante la navigazione: messaggio Signature e Riprova', { timeout: 180000 }, async () => {
  const page = await (await context()).newPage()
  const errors = errorsOf(page)
  await page.goto(origin)
  await page.locator('nav [data-tab="accounts"]').waitFor()
  await tab(page, 'accounts')
  await page.locator('.phase02-host').getByText('I miei conti').waitFor()
  await page.evaluate(() => {
    globalThis.__unhandled = []
    addEventListener('unhandledrejection', event => globalThis.__unhandled.push(String(event.reason?.code ?? event.reason)))
    const get = IDBObjectStore.prototype.get
    globalThis.__failNextControlRead = true
    IDBObjectStore.prototype.get = function (...args) {
      const request = get.apply(this, args)
      if (globalThis.__failNextControlRead && this.name === 'control' && this.transaction.mode === 'readonly') {
        globalThis.__failNextControlRead = false
        this.transaction.abort()
      }
      return request
    }
  })
  await tab(page, 'home')
  const alert = page.getByRole('alert').filter({ hasText: 'Non riesco a leggere i dati' })
  await alert.waitFor()
  assert.equal(await page.locator('.phase02-host').count(), 0, 'the previous screen is not left in place')
  assert.match(await page.locator('nav').innerHTML(), /data-tab="home"[^>]*aria-current="page"|aria-current="page"[^>]*data-tab="home"/)
  await page.click('[data-action=retry]')
  await page.locator('.worth').waitFor()
  await page.waitForTimeout(300)
  assert.deepEqual(await page.evaluate(() => globalThis.__unhandled), [], 'no unhandled rejection')
  assert.deepEqual(errors, [])
})

// F004-4: the normal build opens a real book: no boot, progress, legacy or Altro text about demonstration data.
test('F004-4: la build normale non parla di dati dimostrativi', () => {
  const html = readFileSync(join(out, 'index.html'), 'utf8')
  assert.doesNotMatch(html, /(libro|movimenti|dati) dimostrativ/i) // the metric-quality vocabulary of the engine may name a 'Dimostrativo' quality
  assert.match(html, /Apro il libro/)
})

// 005-B: a commit in another tab while this tab's refresh meets an aborted read: no unhandled rejection; on Home the
// Signature message with Riprova, and Riprova reopens Home with the other tab's movement; with a Conti draft open, no
// redraw at all and the draft intact. The refresh never writes.
test('005-B: refresh da un’altra scheda con lettura interrotta', { timeout: 240000 }, async () => {
  const { raw } = await phase02Book()
  const ctx = await context()
  const a = await ctx.newPage()
  const errors = errorsOf(a)
  await a.goto(origin)
  await a.locator('nav [data-tab="accounts"]').waitFor()
  await restoreInApp(a, raw)
  const arm = page => page.evaluate(() => {
    globalThis.__unhandled ??= []
    if (!globalThis.__listening) { globalThis.__listening = true; addEventListener('unhandledrejection', event => globalThis.__unhandled.push(String(event.reason?.code ?? event.reason))) }
    const get = globalThis.__get ??= IDBObjectStore.prototype.get
    globalThis.__armed = true
    IDBObjectStore.prototype.get = function (...args) {
      const request = get.apply(this, args)
      if (globalThis.__armed && this.name === 'control' && this.transaction.mode === 'readonly') { globalThis.__armed = false; this.transaction.abort() }
      return request
    }
  })
  const b = await ctx.newPage()
  await b.goto(origin)
  await b.locator('nav [data-tab="accounts"]').waitFor()
  const spend = async (merchant, key) => {
    await b.click('[data-action=quick]')
    await b.click('[data-action=pick-merchant]'); await b.fill('input[data-field=merchant]', merchant); await b.click('[data-action=close-picker]')
    await b.locator('.quick .category').first().click()
    await b.click(`[data-key="${key}"]`)
    await b.click('[data-action=confirm]')
    await b.waitForSelector('.quick.done')
    await b.click('.quick.done [data-action=close]')
  }
  // Home in tab A.
  await tab(a, 'home'); await a.locator('.worth').waitFor()
  await arm(a)
  await spend('Probe Home', '3')
  const alert = a.getByRole('alert').filter({ hasText: 'Non riesco a leggere i dati' })
  await alert.waitFor()
  await a.click('[data-action=retry]')
  await a.locator('.worth').waitFor()
  // A Conti draft in tab A: nothing is redrawn, nothing is lost.
  await tab(a, 'accounts')
  const host = a.locator('.phase02-host')
  await host.locator('.account-row', { hasText: 'Conto principale' }).first().click()
  await host.getByRole('button', { name: 'Sposta denaro' }).click()
  await host.locator('[name=amount]').fill('123')
  await arm(a)
  await spend('Probe Conti', '4')
  await a.waitForTimeout(1000)
  assert.equal(await host.locator('[name=amount]').inputValue(), '123')
  assert.deepEqual(await a.evaluate(() => globalThis.__unhandled), [], 'no unhandled rejection')
  assert.deepEqual(errors, [])
})
