import { MONEY_FIELDS, RATE_FIELDS, SCHEMA_VERSION } from '../schema/fields.js'

function cents(n) {
  return Number.isInteger(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER
}

function cleanSignature(input = {}) {
  const units = ['giorni', 'mesi', 'anni']
  const goal = Number.isInteger(input.goal) ? Math.max(1, Math.min(3650, input.goal)) : 365
  return {
    goal,
    unit: units.includes(input.unit) ? input.unit : 'giorni',
    letter: typeof input.letter === 'string' ? input.letter.slice(0, 20000) : '',
    journal: Array.isArray(input.journal)
      ? input.journal.filter(z => z && typeof z.text === 'string' && typeof z.date === 'string').map(z => ({
        date: z.date.slice(0, 32),
        text: z.text.slice(0, 2000)
      }))
      : [],
    reports: Array.isArray(input.reports)
      ? input.reports.filter(z => z && typeof z.month === 'string' && Number.isInteger(z.netCents)).map(z => ({
        month: z.month,
        netCents: z.netCents,
        cashCents: Number.isInteger(z.cashCents) ? z.cashCents : 0,
        incCents: Number.isInteger(z.incCents) ? z.incCents : 0,
        outCents: Number.isInteger(z.outCents) ? z.outCents : 0,
        note: typeof z.note === 'string' ? z.note.slice(0, 2000) : ''
      }))
      : [],
    mirror: input.mirror !== false
  }
}

export function validateState(input) {
  const errors = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['root'] }
  if (input.schemaVersion !== SCHEMA_VERSION) errors.push('schemaVersion')
  for (const key of MONEY_FIELDS) if (!cents(input[key])) errors.push(key)
  for (const key of RATE_FIELDS) if (!cents(input[key]) || input[key] > 100000) errors.push(key)
  if (!Number.isInteger(input.vacancy) || input.vacancy < 0 || input.vacancy > 12) errors.push('vacancy')
  if (typeof input.light !== 'boolean') errors.push('light')
  if (!Array.isArray(input.transactions)) errors.push('transactions')
  else {
    for (const t of input.transactions) {
      if (!t || typeof t.id !== 'string' || t.id.length < 1 || t.id.length > 80) errors.push('transaction.id')
      if (!t || typeof t.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) errors.push('transaction.date')
      if (!t || !['Spesa', 'Entrata', 'Trasferimento'].includes(t.type)) errors.push('transaction.type')
      if (!t || typeof t.cat !== 'string' || t.cat.length > 80) errors.push('transaction.cat')
      if (!t || !cents(t.amountCents)) errors.push('transaction.amount')
      if (!t || typeof t.note !== 'string' || t.note.length > 500) errors.push('transaction.note')
    }
  }
  if (!Array.isArray(input.history)) errors.push('history')
  else {
    for (const h of input.history) {
      if (!h || typeof h.date !== 'string' || h.date.length < 1 || h.date.length > 32 || /[\r\n]/.test(h.date)) errors.push('history.date')
      if (!h || !Number.isInteger(h.netCents)) errors.push('history.net')
    }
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
  if (!input.meta || typeof input.meta !== 'object') errors.push('meta')
  if (errors.length) return { ok: false, errors }
  const state = structuredClone(input)
  state.signature = cleanSignature(input.signature)
  state.meta = {
    lastExportAt: typeof input.meta.lastExportAt === 'string' ? input.meta.lastExportAt : null,
    migratedFrom: input.meta.migratedFrom === 'v0' ? 'v0' : null,
    migrationWarnings: Array.isArray(input.meta.migrationWarnings) ? input.meta.migrationWarnings.filter(w => typeof w === 'string').slice(0, 50) : [],
    runwayModel: 'total-liquidity-v1'
  }
  return { ok: true, errors: [], state }
}
