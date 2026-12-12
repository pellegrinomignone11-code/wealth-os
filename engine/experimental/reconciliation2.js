// Smart Reconciliation 2.0 — EXPERIMENTAL (Mandate 001, Workstream C). Pending Product Owner approval.
//
// Problem: today a difference between the statement and the book is always booked against equity, so a forgotten
// expense disappears from spending and the savings rate looks better than it is.
//
// This module changes NO planner rule and NO stored format. It composes commands the engine already accepts:
//   opening          → reconcile.record "adjusted" against the opening equity            (today's behaviour)
//   missing-expense  → money.record expense, then reconcile.record "matched"
//   missing-income   → money.record income,  then reconcile.record "matched"
//   unexplained      → reconcile.record "adjusted" against a SUSPENSE equity account
//   later classification of an unexplained difference → reconcile.reverse (D17) + one of the above.
// The only new conventions to approve are the suspense account and the metric rule that a month with an unresolved
// suspense movement is reported as incomplete.
import { reconciliationToken } from '../accounts/commands.js'
import { integer, requireThat } from '../domain/money.js'

export const SUSPENSE = Object.freeze({ id: 'suspense-unexplained', class: 'equity', label: 'Differenze da classificare' })
export const CHOICES = Object.freeze(['opening', 'missing-expense', 'missing-income', 'unexplained'])
const absolute = value => value < 0n ? -value : value

async function send(engine, command, expected, token) {
  return engine.dispatch(command, expected ?? await engine.context(), token)
}

export async function ensureSuspense(engine, openingDate = '2000-01-01') {
  try {
    await send(engine, { id: 'setup-' + SUSPENSE.id, action: 'account',
      account: { ...SUSPENSE, currency: 'EUR', monetary: false, openingDate } })
  } catch (error) {
    if (!['DUPLICATE_ACCOUNT', 'COMMAND_PAYLOAD_MISMATCH'].includes(error.code)) throw error
  }
}

// What the user sees before choosing. Plain-language consequences, no accounting vocabulary.
export async function explainDifference(engine, observation) {
  const preview = await engine.previewReconciliation(observation)
  const delta = integer(preview.evidence.delta)
  const missing = delta < 0n ? 'missing-expense' : 'missing-income'
  const options = delta === 0n ? [] : [
    { choice: missing, title: delta < 0n ? 'Ho dimenticato una spesa' : 'Ho dimenticato un’entrata',
      effect: delta < 0n ? 'Registra la spesa: entra nelle uscite del mese.' : 'Registra l’entrata: entra nelle entrate del mese.' },
    { choice: 'unexplained', title: 'Non so ancora',
      effect: 'Il saldo si allinea alla banca. La differenza resta da classificare e il mese viene segnalato come incompleto.' },
    { choice: 'opening', title: 'Il saldo iniziale era sbagliato',
      effect: 'Corregge il patrimonio senza toccare entrate e uscite. Usala solo per errori del saldo di partenza.' }
  ]
  return { preview, delta: delta.toString(), direction: delta === 0n ? 'none' : delta < 0n ? 'less-in-bank' : 'more-in-bank',
    candidates: preview.evidence.candidates, options }
}

// Applies a choice. `key` makes every command id deterministic: a retry after a crash never duplicates.
// For missing movements `amount` may be smaller than the difference: the remainder goes to suspense.
export async function resolveDifference(engine, { key, observation, choice, date, categoryId, equityId = 'equity', amount, reason = '' }) {
  requireThat(CHOICES.includes(choice) && typeof key === 'string' && key.length > 0, 'INVALID_RECONCILIATION_CHOICE')
  const first = await engine.previewReconciliation(observation)
  const delta = integer(first.evidence.delta)
  requireThat(delta !== 0n, 'NOTHING_TO_RECONCILE')
  const result = { commands: [] }
  if (choice === 'missing-expense' || choice === 'missing-income') {
    requireThat((choice === 'missing-expense') === (delta < 0n), 'CHOICE_AGAINST_DIFFERENCE')
    const part = amount === undefined ? absolute(delta) : integer(amount)
    requireThat(part > 0n && part <= absolute(delta), 'AMOUNT_ABOVE_DIFFERENCE')
    requireThat(date <= observation.date, 'MOVEMENT_AFTER_STATEMENT')
    const movement = { type: choice === 'missing-expense' ? 'expense' : 'income', date, minor: part.toString(),
      accountId: observation.accountId, categoryId, reason: reason || 'Rilevata in verifica saldo' }
    await send(engine, { id: key + ':movement', action: 'money.record', movement })
    result.commands.push(key + ':movement')
    if (part !== absolute(delta)) return { ...result, ...await settle(engine, key, observation, 'unexplained', equityId, reason) }
    return { ...result, ...await settle(engine, key, observation, 'matched', equityId, reason) }
  }
  return { ...result, ...await settle(engine, key, observation, choice, equityId, reason) }
}

async function settle(engine, key, observation, choice, equityId, reason) {
  const preview = await engine.previewReconciliation(observation)
  const delta = integer(preview.evidence.delta)
  const decision = delta === 0n ? 'matched' : 'adjusted'
  const command = { id: key + ':' + (decision === 'matched' ? 'matched' : choice), action: 'reconcile.record',
    observation: preview.observation, evidence: preview.evidence, decision, effectiveDate: observation.date,
    equityId: choice === 'unexplained' ? SUSPENSE.id : equityId,
    reason: decision === 'matched' ? reason : (choice === 'unexplained' ? 'Differenza da classificare' : reason || 'Correzione del saldo iniziale') }
  try {
    const outcome = await send(engine, command, preview.expected, reconciliationToken(preview.expected, command))
    return { reconciliationId: outcome.reconciliationId, decision, unexplained: choice === 'unexplained' ? delta.toString() : '0' }
  } catch (error) {
    // Retry of the same key after the first attempt committed: the command claim returns the stored result.
    if (error.code === 'RECONCILIATION_ALREADY_RESOLVED' || error.code === 'RECONCILIATION_CHANGED') {
      return { reconciliationId: command.id, decision, unexplained: choice === 'unexplained' ? delta.toString() : '0', retried: true }
    }
    throw error
  }
}

// Classifies an unexplained difference later. History is kept: the suspense adjustment is reversed (D17) and the
// chosen movement is recorded, so cash is never moved twice.
export async function classifyUnexplained(engine, { key, reconciliationId, observation, choice, date, categoryId, amount, reason = '' }) {
  requireThat(choice !== 'unexplained', 'INVALID_RECONCILIATION_CHOICE')
  await send(engine, { id: key + ':undo', action: 'reconcile.reverse', reconciliationId, date: observation.date,
    reason: 'Differenza classificata' })
  return resolveDifference(engine, { key, observation, choice, date, categoryId, amount, reason })
}

// Month metrics with an explicit completeness flag. Suspense movements dated in the month that are still open make
// the month incomplete; the savings rate is then returned together with the unexplained amount, never alone.
export async function monthMetrics(engine, month) {
  const [year, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const end = `${month}-${String(last).padStart(2, '0')}`
  const previous = m === 1 ? `${year - 1}-12-31` : `${year}-${String(m - 1).padStart(2, '0')}-${String(new Date(Date.UTC(year, m - 1, 0)).getUTCDate()).padStart(2, '0')}`
  const [after, before] = await Promise.all([engine.query({ through: end }), engine.query({ through: previous })])
  const income = BigInt(after.totals.income) - BigInt(before.totals.income)
  const expenses = BigInt(after.totals.expenses) - BigInt(before.totals.expenses)
  let unexplained = 0n
  try {
    for (const event of await engine.accountHistory(SUSPENSE.id)) if (event.date.slice(0, 7) === month) {
      for (const line of event.postings) if (line.accountId === SUSPENSE.id) unexplained += integer(line.minor)
    }
  } catch { /* no suspense account yet */ }
  const savingsRate = income > 0n ? Number((income - expenses) * 10000n / income) / 100 : null
  return { month, income: income.toString(), expenses: expenses.toString(), unexplained: absolute(unexplained).toString(),
    complete: unexplained === 0n, savingsRate, savingsRateNote: savingsRate === null ? 'N/D: nessuna entrata nel mese' :
      unexplained === 0n ? null : 'Incompleto: differenze da classificare nel mese' }
}
