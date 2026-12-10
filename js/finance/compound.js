export function projectGrowth({ initialCents, monthlyCents, annualPercentHundredths, years }) {
  const initial = Math.max(0, initialCents)
  const monthly = Math.max(0, monthlyCents)
  const hundredths = Math.min(2000, Math.max(0, annualPercentHundredths))
  const horizon = Math.min(50, Math.max(1, Math.floor(years)))
  const annual = hundredths / 10000
  const r = Math.pow(1 + annual, 1 / 12) - 1
  const unavailable = { finalCents: null, contributedCents: null, growthCents: null, points: [], reason: 'overflow' }
  if (![initial, monthly, hundredths, horizon].every(Number.isSafeInteger)) return unavailable
  const contributions = BigInt(initial) + BigInt(monthly) * BigInt(horizon * 12)
  if (contributions > BigInt(Number.MAX_SAFE_INTEGER)) return unavailable
  let value = initial / 100
  const deposit = monthly / 100
  const points = []
  for (let year = 1; year <= horizon; year++) {
    for (let month = 0; month < 12; month++) value = value * (1 + r) + deposit
    const cents = hundredths === 0 ? Number(BigInt(initial) + BigInt(monthly) * BigInt(year * 12)) : Math.round(value * 100)
    if (!Number.isSafeInteger(cents)) return unavailable
    if (year % 5 === 0 || year === horizon) points.push({ year, cents })
  }
  const finalCents = points.at(-1).cents
  const contributedCents = Number(contributions)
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
