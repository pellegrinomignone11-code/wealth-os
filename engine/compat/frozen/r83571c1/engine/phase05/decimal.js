// Phase 05 · precision (D11, P05-WEALTH.md § 2). EUR in integer cents (BigInt); quantities, unit prices, exchange rates,
// ownership shares and nominal rates are decimals at scale 8 stored as canonical strings ("12.5" → 1250000000n units).
// No binary float ever touches an amount of the ledger. Rounding to cents is half away from zero.
import { requireThat } from '../domain/money.js'

export const SCALE = 8
export const ONE = 100000000n // 1 at scale 8
export const MAX_DECIMAL = 10n ** 20n // 10^12 at scale 8: quantities, prices and rates above it are refused

const PATTERN = /^-?(0|[1-9]\d{0,11})(\.\d{1,8})?$/
// Canonical decimal string → scaled BigInt. Accepts '12', '12.5', '0.00000001'; refuses exponent, comma, '+', '.5', '01'.
export function decimal(text, { positive = false, nonnegative = false, code = 'INVALID_DECIMAL' } = {}) {
  requireThat(typeof text === 'string' && PATTERN.test(text) && text !== '-0' && !/^-0(\.0+)?$/.test(text), code)
  const negative = text.startsWith('-')
  const [whole, frac = ''] = (negative ? text.slice(1) : text).split('.')
  const units = BigInt(whole) * ONE + BigInt((frac + '00000000').slice(0, SCALE))
  const value = negative ? -units : units
  requireThat(!positive || value > 0n, code)
  requireThat(!nonnegative || value >= 0n, code)
  requireThat(value < MAX_DECIMAL && value > -MAX_DECIMAL, code)
  return value
}
// Scaled BigInt → canonical string (no trailing zeros): the only form written to storage.
export function decimalText(units) {
  const negative = units < 0n
  const abs = negative ? -units : units
  const whole = abs / ONE, frac = (abs % ONE).toString().padStart(SCALE, '0').replace(/0+$/, '')
  return (negative ? '-' : '') + whole.toString() + (frac ? '.' + frac : '')
}
// a / b rounded half away from zero (b ≠ 0). The single rounding rule of Phase 05.
export function divRound(a, b) {
  requireThat(b !== 0n, 'DIVISION_BY_ZERO')
  const negative = (a < 0n) !== (b < 0n)
  const A = a < 0n ? -a : a, B = b < 0n ? -b : b
  const q = A / B, r = A % B
  const rounded = r * 2n >= B ? q + 1n : q
  return negative ? -rounded : rounded
}
// Value in cents of quantity × unit price (currency) × fx (EUR per unit of currency): one rounding, at the end.
// For EUR prices fx = ONE. Price is in currency units at scale 8 (not cents).
export const valueCents = (quantity, price, fx = ONE) => divRound(quantity * price * fx * 100n, ONE * ONE * ONE)
// Share (scale 8, 0 < share ≤ 1) of an amount in cents, half away from zero.
export const shareOf = (minor, share) => divRound(minor * share, ONE)
// Part q of n of an amount (deterministic release of cost/overlay on a partial disposal; the last unit takes the residue).
export const partOf = (amount, q, n) => q === n ? amount : divRound(amount * q, n)
// Percentage in basis points of a / b (presentation only), null when b ≤ 0.
export const bp = (a, b) => b > 0n ? Number(divRound(a * 10000n, b)) : null
