// Application layer of the prototype: talks to the engine and to the experimental modules, returns plain data.
// No HTML here. Presentation lives in ../ui, the ledger in /engine.
import { createEngine } from '../../../../engine/application/engine.js'
import { memoryStore } from '../../../../engine/persistence/memory.js'
import { duplicateRisk, frequentCategories, repeatLast, suggest } from '../../../../engine/experimental/quick-entry.js'
import { metric, monthFigures } from '../../../../engine/experimental/metric-quality.js'
import { classifyUnexplained, monthMetrics, SUSPENSE } from '../../../../engine/experimental/reconciliation2.js'
import { liquidityBreakdown, probableDuplicates } from '../../../../engine/experimental/card-matching.js'
import { ensureIncomeCategories, METHODS, movementOf, seedBook } from '../seed.js'

const KEY = 'wealth-os-experience-v1'
const zone = 'Europe/Rome'
export const store = { engine: null, index: [], holds: {}, timings: [], dismissed: [] }

export function now() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]))
  const date = `${p.year}-${p.month}-${p.day}`
  return { date, hour: Number(p.hour), weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: new Date().toISOString() }
}
export const shiftDate = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
// Expenses and income are kept apart: suggestions, duplicates and card matching only see movements of their own kind.
const live = (kind = 'expense') => store.index.filter(i => !i.reversed && (i.kind ?? 'expense') === kind)
const withDates = view => ({ ...view, holds: view.holds.map(h => ({ ...h, createdOn: store.holds[h.id]?.createdOn })) })
const unlinkedCard = since => live().filter(i => !i.linkedHold && METHODS[i.method].cardId && (!since || i.date >= since))
  .map(i => ({ id: i.id, cardId: METHODS[i.method].cardId, minor: i.minor, date: i.date, holdId: null }))
export const holdLabel = id => store.holds[id]?.label ?? 'Preautorizzazione'

export async function persist() {
  const backup = await store.engine.exportBackup()
  try { localStorage.setItem(KEY, JSON.stringify({ version: 1, backup, index: store.index, holds: store.holds, timings: store.timings, dismissed: store.dismissed })) } catch { /* private mode */ }
}
export async function boot(progress) {
  store.engine = createEngine(memoryStore(), { accountsEnabled: true })
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { saved = null }
  if (saved?.version === 1) {
    try {
      const e = store.engine
      const p = await e.previewRestore(saved.backup)
      const staged = await e.stageRestore({ raw: saved.backup, bookId: 'demo-restored', expected: p.expected, confirmation: p.confirmation })
      await e.activate('demo-restored', p.expected, staged.checksum)
      Object.assign(store, { index: saved.index, holds: saved.holds ?? {}, timings: saved.timings ?? [], dismissed: saved.dismissed ?? [] })
      await ensureIncomeCategories(e)
      return
    } catch { store.engine = createEngine(memoryStore(), { accountsEnabled: true }) }
  }
  const seeded = await seedBook(store.engine, now().date, progress)
  Object.assign(store, { index: seeded.index, holds: seeded.holds, timings: [], dismissed: [] })
  await persist()
}
export async function reset(progress) {
  try { localStorage.removeItem(KEY) } catch { /* nothing stored */ }
  await boot(progress)
}

// Daily net worth for the last `days` days, read from the ledger (verified, not interpolated).
export async function netWorthSeries(days = 30) {
  const t = now()
  const dates = Array.from({ length: days + 1 }, (_, i) => shiftDate(t.date, i - days))
  const values = await Promise.all(dates.map(date => store.engine.query({ through: date }).then(q => q.totals.netWorth)))
  return dates.map((date, i) => ({ date, minor: values[i] }))
}

export async function homeData() {
  const t = now()
  const e = store.engine
  const [{ totals }, view, series] = await Promise.all([e.query(), e.accountsView(), netWorthSeries(30)])
  const duplicates = probableDuplicates(withDates(view), unlinkedCard(shiftDate(t.date, -10)), t.at).filter(d => !store.dismissed.includes(d.holdId))
  const prudent = liquidityBreakdown(view, [])
  const estimated = liquidityBreakdown(view, duplicates)
  const month = await monthMetrics(e, t.date.slice(0, 7))
  const suspense = new Set((await e.accountHistory(SUSPENSE.id)).map(x => x.id))
  const reversed = new Set(view.reconciliations.filter(r => r.decision === 'reversed').map(r => r.originalId))
  const differences = view.reconciliations.filter(r => r.decision === 'adjusted' && suspense.has(r.eventId) && !reversed.has(r.id))
  const first = series[0].minor, change = BigInt(totals.netWorth) - BigInt(first)
  return {
    t, view, duplicates, differences, series,
    accountLabel: id => view.cash.find(a => a.id === id)?.label ?? id,
    netWorth: metric({ id: 'net-worth', label: 'Patrimonio netto', value: totals.netWorth, quality: 'verified', sources: ['Libro contabile'] }),
    change: { minor: change.toString(), percent: BigInt(first) === 0n ? null : Number(change * 10000n / BigInt(first)) / 100 },
    cash: totals.cash, debts: totals.liabilities,
    prudent: prudent.availableOwn, committed: prudent.committed, estimated: duplicates.length ? estimated.availableOwn : null,
    overdraft: prudent.overdraftUsable, cardCredit: prudent.cardCreditAvailable,
    month, figures: monthFigures({ income: month.income, expenses: month.expenses, unexplained: month.unexplained, fullMonths: 2 })
  }
}

// ---------- Quick Entry ----------
export function quickContext(kind = 'expense') {
  const t = now()
  const history = live(kind)
  return { t, suggestions: suggest(history, t, { limit: 6 }), categories: frequentCategories(history, t, 10), last: repeatLast(history) }
}
export const duplicateOf = (draft, kind = 'expense') => duplicateRisk(live(kind), draft, now())
// One command id per sheet: a second tap returns the stored result instead of a second movement.
export async function recordMovement({ kind = 'expense', id, merchant, minor, categoryId, method, date, openedAt }) {
  const t = now()
  await store.engine.dispatch({ id, action: 'money.record', movement: movementOf(method, { type: kind, date, categoryId, minor, reason: merchant }) },
    await store.engine.context())
  const item = { kind, id, merchant, categoryId, method, minor, date, hour: t.hour, weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: t.at }
  if (!store.index.some(i => i.id === id)) { store.index.push(item); store.timings.push(Math.round(performance.now() - openedAt)) }
  await persist()
  return { item, ms: store.timings.at(-1) }
}
export async function undoExpense(item) {
  await store.engine.dispatch({ id: 'undo-' + item.id, action: 'money.reverse', originalId: item.id, date: item.date,
    reason: 'Annullata subito dopo l’inserimento' }, await store.engine.context())
  const stored = store.index.find(i => i.id === item.id); if (stored) stored.reversed = true
  store.timings.pop()
  await persist()
}

// ---------- Items to check ----------
export async function holdDetail(holdId) {
  const view = await store.engine.accountsView()
  const dup = probableDuplicates(withDates(view), unlinkedCard(), now().at).find(d => d.holdId === holdId)
  return { hold: view.holds.find(h => h.id === holdId), paid: store.index.find(i => i.id === dup?.movementId) }
}
// Explicit confirmation only (D28): one command, no second expense; the pairing is remembered.
export async function releaseHold(holdId, movementId) {
  await store.engine.dispatch({ id: 'release-' + holdId, action: 'hold.release', holdId }, await store.engine.context())
  const paid = store.index.find(i => i.id === movementId); if (paid) paid.linkedHold = holdId
  await persist()
}
export async function keepHold(holdId) { store.dismissed.push(holdId); await persist() }
export async function differenceRow(id) { return (await store.engine.accountsView()).reconciliations.find(r => r.id === id) }
export async function classifyDifference(row, choice, categoryId) {
  await classifyUnexplained(store.engine, { key: 'classify-' + row.id, reconciliationId: row.id, observation: row.observation, choice, date: row.date, categoryId })
  if (choice === 'missing-expense') {
    const t = now()
    store.index.push({ id: 'classify-' + row.id + ':movement', merchant: 'Spesa rilevata in verifica', categoryId, method: 'bank',
      minor: row.evidence.delta.replace('-', ''), date: row.date, hour: t.hour, weekday: t.weekday, at: t.at })
  }
  await persist()
}
