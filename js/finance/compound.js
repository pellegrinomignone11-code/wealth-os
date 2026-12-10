export function projectGrowth({ initialCents, monthlyCents, annualPercentHundredths, years }) {
  const initial = Math.max(0, initialCents)
  const monthly = Math.max(0, monthlyCents)
  const hundredths = Math.min(2000, Math.max(0, annualPercentHundredths))
  const horizon = Math.min(50, Math.max(1, Math.floor(years)))
  const annual = hundredths / 10000
  const r = Math.pow(1 + annual, 1 / 12) - 1
  let value = initial / 100
  const deposit = monthly / 100
  const points = []
  for (let year = 1; year <= horizon; year++) {
    for (let month = 0; month < 12; month++) value = value * (1 + r) + deposit
    if (year % 5 === 0 || year === horizon) points.push({ year, cents: Math.round(value * 100) })
  }
  const finalCents = Math.round(value * 100)
  const contributedCents = initial + monthly * horizon * 12
  return { finalCents, contributedCents, growthCents: finalCents - contributedCents, points, years: horizon, annualPercentHundredths: hundredths }
}

export function futureValueCents(initialCents, monthlyCents, years, annualRate) {
  return projectGrowth({
    initialCents,
    monthlyCents,
    annualPercentHundredths: Math.round(annualRate * 10000),
    years
  }).finalCents
}
