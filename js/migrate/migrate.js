import { createDefaultState, MONEY_FIELDS, RATE_FIELDS } from '../schema/fields.js'
import { decimalToScaled } from '../money/cents.js'
import { validateState } from '../validate/validate.js'

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function migrateV0(data) {
  const warnings = []
  const state = createDefaultState()
  state.meta.migratedFrom = 'v0'
  for (const key of MONEY_FIELDS) {
    if (!(key in data)) continue
    const n = finite(data[key])
    if (n == null || n < 0) {
      warnings.push(key)
      continue
    }
    state[key] = decimalToScaled(n, 2)
  }
  for (const key of RATE_FIELDS) {
    if (!(key in data)) continue
    const n = finite(data[key])
    if (n == null || n < 0) {
      warnings.push(key)
      continue
    }
    state[key] = decimalToScaled(n, 2)
  }
  if (finite(data.vacancy) != null && data.vacancy >= 0) {
    state.vacancy = Math.max(0, Math.min(12, Math.round(data.vacancy)))
  }
  if (typeof data.light === 'boolean') state.light = data.light
  if ('transactions' in data && !Array.isArray(data.transactions)) throw new Error('transactions')
  if ('history' in data && !Array.isArray(data.history)) throw new Error('history')
  state.transactions = []
  if (Array.isArray(data.transactions)) {
    data.transactions.forEach((t, i) => {
      const amount = t && finite(t.amount)
      if (!t || amount == null || amount < 0 || typeof t.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) {
        warnings.push('transaction')
        return
      }
      if (!['Spesa', 'Entrata', 'Trasferimento'].includes(t.type)) {
        warnings.push('transaction')
        return
      }
      state.transactions.push({
        id: typeof t.id === 'string' && t.id.length > 0 && t.id.length <= 80 ? t.id : `legacy-${i}`,
        date: t.date,
        type: t.type,
        cat: typeof t.cat === 'string' && t.cat ? t.cat.slice(0, 80) : 'Altro',
        amountCents: decimalToScaled(amount, 2),
        note: typeof t.note === 'string' ? t.note.slice(0, 500) : ''
      })
    })
  }
  state.history = []
  if (Array.isArray(data.history)) {
    for (const item of data.history) {
      if (!item || typeof item.date !== 'string' || item.date.length > 32 || /[\r\n]/.test(item.date) || finite(item.net) == null) {
        warnings.push('history')
        continue
      }
      state.history.push({ date: item.date, netCents: decimalToScaled(item.net, 2) })
    }
  }
  state.customGoals = []
  if (Array.isArray(data.customGoals)) {
    for (const g of data.customGoals) {
      const value = g && finite(g.value)
      const target = g && finite(g.target)
      if (!g || typeof g.name !== 'string' || !g.name.trim() || value == null || value < 0 || target == null || target <= 0) {
        warnings.push('goal')
        continue
      }
      state.customGoals.push({
        name: g.name.trim().slice(0, 80),
        valueCents: decimalToScaled(value, 2),
        targetCents: decimalToScaled(target, 2)
      })
    }
  }
  state.categoryLimits = {}
  if (data.categoryLimits && typeof data.categoryLimits === 'object') {
    for (const [key, value] of Object.entries(data.categoryLimits)) {
      const n = finite(value)
      if (n == null || n <= 0) continue
      state.categoryLimits[key.slice(0, 80)] = decimalToScaled(n, 2)
    }
  }
  if (data.signature && typeof data.signature === 'object') {
    const x = data.signature
    state.signature = {
      goal: Math.max(1, Math.min(3650, Math.round(finite(x.goal) ?? 365))),
      unit: ['giorni', 'mesi', 'anni'].includes(x.unit) ? x.unit : 'giorni',
      letter: typeof x.letter === 'string' ? x.letter.slice(0, 20000) : '',
      journal: Array.isArray(x.journal) ? x.journal.filter(z => z && typeof z.text === 'string').map(z => ({
        date: String(z.date ?? '').slice(0, 32),
        text: z.text.slice(0, 2000)
      })) : [],
      reports: Array.isArray(x.reports) ? x.reports.filter(z => z && typeof z.month === 'string' && finite(z.net) != null).map(z => ({
        month: z.month,
        netCents: decimalToScaled(z.net, 2),
        cashCents: decimalToScaled(finite(z.cash) ?? 0, 2),
        incCents: decimalToScaled(finite(z.inc) ?? 0, 2),
        outCents: decimalToScaled(finite(z.out) ?? 0, 2),
        note: typeof z.note === 'string' ? z.note.slice(0, 2000) : ''
      })) : [],
      mirror: x.mirror !== false
    }
  }
  state.meta.migrationWarnings = warnings
  const checked = validateState(state)
  if (!checked.ok) throw new Error(`migrate-invalid:${checked.errors.join(',')}`)
  return { state: checked.state, warnings }
}

export function migrateRaw(raw) {
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    const error = new Error('json')
    error.code = 'json'
    throw error
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const error = new Error('shape')
    error.code = 'shape'
    throw error
  }
  if (data.schemaVersion === 1) {
    const checked = validateState(data)
    if (!checked.ok) {
      const error = new Error(`invalid-v1:${checked.errors.join(',')}`)
      error.code = 'invalid'
      throw error
    }
    return { state: checked.state, warnings: [] }
  }
  if (data.schemaVersion != null) {
    const error = new Error('unknown-schema')
    error.code = 'schema'
    throw error
  }
  return migrateV0(data)
}
