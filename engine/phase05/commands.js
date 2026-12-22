// Phase 05 planner (PHASE05-DECISIONS.md D120–D127, P05-WEALTH.md § 5). The Phase 04 planner plus the wealth commands.
// Every economic confirmation is ONE command and ONE transaction: the canonical event (planned by the core planCommand,
// with its own kind checks), at most one new ledger account (a position, an asset, a loan opened in the same command) and
// the Phase 05 rows of the records store. Structural accounts (results, income, taxes, interest) are opened beforehand by
// `wealth.setup`, an empty account with no balance. No second ledger: positions, assets and loans are ledger accounts;
// the records describe what they are and keep the quantities, shares, terms and operations the ledger cannot hold.
//
// Live writes carry the D87 scope and are refused on a protected book (D83). Retrying the same command id returns the
// stored receipt (journal identity); a version that moved since the preview (expectedVersion) refuses the write, and the
// amounts the person saw (amount, release, balance) are checked again in the transaction: anything else is a new preview.
import { MAX_COMMANDS, planCommand, validateClock } from '../application/journal.js'
import { safeText } from '../accounts/domain.js'
import { clockIn, civilDate } from '../domain/calendar.js'
import { identifier, record } from '../domain/ledger.js'
import { integer, requireThat } from '../domain/money.js'
import { planPhase04 } from '../phase04/commands.js'
import { decideOccurrence } from '../phase03/commands.js'
import { canonical } from '../application/canonical.js'
import { INCOME_DUE_KINDS } from '../phase03/settlement.js'
import { decimal, decimalText, ONE, shareOf, valueCents } from './decimal.js'
import { emptyPosition, results, step } from './positions.js'
import { ASSET_CLASSES, INSTRUMENT_TYPES } from './wealth.js'
import { FREQUENCIES } from './amortization.js'
import { versionsOf } from '../phase03/dues.js'
import { addDays, occurrences } from '../phase03/radar.js'
import { contractDues, occurrenceAt, occursOn, reconcile, refundTotal } from './obligations.js'

export const P05_ACTIONS = /* @__PURE__ */ new Set(['wealth.setup', 'wealth.trade', 'wealth.adopt', 'wealth.value', 'wealth.income',
  'wealth.position', 'wealth.target', 'wealth.asset', 'wealth.dispose', 'wealth.archive', 'wealth.link', 'wealth.financing',
  'wealth.terms', 'wealth.installment', 'wealth.prepay', 'wealth.verify', 'wealth.align', 'wealth.correct', 'wealth.cancel', 'wealth.bind', 'wealth.split',
  'wealth.unbind'])
export const SETUP_ROLES = /* @__PURE__ */ Object.freeze({ gains: 'income', losses: 'expense', income: 'income', taxes: 'expense',
  interest: 'expense', costs: 'expense', revaluation: 'equity' })
export const NATURES = ['mortgage', 'loan', 'leasing', 'other']
const CURRENCY = /^[A-Z]{3}$/
const MAX_OPS = 2000

export async function planPhase05(meta, command, clock, reader, live = false) {
  if (!P05_ACTIONS.has(command?.action)) return planPhase04(meta, command, clock, reader, live)
  requireThat((await reader.getExtra?.('records', 'protection:book'))?.state !== 'active', 'BOOK_PROTECTED') // D83
  if (live && !reader.replaying) requireThat(reader.scoped === true, 'CONFIRMATION_SCOPE_REQUIRED') // D87
  validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
  const handler = HANDLERS[command.action]
  return handler(meta, command, clock, reader, live)
}

// ---- helpers ----
const rec = (reader, kind, key) => reader.getExtra('records', `${kind}:${key}`)
const put = (command, clock, kind, key, version, state, value) => ({ store: 'records', row: { id: `${kind}:${key}`, kind, key,
  target: null, version, state, value, commandId: identifier(command.id), updatedAt: clock.timestamp } })
const entry = (accountId, amount) => ({ accountId, minor: amount.toString() })
const cents = (v, opts = {}) => {
  requireThat(typeof v === 'string', 'INVALID_AMOUNT')
  const n = integer(v)
  requireThat((!opts.positive || n > 0n) && (!opts.nonnegative || n >= 0n), 'INVALID_AMOUNT')
  return n
}
const conflict = (old, expected) => requireThat(Number.isSafeInteger(expected) && expected >= 0 && (old?.version ?? 0) === expected, 'WEALTH_VERSION_CONFLICT')
const account = async (reader, id) => (await reader.getAccounts([identifier(id)])).get(id)
const balance = async (reader, id) => (await reader.getBalances([id])).get(id) ?? 0n
async function cash(reader, id) {
  const a = await account(reader, id)
  requireThat(a && a.class === 'asset' && a.monetary, 'ACCOUNT_NOT_AVAILABLE')
  const profile = await reader.getExtra?.('accountProfiles', id)
  requireThat(!profile || profile.state === 'active', 'ACCOUNT_NOT_AVAILABLE')
  return a
}
async function ofClass(reader, id, cls) {
  const a = await account(reader, id)
  requireThat(a && a.class === cls, 'ACCOUNT_NOT_AVAILABLE')
  return a
}
async function structural(reader, role) {
  const setup = await rec(reader, 'p5-setup', role)
  requireThat(setup?.value?.accountId, 'WEALTH_SETUP_REQUIRED')
  return setup.value.accountId
}
// `extra`: the capability of a core-mandate operation (C1–C5), declared by the command that needs it (D66).
function finish(meta, command, clock, aggregate, changes, result, extra = []) {
  const next = aggregate?.next ?? { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  return { next, events: aggregate?.events ?? [], account: aggregate?.account ?? null, accounts: aggregate?.accounts ?? [], balances: aggregate?.balances ?? new Map(),
    claims: aggregate?.claims ?? [], changes, capabilities: ['p05-wealth', ...extra],
    audit: { sequence: next.entries, command, clock, result: { ...aggregate?.audit?.result, id: command.id, ...result } } }
}
// The canonical event, optionally on an account created by the same command (the core checks kind, balance, dates and
// closed periods; the account exists only if the event is accepted: one transaction).
async function post(meta, command, clock, reader0, event, created = null) {
  const id = identifier(command.id)
  const reader = { ...reader0, p05: true } // the Phase 05 planner: the C1/C5 kinds exist (ledger.js P05_EVENT_KINDS)
  if (!created) return planCommand(meta, { id, action: 'post', event: { id, ...event } }, clock, reader)
  const creation = await planCommand(meta, { id, action: 'account', account: created }, clock, reader)
  const posted = await planCommand({ ...creation.next, entries: meta.entries }, { id, action: 'post', event: { id, ...event } }, clock, {
    ...reader, getAccounts: async ids => { const rows = await reader.getAccounts(ids); if (ids.includes(created.id)) rows.set(created.id, creation.account); return rows }
  })
  return { ...posted, account: creation.account }
}
// The operations of a position in their order, replayed: the state every new operation starts from.
async function positionState(reader, pid, pos) {
  let s = emptyPosition()
  for (let i = 1; i <= (pos?.value.ops ?? 0); i++) {
    const op = await rec(reader, 'p5-op', `${pid}:${i}`)
    requireThat(op, 'WEALTH_RECORD_MISSING')
    if (op.state === 'void') continue
    s = step(s, op.value).state
  }
  return s
}
function priceOf(op) {
  const quantity = decimal(op.quantity, { positive: true, code: 'WEALTH_QUANTITY_INVALID' })
  const price = decimal(op.price, { positive: true, code: 'WEALTH_PRICE_INVALID' })
  requireThat(typeof op.currency === 'string' && CURRENCY.test(op.currency), 'WEALTH_CURRENCY_INVALID')
  let fx = ONE
  if (op.currency !== 'EUR') fx = decimal(op.fx ?? '', { positive: true, code: 'WEALTH_FX_REQUIRED' }) // never an implicit rate
  else requireThat(op.fx === undefined || op.fx === null || op.fx === '1', 'WEALTH_FX_INVALID')
  return { quantity, price, fx, value: valueCents(quantity, price, fx) }
}
const opValue = (op, extra) => ({ type: op.type, date: op.date, quantity: op.quantity, price: op.price, currency: op.currency,
  fx: op.currency === 'EUR' ? null : op.fx, ...extra })

// ---- wealth.setup · one structural account (empty, no balance) ----
async function setup(meta, command, clock, reader) {
  record(command, ['id', 'action', 'role', 'accountId', 'label', 'openingDate'])
  requireThat(Object.hasOwn(SETUP_ROLES, command.role), 'WEALTH_SETUP_INVALID')
  const old = await rec(reader, 'p5-setup', command.role)
  requireThat(!old, 'WEALTH_SETUP_EXISTS')
  const id = identifier(command.accountId)
  const existing = await account(reader, id)
  let aggregate = null
  if (existing) requireThat(existing.class === SETUP_ROLES[command.role], 'WEALTH_SETUP_INVALID')
  else {
    civilDate(command.openingDate)
    aggregate = await planCommand(meta, { id: identifier(command.id), action: 'account', account: { id, class: SETUP_ROLES[command.role],
      monetary: false, currency: 'EUR', openingDate: command.openingDate, label: safeText(command.label, true) } }, clock, reader)
  }
  return finish(meta, command, clock, aggregate, [put(command, clock, 'p5-setup', command.role, 1, 'active', { accountId: id })], { accountId: id })
}

// ---- M2/M3 · trade: buy or sell, of an instrument or of a share of an asset ----
async function trade(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion', 'op', 'create', 'confirmed', 'equityId'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  conflict(pos, command.expectedVersion)
  const op = command.op
  record(op, ['type', 'date', 'quantity', 'price', 'currency', 'fx', 'amount', 'fee', 'tax', 'settlementId', 'feeAccountId', 'reason'])
  requireThat(['buy', 'sell'].includes(op.type), 'POSITION_OP_INVALID')
  civilDate(op.date)
  const p = priceOf(op)
  const amount = cents(op.amount, { positive: true })
  requireThat(amount === p.value, 'WEALTH_PREVIEW_CHANGED') // the EUR value the person confirmed, recomputed here
  const fee = cents(op.fee ?? '0', { nonnegative: true })
  const tax = cents(op.tax ?? '0', { nonnegative: true })
  const settle = await cash(reader, op.settlementId)
  const reason = safeText(op.reason ?? '')
  let created = null, value = pos?.value
  if (!pos) {
    requireThat(op.type === 'buy' && command.create, 'POSITION_NOT_FOUND')
    const c = command.create
    record(c, ['class', 'type', 'label', 'broker', 'ticker', 'isin', 'currency', 'share'])
    requireThat(c.class === 'instrument' ? INSTRUMENT_TYPES.includes(c.type) : c.class === 'asset' && ASSET_CLASSES.includes(c.type), 'WEALTH_POSITION_INVALID')
    requireThat(c.currency === op.currency, 'WEALTH_CURRENCY_INVALID')
    if (c.class === 'asset') requireThat(p.quantity <= ONE, 'WEALTH_SHARE_INVALID')
    created = { id: `p5.${pid}`, class: 'asset', monetary: false, currency: 'EUR', openingDate: op.date, label: safeText(c.label, true) }
    requireThat(!await account(reader, created.id), 'DUPLICATE_ACCOUNT')
    value = { class: c.class, type: c.type, label: c.label, broker: safeText(c.broker ?? ''), ticker: safeText(c.ticker ?? ''),
      isin: safeText(c.isin ?? ''), currency: c.currency, accountId: created.id, settlementId: settle.id, ops: 0, origin: 'trade' }
  } else requireThat(command.create === undefined && pos.state === 'active', 'POSITION_NOT_AVAILABLE')
  const state = await positionState(reader, pid, pos)
  if (value.class === 'asset' && op.type === 'buy') requireThat(state.qty + p.quantity <= ONE, 'WEALTH_SHARE_INVALID')
  const n = (value.ops ?? 0) + 1
  requireThat(n <= MAX_OPS, 'WEALTH_LIMIT')
  const stored = opValue(op, { amount: amount.toString(), fee: fee.toString(), tax: tax.toString(), settlementId: settle.id })
  const { release } = step(state, stored) // quantity, order and shape checks of the position (never a negative quantity)
  let event
  if (op.type === 'buy') {
    requireThat(tax === 0n, 'POSITION_OP_INVALID')
    const feeId = fee > 0n ? (await ofClass(reader, op.feeAccountId, 'expense')).id : null
    event = { kind: 'investmentPurchase', date: op.date, reason: reason || `Acquisto ${value.label}`,
      postings: [entry(settle.id, -(amount + fee)), entry(value.accountId, amount), ...(fee > 0n ? [entry(feeId, fee)] : [])] }
  } else {
    // The released cost and overlay the person saw (D68-like): a concurrent operation changes them → new preview.
    record(command.confirmed, ['cost', 'overlay'])
    requireThat(command.confirmed.cost === release.cost.toString() && command.confirmed.overlay === release.overlay.toString(), 'WEALTH_PREVIEW_CHANGED')
    const net = amount - fee - tax
    requireThat(net > 0n, 'WEALTH_SALE_NOT_POSITIVE')
    // Realized gross = R − released cost (D111). The released overlay moves from equity (where the valuation put it) to the
    // result: PN changes only by fee and tax when the sale price equals the last value.
    const result = amount - release.cost
    const lines = [entry(settle.id, net), entry(value.accountId, -(release.cost + release.overlay))]
    if (release.overlay !== 0n) lines.push(entry((await ofClass(reader, command.equityId, 'equity')).id, release.overlay))
    if (result > 0n) lines.push(entry(await structural(reader, 'gains'), -result))
    if (result < 0n) lines.push(entry(await structural(reader, 'losses'), -result))
    if (fee > 0n) lines.push(entry((await ofClass(reader, op.feeAccountId, 'expense')).id, fee))
    if (tax > 0n) lines.push(entry(await structural(reader, 'taxes'), tax))
    event = { kind: 'sale', date: op.date, reason: reason || `Vendita ${value.label}`, postings: merge(lines) }
    stored.release = { cost: release.cost.toString(), overlay: release.overlay.toString() }
  }
  const aggregate = await post(meta, command, clock, reader, event, created)
  stored.eventId = identifier(command.id)
  return finish(meta, command, clock, aggregate, [
    put(command, clock, 'p5-position', pid, (pos?.version ?? 0) + 1, 'active', { ...value, ops: n }),
    put(command, clock, 'p5-op', `${pid}:${n}`, 1, 'active', stored)], { positionId: pid, op: n })
}
// Two lines on the same account (e.g. a loss and a fee on one category) are summed: the core wants distinct accounts.
function merge(lines) {
  const m = new Map()
  for (const l of lines) m.set(l.accountId, (m.get(l.accountId) ?? 0n) + BigInt(l.minor))
  return [...m].filter(([, v]) => v !== 0n).map(([accountId, v]) => entry(accountId, v))
}

// ---- M2 · legacy position: an asset account already in the ledger, enriched with quantity and (known or not) cost ----
async function adopt(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'accountId', 'date', 'quantity', 'cost', 'create'])
  const pid = identifier(command.positionId)
  requireThat(!await rec(reader, 'p5-position', pid), 'WEALTH_VERSION_CONFLICT')
  const a = await account(reader, command.accountId)
  requireThat(a && a.class === 'asset' && !a.monetary, 'ACCOUNT_NOT_AVAILABLE')
  const mapped = await rec(reader, 'p5-account', a.id)
  requireThat(!mapped, 'WEALTH_ACCOUNT_MAPPED') // D117: one economic identity per account
  civilDate(command.date)
  requireThat(command.date <= clock.today, 'FUTURE_EVENT')
  const c = command.create
  record(c, ['class', 'type', 'label', 'broker', 'ticker', 'isin', 'currency'])
  requireThat(c.class === 'instrument' ? INSTRUMENT_TYPES.includes(c.type) : c.class === 'asset' && ASSET_CLASSES.includes(c.type), 'WEALTH_POSITION_INVALID')
  const q = decimal(command.quantity, { positive: true, code: 'WEALTH_QUANTITY_INVALID' })
  if (c.class === 'asset') requireThat(q <= ONE, 'WEALTH_SHARE_INVALID')
  const cost = command.cost === null ? null : cents(command.cost, { nonnegative: true })
  const carrying = await balance(reader, a.id)
  requireThat(carrying >= 0n, 'WEALTH_POSITION_INVALID')
  const stored = { type: 'adopt', date: command.date, quantity: command.quantity, amount: carrying.toString(), cost: cost === null ? null : cost.toString(), eventId: null }
  step(emptyPosition(), stored)
  const value = { class: c.class, type: c.type, label: safeText(c.label, true), broker: safeText(c.broker ?? ''), ticker: safeText(c.ticker ?? ''),
    isin: safeText(c.isin ?? ''), currency: CURRENCY.test(c.currency) ? c.currency : 'EUR', accountId: a.id, settlementId: null, ops: 1, origin: 'legacy' }
  return finish(meta, command, clock, null, [put(command, clock, 'p5-position', pid, 1, 'active', value),
    put(command, clock, 'p5-op', `${pid}:1`, 1, 'active', stored), put(command, clock, 'p5-account', a.id, 1, 'active', { positionId: pid })], { positionId: pid })
}

// ---- M2/M3 · valuation: a dated manual price (and FX), confirmed: the carrying amount becomes the new value ----
async function value(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion', 'op', 'equityId', 'confirmed'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  requireThat(pos && pos.state === 'active', 'POSITION_NOT_FOUND')
  conflict(pos, command.expectedVersion)
  const op = command.op
  record(op, ['date', 'price', 'currency', 'fx', 'amount', 'source', 'reason'])
  civilDate(op.date)
  requireThat(op.date <= clock.today, 'FUTURE_EVENT') // never a price of the future (D110)
  const state = await positionState(reader, pid, pos)
  const p = priceOf({ ...op, quantity: decimalText(state.qty > 0n ? state.qty : 1n) })
  const amount = cents(op.amount, { nonnegative: true })
  requireThat(amount === p.value, 'WEALTH_PREVIEW_CHANGED')
  const stored = { type: 'value', date: op.date, quantity: decimalText(state.qty), price: op.price, currency: op.currency,
    fx: op.currency === 'EUR' ? null : op.fx, amount: amount.toString(), source: safeText(op.source ?? 'manuale'), eventId: null }
  const { delta } = step(state, stored)
  record(command.confirmed, ['delta'])
  requireThat(command.confirmed.delta === delta.toString(), 'WEALTH_PREVIEW_CHANGED')
  let aggregate = null
  if (delta !== 0n) {
    const equity = (await ofClass(reader, command.equityId, 'equity')).id
    aggregate = await post(meta, command, clock, reader, { kind: 'valuation', date: op.date,
      reason: safeText(op.reason ?? '') || `Valutazione ${pos.value.label}`, postings: [entry(pos.value.accountId, delta), entry(equity, -delta)] })
    stored.eventId = identifier(command.id)
  }
  const n = pos.value.ops + 1
  return finish(meta, command, clock, aggregate, [put(command, clock, 'p5-position', pid, pos.version + 1, 'active', { ...pos.value, ops: n }),
    put(command, clock, 'p5-op', `${pid}:${n}`, 1, 'active', stored)], { positionId: pid, op: n, delta: delta.toString() })
}

// ---- M2 · income (dividend, coupon, interest of the position): gross, withheld tax, net credited ----
async function income(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion', 'op'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  requireThat(pos && pos.state === 'active', 'POSITION_NOT_FOUND')
  conflict(pos, command.expectedVersion)
  const op = command.op
  record(op, ['date', 'gross', 'tax', 'accountId', 'reason'])
  civilDate(op.date)
  const gross = cents(op.gross, { positive: true }), tax = cents(op.tax ?? '0', { nonnegative: true })
  requireThat(tax < gross, 'POSITION_OP_INVALID')
  const to = await cash(reader, op.accountId)
  const state = await positionState(reader, pid, pos)
  const stored = { type: 'income', date: op.date, amount: gross.toString(), tax: tax.toString(), accountId: to.id }
  step(state, stored)
  const lines = [entry(to.id, gross - tax), entry(await structural(reader, 'income'), -gross), ...(tax > 0n ? [entry(await structural(reader, 'taxes'), tax)] : [])]
  const aggregate = await post(meta, command, clock, reader, { kind: 'dividend', date: op.date, reason: safeText(op.reason ?? '') || `Proventi ${pos.value.label}`, postings: lines })
  stored.eventId = identifier(command.id)
  const n = pos.value.ops + 1
  return finish(meta, command, clock, aggregate, [put(command, clock, 'p5-position', pid, pos.version + 1, 'active', { ...pos.value, ops: n }),
    put(command, clock, 'p5-op', `${pid}:${n}`, 1, 'active', stored)], { positionId: pid, op: n })
}

// ---- metadata of a position (no economic effect), target allocation, archive, movement links ----
async function position(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion', 'value'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  requireThat(pos, 'POSITION_NOT_FOUND')
  conflict(pos, command.expectedVersion)
  record(command.value, ['label', 'broker', 'ticker', 'isin', 'note'])
  const v = Object.fromEntries(Object.entries(command.value).map(([k, x]) => [k, safeText(x, k === 'label')]))
  return finish(meta, command, clock, null, [put(command, clock, 'p5-position', pid, pos.version + 1, pos.state, { ...pos.value, ...v })], {})
}
async function target(meta, command, clock, reader) {
  record(command, ['id', 'action', 'expectedVersion', 'lines'])
  const old = await rec(reader, 'p5-target', 'portfolio')
  conflict(old, command.expectedVersion)
  requireThat(Array.isArray(command.lines) && command.lines.length <= INSTRUMENT_TYPES.length, 'WEALTH_TARGET_INVALID')
  let total = 0
  const seen = new Set()
  for (const l of command.lines) {
    record(l, ['key', 'bp'])
    requireThat(INSTRUMENT_TYPES.includes(l.key) && !seen.has(l.key) && Number.isSafeInteger(l.bp) && l.bp >= 0 && l.bp <= 10000, 'WEALTH_TARGET_INVALID')
    seen.add(l.key); total += l.bp
  }
  requireThat(total <= 10000, 'WEALTH_TARGET_INVALID') // below 100%: the rest is shown as not assigned
  return finish(meta, command, clock, null, [put(command, clock, 'p5-target', 'portfolio', (old?.version ?? 0) + 1, 'active', { lines: command.lines })], {})
}
async function archive(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  requireThat(pos && pos.state === 'active', 'POSITION_NOT_FOUND')
  conflict(pos, command.expectedVersion)
  const s = await positionState(reader, pid, pos)
  requireThat(s.qty === 0n && await balance(reader, pos.value.accountId) === 0n, 'POSITION_NOT_EMPTY') // archiving is not selling
  return finish(meta, command, clock, null, [put(command, clock, 'p5-position', pid, pos.version + 1, 'archived', pos.value)], {})
}
async function link(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'eventId', 'role', 'remove'])
  const pid = identifier(command.positionId)
  requireThat(await rec(reader, 'p5-position', pid), 'POSITION_NOT_FOUND')
  const e = await reader.getEvent(identifier(command.eventId))
  requireThat(e && ['expense', 'income', 'cardPurchase'].includes(e.kind), 'WEALTH_LINK_INVALID')
  requireThat(['income', 'cost'].includes(command.role), 'WEALTH_LINK_INVALID')
  const old = await rec(reader, 'p5-link', e.id)
  if (command.remove === true) requireThat(old?.state === 'active' && old.value.positionId === pid, 'WEALTH_LINK_INVALID')
  else requireThat(!old || old.state !== 'active', 'WEALTH_LINK_EXISTS') // one asset per movement: never counted twice
  return finish(meta, command, clock, null, [put(command, clock, 'p5-link', e.id, (old?.version ?? 0) + 1, command.remove === true ? 'removed' : 'active',
    { positionId: pid, role: command.role })], {})
}

// ---- M3 · asset: an asset already owned (opening) or bought now (acquisition), for the share owned ----
async function asset(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'mode', 'create', 'date', 'share', 'wholeValue', 'amount', 'costs', 'settlementId', 'costAccountId', 'equityId', 'reason'])
  const pid = identifier(command.positionId)
  requireThat(!await rec(reader, 'p5-position', pid), 'WEALTH_VERSION_CONFLICT')
  const c = command.create
  record(c, ['type', 'label', 'note'])
  requireThat(ASSET_CLASSES.includes(c.type), 'WEALTH_POSITION_INVALID')
  civilDate(command.date)
  const share = decimal(command.share, { positive: true, code: 'WEALTH_SHARE_INVALID' })
  requireThat(share <= ONE, 'WEALTH_SHARE_INVALID')
  const whole = cents(command.wholeValue, { positive: true })
  const amount = cents(command.amount, { positive: true })
  requireThat(amount === shareOf(whole, share), 'WEALTH_PREVIEW_CHANGED') // personal value = whole × share, once
  const created = { id: `p5.${pid}`, class: 'asset', monetary: false, currency: 'EUR', openingDate: command.date, label: safeText(c.label, true) }
  requireThat(!await account(reader, created.id), 'DUPLICATE_ACCOUNT')
  const reason = safeText(command.reason ?? '')
  let event, stored
  const price = decimalText(whole * ONE / 100n) // whole value in EUR at scale 8 (cents → units)
  if (command.mode === 'open') {
    // Already owned: the base enters with its opening counterpart, never as a recent expense; cost unknown (D106).
    event = { kind: 'opening', date: command.date, reason: reason || `Apertura ${c.label}`,
      postings: [entry(created.id, amount), entry((await ofClass(reader, command.equityId, 'equity')).id, -amount)] }
    stored = { type: 'open', date: command.date, quantity: command.share, price, currency: 'EUR', amount: amount.toString(), cost: null }
  } else {
    requireThat(command.mode === 'acquire', 'WEALTH_ASSET_INVALID')
    const costs = cents(command.costs ?? '0', { nonnegative: true })
    const settle = await cash(reader, command.settlementId)
    const costId = costs > 0n ? (await ofClass(reader, command.costAccountId, 'expense')).id : null
    event = { kind: 'investmentPurchase', date: command.date, reason: reason || `Acquisto ${c.label}`,
      postings: [entry(settle.id, -(amount + costs)), entry(created.id, amount), ...(costs > 0n ? [entry(costId, costs)] : [])] }
    stored = { type: 'buy', date: command.date, quantity: command.share, price, currency: 'EUR', amount: amount.toString(), fee: costs.toString(), settlementId: settle.id }
  }
  step(emptyPosition(), stored)
  const aggregate = await post(meta, command, clock, reader, event, created)
  stored.eventId = identifier(command.id)
  const value = { class: 'asset', type: c.type, label: c.label, note: safeText(c.note ?? ''), currency: 'EUR', accountId: created.id,
    settlementId: command.settlementId ?? null, ops: 1, origin: command.mode === 'open' ? 'opening' : 'acquisition' }
  return finish(meta, command, clock, aggregate, [put(command, clock, 'p5-position', pid, 1, 'active', value),
    put(command, clock, 'p5-op', `${pid}:1`, 1, 'active', stored), put(command, clock, 'p5-account', created.id, 1, 'active', { positionId: pid })], { positionId: pid })
}
// Disposal without proceeds (scrapped, donated): the carrying amount leaves the perimeter against equity, tracked.
async function dispose(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion', 'date', 'equityId', 'reason', 'confirmed'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  requireThat(pos && pos.state === 'active', 'POSITION_NOT_FOUND')
  conflict(pos, command.expectedVersion)
  civilDate(command.date)
  const state = await positionState(reader, pid, pos)
  const stored = { type: 'dispose', date: command.date }
  step(state, stored)
  const carrying = await balance(reader, pos.value.accountId)
  record(command.confirmed, ['carrying'])
  requireThat(command.confirmed.carrying === carrying.toString() && carrying === state.carrying, 'WEALTH_PREVIEW_CHANGED')
  const reason = safeText(command.reason, true)
  let aggregate = null
  if (carrying !== 0n) aggregate = await post(meta, command, clock, reader, { kind: 'adjustment', date: command.date, reason,
    postings: [entry(pos.value.accountId, -carrying), entry((await ofClass(reader, command.equityId, 'equity')).id, carrying)] })
  stored.eventId = aggregate ? identifier(command.id) : null
  stored.amount = carrying.toString()
  const n = pos.value.ops + 1
  return finish(meta, command, clock, aggregate, [put(command, clock, 'p5-position', pid, pos.version + 1, 'active', { ...pos.value, ops: n }),
    put(command, clock, 'p5-op', `${pid}:${n}`, 1, 'active', stored)], { positionId: pid })
}

// ---- M4 · financing: identity, link to the liability of the ledger (or a pre-existing debt opened now), dated terms ----
function termsValue(t, today) {
  record(t, ['from', 'rate', 'rateType', 'cap', 'floor', 'taeg', 'm', 'n', 'firstDue', 'payment', 'cost', 'balloon', 'buyout', 'principal', 'start'])
  civilDate(t.from); civilDate(t.firstDue)
  requireThat(Object.hasOwn(FREQUENCIES, t.m) && Number.isSafeInteger(t.n) && t.n > 0 && t.n <= 1200, 'FINANCING_TERMS_INVALID')
  requireThat(['fixed', 'variable'].includes(t.rateType), 'FINANCING_TERMS_INVALID')
  const rate = decimal(t.rate, { nonnegative: true, code: 'FINANCING_TERMS_INVALID' })
  requireThat(rate < ONE, 'FINANCING_TERMS_INVALID')
  for (const k of ['cap', 'floor', 'taeg']) if (t[k] !== null && t[k] !== undefined) decimal(t[k], { nonnegative: true, code: 'FINANCING_TERMS_INVALID' })
  if (t.cap != null && t.floor != null) requireThat(decimal(t.floor) <= decimal(t.cap), 'FINANCING_TERMS_INVALID')
  requireThat(t.rateType === 'variable' || (t.cap == null && t.floor == null), 'FINANCING_TERMS_INVALID')
  for (const k of ['payment', 'cost', 'balloon', 'buyout', 'principal']) if (t[k] !== null && t[k] !== undefined) cents(t[k], { nonnegative: true })
  if (t.start != null) civilDate(t.start)
  void today
  return { ...t, cap: t.cap ?? null, floor: t.floor ?? null, taeg: t.taeg ?? null, payment: t.payment ?? null, cost: t.cost ?? '0',
    balloon: t.balloon ?? '0', buyout: t.buyout ?? null, principal: t.principal ?? null, start: t.start ?? null }
}
async function financing(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'value', 'terms', 'open', 'disburse'])
  const fid = identifier(command.financingId)
  const old = await rec(reader, 'p5-financing', fid)
  conflict(old, command.expectedVersion)
  const v = command.value
  record(v, ['nature', 'label', 'liabilityId', 'contractTotal', 'responsibility', 'assets', 'interestAccountId', 'costAccountId', 'lender', 'note'])
  requireThat(NATURES.includes(v.nature), 'FINANCING_INVALID')
  safeText(v.label, true)
  if (v.responsibility !== null && v.responsibility !== undefined) {
    const r = decimal(v.responsibility, { positive: true, code: 'FINANCING_INVALID' }); requireThat(r <= ONE, 'FINANCING_INVALID')
  }
  if (v.contractTotal != null) cents(v.contractTotal, { nonnegative: true })
  requireThat(Array.isArray(v.assets ?? []) && (v.assets ?? []).length <= 10, 'FINANCING_INVALID')
  // Assets guaranteed by the financing (D106, P05-B02): each with the explicit portion (0–1) of the financing's imputable
  // balance attributed to it, or null (unknown → equity N/D). The known portions never exceed the whole: one debt, once.
  const seen = new Set()
  let portions = 0n
  for (const a of v.assets ?? []) {
    record(a, ['positionId', 'portion'])
    const p = await rec(reader, 'p5-position', identifier(a.positionId))
    requireThat(p && p.value.class === 'asset' && !seen.has(a.positionId), 'FINANCING_INVALID')
    seen.add(a.positionId)
    if (a.portion !== null) { const x = decimal(a.portion, { positive: true, code: 'FINANCING_INVALID' }); requireThat(x <= ONE, 'FINANCING_INVALID'); portions += x }
  }
  requireThat(portions <= ONE, 'FINANCING_PORTIONS_EXCEED')
  for (const k of ['interestAccountId', 'costAccountId']) if (v[k]) await ofClass(reader, v[k], 'expense')
  let aggregate = null, liabilityId = v.liabilityId ?? null, disbursement = old?.value.disbursement ?? null
  const changes = []
  requireThat(!(command.open && command.disburse), 'FINANCING_INVALID')
  if (v.nature === 'leasing') requireThat(!liabilityId && !command.open && !command.disburse, 'FINANCING_LEASING_NOT_OWNED') // D106/D107 · § 8.3
  else if (command.disburse) {
    // C1 (core mandate): a NEW financing. One loanDisbursement event: cash + received, debt − contracted, the loan's own
    // costs + as expenses (received + costs = debt). Net worth changes only by the costs; the principal is never income.
    requireThat(!old && !liabilityId, 'FINANCING_INVALID')
    const d = command.disburse
    record(d, ['date', 'debt', 'costs', 'received', 'settlementId', 'costAccountId', 'reason'])
    civilDate(d.date)
    const debt = cents(d.debt, { positive: true }), costs = cents(d.costs ?? '0', { nonnegative: true }), received = cents(d.received, { positive: true })
    requireThat(received + costs === debt, 'DISBURSEMENT_INVALID')
    const settle = await cash(reader, d.settlementId)
    const costId = costs > 0n ? (d.costAccountId ? (await ofClass(reader, d.costAccountId, 'expense')).id : v.costAccountId ?? await structural(reader, 'costs')) : null
    const created = { id: `p5.${fid}`, class: 'liability', monetary: false, currency: 'EUR', openingDate: d.date, label: safeText(v.label, true) }
    requireThat(!await account(reader, created.id), 'DUPLICATE_ACCOUNT')
    aggregate = await post(meta, command, clock, reader, { kind: 'loanDisbursement', date: d.date, reason: safeText(d.reason ?? '') || `Erogazione ${v.label}`,
      postings: [entry(settle.id, received), entry(created.id, -debt), ...(costs > 0n ? [entry(costId, costs)] : [])] }, created)
    liabilityId = created.id
    disbursement = { eventId: identifier(command.id), date: d.date, debt: debt.toString(), received: received.toString(), costs: costs.toString(), settlementId: settle.id, costAccountId: costId }
  } else if (command.open) {
    // A debt that already existed before the book: opening of its imputable balance against equity (never an erogazione).
    requireThat(!old && !liabilityId, 'FINANCING_INVALID')
    record(command.open, ['date', 'balance', 'equityId'])
    civilDate(command.open.date)
    const b = cents(command.open.balance, { positive: true })
    const created = { id: `p5.${fid}`, class: 'liability', monetary: false, currency: 'EUR', openingDate: command.open.date, label: safeText(v.label, true) }
    requireThat(!await account(reader, created.id), 'DUPLICATE_ACCOUNT')
    aggregate = await post(meta, command, clock, reader, { kind: 'opening', date: command.open.date, reason: `Apertura ${v.label}`,
      postings: [entry(created.id, -b), entry((await ofClass(reader, command.open.equityId, 'equity')).id, b)] }, created)
    liabilityId = created.id
  } else if (liabilityId && (!old || old.value.liabilityId !== liabilityId)) {
    const a = await account(reader, liabilityId)
    requireThat(a && a.class === 'liability', 'ACCOUNT_NOT_AVAILABLE')
    requireThat(!(await reader.listExtra?.('cardContracts') ?? []).some(c => c.liability === liabilityId), 'FINANCING_INVALID') // a card is not a loan
    requireThat(!await rec(reader, 'p5-account', liabilityId), 'WEALTH_ACCOUNT_MAPPED') // D117
  }
  if (old) requireThat(!old.value.liabilityId || old.value.liabilityId === liabilityId, 'FINANCING_INVALID') // identity never moves
  if (liabilityId && (!old || !old.value.liabilityId)) changes.push(put(command, clock, 'p5-account', liabilityId, 1, 'active', { financingId: fid }))
  let termsVersion = old?.value.terms ?? 0
  if (command.terms) {
    requireThat(!old, 'FINANCING_INVALID') // later changes go through wealth.terms
    termsVersion = 1
    changes.push(put(command, clock, 'p5-terms', `${fid}:1`, 1, 'active', termsValue(command.terms, clock.today)))
  }
  changes.unshift(put(command, clock, 'p5-financing', fid, (old?.version ?? 0) + 1, 'active', { ...v, assets: v.assets ?? [], liabilityId,
    terms: termsVersion, installments: old?.value.installments ?? 0, ...(disbursement ? { disbursement } : {}),
    ...(old?.value.binding ? { binding: old.value.binding } : {}) }))
  return finish(meta, command, clock, aggregate, changes, { financingId: fid, liabilityId }, command.disburse ? ['p05-disbursement'] : [])
}
async function terms(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'terms'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f, 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  const t = termsValue(command.terms, clock.today)
  if (f.value.terms > 0) {
    const last = await rec(reader, 'p5-terms', `${fid}:${f.value.terms}`)
    requireThat(t.from > last.value.from, 'FINANCING_TERMS_ORDER') // future conditions only from their effective date
  }
  const v = f.value.terms + 1
  return finish(meta, command, clock, null, [put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, terms: v }),
    put(command, clock, 'p5-terms', `${fid}:${v}`, 1, 'active', t)], { financingId: fid, terms: v })
}
// The installment really paid (D113): cash −R, debt −principal, interest and costs as economic costs. One payment per
// due key (claim): a second payment of the same due is refused, never counted twice. Leasing: the fee is an expense.
async function installment(meta, command, clock, reader, live) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'dueKey', 'date', 'principal', 'interest', 'cost', 'settlementId', 'reason', 'occurrence'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active', 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  civilDate(command.date)
  // C4 + unified obligations (obligations.js): a due the bound recurrence represents (same date, obligation and payments)
  // is paid through the D77 decision of that occurrence (rule C4: the installment's cash outflow), which also allows
  // partial and further payments. Any other due — unbound, or bound with a conflict — is paid on the financing alone:
  // a due truly owed stays payable whatever happened to the binding. Commands recorded under the C4 rule (every due from
  // the binding's date on through the Radar) replay as they were.
  const inRange = Boolean(f.value.binding && command.dueKey !== null && command.dueKey >= f.value.binding.from)
  const reconciled = inRange ? await obligationsIn(reader, fid, f) : null
  const linkable = Boolean(reconciled?.keep.includes(command.dueKey))
  // F05-01a retest: a due whose occurrence was postponed to another day is the financing's at its contractual date; it is
  // paid on the financing, or through that occurrence (deciding it again at its key, as the Radar allows).
  const moved = Boolean(reconciled?.conflicts.some(c => c.date === command.dueKey && c.conflict === 'moved'))
  const linked = command.occurrence !== undefined
  requireThat(linkable === linked || moved || (reader.replaying && inRange === linked), 'INSTALLMENT_INVALID')
  const bound = linked
  const residue = command.dueKey !== null && !bound && await dueFree(reader, fid, f, command.dueKey)
  const principal = cents(command.principal, { nonnegative: true }), interest = cents(command.interest, { nonnegative: true }), cost = cents(command.cost ?? '0', { nonnegative: true })
  const total = principal + interest + cost
  requireThat(total > 0n, 'INSTALLMENT_INVALID')
  const settle = await cash(reader, command.settlementId)
  const lines = [entry(settle.id, -total)]
  if (f.value.nature === 'leasing') {
    requireThat(principal === 0n, 'FINANCING_LEASING_NOT_OWNED') // no principal of a debt that is not in the ledger
  } else {
    requireThat(f.value.liabilityId, 'FINANCING_LIABILITY_REQUIRED')
    const owed = -await balance(reader, f.value.liabilityId)
    requireThat(principal <= owed, 'INSTALLMENT_EXCEEDS_BALANCE') // never a negative principal balance
    if (principal > 0n) lines.push(entry(f.value.liabilityId, principal))
  }
  const interestId = interest > 0n ? (f.value.interestAccountId ?? await structural(reader, 'interest')) : null
  const costId = cost > 0n ? (f.value.costAccountId ?? await structural(reader, 'costs')) : null
  if (interest > 0n) lines.push(entry(interestId, interest))
  if (cost > 0n) lines.push(entry(costId, cost))
  const kind = f.value.nature === 'leasing' ? 'expense' : 'debtPayment'
  const aggregate = await post(meta, command, clock, reader, { kind, date: command.date,
    reason: safeText(command.reason ?? '') || `Rata ${f.value.label}`, postings: merge(lines) })
  const extra = []
  if (bound) {
    record(command.occurrence, ['difference', 'confirmed'])
    const decided = new Map()
    const id = identifier(command.id)
    await decideOccurrence({ recurrenceId: f.value.binding.recurrenceId, due: command.dueKey, decision: 'link', eventId: id,
      ...(command.occurrence.difference !== undefined ? { difference: command.occurrence.difference } : {}), confirmed: command.occurrence.confirmed },
    reader, async eventId => aggregate.events.find(e => e.id === eventId), decided, clock.today, true, live && !reader.replaying, true)
    for (const [k, value] of decided) { const i = k.indexOf('|'); aggregate.claims.push({ type: k.slice(0, i), key: k.slice(i + 1), value }) }
    extra.push('m3-radar', 'd77-association', 'p05-bind')
  }
  // A payment the C4 rule refused, or the residue a refund left on a paid due: older builds cannot replay either.
  if ((inRange && !bound) || residue) extra.push('p05-obligations')
  const n = f.value.installments + 1
  return finish(meta, command, clock, aggregate, [
    put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, installments: n }),
    put(command, clock, 'p5-installment', `${fid}:${n}`, 1, 'active', { type: 'installment', eventId: identifier(command.id), date: command.date,
      dueKey: command.dueKey, principal: principal.toString(), interest: interest.toString(), cost: cost.toString(), total: total.toString(), settlementId: settle.id,
      ...(bound ? { recurrenceId: f.value.binding.recurrenceId } : {}) })],
  { financingId: fid, installment: n }, extra)
}
// One payment per due (§ 8.4): the stable key financingId + due date of the financing's own schedule. A due whose
// payment was reversed (or whose verified movement was) can be paid again; otherwise it is already paid — unless a refund
// admitted on its movements left part of it owed (C4 retest: the net fact): that residue is paid like any other.
async function dueFree(reader, fid, f, dueKey) {
  civilDate(dueKey)
  let paid = false, refunded = 0n
  for (let i = 1; i <= f.value.installments; i++) {
    const row = await rec(reader, 'p5-installment', `${fid}:${i}`)
    if (row?.value.dueKey === dueKey && !await reader.getClaim('reversal', row.value.eventId)) {
      paid = true
      refunded += refundTotal(await reader.getClaim('refund-total', row.value.eventId))
    }
  }
  if (!paid) return false
  const due = refunded > 0n ? (await obligationsIn(reader, fid, f)).dues.find(d => d.date === dueKey) : null
  requireThat(due && due.expected !== null && due.paid < due.expected, 'INSTALLMENT_DUE_PAID')
  return true
}
// Extra repayment of principal (§ 8.2): cash and debt fall by the same amount, PN unchanged except its cost.
async function prepay(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'date', 'amount', 'cost', 'settlementId', 'reason'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active' && f.value.liabilityId, 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  civilDate(command.date)
  const amount = cents(command.amount, { positive: true }), cost = cents(command.cost ?? '0', { nonnegative: true })
  const owed = -await balance(reader, f.value.liabilityId)
  requireThat(amount <= owed, 'PREPAYMENT_EXCEEDS_BALANCE')
  // F05-02: an extinction leaves no future due. A bound financing's dues are those of its Radar recurrence (C4): the
  // early payoff is refused while that recurrence still has dues after the payoff date — the person ends it first (its
  // «fine» in the Radar), the plan is never rewritten or hidden here.
  if (amount === owed && f.value.binding) {
    const r = await reader.getExtra('records', 'recurrence:' + f.value.binding.recurrenceId)
    const end = !r || r.state !== 'active' ? '' : r.value.state === 'ended' ? r.value.endedOn : r.value.until
    requireThat(end !== null && end <= command.date, 'FINANCING_BOUND_PAYOFF')
  }
  const settle = await cash(reader, command.settlementId)
  const lines = [entry(settle.id, -(amount + cost)), entry(f.value.liabilityId, amount)]
  if (cost > 0n) lines.push(entry(f.value.costAccountId ?? await structural(reader, 'costs'), cost))
  const aggregate = await post(meta, command, clock, reader, { kind: 'debtPayment', date: command.date,
    reason: safeText(command.reason ?? '') || `Rimborso anticipato ${f.value.label}`, postings: lines })
  const n = f.value.installments + 1
  return finish(meta, command, clock, aggregate, [put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, installments: n }),
    put(command, clock, 'p5-installment', `${fid}:${n}`, 1, 'active', { type: 'prepayment', eventId: identifier(command.id), date: command.date, dueKey: null,
      principal: amount.toString(), interest: '0', cost: cost.toString(), total: (amount + cost).toString(), settlementId: settle.id })], { financingId: fid, installment: n })
}
// A payment already in the ledger whose principal share is not known (D06): the due is paid in cash terms, the split is
// «in verifica» (no principal or interest fabricated; the debt is not reduced until the payment is aligned).
async function verify(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'eventId', 'dueKey'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active', 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  const e = await reader.getEvent(identifier(command.eventId))
  requireThat(e && ['expense', 'transfer', 'cardPurchase', 'debtPayment'].includes(e.kind) && !await reader.getClaim('reversal', e.id), 'INSTALLMENT_INVALID')
  requireThat(!await reader.getClaim('p5-event', e.id), 'INSTALLMENT_EVENT_LINKED') // one installment per movement
  const residue = command.dueKey !== null && await dueFree(reader, fid, f, command.dueKey)
  const out = e.postings.filter(l => BigInt(l.minor) < 0n).reduce((t, l) => t - BigInt(l.minor), 0n)
  const claims = [{ type: 'p5-event', key: e.id, value: fid }]
  const n = f.value.installments + 1
  return finish(meta, command, clock, { claims }, [put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, installments: n }),
    put(command, clock, 'p5-installment', `${fid}:${n}`, 1, 'verify', { type: 'verify', eventId: e.id, date: e.date, dueKey: command.dueKey,
      principal: null, interest: null, cost: null, total: out.toString(), settlementId: null })], { financingId: fid, installment: n }, residue ? ['p05-obligations'] : [])
}
// ---- core mandate · several core steps in ONE command ----
// Each step (account, post, correct) is planned by the core on the reader as the steps before left it (accounts, events,
// balances, claims); the journal counts one entry (as the Phase 03 import does). One transaction, one audit, all or nothing.
function chain(meta, reader) {
  const accounts = new Map(), events = new Map(), balances = new Map(), claims = new Map()
  let m = meta
  const view = { ...reader, p05: true,
    getEvent: async id => events.get(id) ?? await reader.getEvent(id),
    getAccounts: async ids => { const rows = new Map(await reader.getAccounts(ids.filter(id => !accounts.has(id)))); for (const id of ids) if (accounts.has(id)) rows.set(id, accounts.get(id)); return rows },
    getBalances: async ids => { const rows = new Map(await reader.getBalances(ids)); for (const id of ids) if (balances.has(id)) rows.set(id, balances.get(id)); return rows },
    getClaim: async (type, key) => claims.has(type + '|' + key) ? claims.get(type + '|' + key).value : reader.getClaim(type, key),
    listEvents: async () => [...await reader.listEvents(), ...events.values()] }
  const created = [], posted = []
  return { view,
    async step(command, clock) {
      const c = await planCommand(m, command, clock, view)
      if (c.account) { accounts.set(c.account.id, c.account); created.push(c.account) }
      for (const e of c.events) { events.set(e.id, e); posted.push(e) }
      for (const [k, v] of c.balances) balances.set(k, v)
      for (const x of c.claims) claims.set(x.type + '|' + x.key, x)
      m = { ...c.next, entries: meta.entries }
      return c
    },
    claim(row) { claims.set(row.type + '|' + row.key, row) },
    aggregate() { return { next: { ...m, entries: meta.entries + 1 }, events: posted, account: null, accounts: created, balances, claims: [...claims.values()], audit: { result: { eventIds: posted.map(e => e.id) } } } }
  }
}
const classesOf = async (reader, postings) => { const rows = await reader.getAccounts([...new Set(postings.map(l => l.accountId))]); return id => rows.get(id) }

// ---- C1 · reversal of a disbursement (domain workflow) ----
// Allowed only while the debt has had no repayment at all: every installment of the financing reversed and the debt still
// exactly the amount disbursed. Otherwise the repayments are reversed first (each a traceable correction of its own).
async function cancel(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'date', 'reason'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active' && f.value.disbursement, 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  const d = f.value.disbursement
  for (let i = 1; i <= f.value.installments; i++) {
    const row = await rec(reader, 'p5-installment', `${fid}:${i}`)
    requireThat(!row || row.state === 'aligned' || await reader.getClaim('reversal', row.value.eventId), 'DISBURSEMENT_HAS_REPAYMENTS')
  }
  requireThat(-await balance(reader, f.value.liabilityId) === BigInt(d.debt), 'DISBURSEMENT_HAS_REPAYMENTS')
  civilDate(command.date)
  const c = chain(meta, reader)
  await c.step({ id: identifier(command.id), action: 'correct', originalId: d.eventId, reversalId: identifier(command.id), replacement: null,
    date: command.date, reason: safeText(command.reason, true) }, clock)
  return finish(meta, command, clock, c.aggregate(), [put(command, clock, 'p5-financing', fid, f.version + 1, 'cancelled', { ...f.value, cancelled: { eventId: command.id, date: command.date } })],
    { financingId: fid }, ['p05-disbursement'])
}

// ---- C2 · alignment: a generic expense already recorded becomes the split installment it was ----
// Core typed correction (journal.js): the expense is reversed on its own date and replaced, same date and same cash, by a
// debtPayment (principal → debt, interest and costs → their accounts). No new outflow; the debt falls by the principal;
// the effective spending is the interest and costs. Never on a movement another contract holds: card, hold,
// reconciliation, refund, reclassification, D77 due, asset link (or a closed period: CLOSED_ORIGINAL in the core).
async function align(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'eventId', 'dueKey', 'principal', 'interest', 'cost', 'reason'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active' && f.value.nature !== 'leasing' && f.value.liabilityId, 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  const e = await reader.getEvent(identifier(command.eventId))
  requireThat(e && e.kind === 'expense' && !await reader.getClaim('reversal', e.id), 'ALIGN_INVALID')
  const refunds = await reader.getClaim('refund-total', e.id)
  requireThat(!await reader.getClaim('card-event', e.id) && !(refunds && Object.keys(refunds).length) && !await reader.getClaim('reclassification', e.id) &&
    !await reader.getClaim('occurrence-event', e.id) && (await rec(reader, 'p5-link', e.id))?.state !== 'active' &&
    !(await reader.listExtra?.('reconciliations') ?? []).some(r => r.eventId === e.id), 'ALIGN_NOT_ALLOWED')
  // The payment «in verifica» of this financing (D128) is the one being aligned: it keeps its due, now split.
  const linked = await reader.getClaim('p5-event', e.id)
  requireThat(!linked || linked === fid, 'INSTALLMENT_EVENT_LINKED')
  let verifyRow = null
  if (linked) for (let i = 1; i <= f.value.installments; i++) {
    const row = await rec(reader, 'p5-installment', `${fid}:${i}`)
    if (row?.state === 'verify' && row.value.eventId === e.id) verifyRow = row
  }
  const dueKey = verifyRow ? verifyRow.value.dueKey : command.dueKey
  requireThat(!(f.value.binding && dueKey !== null && dueKey >= f.value.binding.from), 'ALIGN_BOUND_DUE') // a bound due is paid through D77 (C4)
  const residue = !verifyRow && dueKey !== null && await dueFree(reader, fid, f, dueKey)
  const principal = cents(command.principal, { positive: true }), interest = cents(command.interest, { nonnegative: true }), cost = cents(command.cost ?? '0', { nonnegative: true })
  const of = await classesOf(reader, e.postings)
  const money = e.postings.filter(l => of(l.accountId)?.monetary)
  const out = -money.reduce((t, l) => t + BigInt(l.minor), 0n)
  requireThat(principal + interest + cost === out, 'ALIGN_TOTAL_MISMATCH') // one installment, the whole outflow, nothing more
  requireThat(principal <= -await balance(reader, f.value.liabilityId), 'INSTALLMENT_EXCEEDS_BALANCE')
  const lines = [...money.map(l => ({ ...l })), entry(f.value.liabilityId, principal)]
  if (interest > 0n) lines.push(entry(f.value.interestAccountId ?? await structural(reader, 'interest'), interest))
  if (cost > 0n) lines.push(entry(f.value.costAccountId ?? await structural(reader, 'costs'), cost))
  const id = identifier(command.id)
  const reason = safeText(command.reason ?? '') || `Allineamento rata ${f.value.label}`
  const c = chain(meta, reader)
  await c.step({ id, action: 'correct', originalId: e.id, reversalId: identifier(id + '.r'), date: e.date, reason,
    replacement: { id, kind: 'debtPayment', date: e.date, reason, postings: merge(lines) } }, clock)
  c.claim({ type: 'p5-event', key: id, value: fid })
  const n = f.value.installments + 1
  const changes = [put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, installments: n }),
    put(command, clock, 'p5-installment', `${fid}:${n}`, 1, 'active', { type: 'installment', eventId: id, date: e.date, dueKey,
      principal: principal.toString(), interest: interest.toString(), cost: cost.toString(), total: out.toString(), settlementId: money[0]?.accountId ?? null, aligned: e.id })]
  if (verifyRow) changes.push({ store: 'records', row: { ...verifyRow, version: verifyRow.version + 1, state: 'aligned', commandId: id, updatedAt: clock.timestamp,
    value: { ...verifyRow.value, alignedBy: id } } })
  return finish(meta, command, clock, c.aggregate(), changes, { financingId: fid, installment: n }, ['p05-align', ...(residue ? ['p05-obligations'] : [])])
}

// ---- C3 · correction of an investment operation (D10, P05-P06) ----
// The chain of the position from the corrected operation on is recomputed in order (positions.step: a negative quantity
// at any date, an operation out of order or that no longer fits blocks it). Each operation whose ledger event changes is
// compensated on its own date (core reversal, domain workflow) and posted again corrected; an unchanged one keeps its
// event. The replaced operation records stay, marked void, with the new ones appended: nothing is rewritten in place,
// the replay of the command gives the same rows. Closed periods: refused by the core (PERIOD_CLOSED) until reopened.
const CORRECTABLE = ['buy', 'sell', 'value', 'income']
async function correct(meta, command, clock, reader) {
  record(command, ['id', 'action', 'positionId', 'expectedVersion', 'op', 'replacement', 'confirmed', 'reason', 'equityId', 'feeAccountId'])
  const pid = identifier(command.positionId)
  const pos = await rec(reader, 'p5-position', pid)
  requireThat(pos && pos.state === 'active', 'POSITION_NOT_FOUND')
  conflict(pos, command.expectedVersion)
  const reason = safeText(command.reason, true)
  const list = []
  for (let i = 1; i <= pos.value.ops; i++) {
    const row = await rec(reader, 'p5-op', `${pid}:${i}`)
    requireThat(row, 'WEALTH_RECORD_MISSING')
    if (row.state !== 'void') list.push({ n: i, row })
  }
  const at = list.findIndex(x => x.n === command.op)
  requireThat(at >= 0 && CORRECTABLE.includes(list[at].row.value.type), 'CORRECTION_INVALID')
  const target = correctedOp(list[at].row.value, command.replacement)
  let s = emptyPosition()
  for (const x of list.slice(0, at)) s = step(s, x.row.value).state
  const c = chain(meta, reader)
  const id = identifier(command.id)
  const changes = [], plan = []
  let n = pos.value.ops
  for (let k = at; k < list.length; k++) {
    const x = list[k], old = x.row.value
    const v = k === at ? target : { ...old }
    if (v.type === 'value') { requireThat(s.qty > 0n, 'POSITION_OP_INVALID'); v.quantity = decimalText(s.qty); v.amount = valueCents(s.qty, decimal(v.price), v.fx ? decimal(v.fx) : ONE).toString() }
    const original = old.eventId ? await reader.getEvent(old.eventId) : null
    const of = original ? await classesOf(reader, original.postings) : () => null
    const pick = (cls, filter = () => true) => original?.postings.find(l => of(l.accountId)?.class === cls && filter(l))?.accountId ?? null
    const before = s
    const r = step(s, v)
    let lines = null
    if (v.type === 'buy') {
      const fee = BigInt(v.fee ?? '0')
      const feeId = fee > 0n ? pick('expense') ?? (await ofClass(reader, command.feeAccountId, 'expense')).id : null
      lines = [entry(v.settlementId, -(BigInt(v.amount) + fee)), entry(pos.value.accountId, BigInt(v.amount)), ...(fee > 0n ? [entry(feeId, fee)] : [])]
    } else if (v.type === 'sell') {
      const amount = BigInt(v.amount), fee = BigInt(v.fee ?? '0'), tax = BigInt(v.tax ?? '0')
      requireThat(amount - fee - tax > 0n, 'WEALTH_SALE_NOT_POSITIVE')
      const setup = { gains: await structural(reader, 'gains'), taxes: tax > 0n ? await structural(reader, 'taxes') : null, losses: (await rec(reader, 'p5-setup', 'losses'))?.value.accountId ?? null }
      const result = amount - r.release.cost
      const lines0 = [entry(v.settlementId, amount - fee - tax), entry(pos.value.accountId, -(r.release.cost + r.release.overlay))]
      if (r.release.overlay !== 0n) lines0.push(entry(pick('equity') ?? (await ofClass(reader, command.equityId, 'equity')).id, r.release.overlay))
      if (result > 0n) lines0.push(entry(setup.gains, -result))
      if (result < 0n) lines0.push(entry(setup.losses ?? await structural(reader, 'losses'), -result))
      if (fee > 0n) lines0.push(entry(pick('expense', l => ![setup.taxes, setup.losses].includes(l.accountId)) ?? (await ofClass(reader, command.feeAccountId, 'expense')).id, fee))
      if (tax > 0n) lines0.push(entry(setup.taxes, tax))
      lines = merge(lines0)
      v.release = { cost: r.release.cost.toString(), overlay: r.release.overlay.toString() }
    } else if (v.type === 'value') {
      lines = r.delta !== 0n ? [entry(pos.value.accountId, r.delta), entry(pick('equity') ?? (await ofClass(reader, command.equityId, 'equity')).id, -r.delta)] : null
    } else if (v.type === 'income') {
      const gross = BigInt(v.amount), tax = BigInt(v.tax ?? '0')
      lines = [entry(v.accountId, gross - tax), entry(await structural(reader, 'income'), -gross), ...(tax > 0n ? [entry(await structural(reader, 'taxes'), tax)] : [])]
    } else if (v.type === 'dispose') {
      v.amount = before.carrying.toString()
      lines = before.carrying !== 0n ? [entry(pos.value.accountId, -before.carrying), entry(pick('equity') ?? (await ofClass(reader, command.equityId, 'equity')).id, before.carrying)] : null
    } else requireThat(false, 'CORRECTION_INVALID')
    s = r.state
    const same = original ? lines !== null && original.date === v.date && canonical(sorted(original.postings)) === canonical(sorted(lines)) : lines === null
    plan.push({ x, v, original, lines, same })
  }
  // Compensation first (each on its own date), then the corrected events in their order.
  for (const p of plan) if (!p.same && p.original) await c.step({ id, action: 'correct', originalId: p.original.id, reversalId: identifier(`${id}.r${p.x.n}`),
    replacement: null, date: p.original.date, reason }, clock)
  for (const p of plan) {
    if (p.same) { p.v.eventId = p.original?.id ?? null; continue }
    if (p.lines === null) { p.v.eventId = null; continue }
    const eid = identifier(`${id}.e${p.x.n}`)
    const kinds = { buy: 'investmentPurchase', sell: 'sale', value: 'valuation', income: 'dividend', dispose: 'adjustment' }
    await c.step({ id, action: 'post', event: { id: eid, kind: kinds[p.v.type], date: p.v.date, reason: `${reason} · ${pos.value.label}`, postings: p.lines } }, clock)
    p.v.eventId = eid
  }
  for (const p of plan) {
    changes.push({ store: 'records', row: { ...p.x.row, version: p.x.row.version + 1, state: 'void', commandId: id, updatedAt: clock.timestamp, value: { ...p.x.row.value, voidedBy: id } } })
    n += 1
    changes.push(put(command, clock, 'p5-op', `${pid}:${n}`, 1, 'active', { ...p.v, corrects: p.x.n }))
  }
  requireThat(n <= MAX_OPS, 'WEALTH_LIMIT')
  // The figures the person confirmed (preview) are those of the recomputed chain, checked again here.
  const res = results(s)
  record(command.confirmed, ['quantity', 'carrying', 'realized'])
  requireThat(canonical(command.confirmed) === canonical({ quantity: decimalText(res.quantity), carrying: res.carrying.toString(), realized: res.realizedGross === null ? null : res.realizedGross.toString() }), 'WEALTH_PREVIEW_CHANGED')
  const aggregate = c.aggregate()
  requireThat((await c.view.getBalances([pos.value.accountId])).get(pos.value.accountId) === s.carrying, 'POSITION_LEDGER_MISMATCH')
  changes.unshift(put(command, clock, 'p5-position', pid, pos.version + 1, 'active', { ...pos.value, ops: n }))
  return finish(meta, command, clock, aggregate, changes, { positionId: pid, corrected: command.op }, ['p05-correct'])
}
const sorted = lines => lines.map(l => [l.accountId, String(l.minor)]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
// The corrected operation: the fields the person may change for its type; amounts recomputed from them (never typed).
export function correctedOp(old, replacement) {
  const allowed = { buy: ['date', 'quantity', 'price', 'fx', 'fee'], sell: ['date', 'quantity', 'price', 'fx', 'fee', 'tax'], value: ['date', 'price', 'fx'], income: ['date', 'amount', 'tax'] }[old.type]
  requireThat(allowed && replacement && typeof replacement === 'object' && Object.keys(replacement).length > 0, 'CORRECTION_INVALID')
  record(replacement, allowed)
  const v = { ...old, ...replacement }
  civilDate(v.date)
  if (v.type === 'buy' || v.type === 'sell') {
    const p = priceOf(v)
    v.amount = p.value.toString()
    cents(v.fee ?? '0', { nonnegative: true }); cents(v.tax ?? '0', { nonnegative: true })
  } else if (v.type === 'value') {
    decimal(v.price, { positive: true, code: 'WEALTH_PRICE_INVALID' })
    if (v.currency !== 'EUR') decimal(v.fx ?? '', { positive: true, code: 'WEALTH_FX_REQUIRED' })
  } else {
    const gross = cents(v.amount, { positive: true }), tax = cents(v.tax ?? '0', { nonnegative: true })
    requireThat(tax < gross, 'POSITION_OP_INVALID')
  }
  delete v.eventId; delete v.release; delete v.corrects
  return v
}

// C3 · the preview of a correction, with the command's own rules: the corrected operation (correctedOp), every later
// valuation at the quantity then held, the chain stepped from the start. The UI shows these figures and sends them as
// `confirmed`; the command recomputes them in its transaction (WEALTH_PREVIEW_CHANGED on any difference).
export function correctionResult(ops, n, replacement) {
  const list = ops.filter(o => o.state !== 'void')
  const at = list.findIndex(o => o.n === n)
  requireThat(at >= 0 && CORRECTABLE.includes(list[at].type), 'CORRECTION_INVALID')
  const target = correctedOp(list[at], replacement)
  let s = emptyPosition()
  for (const [k, old] of list.entries()) {
    const v = k === at ? target : { ...old }
    if (k >= at && v.type === 'value') { requireThat(s.qty > 0n, 'POSITION_OP_INVALID'); v.quantity = decimalText(s.qty); v.amount = valueCents(s.qty, decimal(v.price), v.fx ? decimal(v.fx) : ONE).toString() }
    s = step(s, v).state
  }
  const res = results(s)
  return { quantity: res.quantity, carrying: res.carrying, cost: res.cost, realized: res.realizedGross, operation: target,
    confirmed: { quantity: decimalText(res.quantity), carrying: res.carrying.toString(), realized: res.realizedGross === null ? null : res.realizedGross.toString() } }
}

// ---- C4 · binding of a financing to an existing Radar recurrence (explicit, never inferred) ----
// From `from` on, the financing's dues are the recurrence's: one commitment in Radar, Piano, simulations and calendar;
// its installments pay the recurrence's dues through D77 decisions with rule C4. The person chooses the recurrence: two
// obligations with the same amount or description are never assumed to be the same installment.
async function bind(meta, command, clock, reader, live) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'recurrenceId', 'from'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active', 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  requireThat(!f.value.binding, 'FINANCING_BIND_EXISTS')
  const rid = identifier(command.recurrenceId)
  const r = await reader.getExtra('records', 'recurrence:' + rid)
  requireThat(r && r.state === 'active' && !INCOME_DUE_KINDS.has(r.value.kind), 'FINANCING_BIND_INVALID')
  requireThat(!await reader.getClaim('p5-bind', rid), 'FINANCING_BIND_EXISTS') // one financing per recurrence
  civilDate(command.from)
  // No due of the financing's own calendar from `from` on may be paid already: it would become a second commitment.
  for (let i = 1; i <= f.value.installments; i++) {
    const row = await rec(reader, 'p5-installment', `${fid}:${i}`)
    requireThat(!row || row.value.dueKey === null || row.value.dueKey < command.from || row.state === 'aligned' || await reader.getClaim('reversal', row.value.eventId), 'FINANCING_BIND_PAID_DUES')
  }
  // F05-01c · versioned rule. The check below is the rule of a binding recorded from the unified obligations on (a live
  // command). A binding recorded before (the C4 rule of earlier builds, which did not check it) replays as it was
  // accepted then: a restore or a replay never refuses it after the fact. What such a binding does not represent is a
  // conflict of the read model (obligations.js), never a false forecast. Replay protection (D83) is unchanged: the
  // replayed result must still equal the stored one.
  const binding = { recurrenceId: rid, from: command.from }
  if (live && !reader.replaying) {
    // The recurrence must represent the financing's dues from `from` on: an occurrence on each contractual date, for the
    // due's amount (the final one apart: a balloon or the adjustment to the effective debt keeps it the financing's own), and no occurrence on any other day
    // up to the last due. Never inferred: refused, and the person aligns one plan or the other. A later change of either
    // keeps each due at its date (the read model reconciles, obligations.js).
    const o = await obligationsIn(reader, fid, { ...f, value: { ...f.value, binding } })
    const last = o.dues.at(-1)?.date ?? null
    requireThat(last !== null && last >= command.from && o.keep.length > 0, 'FINANCING_BIND_MISMATCH')
    const final = o.dues.filter(d => d.state !== 'extinguished').at(-1)?.date ?? null
    for (const c of o.conflicts) requireThat(c.conflict === 'amount' && c.date === final, 'FINANCING_BIND_MISMATCH')
    const dates = new Set(o.dues.map(d => d.date))
    for (const day of o.planDates(command.from, last)) requireThat(dates.has(day), 'FINANCING_BIND_MISMATCH')
  }
  return finish(meta, command, clock, { claims: [{ type: 'p5-bind', key: rid, value: fid }] },
    [put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, binding })], { financingId: fid }, ['p05-bind'])
}
// Unified obligations · the way out of a binding the person no longer wants (or that no longer matches): the plan's
// occurrences are the plan's again, the financing's dues its own. History stays: past decisions and installments are
// untouched, the binding is kept as ended on the day of the command. The recurrence stays claimed by this financing
// (claims are never deleted): to bind again, another plan is bound — or the plan is realigned while bound, which needs
// no command (the reconciliation follows the plans).
async function unbind(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active', 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  requireThat(f.value.binding, 'FINANCING_NOT_BOUND')
  const { binding, ...value } = f.value
  return finish(meta, command, clock, null, [put(command, clock, 'p5-financing', fid, f.version + 1, 'active',
    { ...value, unbound: [...(f.value.unbound ?? []), { ...binding, until: clock.today }] })], { financingId: fid }, ['p05-obligations'])
}
// The obligations of a financing as the command sees them in its transaction (the read model's rule, obligations.js):
// terms, installments (reversed or aligned ones excluded), effective debt, and the bound recurrence's occurrences.
async function obligationsIn(reader, fid, f) {
  const terms = []
  for (let v = 1; v <= f.value.terms; v++) { const t = await rec(reader, 'p5-terms', `${fid}:${v}`); if (t) terms.push(t.value) }
  const installments = []
  for (let i = 1; i <= f.value.installments; i++) {
    const row = await rec(reader, 'p5-installment', `${fid}:${i}`)
    if (row) installments.push({ n: i, state: row.state, ...row.value, reversed: row.state === 'aligned' || Boolean(await reader.getClaim('reversal', row.value.eventId)),
      refunded: refundTotal(await reader.getClaim('refund-total', row.value.eventId)) })
  }
  const owed = f.value.liabilityId ? -await balance(reader, f.value.liabilityId) : null
  const { dues } = contractDues({ f: { key: fid, state: f.state, value: f.value }, terms, installments, owed })
  const binding = f.value.binding ?? null
  const r = binding ? await reader.getExtra('records', 'recurrence:' + binding.recurrenceId) : null
  const plan = r ? { id: r.key, version: r.version, ...r.value, ...(r.state !== 'active' ? { retired: true, retiredOn: r.updatedAt.slice(0, 10) } : {}) } : null
  const versions = []
  if (r) for (let v = 1; v <= r.version; v++) { const row = await reader.getExtra('records', `recurrence-version:${r.key}:${v}`); if (row) versions.push(row) }
  const vs = plan ? versionsOf(plan, versions) : null
  const radar = new Map()
  if (plan) for (const d of dues) if (d.date >= binding.from) {
    const decision = await reader.getClaim('occurrence', `${plan.id}:${d.date}`) ?? null
    const reversed = new Set()
    for (const p of decision?.payments ?? (decision?.eventId ? [{ eventId: decision.eventId }] : [])) if (await reader.getClaim('reversal', p.eventId)) reversed.add(p.eventId)
    radar.set(d.date, occurrenceAt(plan, vs, decision, d.date, id => reversed.has(id)))
  }
  const out = reconcile(dues, binding, date => radar.get(date) ?? null)
  // The days the plan occurs on in [from, to] (every version in force on its own interval, D86).
  const planDates = (from, to) => {
    if (!plan) return []
    const days = new Set()
    vs.forEach((v, i) => {
      const start = i === 0 ? v.value.schedule.anchor : v.recordedOn
      const next = vs[i + 1]?.recordedOn ? addDays(vs[i + 1].recordedOn, -1) : to
      const lo = start > from ? start : from, hi = next < to ? next : to
      if (lo <= hi) for (const { due } of occurrences(v.value.schedule, lo, hi, { until: v.value.until ?? null, limit: Infinity })) if (occursOn(plan, vs, due) !== null) days.add(due)
    })
    return [...days].sort()
  }
  return { ...out, dues, planDates }
}

// ---- C5 · split of a legacy aggregate into new positions ----
// One assetReclassification event: the aggregate gives the parts, each new position takes its own (new ledger accounts,
// opened with the command). Net worth, liquidity, income and expenses unchanged; the remainder stays on the aggregate.
// Provenance in the position (origin split, from) and in the split record. Cost and history are never invented: unknown
// unless the person states them; the quantity is what the person holds.
async function split(meta, command, clock, reader) {
  record(command, ['id', 'action', 'sourceAccountId', 'parts', 'confirmed', 'reason'])
  const id = identifier(command.id)
  const src = await account(reader, command.sourceAccountId)
  requireThat(src && src.class === 'asset' && !src.monetary, 'ACCOUNT_NOT_AVAILABLE')
  requireThat(!await rec(reader, 'p5-account', src.id), 'WEALTH_ACCOUNT_MAPPED') // D117: an adopted account is already one position
  requireThat(Array.isArray(command.parts) && command.parts.length >= 1 && command.parts.length <= 10, 'SPLIT_INVALID')
  const available = await balance(reader, src.id)
  record(command.confirmed, ['balance'])
  requireThat(command.confirmed.balance === available.toString(), 'WEALTH_PREVIEW_CHANGED')
  const today = clock.today
  const c = chain(meta, reader)
  const seen = new Set(), lines = [], changes = []
  let total = 0n
  for (const part of command.parts) {
    record(part, ['positionId', 'create', 'amount', 'quantity', 'cost'])
    const pid = identifier(part.positionId)
    requireThat(!seen.has(pid) && !await rec(reader, 'p5-position', pid), 'WEALTH_VERSION_CONFLICT')
    seen.add(pid)
    const cr = part.create
    record(cr, ['class', 'type', 'label', 'broker', 'ticker', 'isin', 'currency'])
    requireThat(cr.class === 'instrument' ? INSTRUMENT_TYPES.includes(cr.type) : cr.class === 'asset' && ASSET_CLASSES.includes(cr.type), 'WEALTH_POSITION_INVALID')
    const amount = cents(part.amount, { positive: true })
    const q = decimal(part.quantity, { positive: true, code: 'WEALTH_QUANTITY_INVALID' })
    if (cr.class === 'asset') requireThat(q <= ONE, 'WEALTH_SHARE_INVALID')
    const cost = part.cost === null ? null : cents(part.cost, { nonnegative: true })
    total += amount
    const created = { id: `p5.${pid}`, class: 'asset', monetary: false, currency: 'EUR', openingDate: today, label: safeText(cr.label, true) }
    requireThat(!await account(reader, created.id), 'DUPLICATE_ACCOUNT')
    await c.step({ id, action: 'account', account: created }, clock)
    lines.push(entry(created.id, amount))
    const stored = { type: 'adopt', date: today, quantity: part.quantity, amount: amount.toString(), cost: cost === null ? null : cost.toString(), eventId: id, split: id }
    step(emptyPosition(), stored)
    changes.push(put(command, clock, 'p5-position', pid, 1, 'active', { class: cr.class, type: cr.type, label: cr.label, broker: safeText(cr.broker ?? ''),
      ticker: safeText(cr.ticker ?? ''), isin: safeText(cr.isin ?? ''), currency: CURRENCY.test(cr.currency ?? '') ? cr.currency : 'EUR', accountId: created.id,
      settlementId: null, ops: 1, origin: 'split', from: src.id }),
    put(command, clock, 'p5-op', `${pid}:1`, 1, 'active', stored), put(command, clock, 'p5-account', created.id, 1, 'active', { positionId: pid }))
  }
  requireThat(total <= available, 'SPLIT_EXCEEDS_SOURCE') // the aggregate's capacity: never more than it holds
  await c.step({ id, action: 'post', event: { id, kind: 'assetReclassification', date: today, reason: safeText(command.reason ?? '') || `Scomposizione ${src.label}`,
    postings: [entry(src.id, -total), ...lines] } }, clock)
  changes.push(put(command, clock, 'p5-split', id, 1, 'active', { sourceAccountId: src.id, date: today, total: total.toString(), before: available.toString(),
    parts: command.parts.map(p => ({ positionId: p.positionId, amount: p.amount })), eventId: id }))
  return finish(meta, command, clock, c.aggregate(), changes, { eventId: id, total: total.toString() }, ['p05-split'])
}

const HANDLERS = { 'wealth.setup': setup, 'wealth.trade': trade, 'wealth.adopt': adopt, 'wealth.value': value, 'wealth.income': income,
  'wealth.position': position, 'wealth.target': target, 'wealth.asset': asset, 'wealth.dispose': dispose, 'wealth.archive': archive,
  'wealth.link': link, 'wealth.financing': financing, 'wealth.terms': terms, 'wealth.installment': installment, 'wealth.prepay': prepay,
  'wealth.verify': verify, 'wealth.align': align, 'wealth.correct': correct, 'wealth.cancel': cancel, 'wealth.bind': bind, 'wealth.split': split,
  'wealth.unbind': unbind }
