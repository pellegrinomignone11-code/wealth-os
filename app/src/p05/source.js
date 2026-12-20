// Phase 05 · Patrimonio — reads and writes of the app (P05-WEALTH.md). Every figure comes from ONE read model
// (engine/phase05/read.js) on the rows of the active book; screens never compute economics. Cached per book ·
// generation · revision. Writes only through engine commands (data.commit), each bound to the page's scope (D87).
import * as data from '../app/data.js'
import { readRows, wealthModel, history, historyPoints, monthlyPoints, periodBridge, loanInput, P05_THRESHOLDS } from '../../../engine/phase05/read.js'
import { compareStrategies, simulatePrepayment } from '../../../engine/phase05/simulate.js'
import { correctionPreview } from '../../../engine/phase05/positions.js'
import { valueCents, decimal, shareOf, ONE } from '../../../engine/phase05/decimal.js'
import { step } from '../../../engine/phase05/positions.js'
import { planningBase, snapshotOf } from '../p04/source.js'
import { correctionResult } from '../../../engine/phase05/commands.js'
import { dueBook, versionsOf } from '../../../engine/phase03/dues.js'
import { INCOME_DUE_KINDS } from '../../../engine/phase03/settlement.js'
import { readPlans, conditionsOfDue } from '../m34/source.js'

export const nextId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
let cache = null, core = null
export const invalidateWealth = () => { cache = null; core = null }

// The read model alone (no Piano figures): also what the Piano and the Radar read for the installments (no cycle).
export async function wealthCore() {
  const ctx = await data.store.engine.context()
  const key = `${ctx.activeBookId}|${ctx.generation}|${ctx.revision}|${data.now().date}`
  if (core?.key === key) return core
  const today = data.now().date
  const rows = await readRows(data.store.port)
  core = { key, today, rows, model: wealthModel(rows, today, P05_THRESHOLDS) }
  return core
}
export async function wealthBase() {
  const { key, today, rows, model } = await wealthCore()
  if (cache?.key === key) return cache
  const accounts = rows.accounts
  const profiles = new Map(rows.profiles.map(p => [p.id, p]))
  const cash = accounts.filter(a => a.monetary && profiles.get(a.id)?.state !== 'closed')
  const equity = accounts.filter(a => a.class === 'equity').sort((a, b) => a.openingDate < b.openingDate ? -1 : 1)[0] ?? null
  const expenses = accounts.filter(a => a.class === 'expense')
  // Piano's figures (Safe to Spend, autonomy) are read from Phase 04 as they are, never rebuilt here (§ 10).
  let plan = null
  try { plan = snapshotOf(await planningBase(), 'month') } catch { plan = null }
  cache = { key, scope: data.shownScope(), today, rows, model, cash, equity, expenses, plan, closed: rows.closed }
  return cache
}

export function seriesFor(wb, range) {
  const pts = historyPoints(wb.today, range) ?? monthlyPoints(wb.rows.events.reduce((m, e) => !m || e.date < m ? e.date : m, wb.today), wb.today)
  return history(wb.rows, wb.model, pts)
}
export const bridgeFor = (wb, from) => periodBridge(wb.rows, wb.model, from, wb.today)
export const loanOf = (wb, id) => wb.model.financings.find(f => f.id === id)
export const inputOf = f => loanInput(f)
export { simulatePrepayment, compareStrategies, correctionPreview, correctionResult, valueCents, decimal, shareOf, ONE, step, conditionsOfDue }

// The first open date where a structural account can be opened (after the last closed month).
export const setupDate = wb => wb.closed.length ? nextMonthStart(wb.closed.at(-1)) : wb.rows.accounts.reduce((m, a) => a.openingDate < m ? a.openingDate : m, wb.today)
const nextMonthStart = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01` }
export const SETUP = [['gains', 'Plusvalenze realizzate'], ['losses', 'Minusvalenze realizzate'], ['income', 'Proventi finanziari'],
  ['taxes', 'Imposte trattenute'], ['interest', 'Interessi passivi'], ['costs', 'Costi dei finanziamenti']]
// Structural accounts (empty) opened once, before the first operation that needs them: no balance, no economic effect.
export async function ensureSetup(wb, roles, scope) {
  for (const [role, label] of SETUP) if (roles.includes(role) && !wb.model.setup[role])
    await data.commit({ id: nextId('p5-setup'), action: 'wealth.setup', role, accountId: 'p5-' + role, label, openingDate: setupDate(wb) }, scope)
  invalidateWealth()
}
export const send = (command, scope) => data.commit(command, scope)

// C4: the Radar recurrences a financing may be bound to — active outflows not bound to another financing. The person
// chooses one: two obligations with the same amount or description are never assumed to be the same installment.
export async function bindable(wb) {
  const plans = await readPlans()
  const taken = new Set(wb.model.financings.map(f => f.binding?.recurrenceId).filter(Boolean))
  return plans.recurrences.filter(r => r.state === 'active' && !INCOME_DUE_KINDS.has(r.kind) && !taken.has(r.id))
    .map(r => ({ id: r.id, label: r.label, minor: BigInt(r.minor ?? '0'), anchor: r.schedule?.anchor ?? null }))
}
// C4: the open dues of the bound recurrence from the binding on (matured and the next two months), with the D68
// conditions the person sees; a bound installment pays one of these, through the D77 decision of the engine.
export async function boundDues(f, today) {
  const plans = await readPlans()
  const r = plans.recurrences.find(x => x.id === f.binding.recurrenceId)
  if (!r) return { plans, dues: [], label: null }
  const to = new Date(Date.parse(today + 'T00:00:00Z') + 62 * 86400000).toISOString().slice(0, 10)
  const b = dueBook(r, { decisions: plans.decisions[r.id] ?? {}, today, to, versions: versionsOf(r, plans.versions[r.id] ?? [], plans.changedOn[r.id] ?? null) })
  const dues = [...b.matured, ...b.planned].filter(d => d.due >= f.binding.from && !d.settled && d.amount > 0n).sort((x, y) => x.due < y.due ? -1 : 1)
  return { plans, dues, label: r.label, accountId: r.accountId ?? null }
}
export async function recurrenceLabel(id) { const plans = await readPlans(); return [...plans.recurrences, ...plans.retired].find(r => r.id === id)?.label ?? null }
