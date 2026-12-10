export function assetCents(s) {
  return s.cash + s.invest + s.house
}

export function liabilityCents(s) {
  return s.mortgage + s.loan
}

export function netWorthCents(s) {
  return assetCents(s) - liabilityCents(s)
}
