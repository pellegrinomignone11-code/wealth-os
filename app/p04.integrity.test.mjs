// Phase 04 · Targeted Financial Integrity Closure in the Phase 04 QA build (Chromium, iPhone viewport, native IndexedDB):
// the flows the closure changes, on the synthetic demo book (app/src/p04/seed.js, fixed day 18 December 2026).
//   P04-I03 / D101  the budget of the month in progress, fully declared: pace and end-of-month estimate, no «N/D»;
//   P04-I02 / D99   a second reserve destined to the same due: the due is covered once, the excess stays set aside;
//   D102            autonomy after 30 days counts the covered commitment once;
//   P04-I01 / D99   «Pagata con una riserva»: a second reserve above the net is refused with its reason, nothing written.
// Screenshots with P03_SHOTS set. Chromium is not Safari: physical iPhone certification NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { harness, open, shot, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('p04i-', '--phase04') })
after(async () => { await h?.close() })
const DAY = '2026-12-18T10:30:00+01:00'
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

test('P04-INT-UI-1 (D101): the month in progress fully declared has its pace and an end-of-month estimate', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  await tap(page, '[data-action=p04-open]')
  await tap(page, '[data-action=p04-go][data-id=budget]')
  const t = await text(page)
  assert.doesNotMatch(t, /Ritmo N\/D/)
  // The demo's December has 12,40 € of reconciliation differences still to classify: said «Incompleto» with the amount.
  assert.match(t, /(In linea|In anticipo|In margine) al giorno 18 di 31 · Incompleto 12,40 € di differenze da classificare/)
  assert.match(t, /Stima di fine mese: [\d.]+,\d{2} €, [\d.]+,\d{2} € (oltre|entro) il budget\. Speso [\d.]+,\d{2} €.*allo stesso ritmo dei 18 giorni trascorsi.*È una stima, non un dato del libro; incompleta: 12,40 € di differenze ancora da classificare non sono incluse\./)
  await shot(page, 'p04-int-01-budget-ritmo-stima')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P04-INT-UI-2 (D99 · D102): two reserves on one due are counted once in Disponibilità libera and in Autonomia', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  await tap(page, '[data-action=p04-open]')
  await tap(page, '[data-action=p04-go][data-id=reserves]')
  await tap(page, '[data-action=p04-new][data-id=reserve]')
  await page.fill('[data-field=p04-label]', 'Assicurazione bis')
  await tap(page, '[data-action=p04-due][data-id=insurance]')
  await tap(page, '[data-action=p04-reserve-save]')
  await tap(page, '[data-action=p04-move][data-id=allocate]')
  await page.fill('[data-field=p04-amount]', '100,00')
  await tap(page, '[data-action=p04-move-save]')
  assert.match(await text(page), /Accantonato\./)
  await tap(page, '[data-action=p04-back]'); await tap(page, '[data-action=p04-back]')
  // 30 days: the annual insurance (108,61 €, 5 January) is in the horizon; Spese annuali 150 € + Assicurazione bis 100 €
  // cover it together once (108,61 €); 141,39 € stay set aside, with the emergency fund (900 €) and the goal (450 €).
  await tap(page, '[data-action=p04-go][data-id=free]')
  await tap(page, '[data-action=p04-horizon][data-id=days]')
  const free = await text(page)
  assert.match(free, /Riserve da preservare −1\.491,39 €/)
  assert.match(free, /108,61 € di riserve coprono già Assicurazione auto: non si contano due volte; l’eccedenza resta accantonata\./)
  await shot(page, 'p04-int-02-disponibilita-due-riserve')
  await tap(page, '[data-action=p04-horizon][data-id=month]')
  await tap(page, '[data-action=p04-back]')
  await tap(page, '[data-action=p04-go][data-id=autonomy]')
  assert.match(await text(page), /Impegni già coperti da riserve 108,61 €/)
  await shot(page, 'p04-int-03-autonomia-coperture')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P04-INT-UI-3 (D99): «Pagata con una riserva» — a second reserve above the net is refused, nothing written', { timeout: 600000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=movements]')
  await tap(page, '[data-action=history-open]', { hasText: 'Farmacia' })
  await tap(page, '[data-action=p04-use-open]')
  const net = /([\d.]+,\d{2}) € \d{1,2} \w+ · importo netto della spesa/.exec(await text(page))[1]
  await tap(page, '[data-action=p04-use-reserve][data-id=annual]')
  await page.fill('[data-field=p04-use-amount]', net)
  await tap(page, '[data-action=p04-use-save]')
  assert.match(await text(page), new RegExp('Collegata alla riserva\\..*D99: le riserve insieme coprono al massimo il netto della spesa · ancora da coprire 0,00 €.*Già collegata Spese annuali.*' + net.replace('.', '\\.') + ' €'))
  const before = await dump(page)
  await tap(page, '[data-action=p04-use-reserve][data-id=emergency]')
  await page.fill('[data-field=p04-use-amount]', '1,00')
  await tap(page, '[data-action=p04-use-save]')
  assert.match(await text(page), /L’importo, sommato alle riserve già collegate, supera il netto della spesa\./)
  assert.deepEqual(await dump(page), before, 'a refused link writes nothing')
  await shot(page, 'p04-int-04-copertura-oltre-il-netto')
  assert.deepEqual(errors, [])
  await ctx.close()
})
