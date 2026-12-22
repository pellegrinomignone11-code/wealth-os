// Phase 05 · core mandate C1–C5 through the screens of the Phase 05 QA build (Chromium, iPhone viewport, native
// IndexedDB, database wealth-os-p05-qa). Synthetic demo book only. Each flow: preview, confirmation, the figures of the
// mandate on screen, and what the engine wrote. Chromium is not Safari: physical iPhone, Safari and VoiceOver NOT RUN.
// Real screenshots of the new screens with P03_SHOTS set.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { harness, open, shot, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('p05c-', '--phase05') })
after(async () => { await h?.close() })
const DAY = '2026-12-20T10:30:00+01:00'
const fill = async (page, field, v) => { await page.locator(`[data-field="${field}"]`).fill(v); await page.waitForTimeout(40) }
const amount = (t, label) => { const m = new RegExp(label + ' ([+−]?[\\d.]+,\\d{2}) €').exec(t); return m ? Number(m[1].replace(/\./g, '').replace(',', '.').replace('−', '-').replace('+', '')) : null }
const store = (page, name) => page.evaluate(name => new Promise((resolve, reject) => {
  const r = indexedDB.open('wealth-os-p05-qa')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => { const g = r.result.transaction([name]).objectStore(name).getAll(); g.onsuccess = () => { r.result.close(); resolve(g.result) } }
}), name)
const wealth = async page => {
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, 'nav [data-tab=wealth]'); await tap(page, '[data-action=p5-mode][data-id=patrimonio]')
  return amount(await text(page), 'Patrimonio netto')
}
const cash = async page => (await store(page, 'balances')).filter(b => ['bank', 'cash', 'broker', 'home-account'].includes(b.accountId)).reduce((t, b) => t + Number(b.minor), 0)

test('P05-U03 · C5 and C3: legacy aggregate split, investment correction — previews, confirmations, PN and liquidity', { timeout: 900000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  // C5 · the demo book comes from a promoted Foundation book with «Investimenti (saldo storico)» 5.000 €.
  const pn0 = await wealth(page), cash0 = await cash(page)
  await tap(page, '[data-action=p5-go][data-id=portfolio]')
  assert.match(await text(page), /Aggregati da scomporre Investimenti \(saldo storico\) .* 5\.000,00 €/)
  await tap(page, '[data-action=p5-split][data-id=legacy-investments]')
  await fill(page, 'p5-sp-0-label', 'ETF Globale'); await fill(page, 'p5-sp-0-amount', '3.000'); await fill(page, 'p5-sp-0-qty', '30')
  await fill(page, 'p5-sp-1-label', 'Azioni Italia'); await tap(page, '[data-action=p5-split-type][data-id="1:stock"]')
  await fill(page, 'p5-sp-1-amount', '1.000'); await fill(page, 'p5-sp-1-qty', '50')
  await tap(page, '[data-action=p5-split-add]')
  await fill(page, 'p5-sp-2-label', 'Cripto'); await tap(page, '[data-action=p5-split-type][data-id="2:crypto"]')
  await fill(page, 'p5-sp-2-amount', '1.000'); await fill(page, 'p5-sp-2-qty', '0,02')
  // More than the aggregate holds is refused before anything is written.
  await fill(page, 'p5-sp-2-amount', '1.001')
  await tap(page, '[data-action=p5-split-preview]')
  assert.match(await text(page), /Le parti superano il saldo dell’aggregato/)
  await fill(page, 'p5-sp-2-amount', '1.000')
  await tap(page, '[data-action=p5-split-preview]')
  const sp = await text(page); await shot(page, 'p05-27-scomposizione')
  assert.match(sp, /Totale delle parti 5\.000,00 € Resta sull’aggregato 0,00 € Patrimonio netto invariato Liquidità invariata/)
  await tap(page, '[data-action=p5-split-confirm]')
  const pf = await text(page)
  assert.match(pf, /Aggregato scomposto: patrimonio e liquidità invariati\./)
  assert.match(pf, /Strumenti 7 /); assert.doesNotMatch(pf, /Aggregati da scomporre/)
  assert.match(pf, /ETF Globale Broker · 30 quote 3\.000,00 €/)
  const split = (await store(page, 'records')).find(r => r.kind === 'p5-split')
  assert.equal(split.value.total, '500000'); assert.equal(split.value.sourceAccountId, 'legacy-investments')
  const etf = (await store(page, 'records')).find(r => r.kind === 'p5-position' && r.value.label === 'ETF Globale')
  assert.equal(etf.value.origin, 'split'); assert.equal(etf.value.from, 'legacy-investments')
  assert.equal(await wealth(page), pn0, 'C5: PN unchanged'); assert.equal(await cash(page), cash0, 'C5: liquidity unchanged')

  // C3 · the first purchase of ETF Azionario Mondo was 42 units, not 40: the chain (later buy, valuations, income) is
  // recomputed. Hand figures: 52 units held, last valuation 101,20 € → carrying 5.262,40 €; cash −190 € (2 × 95 €).
  await tap(page, '[data-action=p5-go][data-id=portfolio]')
  await tap(page, '[data-action=p5-instrument][data-id=etf-world]')
  assert.match(await text(page), /50 quote/)
  await tap(page, '[data-action=p5-correct][data-id="1"]')
  await fill(page, 'p5-qty', '42')
  await tap(page, '[data-action=p5-fix-preview]')
  const pv = await text(page); await shot(page, 'p05-28-correzione')
  assert.match(pv, /Catena ricalcolata Quantità 52 prima 50 Valore di carico 5\.262,40 € prima 5\.060,00 € .* Patrimonio netto \+202,40 €/)
  await tap(page, '[data-action=p5-fix-confirm]')
  assert.match(await text(page), /Indica il motivo della correzione/)
  await fill(page, 'p5-reason', 'Quantità errata nell’estratto')
  // A changed field invalidates the preview (the confirmation never carries other figures).
  await fill(page, 'p5-qty', '43')
  assert.equal(await page.locator('.ed-primary span').innerText(), 'Anteprima')
  await fill(page, 'p5-qty', '42'); await tap(page, '[data-action=p5-fix-preview]')
  const cash1 = await cash(page)
  await tap(page, '[data-action=p5-fix-confirm]')
  const after = await text(page)
  assert.match(after, /Correzione registrata: catena ricalcolata\./)
  assert.match(after, /52 quote/); assert.match(after, /5\.262,40 €/)
  assert.equal(await cash(page) - cash1, -19000, 'C3: only the 2 more units leave the account')
  const ops = (await store(page, 'records')).filter(r => r.kind === 'p5-op' && r.key.startsWith('etf-world:'))
  assert.ok(ops.some(o => o.state === 'void' && o.value.voidedBy), 'the old operations stay, void, with who voided them')
  assert.ok(ops.some(o => o.value.corrects === 1), 'the corrected one is new and says what it corrects')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P05-U04 · C1 and C2: disbursement 990 / 1.000 / 10 and its cancellation; a debit in verifica split into principal and interest', { timeout: 900000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  const pn0 = await wealth(page), cash0 = await cash(page)
  await tap(page, '[data-action=p5-go][data-id=debts]')
  await tap(page, '[data-action=p5-loan-new]')
  await tap(page, '[data-action=p5-nature][data-id=loan]')
  await tap(page, '[data-action=p5-origin][data-id=new]')
  await fill(page, 'p5-label', 'Prestito arredo'); await fill(page, 'p5-balance', '1.000'); await fill(page, 'p5-upfront', '10')
  await fill(page, 'p5-payment', '100'); await fill(page, 'p5-rate', '0'); await fill(page, 'p5-n', '10'); await fill(page, 'p5-first', '20/01/2027')
  await tap(page, '[data-action=p5-ratetype][data-id=fixed]') // a redraw shows the preview of the figures typed
  const pv = await text(page); await shot(page, 'p05-29-erogazione')
  assert.match(pv, /Accredito sul conto 990,00 € Debito 1\.000,00 € Costi iniziali \(spesa\) 10,00 € Patrimonio netto −10,00 €/)
  await tap(page, '[data-action=p5-terms-save]')
  assert.match(await text(page), /Erogazione registrata\./)
  assert.equal(await cash(page) - cash0, 99000, 'C1: cash + 990 €')
  assert.equal(Math.round((await wealth(page) - pn0) * 100), -1000, 'C1: PN − 10 € (the principal is never income)')
  const f = (await store(page, 'records')).find(r => r.kind === 'p5-financing' && r.value.label === 'Prestito arredo')
  const liability = (await store(page, 'balances')).find(b => b.accountId === f.value.liabilityId)
  assert.equal(liability.minor, '-100000', 'debt 1.000 €')
  // Cancellation (no repayment yet): compensated, nothing deleted; everything back.
  await tap(page, '[data-action=p5-go][data-id=debts]')
  await tap(page, `[data-action=p5-loan][data-id="${f.key}"]`)
  assert.match(await text(page), /Erogazione 990,00 € ricevuti/)
  await tap(page, '[data-action=p5-cancel]')
  await fill(page, 'p5-reason', 'Registrato per errore')
  await tap(page, '[data-action=p5-cancel-confirm]')
  assert.match(await text(page), /Erogazione annullata\..*Prestito arredo Annullato/)
  assert.equal(await cash(page), cash0); assert.equal(await wealth(page), pn0)

  // C2 · the mortgage's last debit, recorded as a generic expense and «in verifica», is split: no new outflow, the
  // debt falls by the principal, the spending is the interest.
  const cash2 = await cash(page)
  await tap(page, '[data-action=p5-go][data-id=debts]')
  await tap(page, '[data-action=p5-loan][data-id=mutuo]')
  const owed0 = amount(await text(page), 'Mutuo')
  await tap(page, '[data-action=p5-schedule]')
  await tap(page, '[data-action=p5-align]')
  const al = await text(page); await shot(page, 'p05-30-ripartizione')
  assert.match(al, /Addebito rata mutuo .* da verificare/)
  const principal = amount(al, 'Debito'), spending = amount(al, 'Spesa economica')
  assert.match(al, /Nuova uscita dal conto 0,00 €/)
  // A total that is not the movement's is refused before anything is written.
  const p0 = await page.inputValue('[data-field=p5-principal]')
  await fill(page, 'p5-principal', '1')
  await tap(page, '[data-action=p5-pay-confirm]')
  assert.match(await text(page), /Capitale \+ interessi \+ costi deve essere uguale all’importo del movimento/)
  await fill(page, 'p5-principal', p0)
  await tap(page, '[data-action=p5-pay-confirm]')
  const list = await text(page)
  assert.match(list, /Movimento ripartito: capitale, interessi e costi\./)
  assert.match(list, /ripartito da una spesa 541,36 € 10 dic 2026 Ripartito registrato come spesa generica, poi ripartito 541,36 €/, 'the original stays in the list, compensated; the split installment says where it comes from')
  await tap(page, '[data-action=p5-back]')
  const after = await text(page)
  assert.equal(await cash(page), cash2, 'C2: no new cash outflow')
  assert.ok(Math.abs(amount(after, 'Mutuo') - (owed0 + principal)) < 0.005, 'C2: the debt falls by the principal')
  assert.ok(spending > 0)
  assert.doesNotMatch(after, /con quota capitale da verificare/)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P05-U05 · C4: a financing linked to its Radar recurrence — one commitment; its installment pays the due (D77, rule C4)', { timeout: 900000 }, async () => {
  const { ctx, page, errors } = await open(h, DAY)
  // The date of the next installment of the personal loan, as the link proposes it.
  await wealth(page)
  await tap(page, '[data-action=p5-go][data-id=debts]')
  await tap(page, '[data-action=p5-loan][data-id=prestito]')
  await tap(page, '[data-action=p5-bind]')
  assert.match(await text(page), /Nessuna ricorrenza in uscita da collegare|Ricorrenza del Radar/)
  // F05-01: the amount the recurrence must have — the installment with its collection costs (257,45 € + 1,50 €).
  const payment = /([\d.]+,\d{2}) €\s*Rata da collegare \(spese incluse\)/.exec(await text(page))[1]
  assert.equal(payment, '258,95')
  const due = await page.inputValue('[data-field=p5-date]')
  // The same installment also written in the Radar as a plan of its own (two commitments until the person links them).
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=radar]'); await tap(page, '[data-action=m34-go][data-id=recurrences]'); await tap(page, '[data-action=m34-new]')
  await fill(page, 'radar-label', 'Rata finanziaria'); await tap(page, '[data-action=radar-pick][data-key=kind][data-id=loan]')
  await fill(page, 'radar-amount', payment); await fill(page, 'radar-anchor', due)
  await tap(page, '[data-action=radar-pick][data-key=method]', { hasText: 'Conto principale' }); await tap(page, '[data-action=radar-pick][data-key=category]')
  await tap(page, '[data-action=radar-save]')
  const rid = (await store(page, 'records')).find(r => r.kind === 'recurrence' && r.value.label === 'Rata finanziaria').key
  const commitments = async () => {
    await tap(page, 'nav [data-tab=wealth]'); await tap(page, '[data-action=p5-mode][data-id=piano]')
    await tap(page, '[data-action=p04-go][data-id=free]'); await tap(page, '[data-action=p04-horizon][data-id=days]')
    const t = await text(page)
    return { financing: (t.match(/Rata · Prestito personale/g) ?? []).length, plan: (t.match(/Rata finanziaria/g) ?? []).length }
  }
  const twice = await commitments()
  assert.ok(twice.financing >= 1 && twice.plan >= 1, 'before the link the same installment is two commitments: ' + JSON.stringify(twice))
  // The explicit link: the person picks the recurrence (never inferred from amount or description).
  await wealth(page)
  await tap(page, '[data-action=p5-go][data-id=debts]'); await tap(page, '[data-action=p5-loan][data-id=prestito]'); await tap(page, '[data-action=p5-bind]')
  await tap(page, '[data-action=p5-bind-confirm]')
  assert.match(await text(page), /Scegli la ricorrenza del Radar/)
  await tap(page, `[data-action=p5-bind-pick][data-id="${rid}"]`); await shot(page, 'p05-31-collega-radar')
  await tap(page, '[data-action=p5-bind-confirm]')
  const loan = await text(page)
  assert.match(loan, /Collegato alla ricorrenza: un solo impegno\./); assert.match(loan, /Ricorrenza del Radar Rata finanziaria/)
  const once = await commitments()
  assert.deepEqual(once, { financing: 0, plan: twice.plan }, 'one commitment: the recurrence\'s')
  // The installment pays the recurrence's due: cash = the installment, debt − principal, spending = interest + costs.
  await wealth(page)
  await tap(page, '[data-action=p5-go][data-id=debts]'); await tap(page, '[data-action=p5-loan][data-id=prestito]')
  const owed0 = amount(await text(page), 'Prestito')
  await tap(page, '[data-action=p5-pay]')
  const pay = await text(page); await shot(page, 'p05-32-rata-collegata')
  assert.match(pay, /Scadenze della ricorrenza «Rata finanziaria» del Radar/)
  const principal = Number((await page.inputValue('[data-field=p5-principal]')).replace(/\./g, '').replace(',', '.'))
  await tap(page, '[data-action=p5-pay-confirm]')
  const paid = await text(page)
  assert.match(paid, /Rata registrata\./)
  assert.ok(Math.abs(amount(paid, 'Prestito') - (owed0 - principal)) < 0.005, 'debt − principal')
  const claims = await store(page, 'claims')
  const decision = claims.find(c => c.type === 'occurrence' && c.key.startsWith(rid + ':'))
  assert.equal(decision.value.rule, 'p05-c4'); assert.equal(decision.value.contract, 'd77')
  // Unified obligations: the person changes the Radar plan (another amount from today). The financing's dues stay at their
  // dates, once: the conflict is shown with the way out; a conflicted due is paid on the financing alone; unbind.
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links')
  await tap(page, '[data-action=radar]'); await tap(page, '[data-action=m34-go][data-id=recurrences]')
  await tap(page, `[data-action=m34-open][data-id="recurrence|${rid}"]`); await tap(page, '[data-action=m34-edit]')
  await fill(page, 'radar-amount', '100,00'); await tap(page, '[data-action=radar-save]')
  await wealth(page)
  await tap(page, '[data-action=p5-go][data-id=debts]'); await tap(page, '[data-action=p5-loan][data-id=prestito]')
  const conflicted = await text(page); await shot(page, 'p05-33-collegamento-da-riallineare')
  assert.match(conflicted, /Collegamento da riallineare/); assert.match(conflicted, /Rate del finanziamento/)
  assert.match(conflicted, /importo diverso dalla ricorrenza · resta del finanziamento/)
  assert.match(conflicted, /Riallinea la ricorrenza nel Radar \(importo, date o fine\) oppure scollegala\./)
  const after = await commitments()
  assert.equal(after.plan, 0, 'the 100 € occurrences are withheld, never counted next to the installments: ' + JSON.stringify(after))
  // The 15 January due is paid: the next one (15 February) is beyond the 30 days of Disponibilità libera, where the
  // 100 € occurrence of the plan is not counted either.
  assert.match(conflicted, /15 feb[^€]*258,95 €/, 'the next installment, 258,95 €, at its contractual date')
  await wealth(page)
  await tap(page, '[data-action=p5-go][data-id=debts]'); await tap(page, '[data-action=p5-loan][data-id=prestito]')
  await tap(page, '[data-action=p5-pay]')
  assert.match(await text(page), /del finanziamento/)
  await tap(page, '[data-action=p5-pay-confirm]')
  assert.match(await text(page), /Rata registrata\./)
  const own = (await store(page, 'records')).filter(r => r.kind === 'p5-installment').at(-1)
  assert.equal(own.value.recurrenceId, undefined, 'paid on the financing alone, no Radar decision')
  await tap(page, '[data-action=p5-unbind]')
  assert.match(await text(page), /torna indipendente/)
  await tap(page, '[data-action=p5-unbind-confirm]')
  const unbound = await text(page)
  assert.match(unbound, /Scollegato: la ricorrenza torna indipendente nel Radar\./); assert.doesNotMatch(unbound, /Ricorrenza del Radar Rata finanziaria/)
  assert.deepEqual(errors, [])
  await ctx.close()
})
