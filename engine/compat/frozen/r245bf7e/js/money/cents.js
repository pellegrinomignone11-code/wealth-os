const SAFE = BigInt(Number.MAX_SAFE_INTEGER)

export function decimalStringToScaled(str, decimals) {
  let s = String(str).trim()
  let neg = false
  if (s.startsWith('+')) s = s.slice(1)
  if (s.startsWith('-')) {
    neg = true
    s = s.slice(1)
  }
  if (/e/i.test(s) || !/^\d+(\.\d+)?$/.test(s)) throw new TypeError('decimal')
  const [whole, frac = ''] = s.split('.')
  const digits = frac + '0'.repeat(decimals + 1)
  const raw = whole + digits.slice(0, decimals)
  let base = BigInt(raw.replace(/^0+(?=\d)/, '') || '0')
  if ((digits[decimals] || '0') >= '5') base += 1n
  if (base > SAFE) throw new RangeError('overflow')
  const n = Number(base)
  return neg ? -n : n
}

export function decimalToScaled(n, decimals) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new TypeError('number')
  const literal = JSON.stringify(Math.abs(n))
  return decimalStringToScaled(literal, decimals) * (n < 0 ? -1 : 1)
}

export function eurosToCents(n) {
  return decimalToScaled(n, 2)
}

export function rateToHundredths(n) {
  return decimalToScaled(n, 2)
}

export function safeCents(value) {
  if (typeof value === 'bigint') {
    if (value < -SAFE || value > SAFE) throw new RangeError('Importo fuori intervallo')
    return Number(value)
  }
  if (!Number.isSafeInteger(value)) throw new RangeError('Importo fuori intervallo')
  return value
}

export function sumCents(...values) {
  return safeCents(values.reduce((sum, value) => sum + BigInt(safeCents(value)), 0n))
}

export function roundRatio(numerator, denominator) {
  const magnitude = numerator < 0n ? -numerator : numerator
  const rounded = (magnitude + denominator / 2n) / denominator
  return numerator < 0n ? -rounded : rounded
}
