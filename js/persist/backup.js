import { createDefaultState, MONEY_FIELDS, RATE_FIELDS } from '../schema/fields.js'
import { migrateRaw } from '../migrate/migrate.js'
import { KEY_RECOVERY, KEY_SAFETY, KEY_V1, MANAGED_KEYS } from './keys.js'
import { moneyToInput } from '../format/format.js'
import { safeSet } from './storage.js'

function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function transactionsToCsv(transactions) {
  const lines = transactions.map(t => [
    t.date,
    t.type,
    t.cat,
    moneyToInput(t.amountCents),
    t.note
  ].map(csvCell).join(';'))
  return `data;tipo;categoria;importo;nota\n${lines.join('\n')}`
}

export function prepareExport(state, nowIso) {
  const next = structuredClone(state)
  next.meta = { ...next.meta, lastExportAt: nowIso }
  return { state: next, text: JSON.stringify(next, null, 2) }
}

export function parseBackup(raw) {
  return migrateRaw(raw)
}

export function commitImport(storage, currentRaw, nextState) {
  if (currentRaw != null) {
    const snap = safeSet(storage, KEY_SAFETY, JSON.stringify({ savedAt: new Date().toISOString(), raw: currentRaw }))
    if (!snap.ok) return snap
  }
  return safeSet(storage, KEY_V1, JSON.stringify(nextState))
}

export function resetRecoverable(storage, currentRaw) {
  const snap = safeSet(storage, KEY_RECOVERY, JSON.stringify({ savedAt: new Date().toISOString(), raw: currentRaw }))
  if (!snap.ok) return snap
  const fresh = createDefaultState()
  const written = safeSet(storage, KEY_V1, JSON.stringify(fresh))
  if (!written.ok) return written
  return { ok: true, state: fresh }
}

export function undoReset(storage) {
  const rec = storage.getItem(KEY_RECOVERY)
  if (!rec) return { ok: false, reason: 'missing' }
  let parsed
  try {
    parsed = JSON.parse(rec)
  } catch {
    return { ok: false, reason: 'corrupt' }
  }
  try {
    const { state } = migrateRaw(parsed.raw)
    const written = safeSet(storage, KEY_V1, JSON.stringify(state))
    if (!written.ok) return written
    return { ok: true, state }
  } catch {
    return { ok: false, reason: 'corrupt' }
  }
}

export function purgeAll(storage) {
  for (const key of MANAGED_KEYS) {
    try {
      storage.removeItem(key)
    } catch {
      return { ok: false, reason: 'remove' }
    }
  }
  for (const key of MANAGED_KEYS) {
    if (storage.getItem(key) != null) return { ok: false, reason: 'residue', key }
  }
  return { ok: true, state: createDefaultState() }
}

export function previewBackup(raw, current) {
  const { state, warnings } = parseBackup(raw)
  const counts = [
    ['Movimenti', current?.transactions.length ?? 0, state.transactions.length],
    ['Rilevazioni', current?.history.length ?? 0, state.history.length],
    ['Obiettivi', current?.customGoals.length ?? 0, state.customGoals.length],
    ['Limiti categoria', Object.keys(current?.categoryLimits ?? {}).length, Object.keys(state.categoryLimits).length],
    ['Decisioni', current?.signature.journal.length ?? 0, state.signature.journal.length],
    ['Rendiconti', current?.signature.reports.length ?? 0, state.signature.reports.length]
  ]
  const changes = [...MONEY_FIELDS, ...RATE_FIELDS, 'vacancy']
    .filter(key => current?.[key] !== state[key])
    .map(key => [key, current?.[key], state[key]])
  const compared = [
    ['Movimenti', current?.transactions, state.transactions, 'id'],
    ['Rilevazioni', current?.history, state.history, 'date'],
    ['Rendiconti', current?.signature.reports, state.signature.reports, 'month']
  ].map(([label, before, after, key]) => {
    const previous = new Map((before ?? []).map(row => [row[key], JSON.stringify(row)]))
    const next = new Map(after.map(row => [row[key], JSON.stringify(row)]))
    let added = 0
    let modified = 0
    let removed = 0
    for (const [id, value] of next) {
      if (!previous.has(id)) added++
      else if (previous.get(id) !== value) modified++
    }
    for (const id of previous.keys()) if (!next.has(id)) removed++
    return [label, added, modified, removed]
  })
  return { state, warnings, counts, changes, compared }
}
