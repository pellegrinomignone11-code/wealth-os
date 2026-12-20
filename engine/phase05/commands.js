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
import { decimal, decimalText, ONE, shareOf, valueCents } from './decimal.js'
import { emptyPosition, step } from './positions.js'
import { ASSET_CLASSES, INSTRUMENT_TYPES } from './wealth.js'
import { FREQUENCIES } from './amortization.js'

export const P05_ACTIONS = /* @__PURE__ */ new Set(['wealth.setup', 'wealth.trade', 'wealth.adopt', 'wealth.value', 'wealth.income',
  'wealth.position', 'wealth.target', 'wealth.asset', 'wealth.dispose', 'wealth.archive', 'wealth.link', 'wealth.financing',
  'wealth.terms', 'wealth.installment', 'wealth.prepay', 'wealth.verify', 'wealth.align', 'wealth.correct'])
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
function finish(meta, command, clock, aggregate, changes, result) {
  const next = aggregate?.next ?? { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  return { next, events: aggregate?.events ?? [], account: aggregate?.account ?? null, balances: aggregate?.balances ?? new Map(),
    claims: aggregate?.claims ?? [], changes, capabilities: ['p05-wealth'],
    audit: { sequence: next.entries, command, clock, result: { ...aggregate?.audit?.result, id: command.id, ...result } } }
}
// The canonical event, optionally on an account created by the same command (the core checks kind, balance, dates and
// closed periods; the account exists only if the event is accepted: one transaction).
async function post(meta, command, clock, reader, event, created = null) {
  const id = identifier(command.id)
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
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'value', 'terms', 'open'])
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
  let aggregate = null, liabilityId = v.liabilityId ?? null
  const changes = []
  if (v.nature === 'leasing') requireThat(!liabilityId && !command.open, 'FINANCING_LEASING_NOT_OWNED') // D106/D107 · § 8.3
  else if (command.open) {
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
    terms: termsVersion, installments: old?.value.installments ?? 0 }))
  return finish(meta, command, clock, aggregate, changes, { financingId: fid, liabilityId })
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
async function installment(meta, command, clock, reader) {
  record(command, ['id', 'action', 'financingId', 'expectedVersion', 'dueKey', 'date', 'principal', 'interest', 'cost', 'settlementId', 'reason'])
  const fid = identifier(command.financingId)
  const f = await rec(reader, 'p5-financing', fid)
  requireThat(f && f.state === 'active', 'FINANCING_NOT_FOUND')
  conflict(f, command.expectedVersion)
  civilDate(command.date)
  if (command.dueKey !== null) await dueFree(reader, fid, f, command.dueKey)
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
  const n = f.value.installments + 1
  return finish(meta, command, clock, aggregate, [
    put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, installments: n }),
    put(command, clock, 'p5-installment', `${fid}:${n}`, 1, 'active', { type: 'installment', eventId: identifier(command.id), date: command.date,
      dueKey: command.dueKey, principal: principal.toString(), interest: interest.toString(), cost: cost.toString(), total: total.toString(), settlementId: settle.id })],
  { financingId: fid, installment: n })
}
// One payment per due (§ 8.4): the stable key financingId + due date of the financing's own schedule. A due whose
// payment was reversed (or whose verified movement was) can be paid again; otherwise it is already paid.
async function dueFree(reader, fid, f, dueKey) {
  civilDate(dueKey)
  for (let i = 1; i <= f.value.installments; i++) {
    const row = await rec(reader, 'p5-installment', `${fid}:${i}`)
    if (row?.value.dueKey === dueKey && !await reader.getClaim('reversal', row.value.eventId)) requireThat(false, 'INSTALLMENT_DUE_PAID')
  }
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
  if (command.dueKey !== null) await dueFree(reader, fid, f, command.dueKey)
  const out = e.postings.filter(l => BigInt(l.minor) < 0n).reduce((t, l) => t - BigInt(l.minor), 0n)
  const claims = [{ type: 'p5-event', key: e.id, value: fid }]
  const n = f.value.installments + 1
  return finish(meta, command, clock, { claims }, [put(command, clock, 'p5-financing', fid, f.version + 1, 'active', { ...f.value, installments: n }),
    put(command, clock, 'p5-installment', `${fid}:${n}`, 1, 'verify', { type: 'verify', eventId: e.id, date: e.date, dueKey: command.dueKey,
      principal: null, interest: null, cost: null, total: out.toString(), settlementId: null })], { financingId: fid, installment: n })
}
// Alignment of a generic expense already recorded (imported) as the split installment it was (§ 8.1, D114) needs the
// core's atomic correction to replace an `expense` with a `debtPayment`; the core keeps the replacement's kind equal to the
// original's (INVALID_REPLACEMENT_KIND). Until the single core mandate (P05-CORE-MANDATE.md, item C2) is delivered the
// command is refused explicitly; meanwhile `wealth.verify` keeps such a payment «in verifica», without a second charge.
async function align(meta, command) {
  void meta; void command
  requireThat(false, 'ALIGN_REQUIRES_CORE_MANDATE')
}

// Correction of an investment operation (D10, P05-P06): previewed by positions.correctionPreview; applying it needs the
// core's typed reversal of investment events (P05-CORE-MANDATE.md C3). Refused explicitly, without mutation.
async function correct() { requireThat(false, 'CORRECTION_REQUIRES_CORE_MANDATE') }

const HANDLERS = { 'wealth.setup': setup, 'wealth.trade': trade, 'wealth.adopt': adopt, 'wealth.value': value, 'wealth.income': income,
  'wealth.position': position, 'wealth.target': target, 'wealth.asset': asset, 'wealth.dispose': dispose, 'wealth.archive': archive,
  'wealth.link': link, 'wealth.financing': financing, 'wealth.terms': terms, 'wealth.installment': installment, 'wealth.prepay': prepay,
  'wealth.verify': verify, 'wealth.align': align, 'wealth.correct': correct }
