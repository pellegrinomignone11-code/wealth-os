// M2 · the eighteen checks of Wealth Intelligence 1.0, one by one, on hand-made figures: when they speak, when they stay
// silent, when they say N/D. Pure functions: no book, no browser.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluate, reduction, RULES, subscriptionSpending } from './src/wi/rules.js'

const today = '2026-12-20'
const base = () => ({ today, category: id => id.toUpperCase(), merchant: k => k, normalize: s => String(s).toUpperCase(), type: k => k,
  forecast: { available: true, status: 'none', deficit: null, effective: 100000n, minimum: 50000n }, items: [], frequencyOf: () => 'monthly', budget: null, subscriptions: [], anomalies: [], enough: true,
  recurrences: [], financings: [], nextOf: () => null, declared: true, gap: 0n, liquidityComplete: true, unknownCards: [], noValue: [], autonomy: null, goalMonths: null, review: null,
  trends: { moving: [] }, covered: true, patterns: { sufficient: true, small: [] }, goals: [], fees: { known: true, total: 0n }, positions: [], drift: null, instruments: [], totalInvestments: 0n,
  indicators: { debtService: null }, purchases: 100 })
const rec = (id, over = {}) => ({ id, label: id, state: 'active', kind: 'expense', minor: '5000', schedule: { frequency: 'monthly', interval: 1 }, ...over })
const run = (over, opts) => evaluate({ ...base(), ...over }, opts)
const of = (over, rule) => run(over).signals.filter(s => s.rule === rule)
const state = (over, rule) => run(over).status.find(s => s.id === rule)

test('sono diciotto, tutte con un esito dichiarato; un libro tranquillo non produce allarmi', () => {
  assert.equal(RULES.length, 18)
  const r = run({ recurrences: [rec('x')] })
  assert.equal(r.status.length, 18); assert.deepEqual(r.signals, [])
  assert.ok(r.status.every(s => s.state === 'on' || (s.state === 'nd' && s.nd.length > 10)))
})
test('1 · liquidità: usa la previsione del Radar, dichiara la stima; disponibilità ignota = N/D', () => {
  const deficit = { date: '2027-01-15', amount: 12345n, current: false, causes: [{ label: 'Mutuo', date: '2027-01-15', amount: 60000n }] }
  const [s] = of({ forecast: { available: true, effective: 50000n, minimum: -12345n, deficit, recovery: null } }, 'liquidity')
  assert.match(s.title, /15 gen 2027/); assert.match(s.detail, /123,45 €/); assert.equal(s.estimate, true); assert.match(s.hypothesis, /impegni registrati/)
  assert.equal(state({ forecast: { available: false } }, 'liquidity').state, 'nd')
})
test('2 · scadenze: 7 giorni per le frequenti, 30 per le rare, scadute sempre; entrate attese solo se in ritardo', () => {
  const item = (id, date, over = {}) => ({ recurrenceId: id, due: date, date, label: id, amount: 1000n, sign: -1n, status: 'due', ...over })
  const items = [item('luce', '2026-12-27'), item('gas', '2026-12-28'), item('assicurazione', '2027-01-09'), item('vecchia', '2026-12-01', { status: 'overdue' }), item('stipendio', '2026-12-22', { sign: 1n }), item('pagata', '2026-12-21', { confirmed: true }), item('saltata', '2026-12-21', { status: 'skipped' })]
  const list = of({ items, frequencyOf: id => id === 'assicurazione' ? 'annual' : 'monthly' }, 'dues')
  assert.deepEqual(list.map(s => s.title), ['vecchia: scaduta, da confermare', 'luce scade tra 7 giorni', 'assicurazione scade tra 20 giorni'])
})
test('3 · budget: vicino, superato e rischio di fine mese; senza budget N/D', () => {
  const b = { month: '2026-12', days: 31, elapsed: 20, total: 100000n, spent: 80000n, rest: 20000n, state: 'near', projection: { available: true, minor: 120000n, versus: 20000n, state: 'over', coming: 0n, extension: 40000n },
    rows: [{ target: 'a', limit: 10000n, spent: 8000n, rest: 2000n, shareBp: 8000, state: 'near' }, { target: 'b', limit: 10000n, spent: 15000n, rest: -5000n, shareBp: 15000, state: 'over' }, { target: 'c', limit: 10000n, spent: 1000n, rest: 9000n, shareBp: 1000, state: 'ok' }] }
  const list = of({ budget: b }, 'budget')
  assert.equal(list.length, 3); assert.ok(list.some(s => /Rischio/.test(s.title) && s.estimate && /200,00 €/.test(s.detail))); assert.ok(list.some(s => /B: budget superato/.test(s.title) && /50,00 €/.test(s.detail)))
  assert.equal(state({}, 'budget').state, 'nd')
})
test('4 · rincari: lo stesso aumento visto dal Radar e dalle analisi è uno solo', () => {
  const subs = [{ id: 's', label: 'Netflix', state: 'active', annual: 21600n, increases: [{ date: '2026-12-01', from: 1500n, to: 1800n }] }]
  const anomalies = [{ key: 'increase:NETFLIX:1', type: 'increase', merchant: 'NETFLIX', observed: 1800n, reference: 1500n, bp: 2000, movementIds: ['1'], reason: 'r' }, { key: 'increase:PALESTRA:2', type: 'increase', merchant: 'PALESTRA', observed: 5000n, reference: 4000n, bp: 2500, movementIds: ['2'], reason: 'r' }]
  assert.deepEqual(of({ subscriptions: subs, anomalies }, 'increases').map(s => s.title).sort(), ['Netflix è aumentato', 'PALESTRA è aumentato'])
  assert.equal(of({ subscriptions: [{ ...subs[0], increases: [{ date: '2026-01-01', from: 1n, to: 2n }] }] }, 'increases').length, 0, 'un aumento vecchio non è una notizia')
})
test('5 e 18 · spesa anomala e nuovo esercente: segnali statistici, mai un’accusa', () => {
  const a = { key: 'high:1:x', type: 'high', date: '2026-12-10', groupId: 'x', merchant: null, observed: 30000n, reference: 5000n, movementIds: ['1'], reason: 'r' }, u = { ...a, key: 'unusual:2', type: 'unusual', merchant: 'NUOVO', movementIds: ['2'] }
  const r = run({ anomalies: [a, u], recurrences: [rec('x')] })
  assert.deepEqual(r.signals.map(s => s.rule).sort(), ['anomalies', 'merchants']); assert.ok(r.signals.every(s => /segnale statistico/.test(s.hypothesis)))
  assert.equal(state({ purchases: 10 }, 'merchants').state, 'nd'); assert.equal(state({ enough: false }, 'anomalies').state, 'nd')
})
test('6 · impegni duplicati: stesso nome, oppure stesso importo e date vicine; finanziamento non collegato; mai i diversi', () => {
  const next = { a: '2027-01-05', b: '2027-01-07', c: '2027-01-20' }
  const pairs = list => of({ recurrences: list, nextOf: id => next[id] }, 'duplicates').length
  assert.equal(pairs([rec('a'), rec('b')]), 1); assert.equal(pairs([rec('a'), rec('c')]), 0, 'stesso importo ma date lontane')
  assert.equal(pairs([rec('a', { label: 'Luce' }), rec('c', { label: 'LUCE', minor: '7000' })]), 1); assert.equal(pairs([rec('a'), rec('b', { state: 'suspended' })]), 0)
  const loan = { id: 'l', label: 'Mutuo', binding: null, state: 'active', owed: 100n, current: { payment: '60000' } }
  const dup = f => of({ recurrences: [rec('r', { kind: 'mortgage', minor: '60000' })], financings: [f] }, 'duplicates').length
  assert.equal(dup(loan), 1); assert.equal(dup({ ...loan, binding: { from: today } }), 0, 'se collegato è già uno solo')
})
test('7 · informazioni mancanti: ognuna una volta, con la pagina dove completarla', () => {
  const list = of({ declared: false, gap: 500n, liquidityComplete: false, unknownCards: [{ id: 'k', label: 'Visa' }], noValue: ['Casa'], autonomy: { status: 'nd', reason: 'classification', unclassifiedBp: 4000 } }, 'missing')
  assert.equal(list.length, 7); assert.ok(list.every(s => s.go && s.why))
})
test('8 · revisione: solo l’ultimo mese concluso e solo se recente', () => {
  const review = { month: '2026-11', toVerify: 1, variations: [], overview: { income: 200000n, expenses: 150000n } }
  assert.match(of({ review }, 'review')[0].detail, /2\.000,00 €.*1\.500,00 €.*1 da verificare/); assert.equal(of({ review: { ...review, month: '2026-08' } }, 'review').length, 0)
})
test('9 · categorie in aumento: tendenza e salto del mese sulla stessa categoria contano una volta', () => {
  const moving = [{ id: 'x', direction: 'up', recent: 26667n, before: 20000n, delta: 6667n }, { id: 'y', direction: 'down', recent: 1n, before: 2n, delta: -1n }]
  const list = of({ trends: { moving }, anomalies: [{ key: 'category:x:2026-11', type: 'category', groupId: 'x', month: '2026-11', observed: 1n, reference: 1n, movementIds: [], reason: 'r' }] }, 'growing')
  assert.equal(list.length, 1); assert.equal(list[0].reduce, 26667n); assert.equal(state({ covered: false }, 'growing').state, 'nd')
})
test('10 · «riducendo del 15 %…»: 266,67 € al mese → 40,00 € al mese, 480,00 € all’anno', () => { assert.deepEqual(reduction(26667n, 1500), { monthly: 4000n, annual: 48000n }) })
test('11 · obiettivi: in ritardo e fermi; in linea e senza traguardo no', () => {
  const g = (id, status) => ({ id, status, def: { label: id, date: '2027-06-30' }, missing: 1000n, needed: 200n, accumulated: 0n, target: 1000n, rhythm: 100n, estimate: '2027-10' })
  assert.deepEqual(of({ goals: [g('a', 'late'), g('b', 'stalled'), g('c', 'ontrack')] }, 'goals').map(s => s.title), ['a: in ritardo', 'b: fermo']); assert.equal(state({}, 'goals').state, 'nd')
})
test('12 · autonomia: solo se l’obiettivo l’ha scelto la persona', () => {
  const a = { status: 'ok', emergency: 45, E: 100000n, We: 450000n, capital: 600000n }
  assert.match(of({ autonomy: a, goalMonths: 6 }, 'autonomy')[0].detail, /4,5 mesi contro i 6/); assert.equal(of({ autonomy: a, goalMonths: 4 }, 'autonomy').length, 0); assert.equal(state({ autonomy: a }, 'autonomy').state, 'nd')
})
test('13 · costi bancari: la somma dei movimenti registrati, nient’altro', () => {
  const fees = { known: true, total: 3600n, from: '2026-01-01', to: today, months: 12, ids: ['1'], byMerchant: [['BANCA', 3600n]] }
  assert.match(of({ fees }, 'fees')[0].detail, /36,00 € registrati in 12 mesi/); assert.equal(state({ fees: { known: false } }, 'fees').state, 'nd')
})
test('14 · 15 · 16 · valutazioni, scostamento, concentrazione', () => {
  const p = (id, since, st, carrying) => ({ id, label: id, class: 'instrument', state: 'active', carrying, typeLabel: 'ETF', quality: { state: st, since } })
  assert.equal(of({ positions: [p('a', '2026-11-01', 'stale', 1n), p('b', '2026-12-19', 'effective', 1n)] }, 'valuations').length, 1)
  const drift = [{ key: 'crypto', current: 1200, target: 500, drift: 700, move: -700n }, { key: 'etf', current: 5400, target: 5000, drift: 400, move: -1n }]
  const d = of({ drift }, 'drift'); assert.equal(d.length, 1); assert.match(d[0].hypothesis, /non è un invito/)
  const c = of({ instruments: [p('a', today, 'effective', 7000n), p('b', today, 'effective', 3000n)], totalInvestments: 10000n }, 'concentration')
  assert.equal(c.length, 1); assert.match(c[0].title, /70,0 %/); assert.equal(state({ instruments: [p('a', today, 'effective', 1n)], totalInvestments: 1n }, 'concentration').state, 'nd')
})
test('17 · rate sul reddito: dal 33 %, N/D senza reddito completo', () => {
  const indicators = { debtService: 3500, serviceMonthly: 70000n, income: 200000n }
  assert.equal(of({ financings: [{}].map(() => ({ binding: 1 })), indicators }, 'debt').length, 1); assert.equal(of({ financings: [{ binding: 1 }], indicators: { ...indicators, debtService: 3299 } }, 'debt').length, 0)
  assert.equal(state({ financings: [{ binding: 1 }] }, 'debt').state, 'nd')
})
test('ignorare toglie quella segnalazione; disattivare toglie la verifica; nessuna chiave ripetuta', () => {
  const over = { declared: false, gap: 500n }
  const all = run(over).signals; assert.equal(new Set(all.map(s => s.key)).size, all.length)
  assert.equal(run(over, { dismissed: k => k === 'miss:gap' }).signals.length, all.length - 1)
  const off = run(over, { disabled: new Set(['missing']) }); assert.equal(off.signals.length, 0); assert.equal(off.status.find(s => s.id === 'missing').state, 'off')
})
test('abbonamenti: media degli ultimi tre mesi completi; con meno di tre mesi nessuna cifra', () => {
  const l = (month, minor) => ({ class: 'expense', month, categoryId: 'subscriptions', minor, id: month }), months = ['2026-09', '2026-10', '2026-11']
  assert.equal(subscriptionSpending([l('2026-08', 99900n), l('2026-09', 14000n), l('2026-10', 13000n), l('2026-11', 15000n)], months, new Set(['subscriptions'])).monthly, 14000n)
  assert.equal(subscriptionSpending([], months.slice(1), new Set()), null)
})
