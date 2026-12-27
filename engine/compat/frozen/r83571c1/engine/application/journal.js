import { accountRecord, applyPostings, eventInput, identifier, note, opposite, position, record, replay } from '../domain/ledger.js'
import { bounded, integer, requireThat } from '../domain/money.js'
import { civilDate, clockIn, monthlyDate, timestamp } from '../domain/calendar.js'
import { canonical } from './canonical.js'

export const MAX_ACCOUNTS = 1000
// Phase 05 core mandate: kinds whose reversal needs the Phase 05 domain workflow (C1 disbursement, C3 investment chain,
// C5 reclassification). Generic callers keep refusing them with CORRECTION_REQUIRES_DOMAIN_WORKFLOW.
export const P05_REVERSIBLE = Object.freeze(['investmentPurchase', 'valuation', 'sale', 'dividend', 'loanDisbursement', 'assetReclassification'])
export const MAX_EVENTS = 200_000
export const MAX_COMMANDS = 220_000

export function validateClock(clock, bookClock) {
  record(clock, ['today', 'timestamp'])
  civilDate(clock.today)
  timestamp(clock.timestamp)
  if (bookClock) requireThat(bookClock(new Date(clock.timestamp)).today === clock.today, 'CLOCK_DATE_MISMATCH')
  return clock
}

export function counters() {
  return { entries: 0, events: 0, accounts: 0, closed: [] }
}

function normalize(command) {
  const shape = {
    account: ['account'],
    post: ['event', 'source'],
    correct: ['originalId', 'reversalId', 'replacement', 'date', 'reason'],
    close: ['month', 'anomalies', 'reason'],
    reopen: ['month', 'reason']
  }
  requireThat(typeof command?.action === 'string' && Object.hasOwn(shape, command.action), 'INVALID_COMMAND')
  record(command, ['id', 'action', ...shape[command.action]])
  identifier(command.id)
}

async function sourceClaim(source, readClaim) {
  if (source === undefined) return null
  record(source, ['namespace', 'key'])
  identifier(source.namespace)
  identifier(source.key)
  const key = canonical([source.namespace, source.key])
  requireThat(!await readClaim('source', key), 'DUPLICATE_SOURCE')
  return { type: 'source', key, value: true }
}

function closeMonth(next, command, clock) {
  const last = next.closed.at(-1)
  requireThat(monthlyDate(command.month, 31) < clock.today, 'MONTH_IN_PROGRESS')
  requireThat(!last || command.month > last, 'CLOSING_ORDER')
  requireThat(Array.isArray(command.anomalies) && command.anomalies.length <= 100, 'INVALID_ANOMALIES')
  for (const anomaly of command.anomalies) {
    record(anomaly, ['severity', 'detail'])
    requireThat(['informative', 'integrity'].includes(anomaly.severity), 'INVALID_ANOMALY')
    note(anomaly.detail, true)
    requireThat(anomaly.severity !== 'integrity', 'CLOSE_INTEGRITY_BLOCK')
  }
  note(command.reason, command.anomalies.length > 0)
  next.closed.push(command.month)
  return { month: command.month, cutoff: next.events, incomplete: command.anomalies.length > 0 }
}

function reopenMonth(next, command) {
  monthlyDate(command.month, 1)
  note(command.reason, true)
  const index = next.closed.indexOf(command.month)
  requireThat(index !== -1, 'MONTH_NOT_CLOSED')
  return { invalidated: next.closed.splice(index) }
}

// Reader methods only use the current unit of work. They work with IDB and with offline replay.
export async function planCommand(meta, command, clock, reader) {
  validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
  normalize(command)
  const { getEvent, getAccounts, getBalances, getClaim, listEvents } = reader
  const next = { ...meta, entries: meta.entries + 1, closed: [...meta.closed] }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  const claims = []
  const events = []
  let account = null
  let balances = new Map()
  let result
  const eventsToPost = []
  let aligned = false

  if (command.action === 'account') {
    account = accountRecord(command.account)
    requireThat(account.openingDate <= clock.today &&
      (!next.closed.length || account.openingDate.slice(0, 7) > next.closed.at(-1)), 'ACCOUNT_OPENING_NOT_ALLOWED')
    requireThat(!(await getAccounts([account.id])).has(account.id), 'DUPLICATE_ACCOUNT')
    requireThat(++next.accounts <= MAX_ACCOUNTS, 'ACCOUNT_LIMIT')
    result = { accountId: account.id }
  } else if (command.action === 'close') {
    result = closeMonth(next, command, clock)
  } else if (command.action === 'reopen') {
    result = reopenMonth(next, command)
  } else if (command.action === 'post') {
    eventsToPost.push(command.event)
    const source = await sourceClaim(command.source, getClaim)
    if (source) claims.push(source)
  } else {
    const original = await getEvent(identifier(command.originalId))
    requireThat(original, 'ORIGINAL_NOT_FOUND')
    // Phase 03 (D65, D72): the Phase 03 planner may reverse a refund or a reclassification, never with a replacement.
    const typed = reader.p03 === true && ['refund', 'reclassification'].includes(original.kind) && command.replacement === null
    // Phase 05 core mandate (C1, C3, C5): only the Phase 05 planner, which runs the domain workflow (chain recomputed,
    // later repayments checked, provenance kept), may reverse these kinds, never with a replacement of this command.
    const domain = reader.p05 === true && P05_REVERSIBLE.includes(original.kind) && command.replacement === null
    // C2: the Phase 05 planner may replace an expense with the split installment it was (debtPayment), same day, same cash.
    aligned = reader.p05 === true && original.kind === 'expense' && command.replacement?.kind === 'debtPayment'
    requireThat(typed || domain || !['opening', 'reversal', 'refund', 'investmentPurchase', 'valuation', 'sale', 'dividend', 'reclassification',
      'loanDisbursement', 'assetReclassification'].includes(original.kind), 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
    requireThat(!await getClaim('reversal', original.id), 'ALREADY_REVERSED')
    // A net refund total of zero (D65: every refund reversed) is the canonical empty claim {}: no refunds.
    const refunds = await getClaim('refund-total', original.id)
    requireThat(!refunds || Object.keys(refunds).length === 0, 'ORIGINAL_HAS_REFUNDS')
    note(command.reason, true)
    civilDate(command.date)
    requireThat(command.date >= original.date, 'REVERSAL_BEFORE_ORIGINAL')
    const last = next.closed.at(-1)
    if (command.replacement !== null) {
      requireThat(!last || original.date.slice(0, 7) > last, 'CLOSED_ORIGINAL')
      requireThat(command.replacement?.kind === original.kind || aligned, 'INVALID_REPLACEMENT_KIND')
      requireThat(command.date === original.date, 'REPLACEMENT_REVERSAL_DATE')
    }
    eventsToPost.push(opposite(original, identifier(command.reversalId), command.date, command.reason))
    if (command.replacement !== null) eventsToPost.push(command.replacement)
    claims.push({ type: 'reversal', key: original.id, value: command.reversalId })
  }

  if (eventsToPost.length) {
    const ids = new Set()
    const keys = new Set()
    for (const event of eventsToPost) {
      requireThat(event && Array.isArray(event.postings) && event.postings.length <= 1000, 'INVALID_POSTINGS')
      requireThat(!ids.has(identifier(event.id)) && !await getEvent(event.id), 'DUPLICATE_EVENT')
      ids.add(event.id)
      for (const line of event.postings) keys.add(identifier(line?.accountId))
    }
    const accounts = await getAccounts([...keys])
    balances = await getBalances([...keys])
    for (const proposed of eventsToPost) {
      const row = eventInput(proposed, id => accounts.get(id), clock.today, command.action === 'correct', reader.p03 === true, reader.p05 === true)
      requireThat(!next.closed.length || row.date.slice(0, 7) > next.closed.at(-1), 'PERIOD_CLOSED')
      if (row.kind === 'opening') {
        const target = row.postings.find(line => accounts.get(line.accountId).class !== 'equity').accountId
        requireThat(accounts.get(target).openingDate === row.date && !await getClaim('opening', target) &&
          (balances.get(target) ?? 0n) === 0n && !await getClaim('posted', target), 'INVALID_OPENING')
        claims.push({ type: 'opening', key: target, value: row.id })
      }
      if (row.kind === 'refund') {
        const original = await getEvent(row.originalId)
        requireThat(original && ['expense', 'cardPurchase'].includes(original.kind) && original.date <= row.date &&
          !await getClaim('reversal', original.id), 'INVALID_REFUND_ORIGINAL')
        const originalAccounts = await getAccounts([...new Set(original.postings.map(line => line.accountId))])
        const refunded = await getClaim('refund-total', original.id) ?? {}
        const newTotals = { ...refunded }
        // D72: after a reclassification the capacity of a category is its effective part (claim), not the posting.
        const effective = (await getClaim('reclassification', original.id))?.effective
        for (const line of row.postings.filter(line => accounts.get(line.accountId).class === 'expense')) {
          const capacity = effective ? integer(effective.find(part => part.categoryId === line.accountId)?.minor ?? '0')
            : original.postings.reduce((sum, item) => item.accountId === line.accountId &&
            originalAccounts.get(item.accountId)?.class === 'expense' ? sum + integer(item.minor) : sum, 0n)
          const total = integer(Object.hasOwn(newTotals, line.accountId) ? newTotals[line.accountId] : '0') - integer(line.minor)
          requireThat(total <= capacity, 'REFUND_EXCEEDS_ORIGINAL')
          newTotals[line.accountId] = String(total)
        }
        claims.push({ type: 'refund-total', key: original.id, value: newTotals })
      }
      if (row.kind === 'reclassification' || (row.kind === 'reversal' && command.action === 'correct' && reader.p03 === true)) {
        await phase03Claims(row, command, { getEvent, getClaim, getAccounts }, claims)
      }
      requireThat(++next.events <= MAX_EVENTS, 'JOURNAL_LIMIT')
      const event = { ...row, sequence: next.events, createdAt: clock.timestamp, commandId: command.id }
      applyPostings(balances, event.postings)
      events.push(event)
    }
    // C2: the aligned installment moves exactly the cash the original expense moved, account by account (no new outflow).
    if (aligned) {
      const original = await getEvent(command.originalId)
      const net = postings => { const m = new Map(); for (const l of postings) if (accounts.get(l.accountId)?.monetary) m.set(l.accountId, (m.get(l.accountId) ?? 0n) + integer(l.minor)); return canonical([...m].filter(([, v]) => v !== 0n).map(([k, v]) => [k, v.toString()]).sort()) }
      const originalAccounts = await getAccounts([...new Set(original.postings.map(l => l.accountId))])
      for (const [id, row] of originalAccounts) accounts.set(id, row)
      requireThat(net(original.postings) === net(command.replacement.postings), 'ALIGN_CASH_CHANGED')
    }
    for (const key of keys) claims.push({ type: 'posted', key, value: true })
    // An out-of-order date must also keep every historical as-of balance representable.
    const dateOrder = (a, b) => a.date === b.date ? a.sequence - b.sequence : a.date < b.date ? -1 : 1
    if ((meta.lastDate && events.some(event => event.date < meta.lastDate)) ||
      events.some((event, index) => index > 0 && dateOrder(events[index - 1], event) > 0)) {
      replay([...(await listEvents()), ...events].sort(dateOrder))
    }
    next.lastDate = [meta.lastDate, ...events.map(event => event.date)].filter(Boolean).sort().at(-1)
    result = { eventIds: events.map(row => row.id), throughSequence: next.events }
  }
  const audit = { sequence: next.entries, command, clock, result }
  return { next, events, balances, claims, account, audit }
}

// Phase 03, independent of the planner (gate: «controllo indipendente nel nucleo»). Keeps the claims of an original
// consistent at every prefix: 0 ≤ net refunded ≤ effective part, for every category, after every event.
//   reclassification E of O: effective(O) += E's lines (version + 1);
//   reversal of a refund R of O: refund-total(O) −= R's lines, exactly once, zero entries removed ({} = none);
//   reversal of a reclassification E of O: effective(O) −= E's lines (version + 1).
const minorText = value => value.toString()
async function phase03Claims(row, command, { getEvent, getClaim, getAccounts }, claims) {
  const pending = type => claims.findLast?.(claim => claim.type === type && claim.key === key) ?? null
  let key
  const effectiveOf = async original => {
    key = original.id
    const claim = pending('reclassification')?.value ?? await getClaim('reclassification', original.id)
    if (claim) return { version: claim.version, parts: claim.effective.map(part => ({ ...part })) }
    const accounts = await getAccounts(original.postings.map(line => line.accountId))
    const parts = []
    for (const line of original.postings) if (accounts.get(line.accountId)?.class === 'expense' && integer(line.minor) > 0n) {
      const found = parts.find(part => part.categoryId === line.accountId)
      if (found) found.minor = minorText(integer(found.minor) + integer(line.minor))
      else parts.push({ categoryId: line.accountId, minor: line.minor })
    }
    return { version: 0, parts }
  }
  const apply = async (original, lines, sign, code) => {
    requireThat(['expense', 'cardPurchase'].includes(original?.kind) && !await getClaim('reversal', original.id), code)
    const { version, parts } = await effectiveOf(original)
    const refunded = await getClaim('refund-total', original.id) ?? {}
    for (const line of lines) {
      const delta = sign * integer(line.minor)
      const part = parts.find(item => item.categoryId === line.accountId)
      if (part) part.minor = minorText(integer(part.minor) + delta)
      else parts.push({ categoryId: line.accountId, minor: minorText(delta) })
    }
    for (const part of parts) requireThat(integer(part.minor) >= integer(refunded[part.categoryId] ?? '0'), code)
    claims.push({ type: 'reclassification', key: original.id,
      value: { version: version + 1, effective: parts.filter(part => integer(part.minor) !== 0n) } })
  }
  if (row.kind === 'reclassification') {
    await apply(await getEvent(row.originalId), row.postings, 1n, 'RECLASSIFICATION_EXCEEDS_AVAILABLE')
    return
  }
  const reversed = await getEvent(row.originalId)
  if (reversed?.kind === 'reclassification') {
    await apply(await getEvent(reversed.originalId), reversed.postings, -1n, 'RECLASSIFICATION_REVERSAL_BLOCKED')
  } else if (reversed?.kind === 'refund') {
    const original = await getEvent(reversed.originalId)
    key = original.id
    const totals = { ...(pending('refund-total')?.value ?? await getClaim('refund-total', original.id) ?? {}) }
    const accounts = await getAccounts(reversed.postings.map(line => line.accountId))
    for (const line of reversed.postings) if (accounts.get(line.accountId)?.class === 'expense') {
      const next = integer(totals[line.accountId] ?? '0') + integer(line.minor) // refund lines are negative
      requireThat(next >= 0n, 'REFUND_REVERSAL_INVALID')
      if (next === 0n) delete totals[line.accountId]
      else totals[line.accountId] = minorText(next)
    }
    claims.push({ type: 'refund-total', key: original.id, value: totals })
  }
}

export function overview(accounts, events, through) {
  return position(accounts, replay([...events].sort((a, b) => {
    if (a.date === b.date) return a.sequence - b.sequence
    return a.date < b.date ? -1 : 1
  }), through))
}

export function exactBalance(value) {
  return bounded(value).toString()
}
