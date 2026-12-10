import { isIsoDate, isYearMonth } from '../dates/local.js'
import { assetCents, liabilityCents } from '../finance/networth.js'
import { plannedCents } from '../finance/budget.js'
import { propertyFlows } from '../finance/property.js'
import { sumCents } from '../money/cents.js'
import { MONEY_FIELDS, RATE_FIELDS, SCHEMA_VERSION, rateLimit } from '../schema/fields.js'

function cents(n) {
  return Number.isInteger(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER
}

function validateSignature(input, errors) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) { errors.push('signature'); return }
  if (!Number.isInteger(input.goal) || input.goal < 1 || input.goal > 3650) errors.push('signature.goal')
  if (!['giorni', 'mesi', 'anni'].includes(input.unit)) errors.push('signature.unit')
  if (!text(input.letter, 20000)) errors.push('signature.letter')
  if (typeof input.mirror !== 'boolean') errors.push('signature.mirror')
  if (!Array.isArray(input.journal)) errors.push('signature.journal')
  else input.journal.forEach((entry, i) => {
    if (!isIsoDate(entry?.date) || !text(entry?.text, 2000)) errors.push('signature.journal[' + i + ']')
  })
  if (!Array.isArray(input.reports)) errors.push('signature.reports')
  else {
    const months = new Set()
    input.reports.forEach((entry, i) => {
      if (!isYearMonth(entry?.month) || months.has(entry.month) || !Number.isSafeInteger(entry.netCents)
        || ![entry.cashCents, entry.incCents, entry.outCents].every(cents) || !text(entry.note, 2000)) {
        errors.push('signature.reports[' + i + ']')
      }
      months.add(entry?.month)
    })
  }
}

function text(value, max) {
  return typeof value === 'string' && value.length <= max
}

export function validateState(input) {
  const errors = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['root'] }
  if (input.schemaVersion !== SCHEMA_VERSION) errors.push('schemaVersion')
  for (const key of MONEY_FIELDS) if (!cents(input[key])) errors.push(key)
  for (const key of RATE_FIELDS) if (!cents(input[key]) || input[key] > rateLimit(key)) errors.push(key)
  if (!Number.isInteger(input.vacancy) || input.vacancy < 0 || input.vacancy > 12) errors.push('vacancy')
  if (typeof input.light !== 'boolean') errors.push('light')
  if (!Array.isArray(input.transactions)) errors.push('transactions')
  else {
    const ids = new Set()
    const totals = new Map()
    input.transactions.forEach((t, i) => {
      const field = 'transactions[' + i + '].'
      if (!text(t?.id, 80) || !t.id.trim() || ids.has(t.id)) errors.push(field + 'id univoco')
      ids.add(t?.id)
      if (!isIsoDate(t?.date)) errors.push(field + 'data di calendario')
      if (!['Spesa', 'Entrata', 'Trasferimento'].includes(t?.type)) errors.push(field + 'tipo')
      if (!text(t?.cat, 80) || !t.cat.trim()) errors.push(field + 'categoria')
      if (!cents(t?.amountCents) || t.amountCents === 0) errors.push(field + 'importo positivo')
      if (!text(t?.note, 500)) errors.push(field + 'nota')
      if (isIsoDate(t?.date) && cents(t.amountCents) && ['Spesa', 'Entrata'].includes(t.type)) {
        const key = t.date.slice(0, 7) + ' ' + t.type
        try { totals.set(key, sumCents(totals.get(key) ?? 0, t.amountCents)) }
        catch { errors.push('Totale mensile fuori intervallo: ' + key) }
      }
    })
  }
  if (!Array.isArray(input.history)) errors.push('history')
  else {
    const dates = new Set()
    input.history.forEach((h, i) => {
      if (!isIsoDate(h?.date) || dates.has(h.date) || !Number.isSafeInteger(h.netCents)) errors.push('history[' + i + ']')
      dates.add(h?.date)
    })
  }
  if (!Array.isArray(input.customGoals)) errors.push('customGoals')
  else {
    for (const g of input.customGoals) {
      if (!g || typeof g.name !== 'string' || !g.name.trim() || g.name.length > 80) errors.push('goal.name')
      if (!g || !cents(g.valueCents) || !cents(g.targetCents) || g.targetCents <= 0) errors.push('goal.value')
    }
  }
  if (!input.categoryLimits || typeof input.categoryLimits !== 'object' || Array.isArray(input.categoryLimits)) errors.push('categoryLimits')
  else {
    for (const [key, value] of Object.entries(input.categoryLimits)) {
      if (typeof key !== 'string' || key.length > 80 || !cents(value) || value <= 0) errors.push('categoryLimits')
    }
  }
  if (!input.meta || typeof input.meta !== 'object' || Array.isArray(input.meta)) errors.push('meta')
  validateSignature(input.signature, errors)
  if (errors.length) return { ok: false, errors }
  for (const [label, calculate] of [
    ['Attività', assetCents], ['Passività', liabilityCents], ['Budget', plannedCents], ['Immobile', propertyFlows]
  ]) {
    try { calculate(input) } catch { errors.push(label + ': totale fuori intervallo') }
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [], state: structuredClone(input) }
}
