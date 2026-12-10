export function formatGoalPercent(valueCents, targetCents) {
  if (!(targetCents > 0)) return '0%'
  const tenths = BigInt(valueCents) * 1000n / BigInt(targetCents)
  const whole = tenths / 10n
  const dec = tenths % 10n
  if (dec === 0n) return `${whole}%`
  return `${whole},${dec}%`
}

export function goalRemainingCents(valueCents, targetCents) {
  return Math.max(0, targetCents - valueCents)
}

export function goalReached(valueCents, targetCents) {
  return targetCents > 0 && valueCents >= targetCents
}

export function fundsExceedCash(state) {
  return BigInt(state.emergency) + BigInt(state.carFund) > BigInt(state.cash)
}
