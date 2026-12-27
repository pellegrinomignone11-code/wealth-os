export const MAX_MINOR = 999_999_999_999_999n
export const MAX_INTERMEDIATE = 10n ** 40n - 1n

export function requireThat(condition, code, message = code) {
  if (!condition) throw Object.assign(new Error(message), { code })
}

export function bounded(value, max = MAX_MINOR) {
  requireThat(typeof value === 'bigint' && value >= -max && value <= max, 'AMOUNT_LIMIT')
  return value
}

export function integer(text, max = MAX_MINOR) {
  requireThat(typeof text === 'string' && text.length <= String(max).length + 1 &&
    /^(?:0|-?[1-9][0-9]*)$/.test(text), 'INVALID_INTEGER')
  return bounded(BigInt(text), max)
}

export function sumIntermediate(values) {
  return values.reduce((sum, value) => bounded(sum + value, MAX_INTERMEDIATE), 0n)
}

export function decimal(text, scale) {
  requireThat(Number.isInteger(scale) && scale >= 0 && scale <= 8 && typeof text === 'string' &&
    text.length <= 25 && /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(text), 'INVALID_DECIMAL')
  const [whole, fraction = ''] = text.replace(/^-/, '').split('.')
  requireThat(fraction.length <= scale, 'EXCESS_PRECISION')
  const value = bounded(BigInt(whole + fraction.padEnd(scale, '0')), MAX_INTERMEDIATE)
  return text.startsWith('-') ? -value : value
}

export function roundRatio(numerator, denominator) {
  bounded(numerator, MAX_INTERMEDIATE)
  bounded(denominator, MAX_INTERMEDIATE)
  requireThat(denominator > 0n, 'INVALID_DENOMINATOR')
  const absolute = numerator < 0n ? -numerator : numerator
  const rounded = absolute / denominator + (absolute % denominator >= (denominator / 2n + denominator % 2n) ? 1n : 0n)
  return numerator < 0n ? -rounded : rounded
}

export function tradeMinor(quantity, unitPrice) {
  const size = decimal(quantity, 8)
  const price = decimal(unitPrice, 8)
  requireThat(size > 0n && price >= 0n, 'INVALID_TRADE_AMOUNT')
  return bounded(roundRatio(size * price, 10n ** 14n))
}

export function splitMinor(totalMinor, weights) {
  const total = integer(totalMinor)
  const absolute = total < 0n ? -total : total
  requireThat(Array.isArray(weights) && weights.length > 0 && weights.length <= 1000, 'INVALID_WEIGHTS')
  const shares = weights.map(({ id, weight }) => ({ id, weight: integer(weight, MAX_INTERMEDIATE) }))
  requireThat(new Set(shares.map(x => x.id)).size === shares.length &&
    shares.every(x => typeof x.id === 'string' && x.id.length && x.weight >= 0n), 'INVALID_WEIGHTS')
  const denominator = sumIntermediate(shares.map(x => x.weight))
  requireThat(denominator > 0n, 'INVALID_WEIGHTS')
  for (const share of shares) {
    const numerator = bounded(absolute * share.weight, MAX_INTERMEDIATE)
    share.value = numerator / denominator
    share.rest = numerator % denominator
  }
  shares.sort((a, b) => a.rest === b.rest ? compareText(a.id, b.id) : a.rest > b.rest ? -1 : 1)
  const cents = absolute - sumIntermediate(shares.map(x => x.value))
  for (let index = 0; index < Number(cents); index++) shares[index].value++
  return shares.sort((a, b) => compareText(a.id, b.id))
    .map(({ id, value }) => ({ id, minor: String(total < 0n ? -value : value) }))
}

export function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}
