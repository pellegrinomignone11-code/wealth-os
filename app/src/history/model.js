// Phase 03 · M1 Smart Transaction History — projection of the ledger (pure functions, no engine access, no writes).
// Everything here is derived from the authoritative events of the book (journal), the card claims and the chart of
// accounts; nothing is stored. Amounts are BigInt minor units throughout.
//
// Economic effect of an event = − Σ of its postings on income and expense accounts: an expense is negative, an income
// positive, a refund positive (it credits the expense category back), a transfer zero (its fee, if any, negative), a
// reversal the exact opposite of its original. So the month's totals are the ledger's own totals, and a reversed
// movement and its reversal add up to zero: nothing is counted twice and nothing is hidden.

import { projectMonth } from './projection.js'

// D71 (replaces the temporary M1 guard): a closed-period movement is reversed as a historical adjustment, today.
export const CLOSED_MOVEMENT_MESSAGE = 'Periodo chiuso: l’annullamento sarà una rettifica storica, registrata oggi e riferita al suo mese, che resta invariato.'

const ECONOMIC = new Set(['income', 'expense'])
export const KIND_LABEL = {
  expense: 'Spesa', cardPurchase: 'Spesa con carta', income: 'Entrata', transfer: 'Trasferimento', refund: 'Rimborso',
  reversal: 'Annullamento', cardSettlement: 'Saldo carta', adjustment: 'Correzione del saldo', fee: 'Commissione',
  reclassification: 'Riclassificazione'
}
// The kinds a person filters by (a card purchase is a spending, as the person sees it).
export const TYPE_OF = { expense: 'expense', cardPurchase: 'expense', fee: 'expense', income: 'income', transfer: 'transfer',
  cardSettlement: 'transfer', refund: 'refund', reversal: 'reversal', adjustment: 'adjustment', reclassification: 'reclassification' }
export const TYPE_LABEL = { expense: 'Spese', income: 'Entrate', transfer: 'Trasferimenti', refund: 'Rimborsi', reversal: 'Annullamenti',
  adjustment: 'Correzioni del saldo', reclassification: 'Riclassificazioni' }
export const STATUS_LABEL = { active: 'Attivo', reversed: 'Annullato', refunded: 'Rimborsato', partial: 'Rimborsato in parte' }
const SPENDING = new Set(['expense', 'cardPurchase', 'fee'])

/**
 * @param events      journal events of the active book (any order)
 * @param cardEvents  Map eventId → { cardId, contractId } (claims of type card-event)
 * @param ledger      chart of accounts rows ({ id, class, label, monetary })
 */
// Phase 03: `historical` Map eventId → { period, originalId } (claims historical-adjustment, D71/D72), `reclassified`
// Map originalId → { version, effective } (claims reclassification, D72), `records` the C1 metadata rows.
export function buildHistory({ events, cardEvents = new Map(), ledger, historical = new Map(), reclassified = new Map(), records = [] }) {
  const classOf = new Map(ledger.map(a => [a.id, a.class]))
  const monetary = new Map(ledger.map(a => [a.id, a.monetary === true]))
  const rows = new Map()
  for (const event of events) {
    if (event.kind === 'opening') continue
    let effect = 0n, inflow = 0n, outflow = 0n
    const categories = [], money = []
    for (const line of event.postings) {
      const minor = BigInt(line.minor)
      if (ECONOMIC.has(classOf.get(line.accountId))) { effect -= minor; categories.push({ id: line.accountId, minor: -minor }) }
      else if (monetary.get(line.accountId)) { money.push({ id: line.accountId, minor }); if (minor > 0n) inflow += minor; else outflow -= minor }
    }
    const moved = inflow > outflow ? inflow : outflow // the size of what moved between accounts (a one-sided correction too)
    const spent = SPENDING.has(event.kind) ? categories.filter(c => c.minor < 0n).reduce((sum, c) => sum - c.minor, 0n) : 0n
    rows.set(event.id, {
      id: event.id, sequence: event.sequence, kind: event.kind, type: TYPE_OF[event.kind] ?? 'adjustment', date: event.date,
      reason: event.reason ?? '', createdAt: event.createdAt ?? null, originalId: event.originalId ?? null,
      effect, moved, categories, money, cardId: cardEvents.get(event.id)?.cardId ?? null,
      spent, refunded: 0n, refunds: [], reversedBy: null, status: 'active',
      historical: historical.get(event.id) ?? null, holdId: cardEvents.get(event.id)?.holdId ?? null
    })
  }
  // Links: refunds and reversals point at their original; the original learns about them (never the other way round).
  for (const row of rows.values()) {
    const original = row.originalId ? rows.get(row.originalId) : null
    if (!original) continue
    if (row.kind === 'reversal') { original.reversedBy = row.id; row.reclassifies = original.kind === 'reclassification' }
    if (row.kind === 'refund') original.refunds.push(row.id)
    if (row.kind === 'reclassification') (original.reclassifications ??= []).push(row.id)
    if (!row.cardId) row.cardId = original.cardId
  }
  const recordById = new Map(records.map(r => [r.id, r])) // benchmark 10k: a linear search per movement was O(n·m)
  // D65: a reversed refund no longer counts; the original's net refunded is the sum of its live refunds.
  for (const row of rows.values()) {
    row.refunded = row.refunds.reduce((sum, id) => rows.get(id)?.reversedBy ? sum : sum + rows.get(id).effect, 0n)
    row.liveRefunds = row.refunds.filter(id => !rows.get(id)?.reversedBy)
    row.effective = reclassified.get(row.id)?.effective.map(p => ({ id: p.categoryId, minor: BigInt(p.minor) })) ?? null
    row.reclassVersion = reclassified.get(row.id)?.version ?? 0
    const meta = recordById.get('movement:' + row.id)
    row.note = meta?.state === 'active' ? meta.value.note : ''
    row.tags = meta?.state === 'active' ? meta.value.tags : []
    row.metaVersion = meta?.version ?? 0
  }
  // The amount a filter compares (gate M1): what was transferred for a transfer or a card payment (never its fee alone),
  // the economic effect otherwise, the moved amount for a one-sided correction; a reversal has its original's amount.
  for (const row of rows.values()) {
    const inflow = row.money.reduce((sum, a) => a.minor > 0n ? sum + a.minor : sum, 0n)
    row.amount = row.type === 'transfer' ? inflow : row.effect !== 0n ? (row.effect < 0n ? -row.effect : row.effect) : row.moved
  }
  for (const row of rows.values()) if (row.kind === 'reversal' && rows.get(row.originalId)) row.amount = rows.get(row.originalId).amount
  for (const row of rows.values()) {
    row.refundable = row.reversedBy || !SPENDING.has(row.kind) ? 0n : row.spent - row.refunded
    row.status = row.reversedBy ? 'reversed' : row.refunded > 0n && row.refundable === 0n ? 'refunded' : row.refunded > 0n ? 'partial' : 'active'
    // D65: a live refund can be reversed; D72: a reclassification too. A movement with live refunds cannot.
    row.canReverse = !row.reversedBy && row.liveRefunds.length === 0 && !['reversal', 'adjustment'].includes(row.kind)
    row.canRefund = row.refundable > 0n
    row.canRepeat = ['expense', 'cardPurchase', 'income'].includes(row.kind)
  }
  const movements = [...rows.values()].sort((a, b) => a.date === b.date ? b.sequence - a.sequence : a.date < b.date ? 1 : -1)
  return { movements, byId: rows }
}

// Month summary from the same effects: income = Σ positive income-category effects, expenses = Σ effects on expense
// categories (refunds and reversals reduce them), net = their difference. Equal to the ledger's month totals.
// Phase 03: the shared projection (projection.js) — historical adjustments apart, never ordinary consumption.
export function monthSummary(movements, month, ledger, view = 'historical') {
  const classes = new Map(ledger.map(a => [a.id, a.class]))
  return projectMonth(movements, month, id => classes.get(id), { view })
}

// ---------- Search and filters (local, combinable) ----------
const fold = text => String(text ?? '').toLocaleLowerCase('it-IT').normalize('NFD').replace(/[̀-ͯ]/g, '')
const amountText = minor => { const abs = minor < 0n ? -minor : minor; return `${abs / 100n},${String(abs % 100n).padStart(2, '0')}` }

export function searchText(m, names) {
  return fold([m.reason, KIND_LABEL[m.kind], ...m.categories.map(c => names.category(c.id)), ...m.money.map(a => names.account(a.id)),
    m.cardId ? names.card(m.cardId) : '', amountText(m.effect || m.moved)].join(' '))
}

export const EMPTY_FILTERS = Object.freeze({ query: '', from: '', to: '', accounts: [], cards: [], types: [], categories: [], merchant: '', statuses: [], min: '', max: '' })
// A filter is applied only when every bound is valid: amounts as euros with at most 2 decimals, and no inverted range
// (amounts or dates). The sheet shows the problem and keeps «Mostra» disabled; nothing half-valid stays active.
export function filterProblems(f) {
  const min = f.min ? euroToMinor(f.min) : 0n, max = f.max ? euroToMinor(f.max) : 0n
  const problems = []
  if (min === null) problems.push('min')
  if (max === null) problems.push('max')
  if (min !== null && max !== null && f.min && f.max && min > max) problems.push('amount-range')
  if (f.from && f.to && f.from > f.to) problems.push('date-range')
  return problems
}
export const PROBLEM_TEXT = { min: 'Importo minimo non valido.', max: 'Importo massimo non valido.',
  'amount-range': 'L’importo minimo supera il massimo.', 'date-range': 'La data iniziale è successiva a quella finale.',
  date: 'Data non valida: usa gg/mm/aaaa.' }
export const activeFilterCount = f => ['from', 'to', 'merchant', 'min', 'max'].filter(k => f[k]).length +
  ['accounts', 'cards', 'types', 'categories', 'statuses'].reduce((n, k) => n + f[k].length, 0)

// Amount bounds are typed as euros ("12,50") and compared with the movement's `amount`.
export const euroToMinor = text => {
  const match = /^\s*(\d{1,9})(?:[,.](\d{1,2}))?\s*$/.exec(String(text ?? ''))
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0')) : null
}
export function applyFilters(movements, f, names) {
  const tokens = fold(f.query).split(/\s+/).filter(Boolean)
  const min = euroToMinor(f.min), max = euroToMinor(f.max)
  const merchant = fold(f.merchant)
  if (filterProblems(f).length) return [] // an invalid bound is never silently ignored
  return movements.filter(m => {
    if (f.from && m.date < f.from) return false
    if (f.to && m.date > f.to) return false
    if (f.accounts.length && !m.money.some(a => f.accounts.includes(a.id))) return false
    if (f.cards.length && !f.cards.includes(m.cardId)) return false
    if (f.types.length && !f.types.includes(m.type)) return false
    if (f.categories.length && !m.categories.some(c => f.categories.includes(c.id))) return false
    if (merchant && !fold(m.reason).includes(merchant)) return false
    if (f.statuses.length && !f.statuses.includes(m.status)) return false
    if (min !== null && m.amount < min) return false
    if (max !== null && m.amount > max) return false
    if (tokens.length) { const text = searchText(m, names); if (!tokens.every(t => text.includes(t))) return false }
    return true
  })
}

export function groupByDay(movements) {
  const days = []
  for (const m of movements) {
    const last = days.at(-1)
    if (last?.date === m.date) last.items.push(m)
    else days.push({ date: m.date, items: [m] })
  }
  return days
}

// ---------- CSV (selected or filtered movements) ----------
// Semicolon-separated (Italian spreadsheets), UTF-8 with BOM. Text cells that a spreadsheet would read as a formula
// (= + - @, tab, carriage return at the start) are neutralised with a leading apostrophe. Amounts are generated here
// as plain numbers ("-41,50") and never come from free text, so they stay numeric.
// Gate M1: also after leading whitespace or control characters (" =1+1", "\u0000=…"), and the full-width forms.
const FORMULA = /^[\s\u0000-\u001f\u007f-\u009f\u00a0\u2000-\u200b\u2028\u2029\u3000\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/
export const csvText = value => {
  const text = String(value ?? '')
  const safe = FORMULA.test(text) ? "'" + text : text
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
const csvAmount = minor => (minor < 0n ? '-' : '') + amountText(minor)
export function toCsv(movements, names) {
  const head = ['Data', 'Tipo', 'Descrizione', 'Categoria', 'Conto', 'Carta', 'Effetto economico', 'Importo spostato', 'Stato', 'Id']
  const lines = movements.map(m => [csvText(m.date), csvText(KIND_LABEL[m.kind] ?? m.kind), csvText(m.reason),
    csvText(m.categories.map(c => names.category(c.id)).join(' + ')), csvText(m.money.map(a => names.account(a.id)).join(' + ')),
    csvText(m.cardId ? names.card(m.cardId) : ''), csvAmount(m.effect), csvAmount(m.moved), csvText(STATUS_LABEL[m.status]), csvText(m.id)].join(';'))
  return '﻿' + [head.join(';'), ...lines].join('\r\n') + '\r\n'
}
