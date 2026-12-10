import { netWorthCents } from './networth.js'

export function addTransaction(state, tx) {
  return { ...state, transactions: [...state.transactions, tx] }
}

export function removeTransaction(state, id) {
  return { ...state, transactions: state.transactions.filter(t => t.id !== id) }
}

export function recordSnapshot(state, dateISO) {
  const history = state.history.filter(h => h.date !== dateISO)
  history.push({ date: dateISO, netCents: netWorthCents(state) })
  return { ...state, history }
}
