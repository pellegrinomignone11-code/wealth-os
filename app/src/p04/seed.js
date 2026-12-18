// Phase 04 QA · the synthetic plan of the demo book (D89): fictional amounts, deterministic, through the REAL engine
// (every write is a command validated by the planner, with its scope as the app sends it). Never in normal builds.
import { addDays, addMonths, daysInMonth } from '../../../engine/phase04/dates.js'
import { conditionsOf } from '../../../engine/phase03/settlement.js'

const STRUCTURE = { groceries: ['variable', 'essential'], home: ['fixed', 'essential'], transport: ['variable', 'essential'], fuel: ['variable', 'essential'],
  health: ['variable', 'essential'], bar: ['variable', 'discretionary'], restaurants: ['variable', 'discretionary'], subscriptions: ['fixed', 'discretionary'],
  shopping: ['variable', 'discretionary'], leisure: ['fixed', 'discretionary'] }
const BUDGET = { groceries: 65000, restaurants: 15000, fuel: 22000, bar: 6000, home: 12000, subscriptions: 4000, leisure: 6000, health: 6000, shopping: 12000 }
const noon = date => `${date}T11:00:00.000Z`

export async function seedPlanning(engine, today, start, at) {
  const send = async command => { const ctx = await engine.context(); return engine.dispatch({ ...command, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx) }
  const on = (day, from = today) => { const m = from.slice(0, 7), d = `${m}-${String(Math.min(day, daysInMonth(m))).padStart(2, '0')}`; return d >= from ? d : `${addMonths(m, 1)}-${String(Math.min(day, daysInMonth(addMonths(m, 1)))).padStart(2, '0')}` }
  const last = day => { const m = today.slice(0, 7), d = `${m}-${String(day).padStart(2, '0')}`; return d < today ? d : `${addMonths(m, -1)}-${String(day).padStart(2, '0')}` }
  // Classification (M5 § 2.7) and coverage (D76): the person's own statements in this demo.
  for (const [key, [nature, need]] of Object.entries(STRUCTURE)) await send({ id: 'p04-st-' + key, action: 'meta.put', kind: 'structure', key, expectedVersion: 0, value: { scope: 'category', nature, need } })
  await send({ id: 'p04-coverage', action: 'meta.put', kind: 'coverage', key: 'book', expectedVersion: 0, value: { since: start, until: null, gaps: [] } })
  // Recurrences (lifecycle contract). Past dues of the demo are already recorded movements, so the bills start at their
  // next date; the salary starts at the last one, linked to its recorded income (a confirmed salary: D-salary horizon).
  const plan = (key, label, kind, minor, anchor, method, categoryId, frequency = 'monthly') => send({ id: 'p04-rec-' + key, action: 'meta.put', kind: 'recurrence', key, contract: 'lifecycle', expectedVersion: 0,
    value: { label, kind, minor: String(minor), estimate: false, schedule: { anchor, frequency, interval: 1 }, ...method, categoryId, until: null, state: 'active', endedOn: null } })
  const salaryDue = last(27)
  await plan('salary', 'Stipendio Studio Rossi', 'salary', 245000, salaryDue, { accountId: 'bank', cardId: null }, 'salary')
  await send({ id: 'p04-salary-link', action: 'plan.occurrence', contract: 'd77', recurrenceId: 'salary', due: salaryDue, decision: 'link', eventId: 'salary-' + salaryDue,
    confirmed: conditionsOf({ obligation: 245000n, covered: 0n, version: 1 }) }) // D68: the conditions of the due as shown
  await plan('enel', 'Enel Energia', 'bill', 7840, on(5), { accountId: 'bank', cardId: null }, 'home')
  await plan('gym', 'Palestra FitLife', 'subscription', 3900, on(3), { accountId: null, cardId: 'debit-card' }, 'leisure')
  await plan('netflix', 'Netflix', 'subscription', 1399, on(12), { accountId: null, cardId: 'credit-card' }, 'subscriptions')
  await plan('spotify', 'Spotify', 'subscription', 1099, on(18), { accountId: null, cardId: 'credit-card' }, 'subscriptions')
  await plan('insurance', 'Assicurazione auto', 'insurance', 10861, addDays(today, 18), { accountId: 'bank', cardId: null }, 'home', 'annual')
  // F-6: the demo's credit card is settled on the 15th for the purchases up to the 14th.
  await send({ id: 'p04-cycle', action: 'plan.cardCycle', contractId: 'credit', expectedVersion: 0, value: { closingDay: 14, debitDay: 15 } })
  // Budgets: the last three months and this one (the same plan, total 1.700 €).
  const value = { total: '170000', lines: Object.entries(BUDGET).map(([target, minor]) => ({ target, minor: String(minor) })), origin: 'manual' }
  for (let k = 3; k >= 0; k--) await send({ id: 'p04-budget-' + k, action: 'plan.budget', month: addMonths(today.slice(0, 7), -k), expectedVersion: 0, value })
  // Reserves: the emergency fund (6 months), a goal with a date, a reserve destined to the annual insurance.
  await send({ id: 'p04-res-em', action: 'plan.reserve', key: 'emergency', op: 'put', expectedVersion: 0, value: { kind: 'emergency', label: 'Fondo di emergenza', target: null, months: 6, date: null, recurrenceId: null, usable: true } })
  await send({ id: 'p04-res-trip', action: 'plan.reserve', key: 'trip-2027', op: 'put', expectedVersion: 0, value: { kind: 'goal', label: 'Vacanze 2027', target: '240000', months: null, date: '2027-06-30', recurrenceId: null, usable: false } })
  await send({ id: 'p04-res-annual', action: 'plan.reserve', key: 'annual', op: 'put', expectedVersion: 0, value: { kind: 'reserve', label: 'Spese annuali', target: null, months: null, date: null, recurrenceId: 'insurance', usable: false } })
  const allocate = async (id, reserveId, minor, date) => { at(noon(date)); try { await send({ id, action: 'plan.reserveMove', op: 'allocate', reserveId, minor: String(minor) }) } finally { at(null) } }
  for (const [k, d] of [[1, -100], [2, -70], [3, -40]]) await allocate('p04-em-' + k, 'emergency', 30000, addDays(today, d))
  for (const [k, d] of [[1, -95], [2, -65], [3, -35]]) await allocate('p04-trip-' + k, 'trip-2027', 15000, addDays(today, d))
  await allocate('p04-annual-1', 'annual', 15000, addDays(today, -10))
}
