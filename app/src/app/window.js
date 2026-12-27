// Phase 07 M5 (EB-02) — totals of the book at the end of any recent day, from one read transaction that touches only the
// journal rows of the days needed: the balances of today, taken back one day at a time. The same figures as
// engine.query({ through }), which replays the whole journal for every date (p07.equivalence.test.js compares them).
import { position } from '../../../engine/domain/ledger.js'

const DAY = 86400000
const next = (date, days = 1) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10)
// Above this many days, one read of the whole index costs less than one request per day.
const MAX_DAYS = 400

// → { query({ through }) } for every date from `first` on: later than the last movement, or before `first` → refused.
export async function ledgerWindow(port, first) {
  const { accounts, credit, balances, days } = await port.transaction(['control', 'books', 'accounts', 'balances', 'cardContracts', 'journal'], 'readonly', async tx => {
    const control = await tx.get('control', 'active'), id = control?.activeBookId
    if (!id || control.purge) throw Object.assign(new Error('NO_ACTIVE_BOOK'), { code: 'NO_ACTIVE_BOOK' })
    const [book, accounts, balances, contracts] = await Promise.all([tx.get('books', id), tx.list('accounts', [id]), tx.list('balances', [id]), tx.list('cardContracts', [id])])
    const last = book.meta.lastDate ?? null, days = new Map(), wanted = []
    if (last) for (let day = next(first); day <= last && wanted.length <= MAX_DAYS; day = next(day)) wanted.push(day)
    if (wanted.length > MAX_DAYS) {
      for (const event of await tx.list('journal', [id], 'date')) if (event.date > first) days.set(event.date, [...(days.get(event.date) ?? []), event])
    } else (await Promise.all(wanted.map(day => tx.list('journal', [id, day], 'date')))).forEach((events, i) => { if (events.length) days.set(wanted[i], events) })
    return { accounts, credit: new Set(contracts.map(row => row.liability)), balances: new Map(balances.map(row => [row.accountId, BigInt(row.minor)])), days }
  })
  const dates = [...days.keys()].sort().reverse()
  return {
    query: async ({ through }) => {
      if (through < first) throw Object.assign(new Error('OUTSIDE_WINDOW'), { code: 'OUTSIDE_WINDOW' })
      const at = new Map(balances)
      for (const day of dates) {
        if (day <= through) break
        for (const event of days.get(day)) for (const { accountId, minor } of event.postings) at.set(accountId, (at.get(accountId) ?? 0n) - BigInt(minor))
      }
      return { totals: Object.fromEntries(Object.entries(position(accounts, at, credit)).map(([name, value]) => [name, value.toString()])) }
    }
  }
}
// The day before a month: where the window of that month starts.
export const before = month => next(month + '-01', -1)
