// Phase 03 · M5 Spending Intelligence — rules on a book built with the real commands (split, refund, tags, reversal,
// card purchase and settlement, transfer with fee, D71 historical adjustment, D72 reclassification, repeated import,
// confirmed recurrence, partial month) and on synthetic series (insufficient history, seasonality, anomalies, patterns,
// lifestyle, projection). Every expected figure is written by hand from the scenario, not computed by the code under
// test; and every total is compared with the shared projection (projectMonth: Home, Movimenti, CSV).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { canonical } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { command, credit, seed, send } from '../accounts/fixtures.js'
import { allocateRefund, text } from './allocation.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'
import { normalizeMerchant } from './metadata.js'
import { buildHistory } from '../../app/src/history/model.js'
import { projectMonth } from '../../app/src/history/projection.js'
import * as I from './insights.js'

const day = today => ({ today, timestamp: today + 'T10:00:00.000Z' })
// D76: the coverage the person declared («every movement since…»), as the app passes it to every analysis.
const declared = (today, since, extra = {}) => I.coverage({ today, firstData: since, declaration: { since, until: null, gaps: [] }, ...extra })
async function scenario() {
  const time = { now: day('2026-06-30') }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => time.now, phase03: PHASE03 }), port)
  await seed(e, 'm5', '500000')
  for (const [id, cls] of [['food', 'expense'], ['home', 'expense'], ['fun', 'expense'], ['subs', 'expense'], ['fees', 'expense'], ['salary', 'income']])
    await send(e, command('cat-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await credit(e)
  const rec = (id, type, date, minor, fields) => send(e, command(id, 'money.record', { movement: { type, date, minor, accountId: 'bank', ...fields } }))
  // June
  await rec('s1', 'income', '2026-06-01', '200000', { categoryId: 'salary', reason: 'Stipendio' })
  await rec('x1', 'expense', '2026-06-02', '10000', { categoryId: 'food', reason: 'Supermercato Uno' })
  await send(e, command('t1', 'meta.put', { kind: 'movement', key: 'x1', expectedVersion: 0, value: { note: '', tags: ['casa', 'spesa'], merchantId: null } }))
  await rec('x2', 'expense', '2026-06-03', '9000', { split: [{ categoryId: 'food', minor: '6000' }, { categoryId: 'home', minor: '3000' }], reason: 'Ipermercato' })
  const list = [{ categoryId: 'food', minor: 6000n }, { categoryId: 'home', minor: 3000n }]
  await send(e, command('r1', 'money.record', { movement: { type: 'refund', date: '2026-06-05', minor: '3000', reason: 'Reso', originalId: 'x2',
    confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(3000n, list)) } } }))
  await rec('x3', 'expense', '2026-06-10', '5000', { categoryId: 'fun', reason: 'Cinema' })
  await send(e, command('v3', 'money.reverse', { originalId: 'x3', date: '2026-06-11', reason: 'Doppione' }))
  await send(e, command('c1', 'money.record', { movement: { type: 'expense', date: '2026-06-12', minor: '4000', cardId: 'credit-card', categoryId: 'food', reason: 'Mercato' } }))
  await send(e, command('tr', 'money.record', { movement: { type: 'transfer', date: '2026-06-15', minor: '30000', accountId: 'bank', to: 'saving', feeMinor: '200', feeAccountId: 'fees' } }))
  await send(e, command('p1', 'money.record', { movement: { type: 'settlement', date: '2026-06-20', minor: '4000', contractId: 'credit' } }))
  // July: June closed; D71 and D72 refer to June; import (and a refused re-import); confirmed recurrence.
  time.now = day('2026-07-31')
  await send(e, command('close-06', 'close', { month: '2026-06', anomalies: [], reason: '' }))
  await rec('s2', 'income', '2026-07-01', '200000', { categoryId: 'salary', reason: 'Stipendio' })
  await send(e, command('h1', 'money.reverse', { originalId: 'x1', date: '2026-07-02', reason: 'Errore', adjustment: { period: '2026-06' } }))
  await send(e, command('k1', 'money.reclassify', { originalId: 'c1', reason: 'Era per la casa', moves: [{ from: 'food', to: 'home', minor: '4000' }],
    confirmed: { version: 0, available: [{ categoryId: 'food', minor: '4000' }] } }))
  await rec('x4', 'expense', '2026-07-05', '30000', { categoryId: 'home', reason: 'Arredo' })
  const batch = id => command(id, 'import.batch', { contract: 'd77', batch: { target: { accountId: 'bank' }, profileId: null, label: 'Estratto', namespace: 'csv',
    counts: { rows: 2, duplicates: 0, errors: 0, skipped: 0 } }, rows: [
    { ref: 0, op: 'create', source: { key: 'id:' + 'a'.repeat(40) }, movement: { type: 'expense', date: '2026-07-10', minor: '2500', accountId: 'bank', categoryId: 'food', reason: 'Forno' } },
    { ref: 1, op: 'create', source: { key: 'id:' + 'b'.repeat(40) }, movement: { type: 'expense', date: '2026-07-11', minor: '3500', accountId: 'bank', categoryId: 'food', reason: 'Forno' } }] })
  await send(e, batch('imp1'))
  await assert.rejects(send(e, batch('imp2')), { code: 'IMPORT_DUPLICATE_SOURCE' })
  await send(e, command('rec-n', 'meta.put', { kind: 'recurrence', key: 'n', expectedVersion: 0, value: { label: 'Streaming', kind: 'subscription', minor: '1299',
    estimate: false, schedule: { anchor: '2026-07-15', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null } }))
  await send(e, command('o1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'n', due: '2026-07-15', decision: 'confirm',
    movement: { type: 'expense', date: '2026-07-15', minor: '1299', accountId: 'bank', categoryId: 'subs', reason: 'Streaming' } }))
  // August (current, partial)
  time.now = day('2026-08-10')
  await rec('x5', 'expense', '2026-08-05', '2000', { categoryId: 'food', reason: 'Supermercato Uno' })
  await e.verify()
  const id = (await e.context()).activeBookId
  const read = await port.transaction(['journal', 'claims', 'accounts', 'records'], 'readonly', async tx => ({
    events: await tx.list('journal', [id]), cards: await tx.list('claims', [id, 'card-event']), ledger: await tx.list('accounts', [id]),
    historical: await tx.list('claims', [id, 'historical-adjustment']), reclass: await tx.list('claims', [id, 'reclassification']), records: await tx.list('records', [id]) }))
  const map = list => new Map(list.map(c => [c.key, c.value]))
  const h = buildHistory({ events: read.events, cardEvents: map(read.cards), ledger: read.ledger, records: read.records, historical: map(read.historical), reclassified: map(read.reclass) })
  const classes = new Map(read.ledger.map(a => [a.id, a.class]))
  return { e, h, classOf: id => classes.get(id), today: '2026-08-10' }
}

test('M5 · panoramica, equivalenza con la proiezione condivisa, D69–D72, nessun doppio conteggio', async () => {
  const { h, classOf, today } = await scenario()
  const all = I.lines(h.movements, classOf, { merchantOf: m => normalizeMerchant(m.reason) || null })
  const C = { coverage: declared(today, '2026-06-01') }
  // Hand-computed: June expenses = 100 (x1) + 90 (x2) − 30 (refund) + 50 (x3) − 50 (reversal) + 40 (card) + 2 (fee) = 202,00 €;
  // settlement and transfer excluded; tags do not multiply x1. July = 300 + 25 + 35 + 12,99 = 372,99 €; the D71 reversal
  // of x1 (100 €) and the D72 reclassification of c1 are historical adjustments of June, outside July's consumption.
  const june = I.overview(all, { kind: 'month', value: '2026-06' }, today, C)
  assert.equal(june.income, 200000n); assert.equal(june.expenses, 20200n); assert.equal(june.saving, 179800n); assert.equal(june.rateBp, 8990)
  assert.deepEqual(Object.fromEntries(june.byCategory), { food: 18000n, home: 2000n, fun: 0n, fees: 200n })
  assert.equal(june.previousAvailable, false, 'May has no data: no comparison, never a zero')
  const july = I.overview(all, { kind: 'month', value: '2026-07' }, today, C)
  assert.equal(july.expenses, 37299n); assert.equal(july.income, 200000n); assert.equal(july.rateBp, 8135)
  assert.equal(july.change.expenses, 17099n); assert.equal(july.change.expensesBp, 8465)
  assert.equal(july.partial, false)
  const aug = I.overview(all, { kind: 'month', value: '2026-08' }, today, C)
  assert.equal(aug.partial, true); assert.equal(aug.expenses, 2000n); assert.equal(aug.rateBp, null, 'no income yet: N/D, not 100 %')
  // Equivalence with Home / Movimenti / CSV (projectMonth), month by month.
  for (const month of ['2026-06', '2026-07', '2026-08']) {
    const p = projectMonth(h.movements, month, classOf)
    const o = I.overview(all, { kind: 'month', value: month }, today, C)
    assert.equal(o.expenses, p.expenses, month); assert.equal(o.income, p.income, month)
    for (const [id, v] of p.byCategory) assert.equal(o.byCategory.get(id) ?? 0n, v, month + ' ' + id)
  }
  assert.equal(projectMonth(h.movements, '2026-07', classOf).historical.expenses, -10000n, 'D71 apart, never July consumption')
  // Drill-down: the movements behind July's food figure.
  const foodJuly = I.movementsOf(all, july.period, { groupId: 'food' })
  assert.equal(foodJuly.length, 2)
  assert.equal(foodJuly.reduce((t, id) => t - h.byId.get(id).categories[0].minor, 0n), 6000n, 'the two imported rows, 25 + 35 €')
  const q = I.overview(all, { kind: 'quarter', value: '2026-Q3' }, today, C)
  assert.equal(q.expenses, 37299n + 2000n); assert.equal(q.partial, true)
  const custom = I.overview(all, { kind: 'custom', from: '2026-06-01', to: '2026-06-10' }, today, C)
  assert.equal(custom.expenses, 10000n + 9000n - 3000n + 5000n)
  assert.throws(() => I.period({ kind: 'custom', from: '2026-06-10', to: '2026-06-01' }, today), { code: 'PERIOD_INVALID' })
})

test('M5 · andamenti: mesi senza dati = N/D, mese in corso parziale, medie solo con storico sufficiente', async () => {
  const { h, classOf, today } = await scenario()
  const all = I.lines(h.movements, classOf)
  const C = { coverage: declared(today, '2026-06-01') }
  const t = I.trends(all, today, C)
  const may = t.series.find(s => s.month === '2026-05')
  assert.equal(may.available, false); assert.equal(may.expenses, null)
  const augs = t.series.at(-1)
  assert.equal(augs.month, '2026-08'); assert.equal(augs.partial, true)
  assert.equal(t.average, null, 'two complete months: no historical average')
  assert.deepEqual(t.moving, []); assert.equal(t.seasonal, null); assert.equal(t.homogeneous, null)
  const y = I.projection(all, today, C)
  assert.equal(y.sufficient, false); assert.equal(y.actual, 20200n + 37299n + 2000n)
  assert.equal(y.reason, 'coverage', 'the year is not covered since 1 January: never a projection')
  assert.equal(I.lifestyle(all, today, C).sufficient, false)
  assert.equal(I.patterns(all, today, C).sufficient, false)
})

// ---------- Synthetic series (movements shaped as the history projection) ----------
let n = 0
const mov = (date, cat, minor, reason = 'Esercente', kind = 'expense') => ({ id: 'm' + (++n), kind, date, reason, historical: null, reversedBy: null, originalId: null,
  categories: [{ id: cat, minor: kind === 'income' ? minor : -minor }] })
const CLS = id => (id === 'salary' ? 'income' : 'expense')
const month = (y, m) => `${y}-${String(m).padStart(2, '0')}`

test('M5 · stagionalità, categorie in crescita, confronto omogeneo, proiezione annuale senza doppio conteggio', () => {
  const ms = []
  // 2024-01 … 2026-07 complete; today 2026-08-15. Food 300 €/month; heating 200 € in Jan and Dec only; leisure 100 € rising
  // to 200 € from 2026-05; salary 2.000 €; a subscription 13 € on the 15th (covered by a recurrence).
  for (let y = 2024; y <= 2026; y++) for (let m = 1; m <= 12; m++) {
    if (y === 2026 && m > 8) break
    const k = month(y, m)
    if (k > '2026-08') break
    ms.push(mov(k + '-01', 'salary', 200000n, 'Stipendio', 'income'))
    ms.push(mov(k + '-03', 'food', 30000n, 'Supermercato'))
    if (m === 1 || m === 12) ms.push(mov(k + '-05', 'heating', 20000n, 'Gas'))
    ms.push(mov(k + '-07', 'leisure', y === 2026 && m >= 5 ? 20000n : 10000n, 'Svago'))
    if (k + '-15' <= '2026-08-15') ms.push(mov(k + '-15', 'subs', 1300n, 'Streaming'))
  }
  const today = '2026-08-15'
  const all = I.lines(ms, CLS, { merchantOf: m => normalizeMerchant(m.reason) })
  const C = { coverage: declared(today, '2024-01-01') }
  const t = I.trends(all, today, C)
  // Last 12 complete months (2025-08 … 2026-07): food 3.600 + leisure 1.000×… computed: 9 months × 100 + 3 months × 200 = 1.500;
  // heating Dec 2025 + Jan 2026 = 400; subs 156 → total 3.600 + 1.500 + 400 + 156 = 5.656 € → 471,33 € a month.
  assert.equal(t.average, 47133n)
  assert.deepEqual(t.homogeneous, { month: '2026-07', now: 30000n + 20000n + 1300n, lastYear: 30000n + 10000n + 1300n, delta: 10000n, bp: 2421 })
  assert.deepEqual(t.moving.map(x => [x.id, x.direction, x.recent, x.before]), [['leisure', 'up', 20000n, 10000n]])
  assert.deepEqual(t.seasonal.map(s => s.month).sort(), ['01', '12'])
  // Projection: actual Jan–15 Aug 2026; recurrences still due (Aug 15 is today: Sep–Dec = 4 × 13 €); variable part = average
  // of the last 12 complete months without the subscription (5.656 − 156 = 5.500 → 458,33 €) × remaining months.
  const recurring = ['2026-09-15', '2026-10-15', '2026-11-15', '2026-12-15'].map(date => ({ date, sign: -1n, amount: 1300n }))
  const y = I.projection(all, today, { recurring, coveredMerchants: new Set(['STREAMING']), ...C })
  const actual = 8n * 30000n + 20000n + 4n * 10000n + 4n * 20000n + 8n * 1300n
  assert.equal(y.actual, actual)
  assert.equal(y.recurrent, 5200n)
  assert.equal(y.variableMonthly, 45833n)
  const remaining = 4 + 16 / 31
  assert.equal(y.forecast, BigInt(Math.round(Number(actual + 5200n + BigInt(Math.round(45833 * remaining))) / 1000)) * 1000n)
  assert.equal(y.forecast % 1000n, 0n, 'rounded to 10 €: never artificially precise')
})

test('M5 · anomalie spiegate, esercenti senza fusioni deboli, abitudini solo se significative, opportunità e simulazione', () => {
  const ms = []
  const today = '2026-07-20'
  for (let i = 0; i < 26; i++) {
    const d = new Date(Date.UTC(2026, 0, 5) + i * 7 * 86400000).toISOString().slice(0, 10)
    ms.push(mov(d, 'food', 4000n + BigInt(i % 3) * 100n, 'Supermercato'))
    ms.push(mov(d, 'cafe', 150n, 'Bar Centrale'))
    ms.push(mov(new Date(Date.parse(d + 'T00:00:00Z') + 86400000 * 5).toISOString().slice(0, 10), 'cafe', 180n, 'Bar Centrale'))
  }
  for (let m = 1; m <= 7; m++) ms.push(mov(month(2026, m) + '-10', 'subs', m < 7 ? 999n : 1199n, 'Musica'))
  ms.push(mov('2026-07-15', 'food', 25000n, 'Supermercato'))        // unusually high in its category
  ms.push(mov('2026-07-16', 'food', 9000n, 'Gastronomia Nuova'))     // first payment at a new merchant
  ms.push(mov('2026-07-17', 'cafe', 160n, 'BAR CENTRALE 12'))        // same normalised name (store number dropped)
  ms.push(mov('2026-07-18', 'cafe', 160n, 'Bar Centro'))             // similar, but a different merchant: never merged
  const all = I.lines(ms, CLS, { merchantOf: m => normalizeMerchant(m.reason) })
  const C = { coverage: declared(today, '2026-01-01') }
  const a = I.anomalies(all, today, C)
  const high = a.find(x => x.type === 'high')
  assert.equal(high.observed, 25000n); assert.equal(high.reference, 4100n); assert.match(high.reason, /mediana/)
  const inc = a.find(x => x.type === 'increase')
  assert.equal(inc.merchant, 'MUSICA'); assert.equal(inc.observed, 1199n); assert.equal(inc.reference, 999n); assert.equal(inc.bp, 2002)
  assert.ok(a.some(x => x.type === 'unusual' && x.merchant === 'GASTRONOMIA NUOVA'))
  assert.equal(I.anomalies(all, today, { dismissed: new Set([high.key]), ...C }).some(x => x.key === high.key), false, 'an ignored signal does not return')
  const merchants = I.merchants(all, today)
  const bar = merchants.find(x => x.key === 'BAR CENTRALE')
  assert.equal(bar.count, 53); assert.equal(bar.total, 26n * 150n + 26n * 180n + 160n)
  assert.ok(merchants.some(x => x.key === 'BAR CENTRO'), 'similar names stay distinct')
  const p = I.patterns(all, today, C)
  assert.equal(p.sufficient, true)
  assert.deepEqual(p.small.map(s => s.merchant), ['BAR CENTRALE'])
  const o = I.opportunities(all, today, { ...C, subscriptions: [{ id: 'mus', label: 'Musica', state: 'active', monthly: 1199n, increases: [{ date: '2026-07-10', from: 999n, to: 1199n }] }] })
  const sub = o.find(x => x.type === 'subscription')
  assert.equal(sub.monthly, 1199n); assert.equal(sub.annual, 14388n); assert.match(sub.assumption, /Ipotesi/)
  const small = o.find(x => x.type === 'small')
  assert.deepEqual(I.simulate(small.base, 5000), { monthly: I.divRound(small.base * 5000n, 10000n), annual: I.divRound(small.base * 5000n, 10000n) * 12n })
  // Structure: suggestions editable; the person's choice (category, then single movement) prevails; unclassified kept.
  const resolve = I.structureResolver([{ kind: 'structure', state: 'active', key: 'cafe', value: { scope: 'category', nature: 'variable', need: 'discretionary' } },
    { kind: 'structure', state: 'active', key: ms[0].id, value: { scope: 'movement', nature: 'fixed', need: 'essential' } }])
  assert.deepEqual(resolve(ms[1], 'cafe'), { nature: 'variable', need: 'discretionary', origin: 'category', reason: 'Scelta sulla categoria' })
  assert.deepEqual(resolve(ms[0], 'food'), { nature: 'fixed', need: 'essential', origin: 'movement', reason: 'Scelta su questo movimento' })
  assert.deepEqual(resolve(ms[3], 'groceries'), { nature: 'variable', need: 'essential', origin: 'suggested', reason: 'Suggerita per la categoria predefinita' })
  assert.deepEqual(resolve(ms[3], 'other'), { nature: null, need: null, origin: 'none', reason: 'Non classificata' })
  const s = I.structure(I.lines(ms, CLS, { structureOf: resolve }), I.period({ kind: 'month', value: '2026-07' }, today))
  assert.equal(s.need.discretionary + s.need.essential + s.need.unclassified, I.overview(all, { kind: 'month', value: '2026-07' }, today, C).expenses)
})

test('M5 · inflazione dello stile di vita: occasionale, ricorrente, strutturale; nessuna causa attribuita', () => {
  const ms = []
  for (let i = 0; i < 13; i++) {
    const k = month(2025 + Math.floor((6 + i) / 12), (6 + i) % 12 + 1)
    ms.push(mov(k + '-01', 'salary', i >= 6 ? 220000n : 200000n, 'Stipendio', 'income'))
    ms.push(mov(k + '-05', 'restaurants', i >= 7 ? 30000n : 15000n, 'Ristorante'))   // structural (≥ 5 of 6 months)
    ms.push(mov(k + '-06', 'shopping', i === 9 ? 60000n : 10000n, 'Negozio'))        // occasional (one month)
  }
  const today = '2026-07-20'
  const all = I.lines(ms, CLS)
  const l = I.lifestyle(all, today, { coverage: declared(today, '2025-07-01') })
  assert.equal(l.sufficient, true)
  assert.equal(l.income.delta, 20000n)
  const r = l.categories.find(c => c.id === 'restaurants'), s = l.categories.find(c => c.id === 'shopping')
  assert.equal(r.kind, 'structural'); assert.equal(s.kind, 'occasional')
  assert.equal(l.discretionary, null, 'no confirmed essential/discretionary choice: N/D, never assumed')
  assert.equal(JSON.stringify(l, (k, v) => typeof v === 'bigint' ? String(v) : v).match(/perché|colpa|intenzion/), null)
})

test('M5 · revisione mensile: in corso vs concluso vs chiuso, nessuna chiusura automatica, riproducibile', async () => {
  const { h, classOf, e } = await scenario()
  const all = I.lines(h.movements, classOf)
  const coverage = declared('2026-08-10', '2026-06-01', { closed: ['2026-06'] })
  const before = canonical((await e.query()).totals)
  const june = I.review(all, '2026-06', '2026-08-10', { closedThrough: '2026-06', coverage })
  const july = I.review(all, '2026-07', '2026-08-10', { closedThrough: '2026-06', coverage })
  const aug = I.review(all, '2026-08', '2026-08-10', { closedThrough: '2026-06', coverage })
  assert.deepEqual([june.status, july.status, aug.status], ['closed', 'concluded', 'current'])
  assert.equal(june.overview.expenses, 20200n, 'closed June reproduces its certified figure (historical view)')
  assert.deepEqual(I.review(all, '2026-06', '2026-08-10', { closedThrough: '2026-06', coverage }), june, 'deterministic')
  assert.equal(canonical((await e.query()).totals), before, 'a review writes nothing and closes nothing')
})

test('P03-T2/T3 · categorie: nome, icona, due livelli, archivio senza cancellare; F-2: nessuna registrazione futura', async () => {
  const { e } = await scenario()
  const put = (key, value, v = 0, id = 'cat-' + key + '-' + v) => send(e, command(id, 'meta.put', { kind: 'category', key, expectedVersion: v,
    value: { label: key, icon: 'groceries', parentId: null, order: 0, archived: false, ...value } }))
  await send(e, command('new-bakery', 'account', { account: { id: 'bakery', class: 'expense', label: 'Panetteria', currency: 'EUR', openingDate: '2026-07-01', monetary: false } }))
  await put('food', { label: 'Alimentari' })
  await put('bakery', { parentId: 'food' })
  await assert.rejects(put('home', { parentId: 'bakery' }), { code: 'CATEGORY_HIERARCHY_INVALID' }, 'two levels only')
  await assert.rejects(put('salary', { parentId: 'food' }), { code: 'CATEGORY_HIERARCHY_INVALID' }, 'same class only')
  await assert.rejects(put('food', { parentId: 'home' }, 1), { code: 'CATEGORY_HIERARCHY_INVALID' }, 'a parent with children stays top level')
  await assert.rejects(put('fun', { icon: 'netflix' }), { code: 'META_INVALID' })
  await assert.rejects(put('food', { archived: true }, 1), { code: 'CATEGORY_HAS_ACTIVE_CHILDREN' })
  await put('bakery', { parentId: 'food', archived: true }, 1)
  const totals = canonical((await e.query()).totals)
  await assert.rejects(send(e, command('x9', 'money.record', { movement: { type: 'expense', date: '2026-08-06', minor: '100', accountId: 'bank', categoryId: 'bakery' } })), { code: 'CATEGORY_ARCHIVED' })
  await assert.rejects(send(e, command('rec-z', 'meta.put', { kind: 'recurrence', key: 'z', expectedVersion: 0, value: { label: 'Pane', kind: 'expense', minor: '100',
    estimate: false, schedule: { anchor: '2026-08-20', frequency: 'weekly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'bakery', until: null, state: 'active', endedOn: null } })), { code: 'CATEGORY_ARCHIVED' })
  assert.equal(canonical((await e.query()).totals), totals)
  await put('bakery', { parentId: 'food', archived: false }, 2) // restored: usable again
  await send(e, command('x9', 'money.record', { movement: { type: 'expense', date: '2026-08-06', minor: '100', accountId: 'bank', categoryId: 'bakery' } }))
  // Structure records: analytic only, never a ledger change.
  const before = canonical((await e.query()).totals)
  await send(e, command('st-food', 'meta.put', { kind: 'structure', key: 'food', expectedVersion: 0, value: { scope: 'category', nature: 'variable', need: 'essential' } }))
  await send(e, command('st-x5', 'meta.put', { kind: 'structure', key: 'x5', expectedVersion: 0, value: { scope: 'movement', nature: 'variable', need: 'discretionary' } }))
  await assert.rejects(send(e, command('st-bad', 'meta.put', { kind: 'structure', key: 'salary', expectedVersion: 0, value: { scope: 'category', nature: 'fixed', need: null } })), { code: 'META_TARGET_NOT_FOUND' })
  assert.equal(canonical((await e.query()).totals), before)
  // F-2: an occurrence is registered only with a payment date that has already happened.
  await send(e, command('rec-w', 'meta.put', { kind: 'recurrence', key: 'w', expectedVersion: 0, value: { label: 'Palestra', kind: 'subscription', minor: '3900',
    estimate: false, schedule: { anchor: '2026-08-20', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'fun', until: null, state: 'active', endedOn: null } }))
  await assert.rejects(send(e, command('ow', 'plan.occurrence', { contract: 'd77', recurrenceId: 'w', due: '2026-08-20', decision: 'confirm',
    movement: { type: 'expense', date: '2026-08-20', minor: '3900', accountId: 'bank', categoryId: 'fun', reason: 'Palestra' } })), { code: 'OCCURRENCE_FUTURE_PAYMENT' })
  await send(e, command('ow', 'plan.occurrence', { contract: 'd77', recurrenceId: 'w', due: '2026-08-20', decision: 'confirm',
    movement: { type: 'expense', date: '2026-08-10', minor: '3900', accountId: 'bank', categoryId: 'fun', reason: 'Palestra' } }))
  await e.verify()
  // Backup / restore keeps categories, structure, recurrences, imports; the new capability is declared.
  const raw = await e.exportBackup()
  assert.match(raw, /m5-intelligence/)
  const port2 = memoryStore({ extraStores: PHASE03.stores })
  const e2 = createEngine(port2, { accountsEnabled: true, clock: () => day('2026-08-10'), phase03: PHASE03 })
  const p = await e2.previewRestore(raw)
  const staged = await e2.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await e2.activate('copy', p.expected, staged.checksum)
  assert.equal(await e2.exportBackup(), raw, 'restore replays categories, structure, recurrences, occurrences and imports byte for byte')
  const recs = await port2.transaction(['control', 'records'], 'readonly', async tx => tx.list('records', [(await tx.get('control', 'active')).activeBookId]))
  assert.deepEqual(['category', 'structure', 'recurrence', 'import'].map(k => recs.some(r => r.kind === k)), [true, true, true, true])
})

test('D74 · categorie personalizzate: suggerimenti spiegati (madre, icona), mai imposti; precedenze; discrezionali solo confermate', () => {
  const parents = { bakery: 'groceries', kids: 'custom-top', gym: undefined }
  const icons = { gym: 'leisure', 'custom-top': 'bank', plain: 'info' }
  const labels = { groceries: 'Spesa', 'custom-top': 'Famiglia' }
  const records = [{ kind: 'structure', state: 'active', key: 'custom-top', value: { scope: 'category', nature: 'fixed', need: 'essential' } },
    { kind: 'structure', state: 'active', key: 'g1', value: { scope: 'movement', nature: 'variable', need: 'discretionary' } }]
  const r = I.structureResolver(records, id => parents[id], { iconOf: id => icons[id], labelOf: id => labels[id] ?? id })
  assert.deepEqual(r({ id: 'b1' }, 'bakery'), { nature: 'variable', need: 'essential', origin: 'suggested', reason: 'Suggerita dalla categoria «Spesa»' })
  assert.deepEqual(r({ id: 'k1' }, 'kids'), { nature: 'fixed', need: 'essential', origin: 'suggested', reason: 'Suggerita dalla scelta sulla categoria «Famiglia»' },
    'a choice on the parent is a suggestion for the subcategory, not a confirmed choice')
  assert.deepEqual(r({ id: 'g0' }, 'gym'), { nature: 'variable', need: 'discretionary', origin: 'suggested', reason: 'Suggerita dall’icona scelta per la categoria' })
  assert.deepEqual(r({ id: 'g1' }, 'gym'), { nature: 'variable', need: 'discretionary', origin: 'movement', reason: 'Scelta su questo movimento' }, 'the single movement prevails')
  assert.deepEqual(r({ id: 'p1' }, 'plain'), { nature: null, need: null, origin: 'none', reason: 'Non classificata' }, 'no basis: unclassified, never guessed')
  // Lifestyle and opportunities never count a suggested «discretionary»: only confirmed choices.
  const ms = []
  for (let i = 0; i < 13; i++) { const k = `${2025 + Math.floor((6 + i) / 12)}-${String((6 + i) % 12 + 1).padStart(2, '0')}`
    ms.push(mov(k + '-01', 'salary', 200000n, 'Stipendio', 'income'), mov(k + '-05', 'gym', 5000n, 'Palestra')) }
  const all = I.lines(ms, CLS, { structureOf: r })
  assert.ok(all.filter(l => l.categoryId === 'gym').every(l => l.need === 'discretionary' && !l.needConfirmed))
  const coverage = declared('2026-07-20', '2025-07-01')
  assert.equal(I.lifestyle(all, '2026-07-20', { coverage }).discretionary, null)
  assert.equal(I.opportunities(all, '2026-07-20', { coverage }).some(o => o.type === 'discretionary'), false)
})

test('D75 · soglie centralizzate e verificabili; stagionalità solo come possibile tendenza', () => {
  assert.ok(Object.isFrozen(I.THRESHOLDS))
  // Every threshold of P03-M5.md § 3 (D75), in one frozen object; the code reads no other constant for sufficiency.
  assert.deepEqual(Object.keys(I.THRESHOLDS).sort(), ['aboveBp', 'anomalyFactor', 'anomalyHistory', 'anomalyMinMinor', 'averageMonths', 'categoryJumpBp', 'categoryJumpMinMinor',
    'increaseBp', 'lifestyleMonths', 'opportunityMinMinor', 'patternExpenses', 'patternWeeks', 'projectionMonths', 'recurringMonths', 'seasonalMonths', 'signalDays', 'smallMinor',
    'smallPerMonth', 'stableBp', 'structuralMonths', 'trendChangeBp', 'trendMinMinor', 'trendMonths', 'unusualPayments', 'unusualPercentile'])
  assert.equal(I.THRESHOLDS.seasonalMonths, 24); assert.equal(I.THRESHOLDS.averageMonths, 3); assert.equal(I.THRESHOLDS.lifestyleMonths, 12)
})
