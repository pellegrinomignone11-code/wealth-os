// Phase 05 QA · the synthetic wealth of the demo book: fictional amounts, deterministic, through the REAL engine (every
// write is a command validated by the planner, with its scope as the app sends it). Never in normal builds (D64).
import { addDays, addMonthsToDate } from '../../../engine/phase04/dates.js'
import { installment, schedule } from '../../../engine/phase05/amortization.js'
import { decimal } from '../../../engine/phase05/decimal.js'
import { createEngine } from '../../../engine/application/engine.js'

// C5 · the demo book starts as a Foundation (pre-accounts) book with an aggregate «Investimenti» of 5.000 € and no
// detail, promoted to the accounts dataset (stagePromotion): what a book coming from V4 holds. Synthetic, QA only.
export const legacyBook = (port, engine, clock) => async opening => {
  const foundation = createEngine(port, { clock })
  const send = async command => foundation.dispatch(command, await foundation.context())
  const e0 = await foundation.context()
  const c0 = await foundation.stageEmpty('legacy-book', 'Europe/Rome', e0)
  await foundation.activate(c0.bookId, e0, c0.checksum)
  await send({ id: 'setup-equity', action: 'account', account: { id: 'equity', class: 'equity', label: 'Patrimonio iniziale', currency: 'EUR', openingDate: '2000-01-01', monetary: false } })
  await send({ id: 'legacy-investments', action: 'account', account: { id: 'legacy-investments', class: 'asset', label: 'Investimenti (saldo storico)', currency: 'EUR', openingDate: opening, monetary: false } })
  await send({ id: 'legacy-opening', action: 'post', event: { id: 'legacy-opening', kind: 'opening', date: opening, reason: 'Saldo storico degli investimenti',
    postings: [{ accountId: 'legacy-investments', minor: '500000' }, { accountId: 'equity', minor: '-500000' }] } })
  const e1 = await engine.context()
  const promoted = await engine.stagePromotion('demo-book', e1)
  await engine.activate(promoted.bookId, e1, promoted.checksum)
}

export async function seedWealth(engine, today, start) {
  const send = async command => { const ctx = await engine.context(); return engine.dispatch({ ...command, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
  const d = n => addDays(start, n)
  // Broker liquidity: an account of the broker, a transfer from the bank (own money, never income).
  await send({ id: 'p5-open-broker', action: 'account.open', account: { id: 'broker', label: 'Liquidità broker', class: 'asset', monetary: true, currency: 'EUR', openingDate: start },
    type: 'brokerCash', terms: { access: 'available' }, openingMinor: '0', equityId: 'equity' })
  // The account the installments are paid from (synthetic): its opening balance covers the demo's months of payments.
  await send({ id: 'p5-open-home', action: 'account.open', account: { id: 'home-account', label: 'Conto casa', class: 'asset', monetary: true, currency: 'EUR', openingDate: start },
    type: 'current', terms: { access: 'available' }, openingMinor: '700000', equityId: 'equity' })
  await send({ id: 'p5-fund-broker', action: 'money.record', movement: { type: 'transfer', date: d(3), accountId: 'savings', to: 'broker', minor: '900000', reason: 'Versamento al broker' } })
  for (const [role, label] of [['gains', 'Plusvalenze realizzate'], ['losses', 'Minusvalenze realizzate'], ['income', 'Proventi finanziari'], ['taxes', 'Imposte trattenute'], ['interest', 'Interessi passivi'], ['costs', 'Costi dei finanziamenti']])
    await send({ id: 'p5-setup-' + role, action: 'wealth.setup', role, accountId: 'p5-' + role, label, openingDate: start })
  const fees = 'bank-fees'
  await send({ id: 'p5-acc-fees', action: 'account', account: { id: fees, class: 'expense', label: 'Commissioni', currency: 'EUR', openingDate: '2000-01-01', monetary: false } })
  // Portfolio: four instruments on one broker, one in USD with a manual rate.
  const buy = (id, pid, date, quantity, price, amount, fee, create, version = 0, currency = 'EUR', fx) => send({ id, action: 'wealth.trade', positionId: pid, expectedVersion: version,
    op: { type: 'buy', date, quantity, price, currency, ...(fx ? { fx } : {}), amount, fee, settlementId: 'broker', ...(fee !== '0' ? { feeAccountId: fees } : {}) }, ...(create ? { create } : {}) })
  await buy('p5-b1', 'etf-world', d(5), '40', '95', '380000', '500', { class: 'instrument', type: 'etf', label: 'ETF Azionario Mondo', broker: 'Broker Alfa', ticker: 'SWDA', currency: 'EUR' })
  await buy('p5-b2', 'eu-stocks', d(6), '60', '42.5', '255000', '500', { class: 'instrument', type: 'stock', label: 'Azioni Europa', broker: 'Broker Alfa', currency: 'EUR' })
  await buy('p5-b3', 'btp', d(8), '10', '98.2', '98200', '300', { class: 'instrument', type: 'bond', label: 'BTP 2032', broker: 'Broker Alfa', currency: 'EUR' })
  await buy('p5-b4', 'btc', d(10), '0.02', '52000', '93600', '200', { class: 'instrument', type: 'crypto', label: 'Bitcoin', broker: 'Broker Alfa', currency: 'USD' }, 0, 'USD', '0.9')
  await buy('p5-b5', 'etf-world', d(40), '10', '97', '97000', '500', null, 1)
  const value = (id, pid, version, date, price, amount, delta, currency = 'EUR', fx) => send({ id, action: 'wealth.value', positionId: pid, expectedVersion: version, equityId: 'equity',
    op: { date, price, currency, ...(fx ? { fx } : {}), amount, source: 'manuale' }, confirmed: { delta } })
  await value('p5-v1', 'etf-world', 2, d(70), '99.5', '497500', String(497500 - 477000))
  await send({ id: 'p5-div', action: 'wealth.income', positionId: 'etf-world', expectedVersion: 3, op: { date: d(90), gross: '6200', tax: '1612', accountId: 'broker' } })
  await value('p5-v2', 'eu-stocks', 1, d(60), '45', '270000', '15000')
  await send({ id: 'p5-s1', action: 'wealth.trade', positionId: 'eu-stocks', expectedVersion: 2, equityId: 'equity',
    op: { type: 'sell', date: d(95), quantity: '20', price: '46', currency: 'EUR', amount: '92000', fee: '500', tax: '0', settlementId: 'broker', feeAccountId: fees }, confirmed: { cost: '85000', overlay: '5000' } })
  await value('p5-v3', 'btp', 1, addDays(today, -26), '99.1', '99100', '900')
  await value('p5-v4', 'etf-world', 4, addDays(today, -3), '101.2', '506000', String(506000 - 497500))
  await value('p5-v5', 'eu-stocks', 3, addDays(today, -2), '47.1', '188400', String(188400 - 180000))
  await value('p5-v6', 'btc', 1, addDays(today, -1), '61000', '112240', String(112240 - 93600), 'USD', '0.92')
  await send({ id: 'p5-target', action: 'wealth.target', expectedVersion: 0, lines: [{ key: 'etf', bp: 5500 }, { key: 'stock', bp: 2500 }, { key: 'bond', bp: 1500 }, { key: 'crypto', bp: 500 }] })
  // Assets: half of a flat already owned (whole 280.000 €), a car owned, valued again since.
  await send({ id: 'p5-a1', action: 'wealth.asset', positionId: 'casa', mode: 'open', create: { type: 'property', label: 'Appartamento Via Verdi' },
    date: start, share: '0.5', wholeValue: '28000000', amount: '14000000', equityId: 'equity' })
  await send({ id: 'p5-a1v', action: 'wealth.value', positionId: 'casa', expectedVersion: 1, equityId: 'equity',
    op: { date: d(100), price: '286000', currency: 'EUR', amount: '14300000', source: 'stima agenzia' }, confirmed: { delta: '300000' } })
  await send({ id: 'p5-a2', action: 'wealth.asset', positionId: 'auto', mode: 'open', create: { type: 'vehicle', label: 'Auto familiare' },
    date: start, share: '1', wholeValue: '1450000', amount: '1450000', equityId: 'equity' })
  // Mortgage that existed before the book: 50% responsibility, 98.500 € imputable; TAN 2,9% fixed, 520 € a month.
  // Contractual installments consistent with the declared model (they repay the debt exactly in the stated dues).
  const MP = installment(9850000n, decimal('0.029'), 12, 240), PP = installment(840000n, decimal('0.065'), 12, 36)
  const firstDue = (() => { const x = start.slice(0, 8) + '10'; return x > start ? x : addMonthsToDate(x, 1) })()
  await send({ id: 'p5-f1', action: 'wealth.financing', financingId: 'mutuo', expectedVersion: 0,
    value: { nature: 'mortgage', label: 'Mutuo casa', contractTotal: '19700000', responsibility: '0.5', assets: [{ positionId: 'casa', portion: '1' }], lender: 'Banca Esempio' },
    open: { date: start, balance: '9850000', equityId: 'equity' },
    terms: { from: start, rate: '0.029', rateType: 'fixed', taeg: '0.0312', m: 12, n: 240, firstDue, payment: String(MP), cost: '0', principal: '9850000' } })
  await send({ id: 'p5-f2', action: 'wealth.financing', financingId: 'prestito', expectedVersion: 0,
    value: { nature: 'loan', label: 'Prestito personale', assets: [], lender: 'Finanziaria Esempio' },
    open: { date: start, balance: '840000', equityId: 'equity' },
    terms: { from: start, rate: '0.065', rateType: 'variable', cap: '0.075', m: 12, n: 36, firstDue: addDays(firstDue, 5), payment: String(PP), cost: '150', principal: '840000' } })
  await send({ id: 'p5-f3', action: 'wealth.financing', financingId: 'leasing', expectedVersion: 0, value: { nature: 'leasing', label: 'Leasing city car', assets: [] },
    terms: { from: start, rate: '0', rateType: 'fixed', m: 12, n: 36, firstDue: addDays(firstDue, 10), payment: '28900', cost: '0', buyout: '850000' } })
  // Installments really paid, split by the declared model; the last one of the mortgage was an imported debit (in verifica).
  let v = { mutuo: 1, prestito: 1, leasing: 1 }
  const split = (balance, rate, n, due, payment) => schedule({ balance, firstDue: due, m: 12, n, versions: [{ from: '2000-01-01', rate: decimal(rate) }], payment }).rows[0]
  let mb = 9850000n, pb = 840000n
  for (let k = 0; ; k++) {
    const due = addMonthsToDate(firstDue, k)
    if (due >= today) break
    const last = addMonthsToDate(firstDue, k + 1) >= today
    if (last) {
      await send({ id: 'p5-imp-' + k, action: 'money.record', movement: { type: 'expense', date: due, accountId: 'home-account', categoryId: 'home', minor: String(MP), reason: 'Addebito rata mutuo' } })
      await send({ id: 'p5-ver-' + k, action: 'wealth.verify', financingId: 'mutuo', expectedVersion: v.mutuo++, eventId: 'p5-imp-' + k, dueKey: due })
    } else {
      const r = split(mb, '0.029', 240 - k, due, MP)
      await send({ id: 'p5-m-' + k, action: 'wealth.installment', financingId: 'mutuo', expectedVersion: v.mutuo++, dueKey: due, date: due,
        principal: String(r.principal), interest: String(r.interest), cost: '0', settlementId: 'home-account' })
      mb -= r.principal
    }
    const pdue = addDays(due, 5)
    if (pdue < today) {
      const r = split(pb, '0.065', 36 - k, pdue, PP)
      await send({ id: 'p5-p-' + k, action: 'wealth.installment', financingId: 'prestito', expectedVersion: v.prestito++, dueKey: pdue, date: pdue,
        principal: String(r.principal), interest: String(r.interest), cost: '150', settlementId: 'home-account' })
      pb -= r.principal
    }
    const ldue = addDays(due, 10)
    if (ldue < today) await send({ id: 'p5-l-' + k, action: 'wealth.installment', financingId: 'leasing', expectedVersion: v.leasing++, dueKey: ldue, date: ldue,
      principal: '0', interest: '0', cost: '28900', settlementId: 'home-account' })
  }
}
