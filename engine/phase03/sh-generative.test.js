// Phase 03 · Structural Hardening § 6 — generative verification against an independent economic model
// (engine/phase03/qa/model.js, which imports nothing). 100 seeds × 100 operations: payments (exact, partial, early,
// out of order), reversals, refunds, settle, skip, imports, suspensions, reactivations, endings, amount edits, plan
// deletion, stale confirmations (D68) and invalid amounts. After every operation the Radar read by the app's own read
// path must show exactly the dues the model says are still owed, with the same residues, and the D68 conditions of the
// touched due must equal the model's; every seed ends with a replay (verify); every tenth also with backup → restore.
// Final Corrective (FC-01/02/03): changes of account or card of a plan, payments on the instrument of the due or of the
// plan now, payments on an instrument the plan never had (refused), deletion with dues still owed and reactivation, and
// a change of book (restore activated) between a confirmation and its write (refused, nothing written anywhere).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { command, instrument, openAccount, seed as seedBook, send } from '../accounts/fixtures.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'
import { conditionsFor, readRadar } from './read.js'
import { allocateRefund, text } from './allocation.js'
import { calendar } from './radar.js'
import * as M from './qa/model.js'

const SEEDS = Number(process.env.SH_SEEDS ?? 100)
const OPERATIONS = Number(process.env.SH_OPERATIONS ?? 100)
const START = '2026-06-01' // the fixtures open the accounts on this day

test('SH-G0 · il modello indipendente non importa nulla (né funzioni di calcolo del motore)', () => {
  const source = readFileSync(new URL('./qa/model.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /^\s*import\b|\bimport\s*\(|\brequire\s*\(/m)
})

const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

async function world(seed) {
  const random = rng(seed)
  const pick = list => list[Math.floor(random() * list.length)]
  const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1))
  const time = { today: START }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const raw = createEngine(port, { accountsEnabled: true, clock: () => ({ today: time.today, timestamp: time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
  const inner = bound(raw, port)
  const outcomes = {}
  const e = { ...inner, dispatch: async (...args) => {
    try { const r = await inner.dispatch(...args); outcomes[args[0].action] = (outcomes[args[0].action] ?? 0) + 1; return r }
    catch (error) { outcomes[error.code] = (outcomes[error.code] ?? 0) + 1; throw error }
  } }
  await seedBook(e, 'gen-' + seed, '900000000')
  await send(e, command('cat-subs', 'account', { account: { id: 'subs', class: 'expense', label: 'subs', currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  // Instruments: two current accounts and a credit card the plans move between; `other` is never a plan's instrument.
  await send(e, openAccount('bank2', 'current', '900000000'))
  await send(e, openAccount('other', 'current', '900000000'))
  await send(e, command('contract-gc', 'card.contract', { contract: { id: 'gc', type: 'credit', label: 'gc', funding: 'bank', liability: { id: 'gc-debt', openingDate: '2026-06-01' },
    limitMinor: '900000000' }, openingMinor: '0', equityId: 'equity' }))
  await send(e, command('instrument-gc', 'card.add', { instrument: instrument('gc-card', 'gc') }))
  const plans = {}
  for (const key of ['a', 'b']) {
    const anchor = M.plusDays(START, int(-70, 20)).slice(0, 8) + String(int(1, 28)).padStart(2, '0')
    const minor = String(int(5, 400) * 100 + int(0, 99))
    await send(e, command('rec-' + key, 'meta.put', { kind: 'recurrence', key, expectedVersion: 0, value: { label: key, kind: 'subscription', minor, estimate: false,
      schedule: { anchor, frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null } }))
    plans[key] = M.createModel(anchor, minor, START)
  }
  return { outcomes, random, pick, int, time, port, raw, e, plans, payments: new Map(), n: 0, bookId: 'gen-' + seed, books: 0 }
}

const pays = i => i.cardId ? { cardId: i.cardId } : { accountId: i.accountId }
const conditions = (plan, date) => { const s = M.state(plan, date); return { obligation: String(s.obligation), covered: String(s.covered), version: plan.version } }
const record = async (w, key) => w.port.transaction(['records'], 'readonly', tx => tx.get('records', [w.bookId, 'recurrence:' + key]))
const editPlan = async (w, key, patch) => {
  const old = await record(w, key)
  await send(w.e, command('edit-' + ++w.n, 'meta.put', { kind: 'recurrence', key, expectedVersion: old.version, value: { ...old.value, ...patch } }))
  M.change(w.plans[key], w.time.today, patch)
}
// Dues the model allows deciding now: matured and not settled (an ended or suspended plan keeps its matured ones).
const candidates = (w, key) => M.owed(w.plans[key], w.time.today).map(([date]) => date)

async function payDue(w, key, date, { importRow = false, stale = null } = {}) {
  const plan = w.plans[key]
  const s = M.state(plan, date)
  assert.deepEqual(await conditionsFor(w.port, w.bookId, key, date), conditions(plan, date), `conditions ${key} ${date}`)
  const full = w.random() < 0.55
  const amount = full ? s.residue : BigInt(w.int(1, Math.max(1, Number(s.residue) - 1)))
  if (amount <= 0n || (!full && amount >= s.residue)) return
  const earliest = M.plusDays(date, -12) < START ? START : M.plusDays(date, -12)
  const day = earliest > w.time.today ? w.time.today : M.plusDays(earliest, w.int(0, Math.max(0, (Date.parse(w.time.today) - Date.parse(earliest)) / 864e5)))
  const id = 'pay-' + ++w.n
  // D86: tried with the plan's instrument as it is now or with the one of the due's own version; only the due's own (or,
  // for an advance, the one of the payment's day) is accepted.
  let using = w.random() < 0.5 ? M.currentInstrument(plan) : M.instrumentAt(plan, date)
  // An imported row moves the account of the statement: only a plan paid from an account.
  if (importRow) using = [M.currentInstrument(plan), M.instrumentAt(plan, date)].find(i => i.accountId) ?? null
  if (importRow && !using) return
  const movement = { type: 'expense', date: day, minor: amount.toString(), ...pays(using), categoryId: 'subs', reason: 'Pagamento ' + key }
  const extra = { ...(full ? {} : { difference: 'partial' }), ...(stale ? { confirmed: stale } : {}) }
  const attempt = () => importRow
    ? send(w.e, command(id, 'import.batch', { contract: 'd77', batch: { target: { accountId: using.accountId }, profileId: null, label: 'Estratto', namespace: 'csv',
      counts: { rows: 1, duplicates: 0, errors: 0, skipped: 0 } }, rows: [{ ref: 0, op: 'create', source: { key: 'row:' + w.n.toString(16).padStart(16, '0') },
      movement, occurrence: { recurrenceId: key, due: date, ...extra } }] }))
    : send(w.e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: date, decision: 'confirm', ...extra, movement }))
  if (stale && JSON.stringify(stale) !== JSON.stringify(conditions(plan, date))) {
    await assert.rejects(attempt(), { code: 'OCCURRENCE_CONDITIONS_CHANGED' })
    return
  }
  const same = (a, b) => (a.accountId ?? null) === (b.accountId ?? null) && (a.cardId ?? null) === (b.cardId ?? null)
  if (!M.acceptedInstruments(plan, date, day).some(i => same(i, using))) {
    const before = await w.e.exportBackup()
    await assert.rejects(attempt(), { code: 'OCCURRENCE_LINK_ACCOUNT' })
    assert.equal(await w.e.exportBackup(), before, 'a refused payment writes nothing')
    return
  }
  await attempt()
  const eventId = importRow ? id + '.0' : id // an imported row's movement is <batch>.<ref>
  const due = plan.dues.get(date) ?? { obligation: s.obligation, payments: [] }
  // A regularization keeps the payments that still count, in registration order.
  due.payments = [...due.payments.filter(p => M.counts(p) > 0n), { id: eventId, date: day, amount, refunded: 0n, reversed: false }]
  plan.dues.set(date, due)
  w.payments.set(eventId, { key, date, ref: due.payments.at(-1), importRow })
}

const operations = {
  async tick(w) { w.time.today = M.plusDays(w.time.today, w.int(1, 24)) },
  // FC-01: the dues of a deleted plan matured before its deletion are paid like any other.
  async pay(w) {
    const key = w.pick(['a', 'b']); const dates = candidates(w, key)
    if (dates.length) await payDue(w, key, w.pick(dates))
  },
  async import(w) {
    const key = w.pick(['a', 'b']); const dates = candidates(w, key)
    if (dates.length) await payDue(w, key, w.pick(dates), { importRow: true })
  },
  // D86: a movement on an instrument the plan never had is never accepted as a payment of its due.
  async foreign(w) {
    const key = w.pick(['a', 'b']); const dates = candidates(w, key)
    if (!dates.length) return
    const date = w.pick(dates); const s = M.state(w.plans[key], date)
    const before = await w.e.exportBackup()
    await assert.rejects(send(w.e, command('foreign-' + ++w.n, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: date, decision: 'confirm',
      movement: { type: 'expense', date: w.time.today, minor: s.residue.toString(), accountId: 'other', categoryId: 'subs', reason: 'x' } })), { code: 'OCCURRENCE_LINK_ACCOUNT' })
    assert.equal(await w.e.exportBackup(), before)
  },
  async overpay(w) {
    const key = w.pick(['a', 'b']); const dates = candidates(w, key)
    if (!dates.length) return
    const date = w.pick(dates); const s = M.state(w.plans[key], date)
    const before = await w.e.exportBackup()
    await assert.rejects(send(w.e, command('over-' + ++w.n, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: date, decision: 'confirm',
      movement: { type: 'expense', date: w.time.today, minor: (s.residue + 1n).toString(), ...pays(M.instrumentAt(w.plans[key], date)), categoryId: 'subs', reason: 'x' } })), { code: 'OCCURRENCE_AMOUNT_DIFFERS' })
    assert.equal(await w.e.exportBackup(), before)
  },
  async reverse(w) {
    const list = [...w.payments.entries()].filter(([, p]) => !p.ref.reversed && p.ref.refunded === 0n)
    if (!list.length) return
    const [id, p] = w.pick(list)
    await send(w.e, command('rev-' + ++w.n, 'money.reverse', { originalId: id, date: w.time.today, reason: 'Storno' }))
    p.ref.reversed = true
  },
  async refund(w) {
    const list = [...w.payments.entries()].filter(([, p]) => !p.ref.reversed && M.counts(p.ref) > 1n)
    if (!list.length) return
    const [id, p] = w.pick(list)
    const residual = p.ref.amount - p.ref.refunded
    const amount = BigInt(w.int(1, Number(residual)))
    const parts = [{ categoryId: 'subs', minor: residual }]
    await send(w.e, command('rf-' + ++w.n, 'money.record', { movement: { type: 'refund', date: w.time.today, minor: amount.toString(), reason: 'Rimborso', originalId: id,
      confirmed: { version: 0, residuals: text(parts), parts: text(allocateRefund(amount, parts)) } } }))
    p.ref.refunded += amount
  },
  async settle(w) {
    const key = w.pick(['a', 'b'])
    const dates = [...w.plans[key].dues.keys()].filter(d => { const s = M.state(w.plans[key], d); return s.decided && !s.skipped })
    if (!dates.length) return
    const date = w.pick(dates); const s = M.state(w.plans[key], date)
    const attempt = send(w.e, command('settle-' + ++w.n, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: date, decision: 'settle' }))
    if (!(s.covered > 0n && s.residue > 0n)) return assert.rejects(attempt, { code: 'OCCURRENCE_NOTHING_TO_SETTLE' })
    await attempt
    const due = w.plans[key].dues.get(date)
    due.obligation = s.covered
    due.payments = due.payments.filter(p => M.counts(p) > 0n)
  },
  async skip(w) {
    const key = w.pick(['a', 'b'])
    const dates = candidates(w, key).filter(d => !w.plans[key].dues.has(d))
    if (!dates.length) return
    const date = w.pick(dates)
    await send(w.e, command('skip-' + ++w.n, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: date, decision: 'skip' }))
    w.plans[key].dues.set(date, { skipped: true, payments: [] })
  },
  async stale(w) {
    // The person opens a due, another tab changes it (payment, reversal or plan edit), then the person confirms.
    const key = w.pick(['a', 'b']); const plan = w.plans[key]
    const dates = candidates(w, key)
    if (!dates.length) return
    const date = w.pick(dates)
    const shown = await conditionsFor(w.port, w.bookId, key, date)
    await w.pick([operations.pay, operations.reverse, operations.refund, operations.amount])(w)
    if (M.state(plan, date).residue > 0n) await payDue(w, key, date, { stale: shown })
  },
  async suspend(w) { const key = w.pick(['a', 'b']); const v = w.plans[key].versions.at(-1); if (!w.plans[key].retired && v.state === 'active') await editPlan(w, key, { state: 'suspended' }) },
  async resume(w) { const key = w.pick(['a', 'b']); const v = w.plans[key].versions.at(-1); if (!w.plans[key].retired && v.state === 'suspended') await editPlan(w, key, { state: 'active' }) },
  async end(w) { const key = w.pick(['a', 'b']); const v = w.plans[key].versions.at(-1); if (!w.plans[key].retired && v.state !== 'ended' && w.random() < 0.3) await editPlan(w, key, { state: 'ended', endedOn: w.time.today }) },
  async amount(w) {
    const key = w.pick(['a', 'b']); const v = w.plans[key].versions.at(-1)
    if (!w.plans[key].retired && v.state !== 'ended') await editPlan(w, key, { minor: String(w.int(5, 400) * 100 + w.int(0, 99)) })
  },
  // D86: the account or card of the plan changes; dues already paid stay paid.
  async instrument(w) {
    const key = w.pick(['a', 'b'])
    if (w.plans[key].retired) return
    const next = w.pick([{ accountId: 'bank', cardId: null }, { accountId: 'bank2', cardId: null }, { accountId: null, cardId: 'gc-card' }])
    await editPlan(w, key, next)
  },
  // FC-01: deletion (with or without the lifecycle contract of the deletion), the dues matured until then kept.
  async retire(w) {
    const key = w.pick(['a', 'b'])
    if (w.plans[key].retired || w.random() < 0.5) return
    const contract = w.random() < 0.5 ? { contract: 'lifecycle' } : {}
    await send(w.e, command('retire-' + ++w.n, 'meta.retire', { kind: 'recurrence', key, expectedVersion: (await record(w, key)).version, ...contract }))
    M.retire(w.plans[key], w.time.today) // deleting a plan is a new version of its record
  },
  async reactivate(w) {
    const key = w.pick(['a', 'b'])
    if (!w.plans[key].retired) return
    const old = await record(w, key)
    await send(w.e, command('back-' + ++w.n, 'meta.put', { kind: 'recurrence', key, expectedVersion: old.version, value: { ...old.value, state: 'active', endedOn: null } }))
    M.reactivate(w.plans[key], w.time.today, { state: 'active', endedOn: null })
  },
  // D87: a confirmation prepared on one book, a restore activates another (same data), the old confirmation is sent:
  // refused, nothing written in either book; the sequence goes on in the new book.
  async bookchange(w) {
    const key = w.pick(['a', 'b']); const dates = candidates(w, key)
    const prepared = await w.raw.context()
    const raw = await w.raw.exportBackup()
    const preview = await w.raw.previewRestore(raw)
    const next = `${w.bookId.split('-r')[0]}-r${++w.books}`
    const staged = await w.raw.stageRestore({ bookId: next, raw, expected: preview.expected, confirmation: preview.confirmation })
    await w.raw.activate(staged.bookId, preview.expected, staged.checksum)
    const old = w.bookId
    w.bookId = next
    if (!dates.length) return
    const date = w.pick(dates); const s = M.state(w.plans[key], date)
    const confirmed = conditions(w.plans[key], date)
    const before = await w.e.exportBackup()
    await assert.rejects(w.e.dispatch(command('moved-' + ++w.n, 'plan.occurrence', { contract: 'd77', recurrenceId: key, due: date, decision: 'confirm', confirmed,
      movement: { type: 'expense', date: w.time.today, minor: s.residue.toString(), ...pays(M.currentInstrument(w.plans[key])),
        categoryId: 'subs', reason: 'x' } }), prepared), { code: 'STALE_CONTEXT' })
    await assert.rejects(w.raw.receipt({ id: 'moved-' + w.n, action: 'plan.occurrence' }, prepared), { code: 'STALE_CONTEXT' })
    assert.equal(await w.e.exportBackup(), before)
    const written = await w.port.transaction(['audit'], 'readonly', async tx => [(await tx.list('audit', [old])).length, (await tx.list('audit', [next])).length])
    assert.equal(written[0], written[1], 'the old and the new book hold the same log')
  }
}
const weights = { tick: 18, pay: 22, import: 8, foreign: 2, overpay: 3, reverse: 8, refund: 8, settle: 5, skip: 4, stale: 8, suspend: 4, resume: 4, end: 2, amount: 5,
  instrument: 4, retire: 2, reactivate: 2, bookchange: 1 }
const table = Object.entries(weights).flatMap(([name, n]) => Array(n).fill(name))

async function compare(w, label) {
  const p = await readRadar(w.port, w.bookId)
  const items = calendar([...p.recurrences, ...p.retired], w.time.today, 1, p.decisions, { versions: p.versions, changedOn: p.changedOn })
  for (const key of ['a', 'b']) {
    const shown = items.filter(i => i.recurrenceId === key && i.phase === 'matured' && i.amount > 0n).map(i => [i.due, i.amount])
    assert.deepEqual(shown, M.owed(w.plans[key], w.time.today), `${label}: dues of ${key} on ${w.time.today}`)
    for (const [date, due] of w.plans[key].dues) if (!due.skipped) assert.equal(p.decisions[key]?.[date]?.integrity?.paidOn ?? null, M.state(w.plans[key], date).paidOn, `${label}: paidOn ${key} ${date}`)
  }
  return items
}

test(`SH-G1 · ${SEEDS} seed × ${OPERATIONS} operazioni contro il modello economico indipendente`, async () => {
  let total = 0
  const used = {}, outcomes = {}
  for (let s = 1; s <= SEEDS; s++) {
    const w = await world(s)
    for (let i = 0; i < OPERATIONS; i++) {
      const name = w.pick(table)
      try { await operations[name](w) } catch (error) { error.message = `seed ${s} op ${i} ${name}: ${error.message}`; throw error }
      used[name] = (used[name] ?? 0) + 1
      total++
      await compare(w, `seed ${s} op ${i} ${name}`)
    }
    await w.e.verify()
    for (const [k, n] of Object.entries(w.outcomes)) outcomes[k] = (outcomes[k] ?? 0) + n
    if (s % 10 === 0) {
      const before = await compare(w, `seed ${s} backup`)
      const raw = await w.e.exportBackup()
      const port = memoryStore({ extraStores: PHASE03.stores })
      const target = createEngine(port, { accountsEnabled: true, clock: () => ({ today: w.time.today, timestamp: w.time.today + 'T10:00:00.000Z' }), phase03: PHASE03 })
      const preview = await target.previewRestore(raw)
      const staged = await target.stageRestore({ bookId: 'restored', raw, expected: preview.expected, confirmation: preview.confirmation })
      await target.activate(staged.bookId, preview.expected, staged.checksum)
      await target.verify()
      const p = await readRadar(port, 'restored')
      assert.deepEqual(calendar([...p.recurrences, ...p.retired], w.time.today, 1, p.decisions, { versions: p.versions, changedOn: p.changedOn }), before)
    }
  }
  assert.ok(total >= SEEDS * OPERATIONS)
  for (const name of Object.keys(weights)) assert.ok(used[name] > 0, 'operation never generated: ' + name)
  // The generated operations really reached the engine, accepted and refused as the model expected.
  for (const k of ['plan.occurrence', 'import.batch', 'money.reverse', 'money.record', 'meta.put', 'meta.retire', 'OCCURRENCE_CONDITIONS_CHANGED', 'OCCURRENCE_AMOUNT_DIFFERS',
    'OCCURRENCE_LINK_ACCOUNT', 'STALE_CONTEXT'])
    assert.ok(outcomes[k] > 0, 'never reached the engine: ' + k)
  console.log(`# SH-G1 operations ${total} ${JSON.stringify(used)}`)
  console.log(`# SH-G1 engine outcomes ${JSON.stringify(outcomes)}`)
})
