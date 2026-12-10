export function monthlyInterestCents(balanceCents, rateHundredths) {
  if (balanceCents <= 0 || rateHundredths <= 0) return 0
  const num = BigInt(balanceCents) * BigInt(rateHundredths)
  const den = 120000n
  return Number((num + den / 2n) / den)
}

export function amortize({ balanceCents, rateHundredths, paymentCents, maxMonths = 1200 }) {
  const invalid = !Number.isInteger(balanceCents) || balanceCents < 0
    || !Number.isInteger(rateHundredths) || rateHundredths < 0
    || !Number.isInteger(paymentCents) || paymentCents < 0
  if (invalid) {
    return { ok: false, feasible: false, reason: 'invalid', months: null, interestCents: null, totalPaidCents: null }
  }
  if (balanceCents === 0) {
    return { ok: true, feasible: true, reason: 'settled', months: 0, interestCents: 0, totalPaidCents: 0, assumption: 'constant-rate' }
  }
  const openingInterest = monthlyInterestCents(balanceCents, rateHundredths)
  if (paymentCents <= openingInterest) {
    return { ok: true, feasible: false, reason: 'payment', months: null, interestCents: null, totalPaidCents: null, assumption: 'constant-rate' }
  }
  let balance = balanceCents
  let interestCents = 0
  let totalPaidCents = 0
  for (let month = 1; month <= maxMonths; month++) {
    const interest = monthlyInterestCents(balance, rateHundredths)
    if (paymentCents <= interest) {
      return { ok: true, feasible: false, reason: 'payment', months: null, interestCents: null, totalPaidCents: null, assumption: 'constant-rate' }
    }
    const due = Math.min(paymentCents, balance + interest)
    interestCents += interest
    totalPaidCents += due
    balance = balance + interest - due
    if (balance <= 0) {
      return { ok: true, feasible: true, reason: 'ok', months: month, interestCents, totalPaidCents, assumption: 'constant-rate' }
    }
  }
  return { ok: true, feasible: false, reason: 'horizon', months: null, interestCents: null, totalPaidCents: null, assumption: 'constant-rate' }
}
