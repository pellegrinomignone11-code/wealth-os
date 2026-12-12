// Smart Reconciliation 2.0 — EXPERIMENTAL (Mandate 001, Workstream C; D24, D25). No planner rule or stored format changes.
//
// A difference between the statement and the book is never hidden: the user chooses what it is.
//   opening          → reconcile.record "adjusted" against opening equity                (today's behaviour)
//   missing-expense  → money.record expense, then reconcile.record (matched, or the remainder to suspense)
//   missing-income   → money.record income,  then reconcile.record (matched, or the remainder to suspense)
//   unexplained      → reconcile.record "adjusted" against the technical SUSPENSE account (D24)
//   classification   → reconcile.reverse (D17) of one suspense difference, then one of the above.
//
// Workflows (Codex review of f7ff637). The engine has no composite command, and adding one changes the data contract
// (D29, text pending): a workflow is therefore a deterministic PLAN of commands, executed as a resumable flow:
// - every input is validated BEFORE the first write (category, direction, amount, dates, closed periods, identity);
// - the first write is bound to the context of the preview the user saw: a concurrent change gives STALE_CONTEXT;
// - every later write is bound to the revision produced by the previous step of the same plan;
// - command ids derive from the key: calling again with the same arguments resumes after the last committed step;
// - if someone else wrote in between, the flow stops with RECONCILIATION_INTERRUPTED (completed and pending steps)
//   instead of reconciling against a book it has not shown to the user.
import { planAccounts, reconciliationToken } from '../accounts/commands.js'
import { ACCOUNT_STORE_NAMES } from '../accounts/schema.js'
import { civilDate, clockIn } from '../domain/calendar.js'
import { integer, requireThat } from '../domain/money.js'
import { BOOK_STORES } from '../persistence/schema.js'
import { canonical } from '../application/canonical.js'

export const SUSPENSE = Object.freeze({ id: 'suspense-unexplained', class: 'equity', label: 'Differenze da classificare' })
export const CHOICES = Object.freeze(['opening', 'missing-expense', 'missing-income', 'unexplained'])
const absolute = value => value < 0n ? -value : value
const fail = (code, details = {}) => { throw Object.assign(new Error(code), { code, ...details }) }

export async function ensureSuspense(engine, openingDate = '2000-01-01') {
  try {
    await engine.dispatch({ id: 'setup-' + SUSPENSE.id, action: 'account',
      account: { ...SUSPENSE, currency: 'EUR', monetary: false, openingDate } }, await engine.context())
  } catch (error) {
    if (!['DUPLICATE_ACCOUNT', 'COMMAND_PAYLOAD_MISMATCH'].includes(error.code)) throw error
  }
}

// Read-only access to rows the engine already stores. No write ever goes through the port here.
async function read(port, run) {
  return port.transaction(['control', 'books', 'accounts', 'claims', 'audit', 'journal', 'postings'], 'readonly', async tx => {
    const control = await tx.get('control', 'active')
    requireThat(control?.activeBookId && !control.purge, 'NO_ACTIVE_BOOK')
    const bookId = control.activeBookId
    return run({ tx, bookId, control, book: await tx.get('books', bookId) })
  })
}

// What the user sees before choosing. The returned object IS the preview a workflow is bound to.
export async function explainDifference({ engine }, observation) {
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

// Dry run (Codex review of bcd9881): the engine's own planner validates a command against the current book in a
// READ-ONLY transaction. Nothing is written; every rule the real dispatch would apply (civil date, account open on that
// date, category, amounts, closed periods) fails here, before the first commit of a plan.
async function dryRun(ctx, command) {
  const stores = [...new Set(['control', 'books', ...BOOK_STORES, ...ACCOUNT_STORE_NAMES])]
  await ctx.port.transaction(stores, 'readonly', async tx => {
    const control = await tx.get('control', 'active')
    requireThat(control?.activeBookId && !control.purge, 'NO_ACTIVE_BOOK')
    const id = control.activeBookId
    const book = await tx.get('books', id)
    const strip = rows => rows.map(({ bookId, ...row }) => row)
    await planAccounts(book.meta, command, (ctx.clock ?? clockIn(book.timezone))(), {
      timezone: book.timezone,
      getExtra: (store, key) => tx.get(store, [id, key]),
      listExtra: async store => strip(await tx.list(store, [id])),
      accountRows: accountId => tx.list('postings', [id, accountId], 'accountDate'),
      getEvent: key => tx.get('journal', [id, key], 'eventId'),
      getAccounts: async keys => new Map((await Promise.all(keys.map(key => tx.get('accounts', [id, key])))).filter(Boolean).map(row => [row.id, row])),
      getBalances: async keys => new Map(await Promise.all(keys.map(async key => [key, integer((await tx.get('balances', [id, key]))?.minor ?? '0')]))),
      getClaim: async (type, key) => (await tx.get('claims', [id, type, key]))?.value,
      listEvents: () => tx.list('journal', [id])
    }, true)
  })
}

// Validates a missing movement before anything is written.
async function checkMovement(port, { choice, date, categoryId, statementDate }) {
  civilDate(date) // an impossible civil date (2026-02-30) is refused before any write
  requireThat(date <= statementDate, 'MOVEMENT_AFTER_STATEMENT')
  await read(port, async ({ tx, bookId, book }) => {
    const category = typeof categoryId === 'string' ? await tx.get('accounts', [bookId, categoryId]) : null
    requireThat(category && category.class === (choice === 'missing-expense' ? 'expense' : 'income') && !category.monetary, 'INVALID_CATEGORY')
    // D26: a closed period is never changed silently. Its two approved paths are separate workflows (not in this prototype).
    requireThat(!(book.meta.closed ?? []).includes(date.slice(0, 7)), 'PERIOD_CLOSED')
  })
}

// Runs a plan. steps: [{ id, run(expected) → dispatch result }]. `first` is the context the user confirmed.
async function execute({ engine, port }, plan, first) {
  const status = await read(port, async ({ tx, bookId, book }) => {
    const done = []
    for (const step of plan) {
      const claim = await tx.get('claims', [bookId, 'command', step.id])
      if (claim === undefined) continue
      // The key is bound to the payload (Codex review of bcd9881): a stored step whose command differs from the one
      // planned now (another amount, date or category under the same key) is a different request, never a success.
      const stored = (await tx.get('audit', [bookId, claim.value]))?.command
      if (!stored || !step.matches(stored)) fail('RECONCILIATION_KEY_REUSED', { step: step.id })
      done.push(step.id)
    }
    const last = book.meta.entries ? (await tx.get('audit', [bookId, book.meta.entries]))?.command.id : null
    return { done, last }
  })
  const completed = plan.filter(step => status.done.includes(step.id)).map(step => step.id)
  // Steps commit in order: a later step done before an earlier one is impossible unless the plan changed.
  requireThat(completed.every((id, i) => plan[i].id === id), 'RECONCILIATION_PLAN_MISMATCH')
  let expected = first
  if (completed.length === plan.length) return null // already complete: the same outcome is read back
  if (completed.length) {
    // Resume only if the book's last command is our own last step: nobody wrote in between.
    if (status.last !== completed.at(-1)) {
      fail('RECONCILIATION_INTERRUPTED', { completed, pending: plan.slice(completed.length).map(step => step.id) })
    }
    expected = await engine.context()
  }
  let outcome = null
  for (const step of plan.slice(completed.length)) {
    const result = await step.run(expected)
    expected = { ...expected, revision: result.revision }
    outcome = result
  }
  return outcome
}

// Applies a choice to the difference shown in `preview` (from explainDifference). Calling again with the same
// arguments after an interruption resumes; after completion it returns the same outcome.
export async function resolveDifference(ctx, { key, preview: shown, choice, date, categoryId, equityId = 'equity', amount, reason = '' }) {
  requireThat(CHOICES.includes(choice) && typeof key === 'string' && key.length > 0 && shown?.preview, 'INVALID_RECONCILIATION_CHOICE')
  const { observation, expected } = shown.preview
  const delta = integer(shown.preview.evidence.delta)
  requireThat(delta !== 0n, 'NOTHING_TO_RECONCILE')
  const plan = []
  let remainder = delta
  if (choice === 'missing-expense' || choice === 'missing-income') {
    requireThat((choice === 'missing-expense') === (delta < 0n), 'CHOICE_AGAINST_DIFFERENCE')
    const part = amount === undefined ? absolute(delta) : integer(amount)
    requireThat(part > 0n && part <= absolute(delta), 'AMOUNT_ABOVE_DIFFERENCE')
    await checkMovement(ctx.port, { choice, date, categoryId, statementDate: observation.date })
    remainder = delta < 0n ? delta + part : delta - part
    const movement = { type: choice === 'missing-expense' ? 'expense' : 'income', date, minor: part.toString(),
      accountId: observation.accountId, categoryId, reason: reason || 'Rilevata in verifica saldo' }
    plan.push(await commandStep(ctx, { id: key + ':movement', action: 'money.record', movement }))
  }
  const target = remainder === 0n ? null : choice === 'opening' ? equityId : SUSPENSE.id
  plan.push(reconcileStep(ctx, key, observation, plan.length === 0 ? shown.preview : null, remainder, target,
    remainder === 0n ? reason : choice === 'opening' ? reason || 'Correzione del saldo iniziale' : 'Differenza da classificare'))
  await execute(ctx, plan, expected)
  return finish(ctx, key)
}

// A plan step for a fixed command: validated now by a dry run, bound to its exact payload when found already stored.
async function commandStep(ctx, command) {
  const stored = await read(ctx.port, async ({ tx, bookId }) => await tx.get('claims', [bookId, 'command', command.id]) !== undefined)
  if (!stored) await dryRun(ctx, command) // a step already committed is checked against its payload in execute()
  return { id: command.id, matches: stored => canonical(stored) === canonical(command), run: context => ctx.engine.dispatch(command, context) }
}

// The verification step. When it follows a movement of the same plan, the evidence is read again and must show
// exactly the planned remainder; otherwise the shown preview is used as is. Its payload depends on the evidence read
// at run time, so a stored step is matched on what the key promised: observation, decision, target and amount.
function reconcileStep(ctx, key, observation, shownPreview, remainder, target, reason) {
  const id = key + ':reconcile'
  const decision = remainder === 0n ? 'matched' : 'adjusted'
  return { id, matches: stored => stored.action === 'reconcile.record' && stored.decision === decision &&
    stored.equityId === (target ?? 'equity') && canonical(stored.observation) === canonical(observation) &&
    integer(stored.evidence.delta) === remainder, run: async expected => {
    const preview = shownPreview ?? await ctx.engine.previewReconciliation(observation)
    if (!shownPreview && (preview.expected.revision !== expected.revision || integer(preview.evidence.delta) !== remainder)) {
      fail('RECONCILIATION_INTERRUPTED', { completed: [], pending: [id] })
    }
    const command = { id, action: 'reconcile.record', observation: preview.observation, evidence: preview.evidence,
      decision: remainder === 0n ? 'matched' : 'adjusted', effectiveDate: observation.date,
      ...(target ? { equityId: target } : { equityId: 'equity' }), reason }
    return ctx.engine.dispatch(command, preview.expected, reconciliationToken(preview.expected, command))
  } }
}

// The answer is read back from the durable row, never from the arguments of this call.
async function finish({ engine }, key) {
  const row = (await engine.accountsView()).reconciliations.find(r => r.id === key + ':reconcile')
  requireThat(row, 'RECONCILIATION_INTERRUPTED')
  return { reconciliationId: row.id, decision: row.decision,
    unexplained: row.decision === 'adjusted' ? integer(row.evidence.delta).toString() : '0' }
}

// Open suspense differences, each identified by its reconciliation (D24). Reads every suspense posting: no window.
// A difference is open while its adjustment has not been reversed. Read errors propagate: an unreadable history
// is never reported as "no differences".
export async function suspenseDifferences({ engine, port }) {
  const rows = (await engine.accountsView()).reconciliations
  const suspenseEvents = await read(port, async ({ tx, bookId }) => {
    const postings = await tx.list('postings', [bookId, SUSPENSE.id], 'accountDate')
    const events = new Map()
    for (const posting of postings) {
      const event = await tx.get('journal', [bookId, posting.sequence])
      events.set(event.id, (events.get(event.id) ?? 0n) + integer(posting.minor))
    }
    return events
  })
  const reversed = new Set(rows.filter(r => r.decision === 'reversed').map(r => r.originalId))
  return rows.filter(r => r.decision === 'adjusted' && suspenseEvents.has(r.eventId) && !reversed.has(r.id))
    .map(r => ({ reconciliationId: r.id, accountId: r.accountId, date: r.date, effectiveDate: r.effectiveDate,
      observation: r.observation, delta: r.evidence.delta }))
}

// Classifies ONE suspense difference later: reverse it (D17), then resolve the same observation with the chosen
// movement. One plan, validated before the first write, resumable with the same arguments.
export async function classifyUnexplained(ctx, { key, reconciliationId, choice, date, categoryId, amount, reason = '' }) {
  requireThat(['missing-expense', 'missing-income', 'opening'].includes(choice) && typeof key === 'string' && key.length > 0, 'INVALID_RECONCILIATION_CHOICE')
  // The first write is bound to the book as it was when validation started.
  const first = await ctx.engine.context()
  const rows = (await ctx.engine.accountsView()).reconciliations
  const row = rows.find(r => r.id === reconciliationId)
  requireThat(row, 'RECONCILIATION_NOT_FOUND')
  const undoId = key + ':undo'
  const undone = rows.some(r => r.decision === 'reversed' && r.originalId === row.id)
  // Identity: only an open suspense difference can be classified, unless this very plan already reversed it.
  const open = (await suspenseDifferences(ctx)).find(d => d.reconciliationId === row.id)
  requireThat(open || (undone && rows.some(r => r.id === undoId)), 'NOT_A_SUSPENSE_DIFFERENCE')
  const delta = integer(row.evidence.delta)
  const observation = row.observation
  let part = absolute(delta)
  if (choice !== 'opening') {
    requireThat((choice === 'missing-expense') === (delta < 0n), 'CHOICE_AGAINST_DIFFERENCE')
    part = amount === undefined ? absolute(delta) : integer(amount)
    requireThat(part > 0n && part <= absolute(delta), 'AMOUNT_ABOVE_DIFFERENCE')
    await checkMovement(ctx.port, { choice, date, categoryId, statementDate: observation.date })
  }
  const remainder = choice === 'opening' ? delta : delta < 0n ? delta + part : delta - part
  const undo = { id: undoId, action: 'reconcile.reverse', reconciliationId: row.id, date: row.effectiveDate, reason: 'Differenza classificata' }
  // Once this plan has reversed the difference, the reversal is not validated again: it is matched to its payload.
  const plan = [undone ? { id: undoId, matches: stored => canonical(stored) === canonical(undo), run: context => ctx.engine.dispatch(undo, context) }
    : await commandStep(ctx, undo)]
  if (choice !== 'opening') {
    const movement = { type: choice === 'missing-expense' ? 'expense' : 'income', date, minor: part.toString(),
      accountId: observation.accountId, categoryId, reason: reason || 'Classificata da verifica saldo' }
    plan.push(await commandStep(ctx, { id: key + ':movement', action: 'money.record', movement }))
  }
  const target = remainder === 0n ? null : choice === 'opening' ? 'equity' : SUSPENSE.id
  plan.push(reconcileStep(ctx, key, observation, null, remainder, target,
    remainder === 0n ? reason : choice === 'opening' ? reason || 'Correzione del saldo iniziale' : 'Differenza da classificare'))
  await execute(ctx, plan, first)
  return finish(ctx, key)
}

// Month figures with explicit quality (D25). Recorded income and expenses stay visible with the open differences of the
// month listed one by one (D24: opposite differences never cancel); derived figures become N/D while any is open.
export async function monthMetrics(ctx, month) {
  const [year, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const end = `${month}-${String(last).padStart(2, '0')}`
  const previous = m === 1 ? `${year - 1}-12-31` : `${year}-${String(m - 1).padStart(2, '0')}-${String(new Date(Date.UTC(year, m - 1, 0)).getUTCDate()).padStart(2, '0')}`
  const [after, before] = await Promise.all([ctx.engine.query({ through: end }), ctx.engine.query({ through: previous })])
  const income = BigInt(after.totals.income) - BigInt(before.totals.income)
  const expenses = BigInt(after.totals.expenses) - BigInt(before.totals.expenses)
  const differences = (await suspenseDifferences(ctx)).filter(d => d.effectiveDate.slice(0, 7) === month)
    .sort((a, b) => a.reconciliationId < b.reconciliationId ? -1 : 1)
  const unexplained = differences.reduce((sum, d) => sum + absolute(integer(d.delta)), 0n)
  const complete = differences.length === 0
  const savingsRate = complete && income > 0n ? Number((income - expenses) * 10000n / income) / 100 : null
  return { month, income: income.toString(), expenses: expenses.toString(), quality: complete ? 'Registrato' : 'Incompleto',
    differences, unexplained: unexplained.toString(), complete, savingsRate,
    savingsRateNote: !complete ? 'N/D: differenze da classificare nel mese' : income === 0n ? 'N/D: nessuna entrata nel mese' : null }
}
