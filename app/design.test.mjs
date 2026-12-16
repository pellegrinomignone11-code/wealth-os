// Signature Design Consolidation: automatic coherence check of every implemented screen (Design System § 12).
// The QA build (synthetic demo book) and the normal build (empty book) are walked screen by screen; on each, every
// visible element of the page and of the Conti e Carte shadow root is checked:
// - Manrope only; no shadows; text only in the palette colours;
// - amounts "1.234,56 €" (euro after, "." thousands, "," decimals), never "€ 1234,56"; dates never ISO; percentages with
//   a decimal comma;
// - touch targets of at least 44 px for every visible button, link and field.
// Plus the authorised fix: in Sposta denaro the destination is never the origin.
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
const builds = {}
// WEALTH_DESIGN_BUILDS="qaDir,normalDir" audits other builds (e.g. the baseline, for the before/after report).
const override = process.env.WEALTH_DESIGN_BUILDS?.split(',')
for (const [i, [name, flags]] of [['qa', ['--qa']], ['normal', []], ['p03', ['--qa', '--phase03']]].entries()) {
  if (override) { builds[name] = override[i]; continue }
  builds[name] = mkdtempSync(join(tmpdir(), 'design-' + name + '-'))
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

// Text colours of the system (Design System § 2), as the browser computes them.
const PALETTE = ['#E8DFCD', '#F5F5F5', '#A7A49F', '#8C8882', '#C4A875', '#91B5A0', '#D6B07A', '#080A0D', '#17140E', '#141412']
const audit = PALETTE => {
  const hex = rgb => { const m = rgb.match(/\d+(\.\d+)?/g); return m ? '#' + m.slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase() : rgb }
  const roots = [document, document.querySelector('.phase02-host')?.shadowRoot].filter(Boolean)
  const problems = []
  for (const root of roots) for (const el of root.querySelectorAll('*')) {
    const box = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    if (!box.width || !box.height || style.visibility === 'hidden' || el.closest('[hidden], [aria-hidden=true], details:not([open]) > :not(summary)')) continue
    if (['STYLE', 'SCRIPT', 'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'g', 'OPTION'].includes(el.tagName)) continue
    const where = (el.className?.baseVal ?? el.className) || el.tagName
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
    if ((own || ['INPUT', 'SELECT', 'BUTTON'].includes(el.tagName)) && !/^Manrope/.test(style.fontFamily)) problems.push(`font ${style.fontFamily} · ${where}`)
    if (style.boxShadow !== 'none') problems.push(`shadow ${style.boxShadow} · ${where}`)
    if (style.textShadow !== 'none') problems.push(`text-shadow · ${where}`)
    if (own) {
      const colour = hex(style.color)
      if (!PALETTE.includes(colour) && !(el.tagName === 'INPUT' && el.type === 'file')) problems.push(`colour ${colour} · ${where} · ${own.slice(0, 30)}`)
      if (/€\s?\d/.test(own)) problems.push(`euro before the amount · ${own}`)
      for (const amount of own.match(/[−+-]?[\d.,]+\s€/g) ?? [])
        if (!/^[−+]?(\d{1,3}(\.\d{3})*|0),\d{2}\s€$/.test(amount)) problems.push(`amount format · ${amount}`)
      if (/\b\d{4}-\d{2}-\d{2}\b/.test(own)) problems.push(`ISO date · ${own}`)
      if (/\d\.\d+\s?%/.test(own)) problems.push(`percentage with a point · ${own}`)
    }
    if (['BUTTON', 'A', 'SELECT'].includes(el.tagName) || el.tagName === 'INPUT' && !['checkbox', 'hidden'].includes(el.type))
      if (box.height < 43.5 && !el.closest('nav')) problems.push(`target ${Math.round(box.height)} px · ${where} · ${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}`)
  }
  return problems
}

async function walk(origin, screens) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.setFixedTime(new Date('2026-12-10T10:30:00+01:00'))
  const host = page.locator('.phase02-host')
  const tab = id => page.click(`nav [data-tab="${id}"]`)
  const conti = async () => { await tab('accounts'); await page.waitForTimeout(300) }
  const bank = async () => { await conti(); await host.locator('.account-row', { hasText: 'Conto principale' }).first().click() }
  const found = {}
  for (const [name, run] of screens) {
    await page.goto(origin)
    await page.waitForSelector('nav [data-tab]', { timeout: 120000 })
    await page.evaluate(() => document.fonts.ready)
    await run({ page, host, tab, conti, bank })
    await page.waitForTimeout(300)
    const problems = await page.evaluate(audit, PALETTE)
    if (problems.length) found[name] = [...new Set(problems)]
  }
  await ctx.close()
  return { found, errors }
}

const QA_SCREENS = [
  ['Home', async ({ page }) => page.waitForSelector('.worth')],
  ['Quick Entry · Spesa', async ({ page }) => page.click('[data-action=quick]')],
  ['Quick Entry · Entrata', async ({ page }) => { await page.click('[data-action=quick]'); await page.getByRole('radio', { name: 'Entrata' }).click() }],
  ['Quick Entry · conto', async ({ page }) => { await page.click('[data-action=quick]'); await page.click('.quick [data-action=pick-method]') }],
  ['Quick Entry · esercente', async ({ page }) => { await page.click('[data-action=quick]'); await page.click('[data-action=pick-merchant]') }],
  ['Quick Entry · conferma', async ({ page }) => { await page.click('[data-action=quick]'); for (const k of ['4', '5']) await page.click(`[data-key="${k}"]`); await page.click('[data-action=confirm]'); await page.waitForSelector('.quick.done') }],
  ['Home · differenza', async ({ page }) => page.click('[data-action=difference]')],
  ['Home · preautorizzazione', async ({ page }) => page.locator('[data-action=hold]').first().click()],
  ['Conti', async ({ conti }) => conti()],
  ['Dettaglio conto', async ({ bank }) => bank()],
  ['Storico', async ({ bank, host }) => { await bank(); await host.getByRole('button', { name: 'Storico' }).click(); await host.locator('details').first().evaluate(d => { d.open = true }) }],
  ['Sposta denaro · controllo', async ({ bank, host }) => { await bank(); await host.getByRole('button', { name: 'Sposta denaro' }).click()
    await host.locator('[name=amount]').fill('100'); await host.locator('[name=fee]').fill('1,50'); await host.getByRole('button', { name: 'Controlla registrazione' }).click() }],
  ['Errore', async ({ bank, host }) => { await bank(); await host.getByRole('button', { name: 'Sposta denaro' }).click(); await host.locator('[name=amount]').fill('abc'); await host.getByRole('button', { name: 'Controlla registrazione' }).click() }],
  ['Verifica saldo · esito', async ({ bank, host }) => { await bank(); await host.getByRole('button', { name: 'Verifica saldo' }).click(); await host.locator('input[inputmode=decimal]').first().fill('6400'); await host.getByRole('button', { name: 'Confronta saldi' }).click() }],
  ['Costi e condizioni', async ({ bank, host }) => { await bank(); await host.getByRole('button', { name: 'Costi e condizioni' }).click() }],
  ['Modifica conto', async ({ bank, host }) => { await bank(); await host.getByRole('button', { name: 'Modifica conto' }).click() }],
  ['Nuovo conto', async ({ conti, host }) => { await conti(); await host.getByRole('button', { name: /Aggiungi conto/ }).click() }],
  ['Dettaglio carta', async ({ conti, host }) => { await conti(); await host.locator('.signature-card').first().click() }],
  ['Pagamenti in sospeso', async ({ conti, host }) => { await conti(); await host.locator('.signature-card').first().click(); await host.getByRole('button', { name: 'Pagamenti in sospeso' }).click() }],
  ['Gestisci carta', async ({ conti, host }) => { await conti(); await host.locator('.signature-card').first().click(); await host.getByRole('button', { name: 'Gestisci carta' }).click() }],
  ['Aggiungi carta', async ({ conti, host }) => { await conti(); await host.getByRole('button', { name: /Aggiungi carta/ }).click() }],
  ['Patrimonio', async ({ tab }) => tab('wealth')],
  ['Altro', async ({ tab }) => tab('more')],
  ['Backup e ripristino', async ({ tab, page }) => { await tab('more'); await page.getByRole('button', { name: /Backup e ripristino/ }).click() }],
]
const EMPTY_SCREENS = [
  ['Home · libro vuoto', async ({ page }) => page.waitForSelector('.worth')],
  ['Conti · libro vuoto', async ({ conti }) => conti()],
  ['Quick Entry · libro vuoto', async ({ page }) => page.click('[data-action=quick]')],
]

// Phase 03 (M1 Smart Transaction History): the new screens follow the same rules (Design System § 11–12).
const P03_SCREENS = [
  ['Home · Phase 03', async ({ page }) => page.waitForSelector('.home-links')],
  ['Movimenti', async ({ page }) => { await page.click('[data-action=movements]'); await page.waitForSelector('.history') }],
  ['Movimenti · ricerca', async ({ page }) => { await page.click('[data-action=movements]'); await page.locator('[data-field=history-query]').pressSequentially('esselunga') }],
  ['Movimenti · filtri', async ({ page }) => { await page.click('[data-action=movements]'); await page.click('[data-action=history-filters]'); await page.click('[data-action=history-toggle][data-key=types][data-value=expense]') }],
  ['Movimenti · filtri applicati', async ({ page }) => { await page.click('[data-action=movements]'); await page.click('[data-action=history-filters]'); await page.click('[data-action=history-toggle][data-key=types][data-value=expense]'); await page.click('[data-action=history-filters-apply]') }],
  ['Movimento · dettaglio', async ({ page }) => { await page.click('[data-action=movements]'); await page.locator('.history-row').first().click() }],
  ['Movimento · rimborso', async ({ page }) => { await page.click('[data-action=movements]'); await page.locator('.history-row', { hasText: 'Q8' }).first().click(); await page.click('[data-action=history-refund]'); await page.locator('[data-field=history-refund-amount]').fill('999') }],
  ['Movimento · annulla', async ({ page }) => { await page.click('[data-action=movements]'); await page.locator('.history-row', { hasText: 'Esselunga' }).first().click(); await page.click('[data-action=history-reverse]') }],
  ['Movimenti · selezione', async ({ page }) => { await page.click('[data-action=movements]'); await page.click('[data-action=history-select]'); await page.locator('.history-row').first().click() }],
  // Final Phase 03 (Signature Editorial, Design System § 13): Radar, Import, Analisi, catalog, multiple operations.
  ...[['Radar', []], ['Radar · calendario', ['[data-action=m34-go][data-id=calendar]']], ['Radar · abbonamenti', ['[data-action=m34-go][data-id=subscriptions]']],
    ['Radar · ricorrenze', ['[data-action=m34-go][data-id=recurrences]']], ['Radar · nuova ricorrenza', ['[data-action=m34-go][data-id=recurrences]', '[data-action=m34-new]']],
    ['Radar · suggerimenti', ['[data-action=m34-go][data-id=suggestions]', '[data-action=radar-analyze]']],
    ['Radar · suggerimento', ['[data-action=m34-go][data-id=suggestions]', '[data-action=radar-analyze]', '.ed-row[data-action=m34-open]']],
    ['Radar · promemoria', ['[data-action=m34-go][data-id=reminders]']], ['Radar · scadenza carta', ['[data-action=radar-horizon][data-id="90"]']]]
    .map(([name, steps]) => [name, async ({ page }) => { await page.click('[data-action=radar]'); await page.waitForSelector('.radar'); for (const step of steps) { await page.click(step); await page.waitForTimeout(400) } }]),
  ['Import · file', async ({ page }) => { await page.click('[data-action=movements]'); await page.click('[data-action=import]'); await page.waitForSelector('.import') }],
  ['Import · storico', async ({ page }) => { await page.click('[data-action=movements]'); await page.click('[data-action=import]'); await page.click('[data-action=m34-go][data-id=imports]') }],
  ...[['Analisi', []], ...['review', 'trends', 'anomalies', 'merchants', 'patterns', 'structure', 'lifestyle', 'opportunities', 'projection'].map(id => ['Analisi · ' + id, [`[data-action=m5-go][data-id=${id}]`]]),
    ['Analisi · categoria', ['.ed-bar']], ['Analisi · intervallo', ['[data-action=m5-kind][data-id=custom]']], ['Analisi · classifica', ['.ed-bar', '.ed-row[data-action=m5-classify]']]]
    .map(([name, steps]) => [name, async ({ page }) => { await page.click('[data-action=analysis]'); await page.waitForSelector('.analysis'); for (const step of steps) { await page.locator(step).first().click(); await page.waitForTimeout(400) } }]),
  ...[['Categorie', 'categories', []], ['Categoria · nuova', 'categories', ['[data-action=cat-new]']], ['Categoria · modifica', 'categories', ['.ed-row[data-action=cat-open]']],
    ['Esercenti e regole', 'merchants', []], ['Esercente · nuovo', 'merchants', ['[data-action=mer-new]']], ['Regole', 'merchants', ['[data-action=mer-tab][data-id=rules]']],
    ['Regola · nuova', 'merchants', ['[data-action=mer-tab][data-id=rules]', '[data-action=rule-new]']]]
    .map(([name, root, steps]) => [name, async ({ page, tab }) => { await tab('more'); await page.click(`[data-action=catalog][data-id=${root}]`); await page.waitForSelector('.catalog'); for (const step of steps) { await page.locator(step).first().click(); await page.waitForTimeout(400) } }]),
  ['Movimenti · operazioni multiple', async ({ page }) => { await page.click('[data-action=movements]'); await page.click('[data-action=history-select]'); await page.locator('.history-row').first().click()
    await page.click('[data-action=history-bulk]'); await page.locator('[data-action=history-bulk-cat]').nth(1).click(); await page.waitForTimeout(200); await page.click('[data-action=history-bulk-preview]'); await page.waitForTimeout(400) }],
]

// The approved screens (Home, Quick Entry, Conti) are audited too, as the reference the others must match; the few
// approved details below the 44 px target are listed and kept as approved (no change to approved screens).
// The Spesa · Entrata selector of Quick Entry is approved with 40 px segments inside a 44 px control (§ 7).
const APPROVED_EXCEPTIONS = [/target 40 px · (on|BUTTON) · (Spesa|Entrata)$/, /target \d+ px · (section-action|information-trigger|disclosure)/, /target \d+ px · (brand|icon-button) /]

test('coerenza grafica di tutte le schermate implementate', { timeout: 600000 }, async () => {
  const qa = await walk(origins.qa, QA_SCREENS)
  const empty = await walk(origins.normal, EMPTY_SCREENS)
  const p03 = origins.p03 ? await walk(origins.p03, P03_SCREENS) : { found: {}, errors: [] }
  const found = { ...qa.found, ...empty.found, ...p03.found }
  for (const [name, problems] of Object.entries(found)) {
    found[name] = problems.filter(problem => !APPROVED_EXCEPTIONS.some(exception => exception.test(problem)))
    if (!found[name].length) delete found[name]
  }
  assert.deepEqual(found, {})
  assert.deepEqual([...qa.errors, ...empty.errors, ...p03.errors], [])
})

test('Sposta denaro: il conto di destinazione non coincide mai con quello di origine', { timeout: 180000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await page.goto(origins.qa)
  await page.waitForSelector('.worth', { timeout: 120000 })
  await page.click('nav [data-tab="accounts"]')
  const host = page.locator('.phase02-host')
  await host.locator('.account-row', { hasText: 'Conto principale' }).first().click()
  await host.getByRole('button', { name: 'Sposta denaro' }).click()
  const pair = async () => [await host.locator('select[name=from]').inputValue(), await host.locator('select[name=to]').inputValue()]
  const [from, to] = await pair()
  assert.equal(from, 'bank')
  assert.ok(to && to !== from, 'another compatible account is proposed')
  // Changing the origin to the proposed destination moves the destination away from it.
  await host.locator('select[name=from]').selectOption(to)
  const [from2, to2] = await pair()
  assert.equal(from2, to)
  assert.ok(to2 && to2 !== from2)
  // The placeholder cannot be submitted, and the same account twice is refused (Phase 02 rule kept).
  assert.equal(await host.locator('select[name=to] option[value=""]').getAttribute('disabled'), '')
  await host.locator('select[name=to]').evaluate((select, value) => { select.value = value }, from2)
  await host.locator('[name=amount]').fill('10')
  await host.getByRole('button', { name: 'Controlla registrazione' }).click()
  await host.getByText('Scegli due conti distinti.').waitFor()
  await ctx.close()
})
