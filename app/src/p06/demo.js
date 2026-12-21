// Synthetic data from the approved specification. No import of any current-book adapter.
import { addMonths, monthEndDate } from '../../../engine/phase04/dates.js'
import { event } from '../../../engine/phase06/project.js'

export const snapshot = { bookId: 'p06-synthetic', generation: 1, revision: 0, date: '2026-12-31',
  accounts: [{ id: 'demo', cash: 1200000n }], assets: 11000000n, debt: 6000000n, reserved: 300000n }
export const rows = [
  ['income', 'Reddito', '05', 260000n], ['expense', 'Spese variabili', '08', 140000n],
  ['installment', 'Rata mutuo', '15', 60000n], ['investment', 'Investimenti', '20', 30000n],
]
export const events = Array.from({ length: 60 }, (_, i) => {
  const month = addMonths('2026-12', i + 1)
  return rows.map(([type, label, day, minor]) => event({ id: month + ':' + type, date: month + '-' + day, source: type, label, type, minor,
    account: 'demo', ...(type === 'installment' ? { principal: 40000n, interest: 20000n } : {}) }))
}).flat()
export const stress = { id: 'stress', name: 'Stress reddito', scope: snapshot, edits: [
  { source: 'income', from: '2027-01-01', to: '2027-03-31', delta: -50000n },
  { source: 'expense', from: '2027-01-01', to: '2027-12-31', delta: 20000n },
] }
export const noIncome = { id: 'no-income', name: 'Senza reddito', scope: snapshot, edits: [
  { source: 'income', from: '2027-01-01', to: '2031-12-31', delta: -260000n },
  { source: 'investment', from: '2027-01-01', to: '2031-12-31', delta: -30000n },
] }
export const contributions = minor => Array.from({ length: 60 }, (_, i) => {
  const date = monthEndDate(addMonths('2026-12', i + 1))
  return event({ id: date + ':goal', date, type: 'reserve', label: 'Accantonamento', source: 'goal', minor })
})
