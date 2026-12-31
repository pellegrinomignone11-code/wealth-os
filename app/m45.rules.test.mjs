// M4–M5 · rules of deadlines, conditions, property, reports, IBAN and files, on hand-made figures.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as R from './src/tools/rules.js'
import * as B from './src/tools/iban.js'
import { calendar, pdf } from './src/tools/files.js'

// The repository never holds a formally valid IBAN (security check): the tests make one for an account that cannot exist
// (all zeros), computing its check digits here.
const sample = (country, account) => { let rest = 0; for (const c of account + country + '00') for (const d of String(parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97; return country + String(98 - rest).padStart(2, '0') + account }
const IT = sample('IT', 'X' + '0'.repeat(22)), wrong = t => t.slice(0, -1) + '7'
const today = '2026-12-31', T = over => ({ annualFee: null, withdrawalFee: null, paymentFee: null, foreignFee: null, cashbackCap: null, cashbackMinimum: null, withdrawalBps: null, paymentBps: null, foreignBps: null, fxBps: null, cashbackBps: null, creditBps: null, promoBps: null, promoUntil: null, cashbackUntil: null, ...over })
test('scadenze: preavviso scelto, scadute, concluse; quelle con importo leggono data e importo dal Radar', () => {
  const r = (key, over) => ({ key, version: 1, value: { type: 'other', label: key, date: null, every: null, notice: 30, note: '', recurrenceId: null, doneOn: null, ...over } })
  const list = R.deadlineList([r('lontana', { date: '2027-03-01' }), r('vicina', { date: '2027-01-20' }), r('scaduta', { date: '2026-12-30' }), r('fatta', { date: '2026-12-01', doneOn: '2026-12-01' }), r('bollo', { recurrenceId: 'rec' }), r('finita', { recurrenceId: 'x' })], id => id === 'rec' ? { date: '2027-01-31', amount: 25000n } : null, today)
  assert.deepEqual(list.map(d => [d.id, d.state]), [['scaduta', 'late'], ['vicina', 'soon'], ['bollo', 'later'], ['lontana', 'later'], ['finita', 'done'], ['fatta', 'done']]); assert.equal(list[2].amount, 25000n)
})
test('scadenza fatta: quella ripetuta passa alla prossima data futura senza perdere il giorno, quella singola si chiude', () => {
  assert.equal(R.completed({ date: '2026-08-31', every: 1 }, today).date, '2027-01-31'); assert.equal(R.completed({ date: '2027-05-31', every: 24 }, today).date, '2029-05-31'); assert.deepEqual(R.completed({ date: today, every: null }, today), { date: today, every: null, doneOn: today })
})
test('confronto: costi, cashback con minimo, tetto e scadenza; condizione vuota = N/D, zero = zero', () => {
  const pay = (t, used) => R.operationCost('payment', 20000n, T(t), today, used)
  assert.equal(pay({ paymentFee: '0', cashbackBps: 100 }).net, -200n); assert.equal(pay({ paymentFee: '0', cashbackBps: 100, cashbackCap: '500' }, 400n).net, -100n); assert.equal(pay({ paymentFee: '0', cashbackBps: 100, cashbackCap: '500' }, 900n).net, 0n)
  assert.equal(pay({ paymentFee: '0', cashbackBps: 100, cashbackUntil: '2026-12-30' }).net, 0n); assert.equal(pay({ paymentFee: '0', cashbackBps: 100, cashbackMinimum: '20001' }).net, 0n); assert.deepEqual(pay({ cashbackBps: 100 }).nd, ['commissione sui pagamenti'])
  assert.equal(R.operationCost('foreign', 10000n, T({ paymentFee: '0', foreignBps: 150, fxBps: 200 }), today).net, 350n); assert.deepEqual(R.operationCost('foreign', 1n, T({ paymentFee: '0' }), today).nd, ['commissione estero', 'costo di conversione'])
  assert.equal(R.operationCost('withdrawal', 10000n, T({ withdrawalFee: '200', withdrawalBps: 50, cashbackBps: 500 }), today).net, 250n, 'nessun cashback sui prelievi')
  const c = R.compareOperation('payment', 10000n, [{ id: 'a', terms: T({ paymentFee: '100' }) }, { id: 'b', terms: T({ paymentFee: '0' }) }, { id: 'c', terms: T() }], today); assert.equal(c.best, 'b'); assert.equal(c.unknown.length, 1)
  assert.equal(R.compareOperation('payment', 10000n, [{ id: 'a', terms: T({ paymentFee: '0' }) }, { id: 'b', terms: T({ paymentFee: '0' }) }], today).best, null, 'a parità nessuno è il migliore')
})
test('giacenza: tasso promozionale solo finché vale, poi quello base; senza tasso N/D', () => {
  const r = R.remuneration(1000000n, T({ creditBps: 50, promoBps: 300, promoUntil: '2027-03-31' }), today); assert.deepEqual([r.yearly, r.monthly, r.after, r.until], [30000n, 2500n, 5000n, '2027-03-31'])
  assert.equal(R.remuneration(1000000n, T({ creditBps: 50, promoBps: 300, promoUntil: '2026-12-30' }), today).yearly, 5000n); assert.equal(R.remuneration(1n, T(), today), null); assert.equal(R.remuneration(-500n, T({ creditBps: 100 }), today).yearly, 0n)
})
test('immobile: rendimento, imposte e liquidità restano distinti; il capitale rimborsato non è un costo', () => {
  const l = (date, role, minor, type = null) => ({ date, role, minor, type })
  const y = R.propertyYield({ value: 20000000n, cost: 15000000n, today, links: [l('2026-02-01', 'income', 900000n), l('2025-12-31', 'income', 999n), l('2026-03-01', 'cost', 100000n, 'condo'), l('2026-06-16', 'cost', 80000n, 'tax')], payments: [{ date: '2026-05-01', interest: 30000n, principal: 50000n }, { date: '2025-05-01', interest: 9n, principal: 9n }] })
  assert.deepEqual([y.rents, y.costs, y.taxes, y.net, y.afterTax, y.grossBp, y.netBp, y.grossOnCostBp, y.cash, y.partial], [900000n, 100000n, 80000n, 800000n, 720000n, 450, 400, 600, 640000n, false])
  const none = R.propertyYield({ value: 1n, cost: null, today, links: [], payments: null }); assert.deepEqual([none.grossBp, none.cash], [null, null])
})
test('IBAN: lunghezza per paese e cifre di controllo', () => {
  for (const ok of [IT, B.grouped(IT), IT.toLowerCase(), sample('DE', '0'.repeat(18)), sample('GB', 'TEST' + '0'.repeat(14))]) assert.equal(B.ibanProblem(ok), null, ok)
  for (const bad of ['', wrong(IT), IT.slice(0, -1), 'ZZ00123', 'IT6-X054', IT.slice(2) + 'IT']) assert.ok(B.ibanProblem(bad), bad)
  assert.equal(B.grouped(IT).split(' ').length, 7); assert.equal(B.clean(B.grouped(IT)), IT)
})
test('rubrica: solo testo cifrato; passphrase errata, riga spostata o alterata non si aprono', async () => {
  const pass = 'quattro parole a caso', { key, record } = await B.createKey(pass), entry = { name: 'Mario Rossi', iban: IT }, sealed = await B.sealEntry(key, 'i1', entry)
  assert.ok(!JSON.stringify([record, sealed]).includes('Mario')); assert.deepEqual(await B.openEntry(await B.openKey(record, pass), 'i1', sealed), entry)
  await assert.rejects(B.openKey(record, pass + '!'), { code: 'VAULT_OPEN_FAILED' }); await assert.rejects(B.openEntry(key, 'i2', sealed), { code: 'VAULT_OPEN_FAILED' }); await assert.rejects(B.openEntry(key, 'i1', { ...sealed, data: 'A' + sealed.data.slice(1, -4) + 'AAAA' }), { code: 'VAULT_OPEN_FAILED' })
  await assert.rejects(B.createKey('corta'), { code: 'PASSPHRASE_TOO_SHORT' }); assert.notEqual((await B.sealEntry(key, 'i1', entry)).iv, sealed.iv)
})
test('file: PDF su più pagine con riferimenti esatti, CSV senza formule, calendario con preavviso', () => {
  const bytes = pdf('Report', 'Dicembre', [{ title: 'Entrate (tutte)', rows: Array.from({ length: 90 }, (_, i) => ['Riga ' + i, '1.234,56 €']) }], 'Wealth OS'), text = Buffer.from(bytes).toString('latin1')
  assert.ok(text.startsWith('%PDF-1.4') && text.includes('/Count 2')); const start = Number(/startxref\n(\d+)/.exec(text)[1]); assert.equal(text.slice(start, start + 4), 'xref')
  for (const [i, m] of [...text.slice(start).matchAll(/(\d{10}) 00000 n/g)].entries()) assert.ok(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`))
  assert.match(R.reportCsv([{ title: 'A', rows: [['=1+1', '-5,00'], ['a;b', '-x']] }]), /'=1\+1;-5,00\r\n"a;b";'-x/)
  const ics = calendar({ id: 'd', stamp: '20261231T100000Z', date: '2026-12-31', every: 12, label: 'Bollo; auto', notice: 7 }); assert.match(ics, /DTEND;VALUE=DATE:20270101/); assert.match(ics, /TRIGGER:-P7D/); assert.match(ics, /Bollo\\; auto/)
})
