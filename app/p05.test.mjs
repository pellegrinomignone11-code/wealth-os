// Phase 05 · Patrimonio in the Phase 05 QA build (Chromium, iPhone viewport, native IndexedDB, own database
// wealth-os-p05-qa). Synthetic demo book with its wealth (app/src/p05/seed.js). Chromium is not Safari: physical iPhone,
// Safari and VoiceOver NOT RUN. Real screenshots of the implemented screens with P03_SHOTS set.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clearOfNavigation, harness, open, shot, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('p05-', '--phase05') })
after(async () => { await h?.close() })
const DAY = '2026-12-20T10:30:00+01:00'
const dump = page => page.evaluate(() => new Promise((resolve, reject) => {
  const r = indexedDB.open('wealth-os-p05-qa')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => {
    const db = r.result, names = ['control', 'accounts', 'journal', 'postings', 'balances', 'claims', 'audit', 'records']
    const tx = db.transaction(names), out = {}
    for (const n of names) { const g = tx.objectStore(n).getAll(); g.onsuccess = () => { out[n] = JSON.stringify(g.result) } }
    tx.oncomplete = () => { db.close(); resolve(out) }
  }
}))
const fill = async (page, field, v) => { await page.locator(`[data-field="${field}"]`).fill(v); await page.waitForTimeout(40) }
const amount = (t, label) => { const m = new RegExp(label + ' ([+−]?[\\d.]+,\\d{2}) €').exec(t); return m ? Number(m[1].replace(/\./g, '').replace(',', '.').replace('−', '-').replace('+', '')) : null }

test('P05-U01: D103 selector, the 25 logical views, consultation writes nothing, same net worth as Home', { timeout: 900000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  const home = await text(page)
  const homeNet = /Patrimonio netto (−?[\d.]+,\d{2}) €/.exec(home)[1]
  assert.equal(await page.locator('nav.signature-nav button').count(), 5, 'five places: Home, Conti, Nuovo, Piano/Patrimonio, Altro')
  await tap(page, 'nav [data-tab=wealth]')
  assert.match(await text(page), /^Piano Piano Patrimonio /, 'the fourth place opens on Piano with the selector')
  await shot(page, 'p05-00-piano-selettore')
  const before = await dump(page)
  await tap(page, '[data-action=p5-mode][data-id=patrimonio]')
  assert.equal(await page.locator('nav [data-tab=wealth] .nav-label').innerText(), 'Patrimonio', 'the label follows the selection (persistent UI preference)')
  const ov = await text(page)
  assert.match(ov, new RegExp(`Patrimonio netto ${homeNet.replace('.', '\\.')} €`), 'one source of numbers: the same net worth as Home')
  assert.match(ov, /Attività [\d.]+,\d{2} € Passività [\d.]+,\d{2} €/)
  await shot(page, 'p05-01-patrimonio')
  const visit = async (sel, name, check) => { await tap(page, sel); const t = await text(page); if (check) assert.match(t, check, name); await shot(page, name); assert.ok(await clearOfNavigation(page), name + ': nothing under the navigation'); return t }
  await visit('[data-action=p5-go][data-id=history]', 'p05-02-storico', /Valori di fine giornata/); await tap(page, '[data-action=p5-back]')
  const br = await visit('[data-action=p5-go][data-id=bridge]', 'p05-03-evoluzione', /La somma delle voci è esattamente la variazione/)
  const parts = ['Redditi', 'Consumi', 'Risultato investimenti', 'Beni: rivalutazioni e risultati', 'Interessi e costi finanziari', 'Ingressi, uscite e rettifiche'].map(l => amount(br, l))
  assert.ok(Math.abs(parts.reduce((t, v) => t + v, 0) - amount(br, 'Variazione del patrimonio netto')) < 0.005, 'bridge: the parts add up to the change')
  await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-go][data-id=portfolio]', 'p05-04-portafoglio', /Valore strumenti .* Strumenti 4/)
  await visit('[data-action=p5-go][data-id=results]', 'p05-04b-risultati', /Risultato economico cumulato/); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-go][data-id=allocation]', 'p05-09-allocazione', /target .* pp/); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-instrument][data-id=btp]', 'p05-05-strumento', /BTP 2032 .* Obsoleto|Obsoleto/)
  await visit('[data-action=p5-price]', 'p05-07-prezzo', /Osservazioni/); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-income]', 'p05-08-provento', /Accredito = lordo − ritenuta/); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-trade]', 'p05-06-operazione', /Anteprima/); await tap(page, '[data-action=p5-back]')
  await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-go][data-id=assets]', 'p05-10-beni', /Appartamento Via Verdi quota 50 %/)
  const casa = await visit('[data-action=p5-asset][data-id=casa]', 'p05-11-bene', /Equity personale .* LTV personale/)
  assert.equal(Math.round((amount(casa, 'Valore') - amount(casa, 'Debito imputato')) * 100), Math.round(amount(casa, 'proprietà 50 %') * 100), 'equity = value of the share − debt attributed')
  await visit('[data-action=p5-dispose]', 'p05-14-dismissione', /Motivo/); await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-asset-new]', 'p05-12-nuovo-bene', /Già posseduto Acquisto ora/); await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-go][data-id=debts]', 'p05-15-debiti', /Mutuo casa .* Leasing \(impegni, non patrimonio\)/)
  await visit('[data-action=p5-loan][data-id=mutuo]', 'p05-16-finanziamento', /Capitale residuo effettivo .* Rata contrattuale 541,36 €/)
  await visit('[data-action=p5-schedule]', 'p05-18-rate-piano', /Pagamenti effettivi .* Da verificare .* Piano stimato \(modello\)/); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-terms]', 'p05-17-condizioni', /valgono dalla loro data/)
  assert.equal(await page.inputValue('[data-field=p5-rate]'), '2,9', 'the TAN is shown exactly as recorded'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-pay]', 'p05-19-pagamento', /Uscita dal conto −541,36 €/); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-sim-prepay]', 'p05-21-simula-rimborso', /Riduci la durata/)
  await fill(page, 'p5-sim-amount', '5.000'); await tap(page, '[data-action=p5-sim-run]')
  const sp = await text(page); await shot(page, 'p05-21b-rimborso-risultato')
  assert.match(sp, /Interessi stimati risparmiati .* Rate residue \d+ \d+ .* Nessun movimento registrato/)
  await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-loan][data-id=leasing]', 'p05-20-leasing', /non è un bene posseduto .* riscatto facoltativo non è un debito certo/); await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-go][data-id=sim]', 'p05-22-strategie', /Confronta strategie/)
  await fill(page, 'p5-sim-amount', '10.000'); await fill(page, 'p5-sim-rate', '4'); await fill(page, 'p5-sim-fee', '1')
  await tap(page, '[data-action=p5-sim-run]')
  const cmp = await text(page); await shot(page, 'p05-23-confronto')
  assert.match(cmp, /Tieni liquidità .* Rimborsa il debito .* Investi .* Strategia mista .* Nessuna strategia è indicata come migliore\. Nessun movimento registrato/)
  await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await visit('[data-action=p5-go][data-id=indicators]', 'p05-24-indicatori', /Patrimonio finanziario netto .* Servizio del debito .* Nessun punteggio sintetico/)
  await visit('[data-action=p5-metric][data-id=debtService]', 'p05-25-metrica', /Rate mensili .* Reddito netto medio/)
  const after = await dump(page)
  for (const k of Object.keys(before)) assert.equal(after[k], before[k], `consultation and simulations wrote nothing (${k})`)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P05-U01b: a sale and a valuation through the screens, confirmation only after preview; installment once; privacy masks', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  await tap(page, 'nav [data-tab=wealth]')
  await tap(page, '[data-action=p5-mode][data-id=patrimonio]')
  await tap(page, '[data-action=p5-go][data-id=portfolio]')
  await tap(page, '[data-action=p5-instrument][data-id=etf-world]')
  await tap(page, '[data-action=p5-trade]'); await tap(page, '[data-action=p5-op][data-id=sell]')
  await fill(page, 'p5-qty', '5'); await fill(page, 'p5-price', '101,2'); await fill(page, 'p5-fee', '2')
  const b0 = await dump(page)
  await tap(page, '[data-action=p5-trade-preview]')
  const pv = await text(page)
  // 50 units, cost 4.770 €, carrying 5.060 €: selling 5 releases 477,00 € of cost and 29,00 € of overlay; fee once.
  assert.match(pv, /Controvalore 506,00 € Commissione 2,00 € Costo rilasciato 477,00 € Rivalutazione rilasciata \+29,00 € Realizzato lordo \+29,00 € Realizzato netto \+27,00 € Incasso 504,00 € Patrimonio netto −2,00 €/)
  assert.equal((await dump(page)).journal, b0.journal, 'a preview writes nothing')
  // Changing a field invalidates the preview: the button becomes «Anteprima» again (never a confirmation of other figures).
  await fill(page, 'p5-fee', '3')
  assert.equal(await page.locator('.ed-primary span').innerText(), 'Anteprima')
  await fill(page, 'p5-fee', '2'); await tap(page, '[data-action=p5-trade-preview]')
  await tap(page, '[data-action=p5-trade-confirm]')
  const after = await text(page)
  assert.match(after, /Vendita registrata\. .* 45 quote .* Costo residuo 4\.293,00 € .* Realizzato lordo \+29,00 €/)
  await shot(page, 'p05-06b-dopo-vendita')
  // D114: the next installment of the mortgage is one commitment in the Piano and one item in the Radar; from the Radar
  // it opens the financing in Patrimonio.
  await tap(page, '[data-action=p5-back]'); await tap(page, '[data-action=p5-back]')
  await tap(page, '[data-action=p5-mode][data-id=piano]')
  await tap(page, '[data-action=p04-go][data-id=free]')
  await tap(page, '[data-action=p04-horizon][data-id=days]') // the next installment (10 January) is beyond the end of the month
  const free = await text(page)
  assert.equal((free.match(/Rata · Mutuo casa/g) ?? []).length, 1, 'once in the commitments of the Piano')
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=radar]')
  const radar = await text(page)
  // The Radar's summary lists its first dues: today's leasing fee is there, once; the installments are in its 11 items.
  assert.equal((radar.match(/Canone · Leasing city car/g) ?? []).length, 1, 'once in the Radar')
  assert.match(radar, /Prossime scadenze 11 /)
  await shot(page, 'p05-26-radar-rata')
  await tap(page, '[data-action=m34-open][data-id^="occurrence|p5:leasing"]')
  assert.match(await text(page), /^Leasing city car .* Canone/)
  await tap(page, '[data-action=p5-back]')
  await tap(page, '[data-action=p5-loan][data-id=mutuo]')
  // Installment of the mortgage: paid once; the residual falls by the principal only.
  const owed0 = amount(await text(page), 'Mutuo')
  await tap(page, '[data-action=p5-pay]')
  const pay = await text(page)
  const principal = amount(pay, 'Capitale residuo dopo')
  await tap(page, '[data-action=p5-pay-confirm]')
  const loan = await text(page)
  assert.match(loan, /Rata registrata\./)
  assert.equal(amount(loan, 'Mutuo'), principal, 'the effective balance falls by the principal only')
  assert.ok(owed0 > principal)
  // A movement linked to the asset the person chooses (never an asset picked for them), once.
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await page.click('[data-action=movements]'); await page.waitForSelector('.history')
  await page.locator('.history [data-action=history-open]').filter({ hasText: 'Bar Centrale' }).first().click()
  await page.waitForSelector('[data-action=p5-link-asset]')
  assert.equal(await page.locator('[data-action=p5-link-asset]').count(), 2, 'one choice per asset')
  await page.locator('[data-action=p5-link-asset][data-id=auto]').click()
  await page.waitForTimeout(600)
  const links = await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('wealth-os-p05-qa'); r.onsuccess = () => {
    const g = r.result.transaction('records').objectStore('records').getAll(); g.onsuccess = () => { r.result.close(); resolve(g.result.filter(x => x.kind === 'p5-link').map(x => x.value.positionId)) } } }))
  assert.deepEqual(links, ['auto'], 'linked to the chosen asset only')
  // Privacy: Home's eye hides the amounts in Patrimonio too, accessible labels included.
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=privacy]')
  await tap(page, 'nav [data-tab=wealth]')
  assert.equal(await page.locator('main.private').count(), 1)
  const labels = await page.evaluate(() => [...document.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label')).join(' | '))
  assert.doesNotMatch(labels, /\d+,\d{2}\s*€/, 'no amount in accessible labels')
  assert.deepEqual(errors, [])
  await ctx.close()
})

// D64 / D120: Foundation and Phase 04 builds carry no Phase 05 code; the Phase 05 build has its own database name.
test('P05-U02: isolation of the builds and of the database', { timeout: 300000 }, () => {
  const here = fileURLToPath(new URL('.', import.meta.url))
  const build = flags => { const dir = mkdtempSync(join(tmpdir(), 'p05-iso-')); execFileSync(process.execPath, [join(here, 'build.mjs'), dir, ...flags], { stdio: 'ignore' }); return readFileSync(join(dir, 'index.html'), 'utf8') }
  const markers = ['p05-wealth', 'wealth-os-p05-qa', 'wealth.trade', 'p5-mode', 'wealth.installment']
  for (const [flags, name] of [[[], 'Foundation'], [['--qa'], 'Foundation QA'], [['--qa', '--phase04'], 'Phase 04 QA']]) {
    const html = build(flags)
    for (const m of markers) assert.ok(!html.includes(m), `${name} build contains ${m}`)
  }
  const p05 = readFileSync(join(h.dir, 'index.html'), 'utf8')
  assert.ok(p05.includes('wealth-os-p05-qa') && !p05.includes("'wealth-os-p04-qa'"))
})
