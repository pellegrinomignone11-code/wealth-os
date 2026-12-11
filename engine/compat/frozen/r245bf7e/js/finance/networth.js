import { safeCents, sumCents } from '../money/cents.js'

export function assetCents(s) {
  return sumCents(s.cash, s.invest, s.house)
}

export function liabilityCents(s) {
  return sumCents(s.mortgage, s.loan)
}

export function netWorthCents(s) {
  return safeCents(BigInt(s.cash) + BigInt(s.invest) + BigInt(s.house) - BigInt(s.mortgage) - BigInt(s.loan))
}
