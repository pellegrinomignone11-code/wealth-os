export function fixedCents(s) {
  return s.mortgagePay + s.loanPay + s.leasePay + s.insurance + s.subscriptions
}

export function plannedCents(s) {
  return fixedCents(s) + s.living + s.extra + s.repay + s.carSave + s.pac
}

export function spendingCapCents(s) {
  return fixedCents(s) + s.living + s.extra + s.repay
}

export function marginCents(s) {
  return s.income - plannedCents(s)
}

export function monthActual(transactions, yearMonth) {
  const rows = transactions.filter(t => typeof t.date === 'string' && t.date.slice(0, 7) === yearMonth)
  let incomeCents = 0
  let expenseCents = 0
  for (const t of rows) {
    if (t.type === 'Entrata') incomeCents += t.amountCents
    else if (t.type === 'Spesa') expenseCents += t.amountCents
  }
  return { incomeCents, expenseCents, rows }
}
