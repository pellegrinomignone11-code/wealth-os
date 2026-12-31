// R1–R7 closure · the rules, on hand-made figures: when a deadline is over (R2), what left the account (R3), what the CSV
// says on its own (R4), the window of the bank costs (O1).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from './src/tools/rules.js'
import { evaluate, feeWindow, RULES } from './src/wi/rules.js'

const today = '2026-12-20'
const row = (key, over) => ({ key, version: 1, value: { type: 'other', label: key, date: null, every: null, notice: 7, note: '', recurrenceId: null, doneOn: null, ...over } })

test('R2 · conclusa solo quando lo è: senza data ma sospesa resta attiva, nessuna scadenza residua è conclusa', () => {
  const dues = { far: { date: '2099-12-31', amount: 1743n }, paused: { date: null, amount: null }, over: null }
  const list = T.deadlineList([row('far', { recurrenceId: 'far' }), row('paused', { recurrenceId: 'paused' }), row('over', { recurrenceId: 'over' }), row('free', { date: '2099-12-31' }), row('done', { date: '2026-12-01', doneOn: '2026-12-01' }), row('again', { date: '2028-12-01', every: 24, doneOn: '2026-12-01' })], id => dues[id], today)
  assert.deepEqual(Object.fromEntries(list.map(d => [d.id, d.state])), { far: 'later', paused: 'later', over: 'done', free: 'later', done: 'done', again: 'later' })
  assert.equal(list.at(-1).state, 'done')
})
test('R3 · rate senza ripartizione: escono per intero, le quote restano ignote; rimborsi, quota, doppio conteggio', () => {
  const link = (id, type, minor) => ({ id, role: type === 'income' ? 'income' : 'cost', type, date: '2026-12-05', minor }), base = { value: 10000000n, cost: null, today }
  const paid = (id, principal, interest, over = {}) => ({ id, date: '2026-11-10', principal, interest, total: (principal ?? 0n) + (interest ?? 0n), ...over })
  // Via Verdi: four installments split, the fifth «in verifica».
  const four = [[30332n, 23804n], [30405n, 23731n], [30479n, 23657n], [30552n, 23584n]].map(([p, i], n) => paid('m' + n, p, i)), fifth = { id: 'm4', date: '2026-12-10', principal: null, interest: null, total: 54136n }
  const y = T.propertyYield({ ...base, links: [link('c', 'condo', 2730n)], payments: [...four, fifth] })
  assert.deepEqual([y.cash, y.principal, y.interest, y.unsplit, y.unsplitCount, y.split], [-273410n, 121768n, 94776n, 54136n, 1, true])
  assert.deepEqual([y.net, y.costs], [-2730n, 2730n], 'il rendimento non cambia: la rata non è un costo dell’immobile')
  const only = T.propertyYield({ ...base, links: [link('c', 'condo', 2730n)], payments: [fifth] }); assert.deepEqual([only.split, only.cash], [false, -56866n])
  // A refund received on an installment comes back; an installment also linked as a cost is counted once.
  assert.equal(T.propertyYield({ ...base, links: [link('c', 'condo', 2730n)], payments: [{ ...fifth, refunded: 5000n }] }).cash, -51866n)
  const twice = T.propertyYield({ ...base, links: [link('c', 'condo', 2730n), link('m4', 'other', 54136n)], payments: [fifth] }); assert.deepEqual([twice.cash, twice.costs, twice.twice], [-56866n, 2730n, 1])
  // Rents, costs, taxes, and an installment older than twelve months; the attribution unknown → N/D, never a partial total.
  const all = [link('a', 'income', 600000n), link('b', 'maintenance', 100000n), link('t', 'tax', 50000n)]
  assert.equal(T.propertyYield({ ...base, links: all, payments: [{ ...fifth, date: '2025-12-20' }] }).cash, 450000n); assert.equal(T.propertyYield({ ...base, links: all, payments: null }).cash, null)
})
test('R4 · CSV: periodo, avvertenze (o la loro assenza) e intestazioni; importi e formule come prima', () => {
  const sections = [{ title: 'Entrate e uscite', head: ['', 'Periodo', 'Prima'], rows: [['Entrate', '10,00 €', 'N/D']] }, { title: 'Obiettivi, a oggi', rows: [['=1', '−5,00 €']] }]
  const lines = about => T.reportCsv(sections, about).replace('\ufeff', '').split('\r\n')
  assert.deepEqual(lines({ title: 'Report', subtitle: 'Anno 2026', warnings: ['Periodo ancora in corso.', 'Differenze ancora da classificare: 12,40 €.'] }),
    ['Report', 'Anno 2026', 'Avvertenze;Periodo ancora in corso.', 'Avvertenze;Differenze ancora da classificare: 12,40 €.', '', 'Entrate e uscite', ';Periodo;Prima', 'Entrate;10,00 €;N/D', '', 'Obiettivi, a oggi', "'=1;−5,00 €", ''])
  assert.equal(lines({ title: 'Report', subtitle: 'Novembre', warnings: [] })[2], 'Dati;completi e confermati')
})
test('O1 · costi bancari: dodici mesi di calendario compreso quello in corso, mai tredici; meno se il libro è più giovane', () => {
  assert.deepEqual(feeWindow(today, '2020-01-01'), { from: '2026-01-01', months: 12 }); assert.deepEqual(feeWindow('2026-01-31', '2020-01-01'), { from: '2025-02-01', months: 12 })
  assert.deepEqual(feeWindow(today, '2026-08-10'), { from: '2026-08-10', months: 5 }); assert.deepEqual(feeWindow(today, null), { from: '2026-01-01', months: 12 })
  // A commission of 1 December 2025 is thirteen months back from December 2026: out, as is its month in the average.
  const fees = [['2025-12-01', 1200n], ['2026-01-15', 1200n], ['2026-12-20', 1200n]], w = feeWindow(today, '2025-01-01'), inside = fees.filter(([d]) => d >= w.from && d <= today)
  const s = evaluate({ today, merchant: k => k, fees: { known: true, total: inside.reduce((t, [, m]) => t + m, 0n), from: w.from, to: today, months: w.months, ids: [], byMerchant: [] } }, { disabled: new Set(RULES.map(([id]) => id).filter(id => id !== 'fees')) }).signals[0]
  assert.match(s.detail, /24,00 € registrati in 12 mesi/); assert.deepEqual(s.facts.at(-1), ['Media mensile', '2,00 €'])
})
