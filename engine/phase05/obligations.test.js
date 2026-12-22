// Phase 05 · Unified Financial Obligations (PO directive of 22/12/2026; Codex retest of f00b40a: F05-01a/b/c, F05-02a,
// F05-03a). Contract tests on the real engine (in-memory port) and an independent oracle of obligation reconciliation.
// The oracle below does NOT import production formulas: its own civil-date arithmetic, its own schedules, its own rule
// («one obligation, once, at its contractual date, for its residual amount»). Synthetic data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, openAccount, send } from '../accounts/fixtures.js'
import { readRadar, conditionsIn } from '../phase03/read.js'
import { calendar } from '../phase03/radar.js'
import { PHASE05 } from './index.js'
import { readRows, wealthModel, loanInput } from './read.js'
import { compareStrategies } from './simulate.js'

const TODAY = '2026-06-10'
const day = today => () => ({ today, timestamp: today + 'T10:00:00.000Z' })
async function book(today = TODAY) {
  const port = memoryStore({ extraStores: PHASE05.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(today), phase03: PHASE05 })
  const expected = await engine.context()
  const candidate = await engine.stageEmpty('p05', 'Europe/Rome', expected)
  await engine.activate(candidate.bookId, expected, candidate.checksum)
  for (const [id, cls] of [['equity', 'equity'], ['home', 'expense']])
    await send(engine, command('acc-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  await send(engine, { ...openAccount('bank', 'current', '5000000'), account: { id: 'bank', label: 'bank', class: 'asset', monetary: true, currency: 'EUR', openingDate: '2026-01-01' } })
  for (const [role, label] of [['interest', 'Interessi passivi'], ['costs', 'Costi dei finanziamenti']])
    await scoped(engine, { id: 'setup-' + role, action: 'wealth.setup', role, accountId: 'p5-' + role, label, openingDate: '2026-01-01' })
  return { port, engine, today }
}
const scoped = async (engine, cmd) => { const ctx = await engine.context(); return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
const dump = async port => { const r = await readRows(port); return JSON.stringify([[...r.balances].map(([k, v]) => [k, String(v)]).sort(), r.records.map(x => [x.id, x.state, x.version, JSON.stringify(x.value)]).sort(), r.events.length]) }
const recurrence = (anchor, minor, extra = {}) => ({ label: 'Rata (Radar)', kind: 'bill', minor, estimate: false, schedule: { anchor, frequency: 'monthly', interval: 1 },
  accountId: 'bank', cardId: null, categoryId: 'home', state: 'active', until: null, endedOn: null, ...extra })
const plan = (engine, version, value, id = 'rec-' + version) => scoped(engine, { id, action: 'meta.put', kind: 'recurrence', key: 'rata', contract: 'lifecycle', expectedVersion: version, value })
// A loan at zero rate: n dues of `payment` (+ cost) every `m` months from firstDue, the balloon with the n-th.
const financing = (engine, { firstDue = '2026-07-01', m = 12, n = 4, payment = '25000', cost = '0', balloon = '0' } = {}) => scoped(engine, { id: 'fin', action: 'wealth.financing', financingId: 'nuovo', expectedVersion: 0,
  value: { nature: 'loan', label: 'Prestito', assets: [] }, open: { date: '2026-01-01', balance: String(BigInt(payment) * BigInt(n) + BigInt(balloon)), equityId: 'equity' },
  terms: { from: '2026-01-01', rate: '0', rateType: 'fixed', m, n, firstDue, payment, cost, balloon } })
const fin = async (port, today = TODAY) => wealthModel(await readRows(port), today).financings[0]
const radarState = async (engine, port) => readRadar(port, (await engine.context()).activeBookId)
// What every consumer sees (Radar, Piano, Disponibilità libera, Autonomia): the Radar calendar of the plan plus the
// financing's own open dues — date → amount, dates up to `to`.
async function obligations(engine, port, today, to) {
  const s = await radarState(engine, port)
  const days = Math.round((Date.parse(to) - Date.parse(today)) / 86400000)
  const out = new Map()
  const add = (date, amount) => { if (amount > 0n && date <= to) out.set(date, (out.get(date) ?? 0n) + amount) }
  for (const i of calendar([...s.recurrences, ...s.retired], today, days, s.decisions, { versions: s.versions, changedOn: s.changedOn }))
    if (i.recurrenceId === 'rata' && !i.settled && i.sign < 0n) add(i.date, i.amount)
  for (const d of (await fin(port, today)).open) add(d.date, d.expected - d.paid)
  return out
}
const total = map => [...map.values()].reduce((t, v) => t + v, 0n)
const entries = map => [...map].sort(([a], [b]) => a < b ? -1 : 1).map(([d, v]) => [d, String(v)])
async function pay(engine, port, id, due, { principal = '25000', cost = '0', radar = false, difference } = {}) {
  const f = await fin(port)
  const occurrence = radar ? { occurrence: { ...(difference ? { difference } : {}), confirmed: conditionsIn(await radarState(engine, port), 'rata', due) } } : {}
  return scoped(engine, { id, action: 'wealth.installment', financingId: 'nuovo', expectedVersion: f.version, dueKey: due, date: due < TODAY ? due : TODAY,
    principal, interest: '0', cost, settlementId: 'bank', ...occurrence })
}
async function restored(engine) {
  const backup = await engine.exportBackup((await engine.context()).activeBookId)
  const port = memoryStore({ extraStores: PHASE05.stores })
  const other = createEngine(port, { accountsEnabled: true, clock: day(TODAY), phase03: PHASE05 })
  const preview = await other.previewRestore(backup)
  const staged = await other.stageRestore({ bookId: 'restored', raw: backup, expected: await other.context(), confirmation: preview.confirmation })
  await other.activate(staged.bookId, await other.context(), staged.checksum)
  await other.verify(staged.bookId)
  return { engine: other, port }
}

// ---------------------------------------------------------------- F05-01a · dates never moved by a binding
test('F05-01a · 258,95 € on 15 Jan, recurrence on 26 Jan: a new binding is refused, nothing written; the due stays on 15 Jan', async () => {
  const { engine, port } = await book('2027-01-05')
  await financing(engine, { firstDue: '2027-01-15', payment: '25895' })
  await plan(engine, 0, recurrence('2027-01-26', '25895'))
  const before = await dump(port)
  assert.equal(await code(() => scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2027-01-01' })), 'FINANCING_BIND_MISMATCH')
  assert.equal(await dump(port), before, 'a refused binding writes nothing')
  const at = async to => obligations(engine, port, '2027-01-05', to)
  assert.equal((await at('2027-01-18')).get('2027-01-15'), 25895n, 'forecast to 18 Jan: the 15 Jan commitment is there')
})
test('F05-01a · an existing binding whose plan moves to the 29th keeps each due at its date: horizons before, between and after both dates', async () => {
  const { engine, port } = await book()
  await financing(engine)
  await plan(engine, 0, recurrence('2026-07-01', '25000'))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  await plan(engine, 1, recurrence('2026-07-29', '25000'))
  const at = async to => obligations(engine, port, TODAY, to)
  assert.deepEqual(entries(await at('2026-06-30')), [], 'before both dates: nothing')
  assert.deepEqual(entries(await at('2026-07-14')), [['2026-07-01', '25000']], 'between: the contractual due of 1 July')
  assert.deepEqual(entries(await at('2026-07-31')), [['2026-07-01', '25000']], 'after both: still once, on 1 July (the 29 July occurrence is withheld)')
  assert.equal(total(await at('2026-12-31')), 100000n, 'four dues of 250 €, never more')
  const f = await fin(port)
  assert.deepEqual(f.conflicts.dues.map(c => [c.date, c.conflict]), [['2026-07-01', 'missing'], ['2026-08-01', 'missing'], ['2026-09-01', 'missing'], ['2026-10-01', 'missing']])
  assert.deepEqual(f.conflicts.withheld.filter(w => !w.afterContract).map(w => w.due), ['2026-07-29', '2026-08-29', '2026-09-29'])
  // Realign: the plan back on the 1st — the Radar represents the dues again, the conflict is gone.
  await plan(engine, 2, recurrence('2026-07-01', '25000'))
  const g = await fin(port)
  assert.deepEqual(g.conflicts.dues, [])
  assert.ok(g.conflicts.withheld.every(w => w.afterContract), 'only the plan going on after the last due is reported')
  assert.equal(total(await at('2026-12-31')), 100000n)
})

// ---------------------------------------------------------------- F05-01b · changes of the bound plan
test('F05-01b · four dues of 250 €, plan edited to weekly until 15 Jul: 1.000 € in all; the dues stay payable; unbind', async () => {
  const { engine, port } = await book()
  await financing(engine)
  await plan(engine, 0, recurrence('2026-07-01', '25000', { until: '2026-10-01' }))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  await plan(engine, 1, recurrence('2026-07-01', '25000', { until: '2026-07-15', schedule: { anchor: '2026-07-01', frequency: 'weekly', interval: 1 } }))
  const all = await obligations(engine, port, TODAY, '2026-11-02')
  assert.deepEqual(entries(all), [['2026-07-01', '25000'], ['2026-08-01', '25000'], ['2026-09-01', '25000'], ['2026-10-01', '25000']], '1.000 €, each once at its date')
  let f = await fin(port)
  assert.deepEqual(f.conflicts.withheld.map(w => w.due), ['2026-07-08', '2026-07-15'], 'the weekly occurrences are reported, never counted')
  // 1 July is still the Radar's (same date, amount): paid through it. 1 August is the financing's: paid on it alone.
  assert.equal(await code(() => pay(engine, port, 'aug-x', '2026-08-01', { radar: true })), 'INSTALLMENT_INVALID')
  await pay(engine, port, 'jul', '2026-07-01', { radar: true })
  await pay(engine, port, 'aug', '2026-08-01')
  assert.deepEqual(entries(await obligations(engine, port, TODAY, '2026-11-02')), [['2026-09-01', '25000'], ['2026-10-01', '25000']])
  // Other changes of the plan: amount, suspension, end — never more than the contract, never less.
  for (const [i, value] of [recurrence('2026-07-01', '30000'), recurrence('2026-07-01', '25000', { state: 'suspended' }), recurrence('2026-07-01', '25000', { state: 'ended', endedOn: TODAY })].entries()) {
    await plan(engine, 2 + i, value)
    assert.equal(total(await obligations(engine, port, TODAY, '2026-11-02')), 50000n, `change ${i}`)
  }
  f = await fin(port)
  await scoped(engine, { id: 'unbind', action: 'wealth.unbind', financingId: 'nuovo', expectedVersion: f.version })
  assert.equal((await fin(port)).binding, undefined)
  assert.equal(total(await obligations(engine, port, TODAY, '2026-11-02')), 50000n, 'the ended plan has no due; the financing owes its two dues')
  const r = await restored(engine)
  assert.deepEqual(entries(await obligations(r.engine, r.port, TODAY, '2026-11-02')), entries(await obligations(engine, port, TODAY, '2026-11-02')), 'the same after restore')
})

// ---------------------------------------------------------------- F05-02a · natural and early extinction
test('F05-02a · the last natural due paid: debt 0, no fictitious due in Nov/Dec, history intact; reversal of the last due restores it', async () => {
  const { engine, port } = await book('2026-10-01')
  await financing(engine)
  await plan(engine, 0, recurrence('2026-07-01', '25000'))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  for (const due of ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'])
    await scoped(engine, { id: 'p-' + due, action: 'wealth.installment', financingId: 'nuovo', expectedVersion: (await fin(port, '2026-10-01')).version, dueKey: due, date: due,
      principal: '25000', interest: '0', cost: '0', settlementId: 'bank', occurrence: { confirmed: conditionsIn(await radarState(engine, port), 'rata', due) } })
  const f = await fin(port, '2026-10-01')
  assert.equal(f.owed, 0n); assert.deepEqual(f.open, [])
  assert.deepEqual(f.dues.map(d => d.state), ['paid', 'paid', 'paid', 'paid'], 'history intact')
  assert.deepEqual(entries(await obligations(engine, port, '2026-10-01', '2026-12-31')), [], 'no due in November or December')
  assert.ok(f.conflicts.withheld.every(w => w.afterContract) && f.conflicts.withheld.length > 0, 'the plan going on is reported: end it or unbind it')
  // Reload and restore: the same.
  const r = await restored(engine)
  assert.deepEqual(entries(await obligations(r.engine, r.port, '2026-10-01', '2026-12-31')), [])
  // Reversal of the last installment: 250 € owed again on 1 October, once.
  await scoped(engine, { id: 'rv', action: 'money.reverse', originalId: 'p-2026-10-01', date: '2026-10-01', reason: 'Addebito respinto' })
  assert.deepEqual(entries(await obligations(engine, port, '2026-10-01', '2026-12-31')), [['2026-10-01', '25000']])
})
test('F05-02a · partial early repayment of a bound loan: the last due is extinguished, its occurrence withheld; matured unpaid dues kept', async () => {
  const { engine, port } = await book('2026-08-15')
  await financing(engine)
  await plan(engine, 0, recurrence('2026-07-01', '25000'))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  // July and August matured unpaid; 300 € repaid early on 15 August: 700 € left → 250 + 250 + 200, the 4th due gone.
  await scoped(engine, { id: 'pre', action: 'wealth.prepay', financingId: 'nuovo', expectedVersion: 2, date: '2026-08-15', amount: '30000', cost: '0', settlementId: 'bank' })
  const got = await obligations(engine, port, '2026-08-15', '2026-12-31')
  assert.deepEqual(entries(got), [['2026-07-01', '25000'], ['2026-08-01', '25000'], ['2026-09-01', '20000']])
  const f = await fin(port, '2026-08-15')
  assert.deepEqual(f.dues.map(d => d.state), ['overdue', 'overdue', 'planned', 'extinguished'])
  assert.deepEqual(f.open.map(d => [d.date, d.conflict ?? null]), [['2026-09-01', 'amount']], 'the reduced due is the financing\'s own, at its date')
  // Early payoff of a bound loan stays refused while the plan goes on (unchanged rule), nothing written.
  const before = await dump(port)
  assert.equal(await code(() => scoped(engine, { id: 'exit', action: 'wealth.prepay', financingId: 'nuovo', expectedVersion: 3, date: '2026-08-15', amount: '70000', cost: '0', settlementId: 'bank' })), 'FINANCING_BOUND_PAYOFF')
  assert.equal(await dump(port), before)
})

// ---------------------------------------------------------------- F05-01c · historic binding, restore and replay
test('F05-01c · a backup of 3202dee with a binding valid then (420 € dues, 100 € reminder) restores, replays and is realigned', async () => {
  const raw = await readFile(new URL('./fixtures/f05-legacy-binding-backup.json', import.meta.url), 'utf8')
  const port = memoryStore({ extraStores: PHASE05.stores })
  const engine = createEngine(port, { accountsEnabled: true, clock: day(TODAY), phase03: PHASE05 })
  const blank = await engine.stageEmpty('blank', 'Europe/Rome', await engine.context())
  await engine.activate(blank.bookId, await engine.context(), blank.checksum)
  const preview = await engine.previewRestore(raw)
  const staged = await engine.stageRestore({ bookId: 'legacy', raw, expected: await engine.context(), confirmation: preview.confirmation })
  await engine.activate(staged.bookId, await engine.context(), staged.checksum)
  await engine.verify(staged.bookId)
  let f = await fin(port)
  assert.deepEqual(f.binding, { recurrenceId: 'rata', from: '2026-06-01' }, 'the binding is restored as it was recorded')
  assert.equal(f.conflicts.any, true)
  assert.deepEqual(f.conflicts.withheld.map(w => [w.due, String(w.amount)]), [['2026-06-11', '10000']], 'the 100 € reminder is reported, not counted')
  const at = await obligations(engine, port, TODAY, '2026-08-31')
  assert.equal(at.get('2026-06-11'), undefined, 'no false forecast of the reminder')
  assert.equal(at.get('2026-06-10'), 42000n, 'the 420 € due at its date')
  assert.equal(at.get('2026-05-10'), 42000n, 'the matured due before the binding, at its date')
  // The ledger is untouched by the read; the restored book replays (verify) and its backup restores again.
  const backup = await engine.exportBackup()
  assert.ok(JSON.parse(backup).payload.capabilities.includes('p05-bind'))
  await restored(engine)
  // Realign through the Radar (the plan becomes the 420 € installment) or unbind: both written, both replayable.
  await plan(engine, 1, recurrence('2026-05-10', '42000'), 'realign')
  f = await fin(port)
  // 1.000 € at 2% is repaid by the third due: 162,91 € on 10 July, the financing's own (a final adjustment); the dues
  // before are the Radar's again.
  assert.deepEqual(f.conflicts.dues.map(c => [c.date, c.conflict, String(c.contract)]), [['2026-07-10', 'amount', '16291']])
  await scoped(engine, { id: 'unbind', action: 'wealth.unbind', financingId: 'mutuo', expectedVersion: f.version })
  await restored(engine)
})

// ---------------------------------------------------------------- F05-03a · explicit origin of the simulation
test('F05-03a · valuation 10 Jun, 2 months, first due 1 Sep: 1.000 € still owed on 10 Aug; boundaries and plans', async () => {
  const { engine, port } = await book()
  await financing(engine, { firstDue: '2026-09-01', m: 4 })
  const f = await fin(port)
  const input = loanInput(f)
  assert.equal(input.asOf, TODAY)
  const run = (horizon, extra = {}) => compareStrategies({ capital: 30000n, horizon, loan: { input: { ...input, ...extra }, mode: 'term' }, invest: { rate: 0n },
    strategies: { cash: { debt: 0n, invest: 0n }, mix: { debt: 10000n, invest: 0n } } })
  assert.equal(run(2).cash.debt, 100000n); assert.equal(run(2).mix.debt, 90000n, 'the same origin for every strategy')
  assert.equal(run(2).cash.cash, 30000n + 2n * 25000n, 'the budget of two months, no due paid')
  assert.equal(run(3).cash.debt, 75000n, '10 Sep: the 1 Sep due is in')
  // Boundary: a due exactly at the end of the horizon is in; the day after is not.
  assert.equal(run(2, { firstDue: '2026-08-10' }).cash.debt, 75000n)
  assert.equal(run(2, { firstDue: '2026-08-11' }).cash.debt, 100000n)
  // A due already matured and unpaid is in the first month.
  assert.equal(run(1, { firstDue: '2026-06-01' }).cash.debt, 75000n)
  // Monthly, quarterly, annual, balloon over 12 months from 10 Jun (first due 1 Jul).
  const plans = [[{ m: 12, n: 24, payment: 5000n }, 120000n - 12n * 5000n], [{ m: 4, n: 8, payment: 15000n }, 120000n - 4n * 15000n], [{ m: 1, n: 2, payment: 60000n }, 60000n],
    [{ m: 4, n: 4, payment: 20000n, balloon: 40000n }, 0n]]
  for (const [p, debt] of plans) {
    const x = compareStrategies({ capital: 1n, horizon: 12, loan: { input: { asOf: TODAY, balance: 120000n, firstDue: '2026-07-01', versions: [{ from: '2026-01-01', rate: 0n }], ...p }, mode: 'term' }, strategies: { cash: { debt: 0n, invest: 0n } } })
    assert.equal(x.cash.debt, debt, JSON.stringify(p, (k, v) => typeof v === 'bigint' ? String(v) : v))
  }
})

// ---------------------------------------------------------------- independent oracle
// Civil dates and schedules of the oracle (no production import).
const D = s => { const [y, m, d] = s.split('-').map(Number); return { y, m, d } }
const S2 = ({ y, m, d }) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const plusMonths = (s, k) => { const { y, m, d } = D(s); const i = (m - 1) + k; const yy = y + Math.floor(i / 12), mm = i % 12 + 1; return S2({ y: yy, m: mm, d: Math.min(d, dim(yy, mm)) }) }
const plusDays = (s, k) => new Date(Date.parse(s + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10)
// The days a plan value occurs on in [lo, hi].
function daysOf(v, lo, hi) {
  if (v.state === 'suspended') return []
  const out = []
  for (let k = 0; k < 400; k++) {
    const x = v.schedule.frequency === 'weekly' ? plusDays(v.schedule.anchor, 7 * k) : plusMonths(v.schedule.anchor, k * ({ monthly: 1, quarterly: 3 })[v.schedule.frequency])
    if (x > hi || (v.until && x > v.until) || (v.state === 'ended' && x > v.endedOn)) break
    if (x >= lo) out.push(x)
  }
  return out
}
// The oracle: contract dues and plan versions (v1 before `edited`, v2 from it), the payments (path radar/own, reversed),
// the cap of an early repayment (zero rate, no cost: the debt left is what the dues may still ask), binding on or off.
function oracleObligations({ dues, v1, v2, edited, payments, owed, bound, from, today, to }) {
  const out = new Map()
  const add = (date, amount) => { if (amount > 0n && date <= to) out.set(date, (out.get(date) ?? 0n) + amount) }
  const versionOn = date => v2 && date >= edited ? v2 : v1
  const occurs = date => { const v = versionOn(date); return daysOf(v, date, date).length ? BigInt(v.minor) : null }
  const live = payments.filter(p => !p.reversed)
  let room = owed
  const kept = new Set()
  for (const d of dues) {
    const paid = live.filter(p => p.due === d.date).reduce((t, p) => t + p.total, 0n)
    let expected = d.amount
    if (paid < expected) { const rest = expected - paid; if (rest > room) expected = paid + room; room -= expected - paid < room ? expected - paid : room }
    const residual = expected - paid
    const ownPaid = live.some(p => p.due === d.date && p.path === 'own')
    const represented = bound && d.date >= from && residual + paid > 0n && expected === d.amount && occurs(d.date) === d.amount && !ownPaid
    if (represented) kept.add(d.date)
    add(d.date, residual)
  }
  // The plan's occurrences: counted only when not bound (or before the binding); a bound plan's other days are withheld.
  const lo = '2026-01-01'
  const all = new Set([...daysOf(v1, lo, v2 ? plusDays(edited, -1) : to), ...(v2 ? daysOf(v2, edited, to) : [])])
  for (const x of all) {
    if (bound && x >= from) continue
    const radarPaid = live.filter(p => p.path === 'radar' && p.due === x).reduce((t, p) => t + p.total, 0n)
    add(x, BigInt(versionOn(x).minor) - radarPaid)
  }
  return { out, kept }
}
// Deterministic generator (LCG): dates, cadences, amounts, payments, plan changes, extinctions.
const lcg = seed => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const EDITS = ['none', 'amount', 'weekly', 'shift', 'suspend', 'end', 'until']
test('F05 oracle · obligations once, at their date, for their residue — no omission, no duplication, no fictitious commitment', async () => {
  const rnd = lcg(20261222)
  let cases = 0, compared = 0
  for (let c = 0; c < 70; c++) {
    const today = ['2026-06-10', '2026-08-15', '2026-09-30'][c % 3]
    const m = [12, 4][Math.floor(rnd() * 2)], n = 3 + Math.floor(rnd() * 3), months = 12 / m
    const firstDue = ['2026-07-01', '2026-06-30', '2026-07-15'][Math.floor(rnd() * 3)]
    const payment = BigInt(10000 + 1000 * Math.floor(rnd() * 20)), early = rnd() < 0.2
    const balloon = !early && rnd() < 0.25 ? 20000n : 0n
    const { engine, port } = await book(today)
    await financing(engine, { firstDue, m, n, payment: String(payment), balloon: String(balloon) })
    const freq = m === 12 ? 'monthly' : 'quarterly'
    const v1 = recurrence(firstDue, String(payment), { schedule: { anchor: firstDue, frequency: freq, interval: 1 } })
    await plan(engine, 0, v1)
    const dues = Array.from({ length: n }, (_, k) => ({ date: plusMonths(firstDue, k * months), amount: payment + (k === n - 1 ? balloon : 0n) }))
    await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: firstDue })
    const edit = EDITS[Math.floor(rnd() * EDITS.length)]
    const v2 = { none: null, amount: { ...v1, minor: String(payment + 500n) }, weekly: { ...v1, schedule: { anchor: firstDue, frequency: 'weekly', interval: 1 }, until: plusDays(firstDue, 21) },
      shift: { ...v1, schedule: { ...v1.schedule, anchor: plusDays(firstDue, 3) } }, suspend: { ...v1, state: 'suspended' }, end: { ...v1, state: 'ended', endedOn: today },
      until: { ...v1, until: dues[1].date } }[edit]
    if (v2) await plan(engine, 1, v2)
    let current = v2
    let owed = dues.reduce((t, d) => t + d.amount, 0n)
    const payments = []
    const oracleNow = () => oracleObligations({ dues, v1, v2: current, edited: today, payments, owed, bound: true, from: firstDue, today, to: '2027-12-31' })
    if (early) { await scoped(engine, { id: 'pre', action: 'wealth.prepay', financingId: 'nuovo', expectedVersion: (await fin(port, today)).version, date: today, amount: String(payment), cost: '0', settlementId: 'bank' }); owed -= payment }
    // Pay some matured or near dues, full or half, by the path the oracle expects (radar when represented, else own).
    for (const d of dues.filter(x => x.date <= plusDays(today, 40))) {
      const r = rnd()
      if (r < 0.35) continue
      const { kept } = oracleNow()
      const half = r > 0.85
      const paidNow = payments.filter(p => !p.reversed && p.due === d.date).reduce((t, p) => t + p.total, 0n)
      if (paidNow > 0n) continue
      const exp = (await fin(port, today)).dues.find(x => x.date === d.date)
      if (!exp || exp.state === 'extinguished' || exp.expected === 0n) continue
      const amount = half ? exp.expected / 2n : exp.expected
      const radar = kept.has(d.date)
      const id = `p${payments.length}`
      await scoped(engine, { id, action: 'wealth.installment', financingId: 'nuovo', expectedVersion: (await fin(port, today)).version, dueKey: d.date, date: d.date < today ? d.date : today,
        principal: String(amount), interest: '0', cost: '0', settlementId: 'bank',
        ...(radar ? { occurrence: { ...(amount !== exp.expected ? { difference: 'partial' } : {}), confirmed: conditionsIn(await radarState(engine, port), 'rata', d.date) } } : {}) })
      payments.push({ id, due: d.date, total: amount, path: radar ? 'radar' : 'own', reversed: false })
      owed -= amount
    }
    // Realign after the payments (the plan back to its first version from today): a due already paid on the financing
    // alone stays the financing's (other payments than the Radar's), the others are the Radar's again.
    if (v2 && rnd() < 0.5) { await plan(engine, 2, v1); current = v1 }
    if (payments.length && rnd() < 0.3) {
      const p = payments[Math.floor(rnd() * payments.length)]
      await scoped(engine, { id: 'rv-' + p.id, action: 'money.reverse', originalId: p.id, date: today, reason: 'Storno' })
      p.reversed = true; owed += p.total
    }
    // Reads never write; Radar + financing equal the oracle, date by date, for horizons before, inside and after the plan.
    const before = await dump(port)
    for (const to of [plusDays(today, 20), plusDays(today, 100), '2027-12-31']) {
      const expected = oracleObligations({ dues, v1, v2: current, edited: today, payments, owed, bound: true, from: firstDue, today, to }).out
      const got = await obligations(engine, port, today, to)
      assert.deepEqual(entries(got), entries(expected), `case ${c} (${edit}, m ${m}, n ${n}, first ${firstDue}, today ${today}, early ${early}, balloon ${balloon}, to ${to})`)
      compared++
    }
    assert.equal(await dump(port), before, 'reads write nothing')
    // Unbind: every occurrence of the plan is the plan's again; the financing keeps its own.
    if (c % 7 === 0) {
      await scoped(engine, { id: 'ub', action: 'wealth.unbind', financingId: 'nuovo', expectedVersion: (await fin(port, today)).version })
      const expected = oracleObligations({ dues, v1, v2: current, edited: today, payments, owed, bound: false, from: firstDue, today, to: '2027-03-31' }).out
      assert.deepEqual(entries(await obligations(engine, port, today, '2027-03-31')), entries(expected), `case ${c} unbound`)
    }
    // After a restore the same (every fifth case).
    if (c % 5 === 0) {
      const r = await restored(engine)
      assert.deepEqual(entries(await obligations(r.engine, r.port, today, '2027-12-31')), entries(await obligations(engine, port, today, '2027-12-31')), `case ${c} restore`)
    }
    cases++
  }
  assert.equal(cases, 70); assert.ok(compared >= 210)
})

// ---------------------------------------------------------------- Final two-finding closure (Codex retest of f16e65f)
const postpone = async (engine, port, id, due, date) => scoped(engine, { id, action: 'plan.occurrence', contract: 'd77', recurrenceId: 'rata', due, decision: 'postpone', date,
  confirmed: conditionsIn(await radarState(engine, port), 'rata', due) })
test('F05-01a retest · a postponed Radar occurrence never moves the contract: 250 € on 1 July for every horizon, once; replay and restore', async () => {
  const { engine, port } = await book()
  await financing(engine)
  await plan(engine, 0, recurrence('2026-07-01', '25000'))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  await postpone(engine, port, 'delay', '2026-07-01', '2026-07-29')
  const at = async (to, p = port, e = engine) => obligations(e, p, TODAY, to)
  const check = async (p, e) => {
    assert.deepEqual(entries(await at('2026-06-30', p, e)), [], 'before both dates: nothing')
    assert.deepEqual(entries(await at('2026-07-13', p, e)), [['2026-07-01', '25000']], 'between: 250 € due on 1 July (Codex: nothing)')
    assert.deepEqual(entries(await at('2026-07-31', p, e)), [['2026-07-01', '25000']], 'after both: once, on 1 July — never again on 29 July')
    assert.equal(total(await at('2026-12-31', p, e)), 100000n, 'four dues of 250 €')
    const f = await fin(p)
    assert.deepEqual(f.conflicts.dues.map(c => [c.date, c.conflict, c.moved]), [['2026-07-01', 'moved', '2026-07-29']], 'the mismatch is reported')
    assert.deepEqual(f.conflicts.withheld.filter(w => !w.afterContract).map(w => [w.due, w.date]), [['2026-07-01', '2026-07-29']], 'the postponed occurrence is listed, not counted')
  }
  const before = await dump(port)
  await check(port, engine)
  assert.equal(await dump(port), before, 'reads write nothing')
  await engine.verify((await engine.context()).activeBookId)
  const r = await restored(engine)
  await check(r.port, r.engine)
  // Payable on the financing alone (a due truly owed), then nothing is left: not on 1 July, nor on 29 July.
  await pay(engine, port, 'own', '2026-07-01')
  assert.deepEqual(entries(await at('2026-07-31')), [], 'paid: no commitment, the postponed reminder stays withheld')
  assert.equal(total(await at('2026-12-31')), 75000n)
  await engine.verify((await engine.context()).activeBookId)
})
test('F05-01a retest · the postponed due can also be paid through its Radar occurrence; it is then represented again', async () => {
  const { engine, port } = await book()
  await financing(engine)
  await plan(engine, 0, recurrence('2026-07-01', '25000'))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  await postpone(engine, port, 'delay', '2026-07-01', '2026-07-29')
  await pay(engine, port, 'via-radar', '2026-07-01', { radar: true })
  const f = await fin(port)
  assert.deepEqual(f.conflicts.dues, [])
  assert.equal(f.dues[0].state, 'paid')
  assert.ok(f.dues[0].represented)
  assert.deepEqual(entries(await obligations(engine, port, TODAY, '2026-07-31')), [])
  assert.equal(total(await obligations(engine, port, TODAY, '2026-12-31')), 75000n)
  const r = await restored(engine)
  assert.equal(total(await obligations(r.engine, r.port, TODAY, '2026-12-31')), 75000n)
})

// A leasing fee of 250 € bound to the Radar, paid in full on 1 July (an expense event), then a refund of 50 € admitted.
async function leasing(today = '2026-07-02') {
  const { engine, port } = await book(today)
  await scoped(engine, { id: 'fin', action: 'wealth.financing', financingId: 'nuovo', expectedVersion: 0, value: { nature: 'leasing', label: 'Leasing', assets: [] },
    terms: { from: '2026-06-01', rate: '0', rateType: 'fixed', m: 12, n: 4, firstDue: '2026-07-01', payment: '25000', cost: '0' } })
  await plan(engine, 0, recurrence('2026-07-01', '25000'))
  await scoped(engine, { id: 'b', action: 'wealth.bind', financingId: 'nuovo', expectedVersion: 1, recurrenceId: 'rata', from: '2026-07-01' })
  const f = await fin(port, today)
  await scoped(engine, { id: 'paid', action: 'wealth.installment', financingId: 'nuovo', expectedVersion: f.version, dueKey: '2026-07-01', date: '2026-07-01',
    principal: '0', interest: '25000', cost: '0', settlementId: 'bank', occurrence: { confirmed: conditionsIn(await radarState(engine, port), 'rata', '2026-07-01') } })
  const cash = async () => (await readRows(port)).balances.get('bank')
  const before = await cash()
  await scoped(engine, { id: 'refund', action: 'money.record', movement: { type: 'refund', date: today, originalId: 'paid', accountId: 'bank', categoryId: 'p5-interest', minor: '5000', reason: 'Rimborso sintetico' } })
  return { engine, port, today, cash, before }
}
const july = async (engine, port, today, p = port, e = engine) => entries(await obligations(e, p, today, '2026-07-31'))
test('C4 retest · leasing fee 250 € paid, 50 € refunded: cash +50, net paid 200, residue 50 once in Radar and Patrimonio', async () => {
  const { engine, port, today, cash, before } = await leasing()
  assert.equal(await cash() - before, 5000n, 'cash +50 €')
  const f = await fin(port, today)
  assert.equal(f.dues[0].paid, 20000n, 'net paid 200 € (Codex: 250 €)')
  assert.equal(f.dues[0].state, 'partial')
  assert.ok(f.dues[0].represented, 'same date, obligation and movements: the Radar shows it')
  const s = await radarState(engine, port)
  assert.equal(s.decisions.rata['2026-07-01'].integrity.residue, 5000n, 'Radar residue 50 €')
  assert.deepEqual(await july(engine, port, today), [['2026-07-01', '5000']], 'one obligation of 50 €, never two')
  const r = await restored(engine)
  assert.equal((await fin(r.port, today)).dues[0].paid, 20000n)
  assert.deepEqual(await july(engine, port, today, r.port, r.engine), [['2026-07-01', '5000']])
  // Regularization of the residue through the Radar: the due is paid, nothing is left.
  await scoped(engine, { id: 'rest', action: 'wealth.installment', financingId: 'nuovo', expectedVersion: f.version, dueKey: '2026-07-01', date: today,
    principal: '0', interest: '5000', cost: '0', settlementId: 'bank', occurrence: { confirmed: conditionsIn(await radarState(engine, port), 'rata', '2026-07-01') } })
  const g = await fin(port, today)
  assert.equal(g.dues[0].paid, 25000n)
  assert.equal(g.dues[0].state, 'paid')
  assert.deepEqual(await july(engine, port, today), [])
  await engine.verify((await engine.context()).activeBookId)
})
test('C4 retest · reversal of the refund: the fee is paid again in full, no residue anywhere', async () => {
  const { engine, port, today } = await leasing()
  await scoped(engine, { id: 'undo', action: 'money.reverse', originalId: 'refund', date: today, reason: 'Storno rimborso' })
  const f = await fin(port, today)
  assert.equal(f.dues[0].paid, 25000n)
  assert.equal(f.dues[0].state, 'paid')
  assert.deepEqual(await july(engine, port, today), [])
  await engine.verify((await engine.context()).activeBookId)
})
test('C4 retest · refunded fee of an unbound leasing: the residue is the financing\'s and is payable on it, once', async () => {
  const { engine, port, today } = await leasing()
  const f = await fin(port, today)
  await scoped(engine, { id: 'u', action: 'wealth.unbind', financingId: 'nuovo', expectedVersion: f.version })
  const g = await fin(port, today)
  assert.deepEqual(g.open.filter(d => d.date === '2026-07-01').map(d => String(d.expected - d.paid)), ['5000'])
  await scoped(engine, { id: 'rest', action: 'wealth.installment', financingId: 'nuovo', expectedVersion: g.version, dueKey: '2026-07-01', date: today,
    principal: '0', interest: '5000', cost: '0', settlementId: 'bank' })
  const h = await fin(port, today)
  assert.equal(h.dues[0].state, 'paid')
  assert.equal(await code(() => scoped(engine, { id: 'again', action: 'wealth.installment', financingId: 'nuovo', expectedVersion: h.version, dueKey: '2026-07-01', date: today,
    principal: '0', interest: '100', cost: '0', settlementId: 'bank' })), 'INSTALLMENT_DUE_PAID', 'a due paid in full takes no further installment')
  await engine.verify((await engine.context()).activeBookId)
})
