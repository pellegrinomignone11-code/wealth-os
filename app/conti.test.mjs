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
async function phase02Book() {
  const page = await (await context()).newPage()
  await page.goto(phase02.url)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const raw = await page.evaluate(async () => {
    const qa = await import('../engine/accounts/fixtures.js')
    const { createEngine } = await import('../engine/application/engine.js')
    const { openAccountsIndexedDB } = await import('../engine/persistence/indexed-db.js')
    const port = await openAccountsIndexedDB({ name: 'wealth-os-v5-accounts-qa' })
    const engine = createEngine(port, { accountsEnabled: true, clock: qa.clock })
    await qa.seed(engine)
    await qa.send(engine, qa.command('edit-bank', 'account.edit', { accountId: 'bank', displayName: 'Conto principale' }))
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
  })
  await page.reload()
  await page.getByText('25.000,00 €', { exact: true }).waitFor()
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
  await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  await tab(page, 'accounts') // reopen Conti as the reference shell shows it: no pending message
  await page.getByText('25.000,00 €', { exact: true }).waitFor()
}

// Pixel difference counted by the browser itself (no image dependency): both PNGs decoded on a canvas.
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

test('Conti e Carte nell’app unificata: pixel identici alla schermata Phase 02 approvata, stesso libro', { timeout: 180000 }, async () => {
  const { page: reference, raw } = await phase02Book()
  const page = await (await context()).newPage()
  const errors = errorsOf(page)
  await page.goto(origin)
  await page.locator('nav [data-tab="accounts"]').waitFor()
  await restoreInApp(page, raw)
  await page.evaluate(() => document.fonts.ready)
  // Same frame for both: the screen element at the same width, scrolled to the top, navigation excluded.
  const expected = await reference.locator('#screen').screenshot({ animations: 'disabled' })
  const actual = await page.locator('.phase02-host #screen').screenshot({ animations: 'disabled' })
  if (shots) {
    writeFileSync(join(shots, 'conti-phase02.png'), expected)
    writeFileSync(join(shots, 'conti-app.png'), actual)
    await page.screenshot({ path: join(shots, 'conti-app-full.png') })
  }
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
