import { roundRatio, safeCents } from '../money/cents.js'

export function propertyFlows(s) {
  const vacant = Math.min(12, Math.max(0, s.vacancy))
  const occupied = 12 - vacant
  const gross = BigInt(s.rent) * BigInt(occupied)
  const tax = roundRatio(gross * BigInt(s.tax), 10000n)
  const mortgage = BigInt(s.mortgagePay) * 12n
  const net = gross - tax - BigInt(s.propertyCost) - mortgage
  const monthly = roundRatio(net, 12n)
  const grossCents = safeCents(gross)
  const taxCents = safeCents(tax)
  const mortgageCents = safeCents(mortgage)
  const netCents = safeCents(net)
  const monthlyNetCents = safeCents(monthly)
  return {
    grossCents,
    taxCents,
    costCents: s.propertyCost,
    mortgageCents,
    netCents,
    monthlyNetCents,
    afterHousingCents: safeCents(monthly - BigInt(s.newHousing))
  }
}
