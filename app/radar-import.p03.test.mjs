// Phase 03 · M3 Financial Radar and M4 Smart Import in the Phase 03 QA build (Chromium, iPhone viewport). Synthetic
// data only (demo book + a synthetic CSV written here). Chromium is not Safari/iPhone: physical certification NOT RUN.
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
const dir = mkdtempSync(join(tmpdir(), 'radar-import-p03-'))
execFileSync(process.execPath, [join(here, 'build.mjs'), dir, '--qa', '--phase03'], { stdio: 'ignore' })
const shots = process.env.P03_SHOTS ?? null
const csv = join(dir, 'estratto-sintetico.csv')
writeFileSync(csv, 'Data contabile;Descrizione;Dare;Avere\n02/12/2026;Supermercato Sintetico Uno;45,20;\n03/12/2026;Farmacia Sintetica;12,90;\n05/12/2026;Rimborso amico sintetico;;30,00\n06/12/2026;Libreria Sintetica;1.234,50;\n')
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

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.clock.setFixedTime(new Date('2026-12-10T10:30:00+01:00'))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(origin)
  await page.waitForSelector('.home-links', { timeout: 120000 })
  return { ctx, page, errors }
}
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ')
const shot = (page, name) => shots ? page.screenshot({ path: join(shots, name + '.png'), fullPage: true }) : null
const homeFigures = async page => { await page.locator('nav [data-tab="home"]').click(); await page.waitForSelector('.home-links'); return text(page, '.hero') }
const idle = page => page.waitForFunction(() => globalThis.wealthIdle?.() !== false)

test('M3: Radar in Home, suggerimento accettato, abbonamento, scadenza confermata una sola volta', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open()
  const before = await homeFigures(page)
  assert.match(await text(page, '.home-links'), /Financial Radar/)
  await shot(page, 'p03-home-radar')
  await page.click('[data-action=radar]'); await page.waitForSelector('.radar')
  assert.match(await text(page, '.radar'), /30 giorni.*Disponibilità effettiva.*Saldo previsto/)
  await page.click('[data-action=radar-analyze]'); await page.waitForSelector('[data-action=radar-accept]')
  const suggestions = await text(page, '.radar')
  assert.match(suggestions, /Palestra FitLife 3 movimenti «Palestra FitLife» a intervalli di/)
  await shot(page, 'p03-radar-suggestions')
  // Accept: the first due date is the one after the last observed movement; history is not re-proposed.
  await page.locator('.radar .row', { hasText: 'Palestra FitLife' }).locator('xpath=../following-sibling::div[1]').locator('[data-action=radar-accept]').click()
  await page.waitForSelector('.radar-recurrence')
  assert.equal(await page.inputValue('[data-field=radar-label]'), 'Palestra FitLife')
  await shot(page, 'p03-radar-recurrence')
  await page.click('[data-action=radar-save]'); await page.waitForSelector('.radar-recurrence', { state: 'detached' })
  const radar = await text(page, '.radar')
  assert.match(radar, /Abbonamenti Palestra FitLife 39,00 € al mese · 468,00 € all’anno · attivo · prossimo 3 gen 2027/)
  assert.doesNotMatch(radar.split('Suggerimenti')[1], /Palestra FitLife/, 'a covered suggestion is not proposed again')
  assert.doesNotMatch(radar, /Scaduto/, 'observed history is not turned into overdue dues')
  // Planned values never change net worth or liquidity (no registration without confirmation).
  assert.equal(await homeFigures(page), before)
  await page.click('[data-action=radar]'); await page.waitForSelector('.radar')
  await shot(page, 'p03-radar')
  // Confirm the 3 Jan occurrence early: one registration, then the occurrence is «Registrato» and cannot be decided twice.
  await page.locator('.radar [data-action=radar-occurrence]', { hasText: 'Palestra FitLife' }).first().click()
  await page.waitForSelector('.radar-occurrence')
  await shot(page, 'p03-radar-occurrence')
  await page.click('[data-action=radar-confirm]'); await page.waitForSelector('.radar-occurrence', { state: 'detached' })
  assert.match(await text(page, '.radar'), /Palestra FitLife Abbonamento · Registrato · importo confermato/)
  await page.locator('.radar [data-action=radar-occurrence]', { hasText: 'Palestra FitLife' }).first().click()
  await page.waitForSelector('.radar-occurrence')
  assert.match(await text(page, '.radar-occurrence'), /Registrato al movimento/)
  assert.equal(await page.locator('[data-action=radar-confirm]').count(), 0)
  await page.click('.radar-occurrence [data-action=radar-close]')
  // Dismiss a suggestion: it never comes back (persisted).
  await page.click('[data-action=radar-analyze]'); await page.waitForSelector('[data-action=radar-dismiss]')
  const enel = page.locator('.radar .row', { hasText: 'Enel Energia' }).locator('xpath=../following-sibling::div[1]').locator('[data-action=radar-dismiss]')
  await enel.click(); await idle(page)
  await page.click('[data-action=radar-back]'); await page.click('[data-action=radar]'); await page.waitForSelector('.radar')
  await page.click('[data-action=radar-analyze]'); await page.waitForSelector('.radar')
  await page.waitForFunction(() => !document.querySelector('[data-action=radar-analyze]'))
  assert.doesNotMatch((await text(page, '.radar')).split('Suggerimenti')[1], /Enel Energia/)
  // Suspend: future dues disappear, the registered one stays.
  await page.locator('.radar [data-action=radar-edit]', { hasText: 'Palestra FitLife' }).click(); await page.waitForSelector('.radar-recurrence')
  await page.click('[data-action=radar-state][data-id=suspended]'); await page.waitForSelector('.radar-recurrence', { state: 'detached' })
  assert.match(await text(page, '.radar'), /Palestra FitLife .*sospeso/)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('M4: CSV → conto → mappatura (data ambigua scelta) → anteprima → import atomico → reimport duplicati → annulla', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open()
  const before = await homeFigures(page)
  await page.click('[data-action=movements]'); await page.waitForSelector('.history')
  await page.click('[data-action=import]'); await page.waitForSelector('.import')
  await shot(page, 'p03-import-file')
  await page.setInputFiles('[data-field=import-file]', csv); await page.waitForSelector('[data-action=import-target]')
  assert.match(await text(page, '.import'), /UTF-8 · separatore «;» · 4 righe/)
  await page.locator('[data-action=import-target]', { hasText: 'Conto principale' }).click()
  await page.click('[data-action=import-next]'); await page.waitForSelector('[data-action=import-map]')
  assert.match(await text(page, '.import'), /Formato data ambiguo: sceglilo/)
  assert.ok(await page.locator('[data-action=import-analyze]').isDisabled(), 'ambiguous dates are never interpreted silently')
  await page.click('[data-action=import-dateformat][data-id="DD/MM/YYYY"]')
  await shot(page, 'p03-import-map')
  await page.click('[data-action=import-analyze]'); await page.waitForSelector('[data-action=import-confirm]')
  let preview = await text(page, '.import')
  assert.match(preview, /Entrate 30,00 € Uscite 1\.292,60 € Effetto previsto −1\.262,60 €/)
  assert.match(preview, /4 righe · 4 da creare .* 4 da verificare\. Anteprima: nulla è ancora registrato/)
  assert.equal(await homeFigures(page), before, 'no financial write during preview')
  await page.click('[data-action=movements]'); await page.click('[data-action=import]')
  await page.setInputFiles('[data-field=import-file]', csv); await page.waitForSelector('[data-action=import-target]')
  await page.locator('[data-action=import-target]', { hasText: 'Conto principale' }).click(); await page.click('[data-action=import-next]')
  await page.click('[data-action=import-dateformat][data-id="DD/MM/YYYY"]'); await page.click('[data-action=import-analyze]'); await page.waitForSelector('[data-action=import-confirm]')
  // Rows without category are refused as a whole (nothing partial); bulk edit respects the direction.
  await page.click('[data-action=import-confirm]')
  assert.match(await text(page, '.import'), /4 righe senza categoria/)
  await page.locator('[data-action=import-bulk]', { hasText: 'Acquisti' }).click()
  await page.locator('[data-action=import-bulk]', { hasText: 'Altra entrata' }).click()
  preview = await text(page, '.import')
  assert.match(preview, /Rimborso amico sintetico 5 dic 2026 · Nuovo · Altra entrata/)
  assert.match(preview, /Libreria Sintetica 6 dic 2026 · Nuovo · Acquisti/)
  await shot(page, 'p03-import-preview')
  await page.click('[data-action=import-confirm]'); await page.waitForSelector('.import [data-action=import-back].primary')
  assert.match(await text(page, '.import'), /4 creati · 0 associati/)
  await shot(page, 'p03-import-result')
  await page.click('.import [data-action=import-back].primary'); await page.waitForSelector('.history')
  await page.fill('[data-field=history-query]', 'Libreria Sintetica'); await page.waitForTimeout(600)
  assert.match(await text(page, '.history'), /1 risultato · effetto −1\.234,50 €/)
  // Re-import of the same file: everything recognised (possible duplicates, no identifier column), nothing to create.
  await page.click('[data-action=import]'); await page.setInputFiles('[data-field=import-file]', csv); await page.waitForSelector('[data-action=import-target]')
  await page.locator('[data-action=import-target]', { hasText: 'Conto principale' }).click(); await page.click('[data-action=import-next]')
  assert.match(await text(page, '.import'), /Profilo riconosciuto/)
  await page.click('[data-action=import-analyze]'); await page.waitForSelector('[data-action=import-confirm]')
  assert.match(await text(page, '.import'), /0 da creare .* 4 possibili duplicati/)
  assert.ok(await page.locator('[data-action=import-confirm]').isDisabled())
  // Undo: reversal entries, history kept, figures back to the start.
  for (let i = 0; i < 3; i++) await page.click('.import header [data-action=import-back]')
  await page.waitForSelector('[data-action=import-undo]'); await shot(page, 'p03-import-history')
  await page.click('[data-action=import-undo]'); await page.waitForSelector('text=Importazione annullata')
  assert.match(await text(page, '.import'), /4 righe · 4 creati .* annullata/)
  assert.equal(await homeFigures(page), before)
  assert.deepEqual(errors, [])
  await ctx.close()
})
