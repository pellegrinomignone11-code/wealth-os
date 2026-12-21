// Phase 05 · the read model of Patrimonio (P05-WEALTH.md § 3–7, § 9). One pure function of the book's rows: the UI never
// rebuilds a formula. Every figure states its date, perimeter and state (effective / estimated / stale / N/D).
import { addMonthsToDate } from '../phase04/dates.js'
import { bp, decimal, divRound, ONE, shareOf } from './decimal.js'
import { replayPosition, results, step, emptyPosition } from './positions.js'
import { schedule, FREQUENCIES } from './amortization.js'
import { balancesAt, bridge, classify, quality, ratio, roles } from './wealth.js'
import { radarIn } from '../phase03/read.js'
import { dueBook, versionsOf } from '../phase03/dues.js'

export const P05_THRESHOLDS = /* @__PURE__ */ Object.freeze({ instrumentDays: 7, assetDays: 365, coverageMonths: 3, horizonDays: 30 })

// The rows a read needs, from one read transaction of the port (stores of the Foundation + accounts + records).
export async function readRows(port) {
  return port.transaction(['control', 'books', 'accounts', 'journal', 'balances', 'claims', 'records', 'accountProfiles', 'cardContracts'], 'readonly', async tx => {
    const control = await tx.get('control', 'active')
    const id = control.activeBookId
    const book = await tx.get('books', id)
    const claims = await tx.list('claims', [id])
    // F05-01: the Radar state in the same snapshot — what the Radar still shows of a recurrence bound to a financing.
    const radar = await radarIn(tx, id)
    return { bookId: id, closed: book.meta.closed, radar, accounts: await tx.list('accounts', [id]), events: await tx.list('journal', [id]),
      balances: new Map((await tx.list('balances', [id])).map(r => [r.accountId, BigInt(r.minor)])), records: await tx.list('records', [id]),
      profiles: await tx.list('accountProfiles', [id]), cards: await tx.list('cardContracts', [id]),
      reversed: new Set(claims.filter(c => c.type === 'reversal').map(c => c.key)) }
  })
}

const byKind = (records, kind) => records.filter(r => r.kind === kind)
const monthStart = d => d.slice(0, 7) + '-01'

export function wealthModel(rows, today, thresholds = P05_THRESHOLDS) {
  const { accounts, balances, records, profiles = [], cards = [], events, reversed = new Set(), radar = null } = rows
  const cardSet = new Set(cards.map(c => c.liability).filter(Boolean))
  const positionsRows = byKind(records, 'p5-position'), financingRows = byKind(records, 'p5-financing')
  const roleOf = roles({ positions: positionsRows, financings: financingRows })
  const now = classify({ accounts, balances, profiles, cards: cardSet, roleOf })
  const setup = Object.fromEntries(byKind(records, 'p5-setup').map(r => [r.key, r.value.accountId]))
  const ops = new Map()
  for (const r of byKind(records, 'p5-op')) {
    const [pid, n] = [r.key.slice(0, r.key.lastIndexOf(':')), Number(r.key.slice(r.key.lastIndexOf(':') + 1))]
    if (!ops.has(pid)) ops.set(pid, [])
    ops.get(pid).push({ n, ...r.value, state: r.state })
  }

  // ---- positions (instruments and assets) ----
  const positions = positionsRows.map(p => {
    const list = (ops.get(p.key) ?? []).sort((a, b) => a.n - b.n).filter(o => o.state !== 'void')
    const s = replayPosition(list)
    const r = results(s)
    const carrying = balances.get(p.value.accountId) ?? 0n
    const lastValueDate = s.lastValue?.date ?? null, lastTradeDate = s.lastTrade?.date ?? null
    const q = quality(lastValueDate, lastTradeDate, today, p.value.class === 'instrument' ? thresholds.instrumentDays : thresholds.assetDays)
    return { id: p.key, version: p.version, state: p.state, ...p.value, s, results: r, carrying, consistent: carrying === s.carrying, quality: q,
      ops: list, share: p.value.class === 'asset' ? s.qty : null, price: s.lastValue?.price ?? s.lastTrade?.price ?? null }
  })
  const instruments = positions.filter(p => p.class === 'instrument')
  const assets = positions.filter(p => p.class === 'asset')

  // ---- financings ----
  const termsRows = byKind(records, 'p5-terms'), instRows = byKind(records, 'p5-installment')
  const financings = financingRows.map(f => {
    const versions = termsRows.filter(t => t.key.startsWith(f.key + ':')).sort((a, b) => Number(a.key.split(':').pop()) - Number(b.key.split(':').pop())).map(t => t.value)
    // C2: a payment «in verifica» later aligned is superseded by its aligned installment (counted once, as that one).
    const installments = instRows.filter(r => r.key.startsWith(f.key + ':')).map(r => ({ n: Number(r.key.split(':').pop()), state: r.state, ...r.value,
      reversed: reversed.has(r.value.eventId) || r.state === 'aligned' })).sort((a, b) => a.n - b.n)
    // C4: from the binding's date on, the dues are those of the Radar recurrence (one commitment, in the Radar and the
    // Piano through it); here they keep the financing's schedule for the model, paid by the installments of their period.
    const binding = f.value.binding ?? null
    const owed = f.value.liabilityId ? -(balances.get(f.value.liabilityId) ?? 0n) : null
    const first = versions[0] ?? null, current = versions.at(-1) ?? null
    const months = first ? FREQUENCIES[first.m] : null
    const dues = []
    if (first && f.state !== 'cancelled') for (let k = 0; k < first.n; k++) {
      const date = addMonthsToDate(first.firstDue, k * months)
      const bound = Boolean(binding && date >= binding.from)
      const end = addMonthsToDate(first.firstDue, (k + 1) * months)
      const paid = installments.filter(i => !i.reversed && (bound ? i.dueKey !== null && i.dueKey >= date && i.dueKey < end : i.dueKey === date))
      const terms = versions.filter(v => v.from <= date).at(-1) ?? first
      // F05-04: the certain balloon is due with the contract's last installment (the n-th), in the forecast as in the plan.
      const expected = terms.payment !== null ? BigInt(terms.payment) + BigInt(terms.cost ?? '0') + (k === first.n - 1 ? BigInt(terms.balloon ?? '0') : 0n) : null
      const paidTotal = paid.reduce((t, i) => t + BigInt(i.total), 0n)
      dues.push({ key: date, date, expected, paid: paidTotal, state: paid.length ? (paid.some(i => i.state === 'verify') ? 'verify' : expected !== null && paidTotal < expected ? 'partial' : 'paid')
        : date < today ? 'overdue' : 'planned', estimated: terms.payment === null, bound })
    }
    // Declared plan (§ 8.2) from the effective balance today on the dues left: an estimate, never the effective balance.
    const unpaid = dues.filter(d => !['paid', 'verify'].includes(d.state))
    let plan = null
    if (current && (owed ?? 0n) > 0n && f.value.nature !== 'leasing') {
      const next = unpaid[0] ?? null
      const left = next ? dues.filter(d => d.date >= next.date).length : 0
      plan = next && left > 0 ? schedule({ balance: owed, firstDue: next.date, m: current.m, n: left, versions: versions.map(v => ({ from: v.from, rate: decimal(v.rate), cap: v.cap === null ? null : decimal(v.cap), floor: v.floor === null ? null : decimal(v.floor) })),
        balloon: BigInt(current.balloon ?? '0'), cost: BigInt(current.cost ?? '0'), payment: current.payment !== null ? BigInt(current.payment) : null }) : { nd: 'NO_DUES_LEFT' }
    }
    // F05-02: the dues still to pay never ask more than the effective debt requires. With a debt in the ledger, what the
    // declared plan needs from the next due on (all of it at zero: an extinguished financing has no future due) caps the
    // unpaid dues in their order: the excess is extinguished, never a commitment. History (paid dues) is untouched; the
    // capped due keeps its contractual amount apart. Leasing and unknown installments are not capped.
    if (owed !== null && f.value.nature !== 'leasing' && !(plan && plan.nd)) {
      let room = (owed ?? 0n) > 0n ? (plan?.totals?.paid ?? 0n) : 0n
      for (const d of unpaid) {
        if (d.expected === null) continue
        const rest = d.expected - d.paid
        if (rest <= room) { room -= rest; continue }
        d.contractual = d.expected
        d.expected = d.paid + room
        if (room === 0n) d.state = 'extinguished'
        room = 0n
      }
    }
    const pending = unpaid.filter(d => d.state !== 'extinguished')
    // F05-01: a bound due is the Radar's for what the Radar still shows of the recurrence in the due's period (its open
    // amount, read from the Radar state); the rest stays a commitment of the financing, never hidden and never counted
    // twice. The period of due k is [date_k, date_k+1), and for the first bound due it starts at the binding's date.
    const covered = coverage(radar, binding, dues, months, today)
    const open = pending.flatMap(d => {
      if (!d.bound) return [d]
      const radarPart = covered.get(d.key) ?? 0n
      const rest = d.expected === null ? null : d.expected - d.paid - radarPart
      if (rest === null || rest <= 0n) return []
      return [{ ...d, covered: radarPart, contractual: d.contractual ?? d.expected, expected: d.paid + rest }]
    })
    const linked = (f.value.assets ?? []).map(a => ({ ...a, exposure: a.portion === null || owed === null ? null : shareOf(owed > 0n ? owed : 0n, decimal(a.portion)) }))
    return { id: f.key, version: f.version, state: f.state, ...f.value, versions, current, installments, owed, dues, open, pending, plan, linked,
      paidPrincipal: installments.filter(i => !i.reversed && i.principal !== null).reduce((t, i) => t + BigInt(i.principal), 0n),
      paidInterest: installments.filter(i => !i.reversed && i.interest !== null).reduce((t, i) => t + BigInt(i.interest), 0n),
      verifying: installments.filter(i => i.state === 'verify' && !i.reversed).length }
  })

  // ---- equity of each asset (D106): share of value − debt explicitly attributed to it; N/D if any attribution unknown ----
  for (const a of assets) {
    const ties = financings.flatMap(f => f.linked.filter(l => l.positionId === a.id).map(l => ({ financingId: f.id, label: f.label, exposure: l.exposure, owed: f.owed })))
    const unknown = ties.some(t => t.exposure === null)
    const debt = ties.reduce((t, x) => t + (x.exposure ?? 0n), 0n)
    a.ties = ties
    a.equity = unknown ? null : a.carrying - debt
    a.ltv = unknown || !ties.length ? null : ratio(debt, a.carrying)
  }

  // ---- allocation (instruments) and targets ----
  const valued = instruments.filter(p => p.state === 'active' && p.carrying > 0n)
  const totalInv = valued.reduce((t, p) => t + p.carrying, 0n)
  const byType = {}
  for (const p of valued) byType[p.type] = (byType[p.type] ?? 0n) + p.carrying
  const target = byKind(records, 'p5-target')[0] ?? null
  const targetLines = target?.value.lines ?? []
  const allocation = Object.entries(byType).map(([key, v]) => ({ key, value: v, bp: bp(v, totalInv) }))
    .sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
  const incomplete = valued.filter(p => p.quality.state !== 'effective').map(p => p.id)
  const keys = new Set([...allocation.map(a => a.key), ...targetLines.map(l => l.key)])
  const drift = target ? [...keys].map(k => {
    const cur = allocation.find(a => a.key === k)?.bp ?? 0, tgt = targetLines.find(l => l.key === k)?.bp ?? 0
    return { key: k, current: cur, target: tgt, drift: cur - tgt, // percentage points × 100
      move: totalInv > 0n ? divRound(totalInv * BigInt(tgt), 10000n) - (byType[k] ?? 0n) : null }
  }) : null

  // ---- indicators (D109, § 10) ----
  const g = now.groups
  const sumG = (...k) => k.reduce((t, x) => t + (g[x] ?? 0n), 0n)
  const financial = sumG('liquidity', 'restricted', 'investments', 'cardCredit', 'otherCredits') - now.liabilities
  const liquidNet = sumG('liquidity') - sumG('overdraft', 'cardDebt')
  const missingValues = positions.filter(p => p.state === 'active' && p.quality.state === 'nd').map(p => p.id)
  const flows = monthlyFlows(events, accounts, today, thresholds.coverageMonths, new Set([setup.gains, setup.income].filter(Boolean)),
    new Set([setup.losses].filter(Boolean)), reversed)
  const serviceMonthly = financings.filter(f => f.nature !== 'leasing' && f.state !== 'cancelled' && f.current).reduce((t, f) => {
    const pay = f.current.payment !== null ? BigInt(f.current.payment) : null
    return pay === null || t === null ? null : t + divRound(pay * BigInt(f.current.m), 12n)
  }, 0n)
  const leasingMonthly = financings.filter(f => f.nature === 'leasing' && f.current?.payment != null).reduce((t, f) => t + divRound(BigInt(f.current.payment) * BigInt(f.current.m), 12n), 0n)
  const largest = allocation[0] ?? null
  const indicators = {
    netWorth: now.netWorth, assets: now.assets, liabilities: now.liabilities, financial, liquidNet,
    leverage: missingValues.length ? null : ratio(now.liabilities, now.assets),
    debtService: flows.complete && serviceMonthly !== null ? ratio(serviceMonthly, flows.income) : null,
    serviceMonthly, leasingMonthly, income: flows.income, consumption: flows.consumption, flowsComplete: flows.complete, flowMonths: flows.months,
    savings: flows.complete && flows.income > 0n ? ratio(flows.income - flows.consumption, flows.income) : null,
    concentration: largest ? { key: largest.key, bp: largest.bp } : null, missingValues
  }
  // C5: legacy aggregates — non-monetary asset accounts that are no position (a V4 or Foundation balance), which the
  // person may split into positions (wealth.split). Listed only, never split or valued by the read model.
  const legacy = accounts.filter(a => a.class === 'asset' && !a.monetary && !roleOf.has(a.id) && (balances.get(a.id) ?? 0n) > 0n)
    .map(a => ({ id: a.id, label: a.label, balance: balances.get(a.id) }))
  return { today, now, positions, instruments, assets, financings, allocation, totalInvestments: totalInv, drift, target, incomplete, indicators, setup, roleOf, legacy }
}

// Average monthly net income and consumption over the last complete months (shared with Analisi: income and expense
// accounts; investment results excluded, transfers and openings have no such posting). complete = enough months of data.
function monthlyFlows(events, accounts, today, months, excludeIncome, excludeExpense, reversed) {
  const cls = new Map(accounts.map(a => [a.id, a.class]))
  const end = monthStart(today)
  const start = addMonthsToDate(end, -months)
  const first = events.reduce((m, e) => !m || e.date < m ? e.date : m, null)
  let income = 0n, consumption = 0n
  for (const e of events) {
    if (e.date < start || e.date >= end) continue
    for (const p of e.postings) {
      const c = cls.get(p.accountId), v = BigInt(p.minor)
      if (c === 'income' && !excludeIncome.has(p.accountId)) income -= v
      if (c === 'expense' && !excludeExpense.has(p.accountId)) consumption += v
    }
  }
  void reversed // reversals are events with opposite postings: they cancel by themselves
  const complete = Boolean(first && first <= start)
  return { income: income / BigInt(months), consumption: consumption / BigInt(months), complete, months }
}

// History (D110): end-of-day net worth at each point, from the ledger as it was then, with the quality of the valued
// lines at that date (the last observation known then, never a later one).
export function history(rows, model, points, thresholds = P05_THRESHOLDS) {
  const cardSet = new Set((rows.cards ?? []).map(c => c.liability).filter(Boolean))
  const firstEvent = rows.events.reduce((m, e) => !m || e.date < m ? e.date : m, null)
  const maps = balancesAt(rows.events, points)
  return points.map((t, i) => {
    if (!firstEvent || t < firstEvent) return { date: t, state: 'nd', netWorth: null }
    const c = classify({ accounts: rows.accounts.filter(a => a.openingDate <= t), balances: maps[i], profiles: rows.profiles, cards: cardSet, roleOf: model.roleOf })
    let worst = 'effective'
    for (const p of model.positions) {
      const known = p.ops.filter(o => o.date <= t)
      if (!known.length) continue
      const s = known.reduce((st, o) => step(st, o).state, emptyPosition())
      if (s.qty === 0n) continue
      const q = quality(s.lastValue?.date ?? null, s.lastTrade?.date ?? null, t, p.class === 'instrument' ? thresholds.instrumentDays : thresholds.assetDays)
      if (q.state === 'stale' || q.state === 'estimated') worst = 'estimated'
    }
    return { date: t, netWorth: c.netWorth, assets: c.assets, liabilities: c.liabilities, state: worst }
  })
}
export const historyPoints = (today, range) => {
  const days = { '1M': 30, '3M': 91, '6M': 182, '1A': 365 }[range]
  const pts = []
  if (days) { const step = days <= 31 ? 1 : days <= 91 ? 3 : days <= 182 ? 7 : 14
    for (let d = days; d >= 0; d -= step) pts.push(addDays(today, -d))
    if (pts.at(-1) !== today) pts.push(today)
    return pts }
  return null // 'Tutto': monthly, computed by the caller from the first event
}
export function monthlyPoints(firstDate, today) {
  const pts = []
  let m = monthStart(firstDate)
  while (m <= today) { const end = addDays(addMonthsToDate(m, 1), -1); pts.push(end < today ? end : today); m = addMonthsToDate(m, 1) }
  return pts
}
function addDays(date, n) { const t = Date.parse(date + 'T00:00:00Z') + n * 86400000; return new Date(t).toISOString().slice(0, 10) }

// Bridge of the period with the roles of the Phase 05 operations.
export function periodBridge(rows, model, t0, t1) {
  const eventRole = new Map()
  for (const p of model.positions) for (const o of p.ops) if (o.eventId) eventRole.set(o.eventId, ['open', 'dispose'].includes(o.type) ? 'perimeter' : p.class === 'instrument' ? 'investments' : 'assets')
  const financeAccounts = new Set([model.setup.interest, model.setup.costs, ...model.financings.flatMap(f => [f.interestAccountId, f.costAccountId])].filter(Boolean))
  return bridge({ events: rows.events, accounts: rows.accounts, t0, t1, roleOf: model.roleOf, eventRole, financeAccounts })
}
void ONE

// F05-01: the open amount the Radar still shows for each bound due of a financing (due key → cents). The recurrence is
// read on its own versions and decisions (dues.js) as the Radar calendar reads it; a due settled there shows nothing.
function coverage(radar, binding, dues, months, today) {
  const out = new Map()
  const bound = dues.filter(d => d.bound)
  if (!binding || !bound.length || !radar) return out
  const r = [...radar.recurrences, ...radar.retired].find(x => x.id === binding.recurrenceId)
  if (!r) return out
  const to = addMonthsToDate(bound.at(-1).date, months)
  const book = dueBook(r, { decisions: radar.decisions[r.id] ?? {}, today, to, versions: versionsOf(r, radar.versions[r.id] ?? [], radar.changedOn[r.id] ?? null),
    retired: r.retired === true, retiredOn: r.retiredOn ?? null })
  for (const v of [...book.matured, ...book.planned]) {
    if (v.settled || v.due < binding.from || v.due >= to) continue
    const owner = bound.filter(d => d.date <= v.due).at(-1) ?? bound[0]
    out.set(owner.key, (out.get(owner.key) ?? 0n) + v.amount)
  }
  return out
}

// The input of the declared model for a financing (§ 8.2): its effective balance today, the first open due, the dues left.
export function loanInput(f) {
  if (!f?.current || f.nature === 'leasing' || !(f.owed > 0n)) return null
  const next = f.pending[0]
  if (!next) return null
  const left = f.dues.filter(d => d.date >= next.date).length
  return { balance: f.owed, firstDue: next.date, m: f.current.m, n: left,
    versions: f.versions.map(v => ({ from: v.from, rate: decimal(v.rate), cap: v.cap === null ? null : decimal(v.cap), floor: v.floor === null ? null : decimal(v.floor) })),
    balloon: BigInt(f.current.balloon ?? '0'), cost: BigInt(f.current.cost ?? '0'), payment: f.current.payment !== null ? BigInt(f.current.payment) : null }
}
