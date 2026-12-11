import { civilDate, timestamp } from '../domain/calendar.js'
import { identifier, note, record } from '../domain/ledger.js'
import { bounded, integer, requireThat } from '../domain/money.js'

export const MONETARY_TYPES = ['current', 'savings', 'deposit', 'cash', 'prepaid', 'brokerCash']
export const minimum = (a, b) => a < b ? a : b
export const positivePart = value => value > 0n ? value : 0n

export function safeText(value, required = false) {
  note(value, required)
  // Accident prevention only: arbitrary free text can still contain private information.
  requireThat(!/(?:\b[A-Z]{2}\s*\d{2}(?:[ -]*[A-Z0-9]){11,30}\b|\d(?:[ -]*\d){12,}|\b(?:pin|cvv|cvc|password|credenzial[ei])\s*[:=])/i.test(value), 'SENSITIVE_TEXT')
  return value
}

export function minor(value, { positive = false, nonnegative = false } = {}) {
  const number = bounded(integer(value))
  requireThat((!positive || number > 0n) && (!nonnegative || number >= 0n), 'INVALID_AMOUNT')
  return number
}

export function terms(input) {
  const money = ['fee', 'transferFee', 'withdrawalFee', 'threshold', 'dailyLimit']
  const rates = ['creditRateBps', 'debitRateBps', 'fxFeeBps', 'cashbackBps']
  record(input, [...money, ...rates, 'taxRegime', 'verifiedOn', 'source', 'access', 'overdraftMinor'])
  for (const key of [...money, 'overdraftMinor']) if (input[key] != null) minor(input[key], { nonnegative: true })
  for (const key of rates) if (input[key] != null) minor(input[key])
  if (input.taxRegime != null) safeText(input.taxRegime)
  if (input.source != null) safeText(input.source, true)
  if (input.verifiedOn != null) civilDate(input.verifiedOn)
  if (input.access != null) requireThat(['available', 'restricted'].includes(input.access), 'INVALID_ACCESS')
  return { ...input }
}

export function partial(value) {
  requireThat(value == null || typeof value === 'string' && /^\d{4}$/.test(value), 'INVALID_PARTIAL_IDENTIFIER')
  return value ?? null
}

export function pending(hold, instant) {
  return ['open', 'partial'].includes(hold.state) && hold.expiresAt > timestamp(instant) ? minor(hold.remaining) : 0n
}

export function observed(input, today) {
  record(input, ['accountId', 'date', 'minor', 'source', 'kind'])
  identifier(input.accountId)
  requireThat(civilDate(input.date) <= today && input.kind === 'statement-eod', 'INVALID_OBSERVATION')
  minor(input.minor)
  safeText(input.source, true)
  return input
}
