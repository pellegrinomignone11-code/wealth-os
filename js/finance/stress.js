export function stressLiquidity(cashCents, shockCents, essentialCents) {
  const afterCents = cashCents - shockCents
  const runwayMonths = essentialCents > 0 ? Math.max(0, afterCents) / essentialCents : null
  return { afterCents, runwayMonths }
}
