// Projections consume explicitly dated, normalized inputs. No application or persistence imports.
import { addMonthsToDate, monthEndDate, addMonths, validDate } from '../phase04/dates.js'
import { dueCoverage } from '../phase04/coverage.js'
import { requireThat } from '../domain/money.js'
import { decimal, divRound, ONE } from '../phase05/decimal.js'

export const HORIZONS = [3, 6, 12, 24, 60]
const sum = values => values.includes(null) ? null : values.reduce((a, b) => a + b, 0n)
const plus = (a, b) => a === null || b === null ? null : a + b
const difference = (a, b) => plus(a, b === null ? null : -b)
const amount = x => typeof x === 'bigint' || x === null
const textOrder = (a, b) => a < b ? -1 : a > b ? 1 : 0

export function event({ type, minor, principal, interest, cost, ...fields }) {
  // Terms are normalized upstream. A null amount propagates uncertainty, never zero.
  const neg = a => a === null ? null : -a
  const costs = cost === undefined ? 0n : cost
  requireThat(amount(costs) && (costs === null || costs >= 0n), 'INVALID_FORECAST_COST')
  if (type === 'installment') requireThat([principal, interest].every(v => amount(v) && (v === null || v >= 0n)), 'INVALID_FORECAST_INSTALLMENT')
  else requireThat(amount(minor) && (minor === null || minor >= 0n || type === 'reserve' || type === 'valuation'), 'INVALID_FORECAST_AMOUNT')
  let delta
  switch (type) {
    case 'income': delta = { cash: minor, bridge: minor }; break
    case 'expense': delta = { cash: neg(minor), bridge: neg(minor) }; break
    case 'credit': delta = { debt: minor, bridge: neg(minor) }; break
    case 'settlement': delta = { cash: neg(minor), debt: neg(minor) }; break
    case 'installment': delta = { cash: neg(minor === null || principal === null || interest === null || costs === null ? minor : sum([principal, interest, costs])), debt: neg(principal), bridge: neg(sum([interest, costs])) }; break
    case 'disbursement': delta = { cash: difference(minor, costs), debt: minor, bridge: neg(costs) }; break
    case 'investment': delta = { cash: neg(sum([minor, costs])), assets: minor, bridge: neg(costs) }; break
    case 'valuation': delta = { assets: minor, bridge: minor }; break
    case 'reserve': delta = { reserved: minor }; break
    case 'transfer': delta = { cash: neg(minor), received: minor }; break
    default: throw new Error('INVALID_FORECAST_EVENT_TYPE')
  }
  return { ...fields, type, minor, principal, interest, cost: costs, cash: 0n, received: 0n, debt: 0n, assets: 0n, reserved: 0n, bridge: 0n, ...delta }
}

export function project(snapshot, events, months, { preserve = true } = {}) {
  requireThat(months === 0 || HORIZONS.includes(months), 'INVALID_FORECAST_HORIZON')
  const { date, accounts, missing = [] } = snapshot
  requireThat(validDate(date) && accounts.length > 0 && accounts.every(a => amount(a.cash)), 'INVALID_FORECAST_SNAPSHOT')
  const end = addMonthsToDate(date, months)
  const inaccessible = new Set(accounts.filter(a => a.accessible === false).map(a => a.id))
  const holds = snapshot.holds ?? 0n
  const balances = new Map(accounts.map(a => [a.id, a.cash]))
  requireThat(balances.size === accounts.length, 'DUPLICATE_FORECAST_ACCOUNT')
  let { assets, debt, reserved } = snapshot
  requireThat([assets, debt, reserved].every(amount) && (debt === null || debt >= 0n) && (reserved === null || reserved >= 0n), 'INVALID_FORECAST_SNAPSHOT')
  let bridge = 0n, first = null, minimum = null, partial = missing.length > 0
  let firstAccountDeficit = null, covered = true
  const point = date => {
    const allCash = sum([...balances.values()])
    const cash = sum([...balances].filter(([id]) => !inaccessible.has(id)).map(([, value]) => value))
    const overdraft = sum([...balances.values()].map(v => v === null ? null : v < 0n ? -v : 0n))
    const available = difference(cash, holds)
    return { date, cash, allCash, free: preserve ? difference(available, reserved) : available, assets,
      debt, totalDebt: plus(debt, overdraft), reserved, pn: difference(plus(allCash, assets), debt), bridge, accounts: Object.fromEntries(balances) }
  }
  function observe(p) {
    const balance = p.free
    if (balance === null) partial = true
    if (balance !== null && (minimum === null || balance < minimum.free)) minimum = p
    if (!first && balance !== null && balance < 0n) first = p
    if (p.pn === null) partial = true
    if (!firstAccountDeficit) {
      const account = [...balances].find(([, v]) => v !== null && v < 0n)
      if (account) firstAccountDeficit = { date: p.date, account: account[0], cash: account[1] }
    }
  }
  const ids = new Set()
  const byDay = new Map()
  for (const e of events) {
    requireThat(typeof e.id === 'string' && e.id && !ids.has(e.id), 'DUPLICATE_FORECAST_EVENT')
    ids.add(e.id)
    requireThat(validDate(e.date) && [e.cash, e.received, e.assets, e.debt, e.reserved, e.bridge].every(amount), 'INVALID_FORECAST_EVENT')
    if (months === 0 || e.date < date || (e.date === date && !e.openingDue) || e.date > end) continue
    const entries = byDay.get(e.date) ?? []
    entries.push(e)
    byDay.set(e.date, entries)
  }
  const payable = [...byDay.values()].flat()
    .filter(e => e.key && e.cash !== null && e.cash < 0n)
    .map(e => ({ key: e.key, amount: -e.cash, date: e.date, recurrenceId: e.recurrenceId }))
    .sort((a,b) => textOrder(a.date,b.date))
  const coverage = dueCoverage((snapshot.coverageReserves ?? []).map(r => ({
    ...r, dueKey: r.def.recurrenceId ? payable.find(e => e.recurrenceId === r.def.recurrenceId)?.key ?? null : null,
  })), payable)
  const opening = point(date)
  observe(opening)
  const days = []
  const calendar = [...byDay].sort(([a], [b]) => textOrder(a, b))
  const checkpoints = []
  for (let month = date.slice(0, 7); month <= end.slice(0, 7); month = addMonths(month, 1)) {
    const boundary = monthEndDate(month) < end ? monthEndDate(month) : end
    if (boundary > date) checkpoints.push(boundary)
  }
  let index = 0
  const points = [opening]
  for (const boundary of checkpoints) {
    while (index < calendar.length && calendar[index][0] <= boundary) {
      const [day, list] = calendar[index++]
      const ordered = list.every(e => Number.isSafeInteger(e.order)) && new Set(list.map(e => e.order)).size === list.length
      const priority = e => e.type === 'settlement' ? 0 : e.cash < 0n || e.reserved > 0n ? 1 : 2
      list.sort((a, b) => (ordered ? a.order - b.order : priority(a) - priority(b)) || textOrder(a.id, b.id))
      const entries = []
      for (const e of list) {
        if (e.cash !== 0n) {
          requireThat(balances.has(e.account), 'UNKNOWN_FORECAST_ACCOUNT')
          balances.set(e.account, plus(balances.get(e.account), e.cash))
        }
        if (e.received !== 0n) {
          requireThat(balances.has(e.to), 'UNKNOWN_FORECAST_ACCOUNT')
          balances.set(e.to, plus(balances.get(e.to), e.received))
        }
        assets = plus(assets, e.assets)
        debt = plus(debt, e.debt)
        reserved = plus(plus(reserved, e.reserved), -(coverage.byItem.get(e.key) ?? 0n))
        bridge = plus(bridge, e.bridge)
        requireThat(debt === null || debt >= 0n, 'NEGATIVE_FORECAST_DEBT')
        requireThat(reserved === null || reserved >= 0n, 'NEGATIVE_FORECAST_RESERVE')
        const after = point(day)
        requireThat(after.pn === null || opening.pn === null || bridge === null || after.pn - opening.pn === bridge, 'UNBALANCED_FORECAST_EVENT')
        if (e.reserved > 0n && (after.free === null || after.free < 0n)) covered = false
        observe(after)
        entries.push({ ...e, after })
      }
      days.push({ ...point(day), entries, ordered })
    }
    points.push(point(boundary))
  }
  const closing = points.at(-1)
  partial ||= closing.pn === null || !covered
  const maximumDeficit = partial || minimum === null ? null : minimum.free < 0n ? -minimum.free : 0n
  return { date, end, opening, closing, points, days, first, minimum, maximumDeficit, firstAccountDeficit, covered, partial, missing }
}

export function targetCapital(expenses, rate, investable) {
  if (expenses === null || rate === null || investable === null) return null
  requireThat(expenses >= 0n && investable >= 0n, 'INVALID_CAPITAL_INPUT')
  const capital = divRound(expenses * ONE, decimal(rate, { positive: true }))
  return { capital, gap: capital > investable ? capital - investable : 0n }
}
