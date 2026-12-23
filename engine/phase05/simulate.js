// Phase 05 · strategic simulations in memory (D108, D116; Master Specification § 9; P05-WEALTH.md § 8). Pure functions of
// a copy of the read model: nothing is posted, recorded or audited; reopening the book shows no scenario. Hypotheses are
// explicit inputs; no default return, no tax (declared absent), no recommendation and no «winner».
//
// Common frame for every strategy: the same capital A0, the same horizon H (months), the same monthly payment budget
// (the current installment of the chosen financing, an inflow equal for all strategies), the same calendar and rounding.
// Each month: the budget pays the installment due (if any); what the installment no longer needs stays as simulated cash
// (visible rule). Investment: monthly growth at r/12 on the nominal annual rate chosen by the person, an optional upfront
// fee (% of the amount invested) and an annual fee charged monthly (/12). At T: PN = cash + investment − debt.
import { requireThat } from '../domain/money.js'
import { civilDate } from '../domain/calendar.js'
import { addMonthsToDate } from '../phase04/dates.js'
import { divRound, ONE } from './decimal.js'
import { schedule, prepayment } from './amortization.js'

const pct = (amount, rate) => divRound(amount * rate, ONE) // rate at scale 8 (0.01 = 1%)

// Scenario 1 · extra repayment (§ 9.1): before/after on the same balance and date, plus the money it uses today.
export function simulatePrepayment({ loan, extra, cost = 0n, mode, available }) {
  requireThat(extra > 0n, 'SIMULATION_INVALID')
  if (!loan?.input) return { nd: 'TERMS_MISSING' }
  if (extra > loan.input.balance) return { refused: 'PREPAYMENT_EXCEEDS_BALANCE' }
  const r = prepayment(loan.input, extra, mode)
  if (r.nd) return { nd: r.nd }
  const uses = extra + cost
  const after = available === null ? null : available - uses
  return { before: summary(r.before), after: summary(r.after), interestSaved: r.saved - cost, cost, uses,
    liquidity: { before: available, after, deficit: after !== null && after < 0n } }
}
const summary = s => ({ payment: s.rows[0]?.payment ?? 0n, dues: s.rows.length, end: s.rows.at(-1)?.date ?? null, interest: s.totals.interest, paid: s.totals.paid })

// Scenario 2 · cash / debt / investment / mix with the same frame. split: { debt, invest } (cash = A0 − debt − invest).
// F05-03: the origin is explicit and the same for every strategy — the valuation date `asOf` (the date of the read model:
// loanInput carries it), never the first due. Month k of the horizon is (asOf + k months, asOf + k+1 months]; month 0 also
// holds the dues already matured and unpaid (they are owed now). A due after asOf + H months is not in the horizon.
// Budget, dues, returns and fees use the same H months.
export function compareStrategies({ capital, horizon, loan, invest, strategies, asOf = loan?.input?.asOf ?? null }) {
  requireThat(capital > 0n && Number.isSafeInteger(horizon) && horizon >= 0 && horizon <= 360, 'SIMULATION_INVALID')
  if (asOf !== null) civilDate(asOf)
  const out = {}
  for (const [name, split] of Object.entries(strategies)) {
    requireThat(split.debt >= 0n && split.invest >= 0n && split.debt + split.invest <= capital, 'SIMULATION_CAPITAL_EXCEEDED')
    out[name] = run({ capital, horizon, loan, invest, split, asOf })
  }
  return out
}
function run({ capital, horizon, loan, invest, split, asOf }) {
  let cash = capital - split.debt - split.invest, debt = loan?.input?.balance ?? 0n, inv = 0n
  let interest = 0n, fees = 0n, growth = 0n
  if (split.debt > 0n) {
    if (!loan?.input) return { nd: 'TERMS_MISSING' }
    if (split.debt > debt) return { refused: 'PREPAYMENT_EXCEEDS_BALANCE' }
    debt -= split.debt
  }
  if (split.invest > 0n) {
    if (!invest || invest.rate === null || invest.rate === undefined) return { nd: 'RETURN_MISSING' } // never an implicit return
    const upfront = pct(split.invest, invest.upfront ?? 0n)
    fees += upfront; inv = split.invest - upfront
  }
  // The debt path: the declared model on the balance after the repayment, keeping the installment ('term') or the dues
  // ('payment'). The budget is the installment before any repayment: the same inflow for every strategy.
  let rows = []
  const budget = loan?.input ? (schedule(loan.input).rows[0]?.payment ?? 0n) : 0n
  if (loan?.input && debt > 0n) {
    const s = schedule({ ...loan.input, balance: debt, payment: split.debt > 0n && loan.mode === 'payment' ? null : schedule(loan.input).payment })
    if (s.nd) return { nd: s.nd }
    rows = s.rows
  }
  // A path with dues needs its origin: without one the horizon is not defined (never the first due by default).
  if (rows.length && asOf === null) return { nd: 'ORIGIN_MISSING' }
  const ends = Array.from({ length: horizon }, (_, k) => addMonthsToDate(asOf ?? '2000-01-01', k + 1))
  for (let k = 0; k < horizon; k++) {
    cash += budget
    for (const due of rows) if (due.date <= ends[k] && (k === 0 || due.date > ends[k - 1])) { cash -= due.payment; debt -= due.principal; interest += due.interest + due.cost }
    if (inv > 0n) {
      const g = divRound(inv * invest.rate, 12n * ONE), f = divRound(inv * (invest.annualFee ?? 0n), 12n * ONE)
      inv += g - f; growth += g; fees += f
    }
  }
  return { cash, investment: inv, debt, netWorth: cash + inv - debt, interest, fees, growth }
}
