export function formatGoalPercent(valueCents, targetCents) {
  if (!(targetCents > 0)) return '0%'
  const tenths = Math.floor((valueCents / targetCents) * 1000 + 1e-9)
  const whole = Math.floor(tenths / 10)
  const dec = tenths % 10
  if (dec === 0) return `${whole}%`
  return `${whole},${dec}%`
}

export function goalRemainingCents(valueCents, targetCents) {
  return Math.max(0, targetCents - valueCents)
}

export function goalReached(valueCents, targetCents) {
  return targetCents > 0 && valueCents >= targetCents
}

export function fundsExceedCash(state) {
  return state.emergency + state.carFund > state.cash
}
