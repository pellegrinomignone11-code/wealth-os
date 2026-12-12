// Application layer of the prototype: talks to the engine and to the experimental modules, returns plain data.
// No HTML here. Presentation lives in ../ui, the ledger in /engine.
import { createEngine } from '../../../../engine/application/engine.js'
import { memoryStore } from '../../../../engine/persistence/memory.js'
import { duplicateRisk, frequentCategories, repeatLast, suggest } from '../../../../engine/experimental/quick-entry.js'
import { metric, monthFigures } from '../../../../engine/experimental/metric-quality.js'
import { classifyUnexplained, monthMetrics, suspenseDifferences } from '../../../../engine/experimental/reconciliation2.js'
import { holdEvidence, liquidityBreakdown, probableDuplicates } from '../../../../engine/experimental/card-matching.js'
import { ensureIncomeCategories, METHODS, movementOf, seedBook } from '../seed.js'

const KEY = 'wealth-os-experience-v1'
const zone = 'Europe/Rome'
export const store = { engine: null, port: null, revision: 0, index: [], holds: {}, timings: [], dismissed: [] }
const ctx = () => ({ engine: store.engine, port: store.port })

export function now() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]))
  const date = `${p.year}-${p.month}-${p.day}`
  return { date, hour: Number(p.hour), weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: new Date().toISOString() }
}
export const shiftDate = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
// Expenses and income are kept apart: suggestions, duplicates and card matching only see movements of their own kind.
const live = (kind = 'expense') => store.index.filter(i => !i.reversed && (i.kind ?? 'expense') === kind)
// Card expenses not linked to a hold, with the evidence the matcher needs: effective date and recording sequence.
const unlinkedCard = (view, since) => live().filter(i => !i.linkedHold && METHODS[i.method].cardId && (!since || i.date >= since))
  .map(i => ({ id: i.id, cardId: METHODS[i.method].cardId, minor: i.minor, date: i.date, holdId: null, sequence: view.sequenceOf(i.id) ?? null }))
export const holdLabel = id => store.holds[id]?.label ?? 'Preautorizzazione'

// ---------- Persistence (Codex review of 404640f) ----------
// The book lives in memory and is saved to localStorage as one record with a revision number. Rules:
// - an operation is confirmed to the user only after its record has been written (no confirmation on a storage error);
// - when the write fails, memory is rolled back to the last saved record and the error reaches the UI (NOT_SAVED);
// - tabs are serialized with the Web Locks API and compare the saved revision first: a tab that is behind reloads the
//   newer record before applying its operation, so a second tab never overwrites the first one's movements.
// This is the prototype's storage only. D35 (durable IndexedDB engine) is a separate proposal awaiting approval.
const LOCK = 'wealth-os-experience'
const fail = (code, cause) => Object.assign(new Error(code), { code, cause })
const readSaved = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const exclusive = work => globalThis.navigator?.locks?.request ? navigator.locks.request(LOCK, work) : work() // without Web Locks: revision check only

async function load(saved) {
  const port = memoryStore()
  const e = createEngine(port, { accountsEnabled: true })
  const p = await e.previewRestore(saved.backup)
  const staged = await e.stageRestore({ raw: saved.backup, bookId: 'demo-restored', expected: p.expected, confirmation: p.confirmation })
  await e.activate('demo-restored', p.expected, staged.checksum)
  Object.assign(store, { engine: e, port, revision: saved.revision ?? 0, index: saved.index, holds: saved.holds ?? {},
    timings: saved.timings ?? [], dismissed: saved.dismissed ?? [] })
}
async function write() {
  const record = { version: 1, revision: store.revision + 1, backup: await store.engine.exportBackup(), index: store.index,
    holds: store.holds, timings: store.timings, dismissed: store.dismissed }
  try { localStorage.setItem(KEY, JSON.stringify(record)) } catch (error) { throw fail('NOT_SAVED', error) }
  store.revision = record.revision
}
// Runs one user operation: catch up with other tabs, apply, save; on a failed save, undo in memory and report.
async function transact(work) {
  return exclusive(async () => {
    const saved = readSaved()
    if (saved?.version === 1 && (saved.revision ?? 0) !== store.revision) await load(saved)
    const before = { index: structuredClone(store.index), holds: structuredClone(store.holds), timings: [...store.timings], dismissed: [...store.dismissed] }
    let result
    try {
      result = await work()
      await write()
      return result
    } catch (error) {
      const last = readSaved()
      if (last?.version === 1) await load(last) // memory returns to what is durably saved
      else Object.assign(store, before)
      throw error
    }
  })
}
// Another tab saved: reload when nothing is being edited here (main.js decides when).
export async function syncFromSaved() {
  const saved = readSaved()
  if (saved?.version !== 1 || (saved.revision ?? 0) === store.revision) return false
  await exclusive(() => load(saved))
  return true
}
export async function boot(progress) {
  const saved = readSaved()
  if (saved?.version === 1) {
    try {
      await load(saved)
      await ensureIncomeCategories(store.engine)
      return
    } catch { /* unreadable record: start again from the synthetic book */ }
  }
  store.port = memoryStore()
  store.engine = createEngine(store.port, { accountsEnabled: true })
  const seeded = await seedBook(ctx(), now().date, progress)
  Object.assign(store, { index: seeded.index, holds: seeded.holds, timings: [], dismissed: [], revision: saved?.revision ?? 0 })
  await exclusive(() => write()).catch(() => { /* the demo still runs; the first operation reports NOT_SAVED */ })
}
export async function reset(progress) {
  try { localStorage.removeItem(KEY) } catch { /* nothing stored */ }
  store.revision = 0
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
  const evidence = await holdEvidence(store.port, view)
  const duplicates = probableDuplicates(evidence, unlinkedCard(evidence, shiftDate(t.date, -10)), t.at).filter(d => !store.dismissed.includes(d.holdId))
  // D28 / Codex review of 67418aa: the confirmed figure is the engine's own; the estimate is separate and never replaces it.
  const liquidity = liquidityBreakdown(evidence, duplicates)
  const month = await monthMetrics(ctx(), t.date.slice(0, 7))
  const open = new Set((await suspenseDifferences(ctx())).map(d => d.reconciliationId))
  const differences = view.reconciliations.filter(r => open.has(r.id))
  const first = series[0].minor, change = BigInt(totals.netWorth) - BigInt(first)
  return {
    t, view, duplicates, differences, series,
    accountLabel: id => view.cash.find(a => a.id === id)?.label ?? id,
    netWorth: metric({ id: 'net-worth', label: 'Patrimonio netto', value: totals.netWorth, quality: 'verified', sources: ['Libro contabile'] }),
    change: { minor: change.toString(), percent: BigInt(first) === 0n ? null : Number(change * 10000n / BigInt(first)) / 100 },
    cash: totals.cash, debts: totals.liabilities,
    prudent: liquidity.availablePrudential, committed: liquidity.committed,
    estimated: duplicates.some(d => !d.ambiguous) && liquidity.availableEstimated !== liquidity.availablePrudential ? liquidity.availableEstimated : null,
    unknownAccess: liquidity.unknownAccess.map(id => view.cash.find(a => a.id === id)?.label ?? id),
    overdraft: liquidity.overdraftUsable, cardCredit: liquidity.cardCreditAvailable,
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
// The result is returned only after the record is saved: a storage error never shows "Registrata".
export async function recordMovement({ kind = 'expense', id, merchant, minor, categoryId, method, date, openedAt }) {
  return transact(async () => {
    const t = now()
    await store.engine.dispatch({ id, action: 'money.record', movement: movementOf(method, { type: kind, date, categoryId, minor, reason: merchant }) },
      await store.engine.context())
    const item = { kind, id, merchant, categoryId, method, minor, date, hour: t.hour, weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: t.at }
    if (!store.index.some(i => i.id === id)) { store.index.push(item); store.timings.push(Math.round(performance.now() - openedAt)) }
    return { item, ms: store.timings.at(-1) }
  })
}
export async function undoExpense(item) {
  return transact(async () => {
    await store.engine.dispatch({ id: 'undo-' + item.id, action: 'money.reverse', originalId: item.id, date: item.date,
      reason: 'Annullata subito dopo l’inserimento' }, await store.engine.context())
    const stored = store.index.find(i => i.id === item.id); if (stored) stored.reversed = true
    store.timings.pop()
  })
}

// ---------- Items to check ----------
export async function holdDetail(holdId) {
  const evidence = await holdEvidence(store.port, await store.engine.accountsView())
  const dup = probableDuplicates(evidence, unlinkedCard(evidence), now().at).find(d => d.holdId === holdId)
  return { hold: evidence.holds.find(h => h.id === holdId), paid: store.index.find(i => i.id === dup?.movementId) }
}
// Explicit confirmation only (D28): one command, no second expense; the pairing is remembered.
export async function releaseHold(holdId, movementId) {
  return transact(async () => {
    await store.engine.dispatch({ id: 'release-' + holdId, action: 'hold.release', holdId }, await store.engine.context())
    const paid = store.index.find(i => i.id === movementId); if (paid) paid.linkedHold = holdId
  })
}
export async function keepHold(holdId) { return transact(async () => { if (!store.dismissed.includes(holdId)) store.dismissed.push(holdId) }) }
export async function differenceRow(id) { return (await store.engine.accountsView()).reconciliations.find(r => r.id === id) }
// Smart Reconciliation (#11): one deterministic key per difference, so a retry resumes instead of duplicating.
export async function classifyDifference(row, choice, categoryId) {
  return transact(async () => {
    await classifyUnexplained(ctx(), { key: 'classify-' + row.id, reconciliationId: row.id, choice,
      ...(choice === 'opening' ? {} : { date: row.date, categoryId }) })
    if (choice === 'missing-expense' && !store.index.some(i => i.id === 'classify-' + row.id + ':movement')) {
      const t = now()
      store.index.push({ id: 'classify-' + row.id + ':movement', merchant: 'Spesa rilevata in verifica', categoryId, method: 'bank',
        minor: row.evidence.delta.replace('-', ''), date: row.date, hour: t.hour, weekday: t.weekday, at: t.at })
    }
  })
}
