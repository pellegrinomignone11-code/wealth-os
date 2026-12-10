export function propertyFlows(s) {
  const vacant = Math.min(12, Math.max(0, s.vacancy))
  const occupied = 12 - vacant
  const grossCents = s.rent * occupied
  const taxRatio = Math.min(10000, Math.max(0, s.tax)) / 10000
  const taxCents = Math.round(grossCents * taxRatio)
  const mortgageCents = s.mortgagePay * 12
  const netCents = grossCents - taxCents - s.propertyCost - mortgageCents
  const monthlyNetCents = Math.round(netCents / 12)
  return {
    grossCents,
    taxCents,
    costCents: s.propertyCost,
    mortgageCents,
    netCents,
    monthlyNetCents,
    afterHousingCents: monthlyNetCents - s.newHousing
  }
}
