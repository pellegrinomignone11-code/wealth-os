import { roundRatio, safeCents } from '../money/cents.js'

export function monthlyInterestCents(balanceCents, rateHundredths) {
  if (balanceCents <= 0 || rateHundredths <= 0) return 0
  const num = BigInt(balanceCents) * BigInt(rateHundredths)
  const den = 120000n
  return safeCents(roundRatio(num, den))
}

export function amortize({ balanceCents, rateHundredths, paymentCents, maxMonths = 1200 }) {
  const invalid = !Number.isSafeInteger(balanceCents) || balanceCents < 0
    || !Number.isSafeInteger(rateHundredths) || rateHundredths < 0 || rateHundredths > 100000
    || !Number.isSafeInteger(paymentCents) || paymentCents < 0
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
  let interestCents = 0n
  let totalPaidCents = 0n
  for (let month = 1; month <= maxMonths; month++) {
    const interest = monthlyInterestCents(balance, rateHundredths)
    if (paymentCents <= interest) {
      return { ok: true, feasible: false, reason: 'payment', months: null, interestCents: null, totalPaidCents: null, assumption: 'constant-rate' }
    }
    const outstanding = BigInt(balance) + BigInt(interest)
    const payment = BigInt(paymentCents)
    const due = outstanding < payment ? outstanding : payment
    interestCents += BigInt(interest)
    totalPaidCents += due
    balance = safeCents(outstanding - due)
    if (totalPaidCents > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { ok: false, feasible: false, reason: 'overflow', months: null, interestCents: null, totalPaidCents: null }
    }
    if (balance === 0) {
      return { ok: true, feasible: true, reason: 'ok', months: month, interestCents: safeCents(interestCents), totalPaidCents: safeCents(totalPaidCents), assumption: 'constant-rate' }
    }
  }
  return { ok: true, feasible: false, reason: 'horizon', months: null, interestCents: null, totalPaidCents: null, assumption: 'constant-rate' }
}
