// Phase 03 · M3 Financial Radar and M4 Smart Import — reads and writes of the app. Writes only through engine
// commands (meta.put, plan.occurrence, import.batch, import.undo), bound to book, generation and revision like every
// Phase 03 write (data.commit). Reads are targeted (records and claims by prefix); the whole history is read only
// where it is the subject (suggestions, import classification), never on every render (Feature-First § 8).
import * as data from '../app/data.js'
import { associationState, calendar, detect, forecast, startingLiquidity, subscriptionView, KINDS, INCOME_KINDS, addDays } from '../../../engine/phase03/radar.js'
import { classify, decode, detectDateFormat, detectDecimal, parseCSV, proposeMapping, readRows, sourceKey, summary, IMPORT_LIMIT } from '../../../engine/phase03/import.js'
import { normalizeMerchant } from '../../../engine/phase03/metadata.js'
import { sha256 } from '../../../engine/application/canonical.js'
import { liquidityBreakdown } from '../../../engine/experimental/card-matching.js'
import { readHistory } from '../history/source.js'

export { KINDS, IMPORT_LIMIT }
const book = async () => (await data.store.engine.context()).activeBookId
const scopeNow = () => data.currentScope()

// Records and claims of the Radar: recurrences, dismissed suggestions, occurrence decisions. Two prefix reads.
export async function readPlans() {
  const id = await book()
  const [records, occurrences, sources] = await data.store.port.transaction(['records', 'claims'], 'readonly', async tx =>
    [await tx.list('records', [id]), await tx.list('claims', [id, 'occurrence']), await tx.list('claims', [id, 'import-source'])])
  const decisions = {}
  for (const c of occurrences) { const i = c.key.lastIndexOf(':'); (decisions[c.key.slice(0, i)] ??= {})[c.key.slice(i + 1)] = c.value?.state === 'reopened' ? undefined : c.value }
  const recurrences = records.filter(r => r.kind === 'recurrence' && r.state === 'active').map(r => ({ id: r.key, version: r.version, ...r.value }))
  // D77: every recorded association is read against its movements as they are now (reversals, refunds, direction,
  // account); an invalid one is reported («da verificare») and its due counts as open, never as covered. Decisions of
  // earlier QA builds are checked the same way and never rewritten.
  const ids = new Set()
  for (const byDue of Object.values(decisions)) for (const d of Object.values(byDue)) for (const p of d?.payments ?? (d?.eventId ? [{ eventId: d.eventId }] : [])) ids.add(p.eventId)
  if (ids.size) {
    const facts = await associationFacts(id, [...ids], recurrences)
    for (const r of recurrences) for (const [due, d] of Object.entries(decisions[r.id] ?? {}))
      if (d && ['confirmed', 'linked', 'partial'].includes(d.state)) decisions[r.id][due] = { ...d, integrity: associationState(r, d, facts.forRecurrence(r)) }
  }
  return { records, recurrences, decisions, dismissed: new Set(records.filter(r => r.kind === 'dismissal' && r.state === 'active').map(r => r.key)),
    rules: records.filter(r => r.kind === 'rule'), merchants: records.filter(r => r.kind === 'merchant'),
    profiles: records.filter(r => r.kind === 'profile' && r.state === 'active'), imports: records.filter(r => r.kind === 'import').sort((a, b) => a.updatedAt < b.updatedAt ? 1 : -1),
    sources: sources.filter(c => c.value?.state === 'active').map(c => c.key) }
}

// The facts of associated movements: kind, date, reversal, amount in the due's direction net of refunds, account.
async function associationFacts(bookId, ids, recurrences) {
  const rows = await data.store.port.transaction(['journal', 'claims', 'accounts'], 'readonly', async tx => {
    const classes = new Map((await tx.list('accounts', [bookId])).map(a => [a.id, a.class]))
    const out = []
    for (const id of ids) {
      const event = await tx.get('journal', [bookId, id], 'eventId')
      if (!event) continue
      const [reversal, refunded, card] = await Promise.all(['reversal', 'refund-total', 'card-event'].map(type => tx.get('claims', [bookId, type, id])))
      out.push({ event, reversed: Boolean(reversal), refunded: Object.values(refunded?.value ?? {}).reduce((t, v) => t + BigInt(v), 0n), card: card?.value ?? null, classes })
    }
    return out
  })
  return { forRecurrence: r => {
    const direction = INCOME_KINDS.has(r.kind) ? 'in' : 'out'
    return new Map(rows.map(({ event, reversed, refunded, card, classes }) => {
      const gross = event.postings.reduce((t, l) => classes.get(l.accountId) === (direction === 'in' ? 'income' : 'expense') ? t + (direction === 'in' ? -BigInt(l.minor) : BigInt(l.minor)) : t, 0n)
      const account = r.cardId ? card?.cardId === r.cardId : r.accountId ? event.kind !== 'cardPurchase' && event.postings.some(l => l.accountId === r.accountId) : true
      return [event.id, { kind: event.kind, date: event.date, reversed, net: gross - refunded, account }]
    }))
  } }
}

// Effective liquidity (the engine's prudent figure, holds included) and the card balances to settle: from the same
// accounts view Home uses. Card debts are planned outflows «da verificare» (no settlement date is known yet).
export function cardItems(view, today) {
  const end = today.slice(0, 8) + String(new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')
  return view.contracts.filter(c => c.type === 'credit' && BigInt(c.due ?? '0') > 0n).map(c => ({
    recurrenceId: 'card:' + c.id, label: 'Saldo ' + (c.label ?? 'carta'), date: end, due: end, status: 'verify', confirmed: false, estimated: true,
    amount: BigInt(c.due), sign: -1n, kind: 'card', accountId: c.funding }))
}
// Finding 3 (D78): the Radar starts from Home's prudential availability minus the overdrawn exposure (radar.js).
export const radarLiquidity = view => startingLiquidity(liquidityBreakdown(view).availablePrudential, view.cash)
// The same due may come from two calendar reads (two windows): one item per recurrence and due date.
export const distinctDues = items => [...new Map(items.map(i => [i.recurrenceId + '|' + i.due, i])).values()]
export function radarSummary(plans, prudential, view, today, days = 30) {
  const items = [...calendar(plans.recurrences, today, days, plans.decisions), ...(view ? cardItems(view, today) : [])]
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
  return { items, forecast: forecast(prudential, items, today, days), today, days }
}

// Suggestions: the history read once, on the Radar screen only.
export async function suggestions(plans) {
  const h = await readHistory()
  // A suggestion already covered by a recurrence (same direction and normalized name) is never proposed again.
  const covered = new Set(plans.records.filter(r => r.kind === 'recurrence').map(r => (INCOME_KINDS.has(r.value.kind) ? 'in:' : 'out:') + normalizeMerchant(r.value.label)))
  return detect(h.movements, { normalize: normalizeMerchant, covered, today: h.today })
    .filter(s => !plans.dismissed.has(slug(s.key)))
}
// A deterministic identifier for a suggestion key (records keys are identifiers).
export function slug(text) {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0
  return 'sg-' + h.toString(36) + '-' + normalizeMerchant(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/-$/, '')
}

const commit = (command, scope) => data.commit(command, scope)
const nextId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
export async function saveRecurrence(key, version, value, scope) {
  return commit({ id: nextId('p03-rec'), action: 'meta.put', kind: 'recurrence', key, expectedVersion: version, value }, scope)
}
export async function dismiss(key, label, scope) {
  return commit({ id: nextId('p03-dismiss'), action: 'meta.put', kind: 'dismissal', key: slug(key), expectedVersion: 0, value: { label } }, scope)
}
// D68 for an occurrence: the engine refuses a second decision (OCCURRENCE_ALREADY_DECIDED); the command id is kept
// by the sheet across retries so that a lost outcome returns the stored receipt.
export async function decide(id, input, scope) {
  return commit({ id, action: 'plan.occurrence', contract: 'd77', ...input }, scope)
}
// D79: the history of a recurrence's payments, by payment date (the due kept apart).
export function paymentHistory(plans, recurrenceId) {
  return Object.entries(plans.decisions[recurrenceId] ?? {}).filter(([, d]) => d?.minor && ['confirmed', 'linked'].includes(d.state) && d.integrity?.ok !== false)
    .map(([due, d]) => ({ due, date: d.integrity?.paidOn ?? d.paidOn ?? due, minor: d.minor, difference: d.difference ?? null, expected: d.expected ?? null }))
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
}

// ---------- Import ----------
export async function prepareFile(bytes) {
  const { text, encoding } = decode(bytes)
  const { separator, rows } = parseCSV(text)
  const header = rows[0] ?? []
  const mapping = proposeMapping(header)
  const values = col => rows.slice(1).map(r => r[col] ?? '').filter(Boolean)
  const amountCols = [mapping.amount, mapping.debit, mapping.credit].filter(c => c !== undefined)
  const decimal = detectDecimal(amountCols.flatMap(values))
  const dates = detectDateFormat(mapping.date === undefined ? [] : values(mapping.date))
  return { encoding, separator, table: rows, header, mapping, decimal, dateFormat: dates.format, dateCandidates: dates.candidates }
}
export async function classifyFile(file, target, { planned }) {
  const parsed = readRows(file.table, file.mapping, { dateFormat: file.dateFormat, decimal: file.decimal, hasHeader: true })
  const seen = new Map()
  for (const row of parsed) {
    const k = [row.date, String(row.minor), row.description].join('|')
    const ordinal = seen.get(k) ?? 0
    seen.set(k, ordinal + 1)
    row.source = await sourceKey(row, ordinal, sha256)
  }
  const [h, plans] = [await readHistory(), await readPlans()]
  const ns = 'csv:' + (target.accountId ?? target.cardId) + ':'
  const sources = new Set(plans.sources.filter(k => k.startsWith(ns)).map(k => k.slice(ns.length)))
  const ownAccounts = h.ledger.filter(a => a.monetary).map(a => a.id)
  const byText = new Map()
  for (const m of h.movements) {
    if (!['expense', 'cardPurchase', 'income'].includes(m.kind) || m.reversedBy) continue
    const key = normalizeMerchant(m.reason) + '|' + (m.effect < 0n ? 'out' : 'in')
    const c = m.categories[0]?.id
    if (c) byText.set(key, c)
  }
  const imported = new Set(plans.imports.filter(r => r.state === 'active').flatMap(r => [...r.value.created, ...r.value.linked]))
  const existing = h.movements.map(m => ({ ...m, imported: imported.has(m.id) }))
  const rows = classify(parsed, { existing, target: { ...target, liability: target.liability }, sources, planned, ownAccounts,
    rules: plans.rules, merchants: plans.merchants, historyCategory: (text, dir) => byText.get(text + '|' + dir) ?? null })
  for (const r of rows) r.decision = r.status === 'error' || r.status === 'duplicate' ? 'skip'
    : r.status === 'manual' ? 'link' : r.status === 'possible-duplicate' || (r.status === 'transfer' && r.candidates.length > 1) ? 'review' : 'create'
  return { rows, h, plans }
}
export const preview = rows => summary(rows)

// The confirmed rows become ONE command (C3). Rows to review must be decided first: nothing partial, nothing silent.
export function importCommand(id, file, target, rows, { label, profileId = null }) {
  const counts = { rows: rows.length, duplicates: rows.filter(r => r.status === 'duplicate').length, errors: rows.filter(r => r.status === 'error').length,
    skipped: rows.filter(r => r.decision === 'skip').length }
  const out = []
  rows.forEach((r, ref) => {
    if (r.decision === 'skip') return
    if (r.decision === 'review') throw Object.assign(new Error('Righe da verificare'), { code: 'IMPORT_REVIEW_PENDING' })
    const base = { ref, source: { key: r.source.key }, ...(r.occurrence ? { occurrence: r.occurrence } : {}) }
    // D77: the engine checks that the statement line and the linked movement are the same money (amount and date).
    if (r.decision === 'link') { out.push({ ...base, op: 'link', eventId: r.linkTo, expect: { minor: String(r.minor), date: r.date } }); return }
    const reason = (r.merchant || r.description).slice(0, 120) || 'Importato'
    const pay = target.cardId ? { cardId: target.cardId } : { accountId: target.accountId }
    let movement
    if (r.status === 'transfer' && r.transferTo) base.replaces = r.transferFrom
    if (r.status === 'transfer' && r.transferTo) movement = r.minor < 0n ? { type: 'transfer', date: r.date, minor: String(-r.minor), accountId: target.accountId, to: r.transferTo, reason }
      : { type: 'transfer', date: r.date, minor: String(r.minor), accountId: r.transferTo, to: target.accountId, reason }
    else movement = r.minor < 0n ? { type: 'expense', date: r.date, minor: String(-r.minor), ...pay, categoryId: r.categoryId, reason }
      : target.cardId ? { type: 'settlement', date: r.date, minor: String(r.minor), contractId: target.contractId, confirmExcess: true, reason }
        : { type: 'income', date: r.date, minor: String(r.minor), accountId: target.accountId, categoryId: r.categoryId, reason }
    out.push({ ...base, op: 'create', movement })
  })
  return { id, action: 'import.batch', contract: 'd77', batch: { target: target.cardId ? { cardId: target.cardId } : { accountId: target.accountId }, profileId, label, namespace: 'csv', counts }, rows: out }
}
export async function runImport(command, scope) { return commit(command, scope) }
export async function undoImport(batchId, reason, scope) { return commit({ id: nextId('p03-undo'), action: 'import.undo', batchId, reason }, scope) }
// Learning from the person's explicit corrections: a category changed in the preview becomes a rule for that text.
export async function learn(rows, scope) {
  const plans = await readPlans()
  for (const r of rows.filter(r => r.corrected && r.categoryId)) {
    const pattern = normalizeMerchant(r.merchant || r.description).split(' ').slice(0, 3).join(' ')
    if (pattern.length < 2) continue
    const key = slug('rule:' + pattern + ':' + (r.minor < 0n ? 'out' : 'in')).slice(0, 80)
    const old = plans.rules.find(x => x.key === key)
    await commit({ id: nextId('p03-rule'), action: 'meta.put', kind: 'rule', key, expectedVersion: old?.version ?? 0,
      value: { pattern, direction: r.minor < 0n ? 'out' : 'in', categoryId: r.categoryId } }, scope).catch(() => {})
  }
}
export async function saveProfile(file, name, scope) {
  const plans = await readPlans()
  const key = slug('profile:' + file.header.join('|')).slice(0, 80)
  const old = plans.profiles.find(p => p.key === key)
  const mapping = Object.fromEntries(Object.entries(file.mapping).filter(([, v]) => v !== undefined))
  return commit({ id: nextId('p03-profile'), action: 'meta.put', kind: 'profile', key, expectedVersion: old?.version ?? 0,
    value: { name, separator: file.separator, decimal: file.decimal, dateFormat: file.dateFormat, hasHeader: true, mapping, header: file.header.slice(0, 60) } }, scope)
}
export function profileFor(file, profiles) {
  return profiles.find(p => p.value.header.join('|') === file.header.join('|')) ?? null
}
export { addDays, INCOME_KINDS, scopeNow, subscriptionView }
