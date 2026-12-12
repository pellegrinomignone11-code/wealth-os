import { createDefaultState, MONEY_FIELDS, RATE_FIELDS } from '../schema/fields.js'
import { decimalToScaled } from '../money/cents.js'
import { validateState } from '../validate/validate.js'

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function migrateV0(data) {
  const warnings = []
  const state = createDefaultState()
  const object = value => value && typeof value === 'object' && !Array.isArray(value)
  state.meta.migratedFrom = 'v0'
  for (const key of MONEY_FIELDS) {
    if (!(key in data)) continue
    const n = finite(data[key])
    if (n == null || n < 0) {
      warnings.push(key + ': valore assente dal risultato perché non valido')
      continue
    }
    state[key] = decimalToScaled(n, 2)
  }
  for (const key of RATE_FIELDS) {
    if (!(key in data)) continue
    const n = finite(data[key])
    if (n == null || n < 0) {
      warnings.push(key + ': valore assente dal risultato perché non valido')
      continue
    }
    state[key] = decimalToScaled(n, 2)
  }
  if ('vacancy' in data) {
    if (Number.isInteger(data.vacancy) && data.vacancy >= 0 && data.vacancy <= 12) state.vacancy = data.vacancy
    else warnings.push('vacancy: mesi sfitti non validi')
  }
  if (typeof data.light === 'boolean') state.light = data.light
  else if ('light' in data) warnings.push('light: preferenza tema non valida')
  if ('transactions' in data && !Array.isArray(data.transactions)) throw new Error('transactions')
  if ('history' in data && !Array.isArray(data.history)) throw new Error('history')
  state.transactions = []
  if (Array.isArray(data.transactions)) {
    data.transactions.forEach((t, i) => {
      const amount = t && finite(t.amount)
      if (!t || amount == null || amount < 0 || typeof t.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) {
        warnings.push('transactions[' + i + ']: riga non convertibile')
        return
      }
      if (!['Spesa', 'Entrata', 'Trasferimento'].includes(t.type)) {
        warnings.push('transactions[' + i + ']: riga non convertibile')
        return
      }
      if (typeof t.id !== 'string' || !t.id.trim() || t.id.length > 80) warnings.push('transactions[' + i + '].id: identificativo assegnato')
      if (t.cat != null && (typeof t.cat !== 'string' || !t.cat.trim() || t.cat.length > 80)
        || t.note != null && (typeof t.note !== 'string' || t.note.length > 500)) {
        warnings.push('transactions[' + i + ']: categoria o nota abbreviata')
      }
      state.transactions.push({
        id: typeof t.id === 'string' && t.id.trim().length > 0 && t.id.length <= 80 ? t.id : `legacy-${i}`,
        date: t.date,
        type: t.type,
        cat: typeof t.cat === 'string' && t.cat.trim() ? t.cat.slice(0, 80) : 'Altro',
        amountCents: decimalToScaled(amount, 2),
        note: typeof t.note === 'string' ? t.note.slice(0, 500) : ''
      })
    })
  }
  state.history = []
  if (Array.isArray(data.history)) {
    for (const [i, item] of data.history.entries()) {
      if (!item || typeof item.date !== 'string' || item.date.length > 32 || /[\r\n]/.test(item.date) || finite(item.net) == null) {
        warnings.push('history[' + i + ']: rilevazione non convertibile')
        continue
      }
      state.history.push({ date: item.date, netCents: decimalToScaled(item.net, 2) })
    }
  }
  state.customGoals = []
  if (Array.isArray(data.customGoals)) {
    for (const [i, g] of data.customGoals.entries()) {
      const value = g && finite(g.value)
      const target = g && finite(g.target)
      if (!g || typeof g.name !== 'string' || !g.name.trim() || value == null || value < 0 || target == null || target <= 0) {
        warnings.push('customGoals[' + i + ']: obiettivo non convertibile')
        continue
      }
      if (g.name.trim().length > 80) warnings.push('customGoals[' + i + '].name: nome abbreviato')
      state.customGoals.push({
        name: g.name.trim().slice(0, 80),
        valueCents: decimalToScaled(value, 2),
        targetCents: decimalToScaled(target, 2)
      })
    }
  }
  if ('customGoals' in data && !Array.isArray(data.customGoals)) warnings.push('customGoals: elenco non convertibile')
  state.categoryLimits = Object.create(null)
  if (object(data.categoryLimits)) {
    for (const [key, value] of Object.entries(data.categoryLimits)) {
      const n = finite(value)
      if (n == null || n <= 0 || !key.trim() || key.length > 80) { warnings.push('categoryLimits: limite con nome o valore non valido'); continue }
      state.categoryLimits[key.slice(0, 80)] = decimalToScaled(n, 2)
    }
  }
  if ('categoryLimits' in data && !object(data.categoryLimits)) warnings.push('categoryLimits: mappa non convertibile')
  if ('signature' in data && !object(data.signature)) warnings.push('signature: sezione non convertibile')
  if (object(data.signature)) {
    const x = data.signature
    if ('goal' in x && (!Number.isInteger(x.goal) || x.goal < 1 || x.goal > 3650)) warnings.push('signature.goal: obiettivo autonomia fuori intervallo')
    if ('unit' in x && !['giorni', 'mesi', 'anni'].includes(x.unit)) warnings.push('signature.unit: unità sconosciuta')
    if ('letter' in x && typeof x.letter !== 'string') warnings.push('signature.letter: testo non convertibile')
    if ('mirror' in x && typeof x.mirror !== 'boolean') warnings.push('signature.mirror: preferenza non valida')
    if (x.journal !== undefined && (!Array.isArray(x.journal) || x.journal.some(z => !z || typeof z.text !== 'string' || z.text.length > 2000))) warnings.push('signature.journal: voci non convertibili integralmente')
    if (x.reports !== undefined && (!Array.isArray(x.reports) || x.reports.some(z => !z || typeof z.month !== 'string' || finite(z.net) == null || (typeof z.note === 'string' && z.note.length > 2000)))) warnings.push('signature.reports: voci non convertibili integralmente')
    if (typeof x.letter === 'string' && x.letter.length > 20000) warnings.push('signature.letter: testo abbreviato')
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

export function migrateRaw(raw, { localLegacy = false } = {}) {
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
    return { state: checked.state, warnings: Array.isArray(checked.state.meta.migrationWarnings) ? checked.state.meta.migrationWarnings.filter(w => typeof w === 'string') : [] }
  }
  if (data.schemaVersion != null) {
    const error = new Error('unknown-schema')
    error.code = 'schema'
    throw error
  }
  const legacyFields = [...MONEY_FIELDS, ...RATE_FIELDS, 'vacancy', 'light', 'transactions', 'history', 'customGoals', 'categoryLimits', 'signature']
  const keys = Object.keys(data)
  const hasLegacyMoney = MONEY_FIELDS.some(key => typeof data[key] === 'number')
  const hasLegacyRows = ['transactions', 'history'].some(key => Array.isArray(data[key]) && data[key].length > 0)
  const ledgerShape = Array.isArray(data.transactions) && Array.isArray(data.history)
  const recognizable = localLegacy ? (hasLegacyMoney || hasLegacyRows) : ledgerShape && (hasLegacyMoney || hasLegacyRows)
  if (Object.hasOwn(data, 'schemaVersion') || !keys.every(key => legacyFields.includes(key)) || !recognizable) {
    throw new Error('Formato legacy non riconosciuto')
  }
  return migrateV0(data)
}
