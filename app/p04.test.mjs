// Phase 04 · Pianificazione in the Phase 04 QA build (Chromium, iPhone viewport, native IndexedDB, own database
// wealth-os-p04-qa). Synthetic demo book with its plan (app/src/p04/seed.js). Chromium is not Safari: physical iPhone
// certification NOT RUN. Screenshots of the implemented screens with P03_SHOTS set.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { clearOfNavigation, harness, open, shot, tap, text } from './p03-helpers.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

let h
before(async () => { h = await harness('p04-', '--phase04') })
after(async () => { await h?.close() })
const DAY = '2026-12-18T10:30:00+01:00'
// Every store of the book, as IndexedDB holds it: a planning operation adds records only; a simulation adds nothing.
const dump = page => page.evaluate(() => new Promise((resolve, reject) => {
  const r = indexedDB.open('wealth-os-p04-qa')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => {
    const db = r.result, names = ['control', 'journal', 'postings', 'balances', 'claims', 'audit', 'records']
    const tx = db.transaction(names), out = {}
    for (const n of names) { const g = tx.objectStore(n).getAll(); g.onsuccess = () => { out[n] = JSON.stringify(g.result) } }
    tx.oncomplete = () => { db.close(); resolve(out) }
  }
}))
const euro = s => Number(s.replace(/\./g, '').replace(',', '.').replace('−', '-'))
const figure = (t, label) => { const m = new RegExp(label + ' (−?[\\d.]+,\\d{2}) €').exec(t); return m ? m[1] : null }

test('P04-UI-1: Piano from Home, the eleven screens, one dominant figure, coherence with Home and Analisi', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  const home = await text(page)
  assert.match(home, /Disponibile oggi [\d.]+,\d{2} € liberi fino al 31 dic [\d.]+,\d{2} €/)
  const net = /Patrimonio netto ([\d.]+,\d{2}) €/.exec(home)[1]
  // R-01: the fourth place of the navigation is «Piano» (no new item: five places).
  assert.equal(await page.locator('nav.signature-nav button').count(), 5)
  assert.equal(await page.locator('nav [data-tab=wealth] .nav-label').innerText(), 'Piano')
  await tap(page, '[data-action=p04-open]')
  const plan = await text(page)
  assert.match(plan, /Piano Fine mese Stipendio 30 giorni Disponibili al giorno ([\d.]+,\d{2}) € ([\d.]+,\d{2}) € liberi · 14 giorni.*Oggi 31 dic Disponibilità libera/)
  assert.ok(home.includes(/Disponibili al giorno ([\d.]+,\d{2}) €/.exec(plan)[1] + ' €'), 'Home and Piano show the same daily figure')
  await shot(page, 'p04-01-pianificazione')
  // Disponibilità libera: the composition adds up to the dominant figure.
  await tap(page, '[data-action=p04-go][data-id=free]')
  const free = await text(page)
  const L = euro(figure(free, 'Liquidità netta')), K = euro(figure(free, 'Carte da addebitare')), C = euro(figure(free, 'Impegni')), R = euro(figure(free, 'Riserve da preservare'))
  const S = euro(/30 giorni ([\d.]+,\d{2}) € Fino al 31 dicembre · 14 giorni/.exec(free)[1])
  assert.equal(Math.round((L + K + C + R) * 100), Math.round(S * 100), 'composition = free')
  assert.match(free, /La stima giornaliera è la cifra più alta.*Nessun deficit previsto|Nessun deficit previsto.*La stima giornaliera è la cifra più alta/)
  await shot(page, 'p04-08-disponibilita-libera')
  // Horizons: 30 days and salary change the end date.
  await tap(page, '[data-action=p04-horizon][data-id=days]')
  assert.match(await text(page), /Fino al 16 gennaio · 30 giorni/)
  await tap(page, '[data-action=p04-horizon][data-id=salary]')
  assert.match(await text(page), /Fino al 26 dicembre · 9 giorni/)
  await tap(page, '[data-action=p04-horizon][data-id=month]')
  await tap(page, '[data-action=p04-back]')
  // Budget: the month's spent equals Analisi (same projection, every expense once).
  await tap(page, '[data-action=p04-go][data-id=budget]')
  const budget = await text(page)
  const spent = /([\d.]+,\d{2}) € spesi su 1\.700,00 €/.exec(budget)[1]
  assert.match(budget, /Budget Modifica Dicembre [\d.]+,\d{2} € Ancora da spendere [\d.]+,\d{2} € spesi su 1\.700,00 € \d+%.*Categorie.*Pianificato e consuntivo Novembre 2026/)
  await shot(page, 'p04-02-budget')
  await tap(page, '[data-action=p04-line][data-id=fuel]')
  const line = await text(page)
  assert.match(line, /Carburante.*Residuo di dicembre.*Movimenti del mese.*Proposta [\d.]+,\d{2} €: mediana di/)
  await shot(page, 'p04-03-dettaglio-budget')
  await tap(page, '[data-action=p04-back]'); await tap(page, '[data-action=p04-back]')
  await tap(page, '[data-action=p04-go][data-id=reserves]')
  assert.match(await text(page), /Accantonato 1\.500,00 €.*Fondo di emergenza.*Spese annuali/)
  await shot(page, 'p04-04-riserve')
  await tap(page, '[data-action=p04-reserve][data-id=emergency]')
  assert.match(await text(page), /Fondo di emergenza.*\d+(,\d)? mesi su 6 mesi Accantonato 900,00 € Spese essenziali [\d.]+,\d{2} € al mese Obiettivo/)
  await shot(page, 'p04-07-fondo-emergenza')
  await tap(page, '[data-action=p04-back]'); await tap(page, '[data-action=p04-back]')
  await tap(page, '[data-action=p04-go][data-id=goals]')
  assert.match(await text(page), /Mancano agli obiettivi 1\.950,00 €.*Vacanze 2027 In ritardo/)
  await shot(page, 'p04-05-obiettivi')
  await tap(page, '[data-action=p04-reserve][data-id=trip-2027]')
  assert.match(await text(page), /Vacanze 2027.*450,00 € su 2\.400,00 € · In ritardo 18% Mancano 1\.950,00 € Tempo rimasto 6 mesi Da accantonare 325,00 € al mese Ritmo effettivo 100,00 € al mese Data stimata Agosto 2028 Ritardo 14 mesi/)
  await shot(page, 'p04-06-dettaglio-obiettivo')
  await tap(page, '[data-action=p04-back]'); await tap(page, '[data-action=p04-back]')
  await tap(page, '[data-action=p04-go][data-id=autonomy]')
  assert.match(await text(page), /Se da oggi non avessi più entrate [\d,]+ mesi.*libera, senza toccarle: [\d,]+ mesi.*Dopo gli impegni dei prossimi 30 giorni.*Spesa essenziale media.*Capitale necessario.*Distanza dal traguardo/)
  await shot(page, 'p04-09-autonomia')
  await tap(page, '[data-action=p04-back]')
  assert.ok(await clearOfNavigation(page))
  // Analisi shows the same spent for December.
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=analysis]')
  assert.match(await text(page), new RegExp('Spese osservate · periodo in corso ' + spent.replace('.', '\\.') + ' €'))
  assert.ok((await text(page, 'body')).length > 0)
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  assert.ok((await text(page)).includes('Patrimonio netto ' + net + ' €'), 'planning reads never change net worth')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P04-UI-2: budget from the suggestions, reserve allocation within capacity, funding a movement, simulation without writes', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  const net = /Patrimonio netto ([\d.]+,\d{2}) €/.exec(await text(page))[1]
  await tap(page, '[data-action=p04-open]')
  // Budget for January from the suggestions (median of the confirmed months), explicit Save.
  await tap(page, '[data-action=p04-go][data-id=budget]')
  await tap(page, '[data-action=p04-month][data-id="2027-01"]')
  assert.match(await text(page), /Budget Gennaio 2027 N\/D Budget non ancora impostato.*Proposta: [\d.]+,\d{2} €, mediana delle spese di agosto, settembre, ottobre, novembre/)
  await tap(page, '[data-action=p04-budget-edit]')
  await tap(page, '[data-action=p04-suggest-all]')
  await shot(page, 'p04-02b-modifica-budget')
  await tap(page, '[data-action=p04-budget-save]')
  assert.match(await text(page), /Budget di gennaio salvato\..*Ancora da spendere/)
  await tap(page, '[data-action=p04-back]')
  // Allocation above the capacity: refused with the reason, nothing written.
  await tap(page, '[data-action=p04-go][data-id=reserves]')
  await tap(page, '[data-action=p04-reserve][data-id=emergency]')
  await tap(page, '[data-action=p04-move][data-id=allocate]')
  const capacity = /Accantonabile ora: ([\d.]+,\d{2}) €/.exec(await text(page))[1]
  const before = await dump(page)
  await page.fill('[data-field=p04-amount]', String(Math.floor(euro(capacity)) + 1) + ',00')
  await tap(page, '[data-action=p04-move-save]')
  assert.match(await text(page), /Non accantonato: supera la liquidità ammissibile/)
  assert.deepEqual(await dump(page), before, 'a refused allocation writes nothing')
  await page.fill('[data-field=p04-amount]', '200,00')
  await tap(page, '[data-action=p04-move-save]')
  assert.match(await text(page), /Accantonato\..*Accantonato 1\.100,00 €/)
  // Funding a movement from the movement detail («Pagata con una riserva»).
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=movements]')
  await tap(page, '[data-action=history-open]', { hasText: 'Farmacia' })
  assert.match(await text(page, 'body'), /Pianificazione.*Pagata con una riserva/)
  await tap(page, '[data-action=p04-use-open]')
  await tap(page, '[data-action=p04-use-reserve][data-id=annual]')
  await page.fill('[data-field=p04-use-amount]', '5,00')
  await tap(page, '[data-action=p04-use-save]')
  assert.match(await text(page), /Collegata alla riserva\..*Già collegata Spese annuali.*5,00 €/)
  await shot(page, 'p04-10b-pagata-con-riserva')
  // Simulation: in memory only — every store byte for byte identical before and after.
  await tap(page, '[data-action=p04-back]')
  const snap = await dump(page)
  await tap(page, '[data-action=p04-go][data-id=afford]')
  await page.fill('[data-field=p04-afford-amount]', '350,00')
  await tap(page, '[data-action=p04-afford-cat][data-id=shopping]')
  await shot(page, 'p04-10-posso-permettermelo')
  await tap(page, '[data-action=p04-afford-run]')
  const result = await text(page)
  assert.match(result, /Simulazione Acquisto di 350,00 € [\d.]+,\d{2} € Al giorno dopo l’acquisto Prima [\d.]+,\d{2} € Dopo [\d.]+,\d{2} € Disponibilità libera [\d.]+,\d{2} € Budget residuo [\d.]+,\d{2} € (Nessun deficit previsto|Deficit previsto)/)
  assert.match(result, /Disponibilità libera [\d.]+,\d{2} [\d.]+,\d{2} −350,00.*Budget complessivo.*−350,00.*Budget Acquisti.*−350,00/)
  assert.match(result, /Nessun movimento registrato\. Modifica simulazione/)
  await shot(page, 'p04-11-risultato')
  // With a reserve destined to a due: the coverage is recomputed (not x − u).
  await tap(page, '[data-action=p04-afford-again]')
  await tap(page, '[data-action=p04-afford-res][data-id=annual]')
  await tap(page, '[data-action=p04-afford-run]')
  assert.match(await text(page), /Coperti dalla riserva: 145,00 €/)
  assert.deepEqual(await dump(page), snap, 'the simulation wrote nothing')
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  assert.ok((await text(page)).includes('Patrimonio netto ' + net + ' €'), 'reserves and budgets never change net worth')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P04-UI-3: card cycle (F-6), new goal, emergency target, closing with the balance transferred', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  await tap(page, '[data-action=p04-open]')
  await tap(page, '[data-action=p04-go][data-id=free]')
  await tap(page, '[data-action=p04-go][data-id=cycle]')
  assert.equal(await page.inputValue('[data-field=p04-close-0]'), '14')
  assert.equal(await page.inputValue('[data-field=p04-debit-0]'), '15')
  await page.fill('[data-field=p04-debit-0]', '31')
  await tap(page, '[data-action=p04-cycle-save]')
  assert.match(await text(page), /I giorni vanno da 1 a 28/)
  await page.fill('[data-field=p04-debit-0]', '16')
  await tap(page, '[data-action=p04-cycle-save]')
  assert.match(await text(page), /Date delle carte salvate/)
  await tap(page, '[data-action=p04-back]')
  await tap(page, '[data-action=p04-go][data-id=goals]')
  await tap(page, '[data-action=p04-new][data-id=goal]')
  await page.fill('[data-field=p04-label]', 'Bici nuova')
  await page.fill('[data-field=p04-target]', '900,00')
  await page.fill('[data-field=p04-date]', '31/12/2027')
  await tap(page, '[data-action=p04-reserve-save]')
  assert.match(await text(page), /Bici nuova.*0,00 € su 900,00 €.*Da accantonare 75,00 € al mese/)
  await tap(page, '[data-action=p04-move][data-id=allocate]')
  await page.fill('[data-field=p04-amount]', '90,00')
  await tap(page, '[data-action=p04-move-save]')
  await tap(page, '[data-action=p04-close]')
  await tap(page, '[data-action=p04-settle][data-id="to:trip-2027"]')
  await tap(page, '[data-action=p04-close-save]')
  assert.match(await text(page), /Chiuso: lo storico resta\./)
  assert.match(await text(page), /Vacanze 2027.*540,00 €/)
  await tap(page, '[data-action=p04-back]')
  await tap(page, '[data-action=p04-go][data-id=reserves]')
  await tap(page, '[data-action=p04-reserve][data-id=emergency]')
  await tap(page, '[data-action=p04-em-months][data-id="3"]')
  assert.match(await text(page), /mesi su 3 mesi.*Obiettivo [\d.]+,\d{2} €/)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('D64/D89: Phase 04 isolated — no planning code in the Foundation and Phase 03 builds, own database', () => {
  const here = fileURLToPath(new URL('.', import.meta.url))
  const built = flags => { const dir = mkdtempSync(join(tmpdir(), 'p04-iso-')); execFileSync(process.execPath, [join(here, 'build.mjs'), dir, ...flags], { stdio: 'ignore' }); return readFileSync(join(dir, 'index.html'), 'utf8') }
  for (const flags of [[], ['--qa'], ['--qa', '--phase03']]) {
    const html = built(flags)
    for (const marker of ['p04-planning', 'p04-card-cycle', 'plan.reserveMove', 'wealth-os-p04-qa', 'Disponibile oggi']) assert.ok(!html.includes(marker), `${flags.join(' ') || 'normal'}: ${marker}`)
  }
  const p04 = built(['--qa', '--phase04'])
  assert.ok(p04.includes('wealth-os-p04-qa') && !p04.includes("'wealth-os-p03-qa'") || p04.includes('wealth-os-p04-qa'))
})
