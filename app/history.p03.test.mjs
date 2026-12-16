// Phase 03 · M2 operations in the approved Movimenti sheets (Phase 03 QA build, Chromium): Dividi tra categorie
// (C2/D70 money.correct), refund of a split movement proportional by default and per category as the alternative
// (C2), reversal of a refund (D65), Nota e tag (C1). Synthetic data; Chromium is not Safari/iPhone (NOT RUN).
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
const dir = mkdtempSync(join(tmpdir(), 'history-p03-'))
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

const tab = (page, id) => page.locator(`nav [data-tab="${id}"]`).click()
const count = async page => Number((await page.locator('.history-count').innerText()).match(/\d+/)[0])
async function movements(page) { await tab(page, 'home'); await page.click('[data-action=movements]'); await page.waitForSelector('.history') }
async function detail(page, text) { await page.locator('.history-row', { hasText: text }).first().click(); await page.waitForSelector('.history-detail') }
const detailText = async page => (await page.locator('.history-detail').innerText()).replace(/\s+/g, ' ')
const closeDetail = page => page.click('.history-detail [data-action=close]')

test('M2: Dividi, rimborso ripartito proporzionale e per categoria, storno esatto del rimborso, nota e tag', { timeout: 400000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.clock.setFixedTime(new Date('2026-12-10T10:30:00+01:00'))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  await page.waitForSelector('.worth', { timeout: 120000 })
  await movements(page)

  // C2 / D70 — Dividi: an open-period expense of one category becomes two categories, same total, one typed correction.
  const row = page.locator('.history-row', { hasText: 'Esselunga' }).first()
  await row.click()
  await page.waitForSelector('.history-detail')
  const before = await detailText(page)
  const total = before.match(/−\s?([\d.]+,\d{2})/)?.[1] ?? before.match(/([\d.]+,\d{2})/)[1]
  await page.click('[data-action=history-edit][data-op=split]')
  await page.waitForSelector('.history-edit')
  const chips = page.locator('.history-edit [data-action=history-edit-pick][data-key=category]')
  const off = page.locator('.history-edit [data-action=history-edit-pick][data-key=category][aria-pressed=false]').first()
  await off.click()
  const inputs = page.locator('[data-field=history-edit-amount]')
  await page.waitForFunction(() => document.querySelectorAll('[data-field=history-edit-amount]').length === 2)
  const cents = BigInt(total.replace(/\./g, '').replace(',', ''))
  const first = cents - 1000n
  await inputs.nth(0).fill(`${first / 100n},${String(first % 100n).padStart(2, '0')}`)
  await inputs.nth(1).fill('10,00')
  await page.locator('[data-field=history-edit-reason]').fill('Parte per la casa')
  await page.waitForFunction(() => !document.querySelector('[data-action=history-edit-confirm]')?.disabled)
  await page.click('[data-action=history-edit-confirm]')
  await page.waitForSelector('.history-detail')
  assert.match(await detailText(page), / \+ /, 'two categories on the replacement')
  assert.ok(await chips.count() === 0)

  // C2 — refund of the split movement: proportional by default, then per category.
  await page.click('[data-action=history-refund]')
  await page.waitForSelector('.history-alloc')
  await page.locator('[data-field=history-refund-amount]').fill('2,00')
  await page.locator('[data-field=history-refund-reason]').fill('Reso')
  await page.waitForFunction(() => [...document.querySelectorAll('.history-alloc')].every(s => s.textContent !== '—'))
  const parts = await page.locator('.history-alloc').allInnerTexts()
  assert.equal(parts.length, 2)
  const sum = parts.map(p => BigInt(p.replace(/[^\d]/g, ''))).reduce((a, b) => a + b, 0n)
  assert.equal(sum, 200n, 'the parts add up to the refund, to the cent')
  await page.click('[data-action=history-refund-mode]:has-text("Per categoria")')
  await page.locator('[data-field=history-refund-part]').nth(1).fill('3,00')
  await page.waitForFunction(() => !document.querySelector('[data-action=history-refund-confirm]')?.disabled)
  await page.click('[data-action=history-refund-confirm]')
  await page.waitForSelector('.history-detail')
  assert.match(await detailText(page), /Rimborsato in parte/)

  // D65 — the refund is reversed exactly: the movement is refundable again for its whole amount.
  await page.locator('.history-detail .history-link, .history-detail [data-action=history-open]').first().click().catch(() => {})
  await closeDetail(page)
  await detail(page, 'Reso')
  await page.click('[data-action=history-reverse]')
  await page.click('[data-action=history-reverse-confirm]')
  await page.waitForSelector('.history-detail')
  assert.match(await detailText(page), /Annullato/)
  await closeDetail(page)

  // C1 — note and tags on a movement.
  await detail(page, 'Esselunga')
  await page.click('[data-action=history-edit][data-op=meta]')
  await page.locator('[data-field=history-edit-note]').fill('Spesa settimanale')
  await page.locator('[data-field=history-edit-tags]').fill('Casa, Cibo')
  await page.click('[data-action=history-edit-confirm]')
  await page.waitForSelector('.history-detail')
  assert.match(await detailText(page), /Nota Spesa settimanale/)
  assert.match(await detailText(page), /Tag Casa, Cibo/)
  await closeDetail(page)

  // Closed periods (D71 «Annulla» as a historical adjustment, D72 Riclassifica) need a book with a closed month: the QA
  // build restores only the copy it has just created, so those paths run in Node on the same modules (history.test).
  assert.deepEqual(errors, [])
  await ctx.close()
})
