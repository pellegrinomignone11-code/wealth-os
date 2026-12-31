// Phase 03 · M3 Financial Radar and M4 Smart Import — reads and writes of the app. Writes only through engine
// commands (meta.put, plan.occurrence, import.batch, import.undo), bound to book, generation and revision like every
// Phase 03 write (data.commit). Reads are targeted (records and claims by prefix); the whole history is read only
// where it is the subject (suggestions, import classification), never on every render (Feature-First § 8).
import * as data from '../app/data.js'
import { calendar, detect, forecast, startingLiquidity, subscriptionView, KINDS, INCOME_KINDS, addDays } from '../../../engine/phase03/radar.js'
import { conditionsIn, readRadar } from '../../../engine/phase03/read.js'
import { aggregatedPage, dueAt, dueInstruments, versionsOf } from '../../../engine/phase03/dues.js'
import { categorize, classify, decode, detectDateFormat, detectDecimal, parseCSV, proposeMapping, readRows, sourceKey, summary, IMPORT_LIMIT } from '../../../engine/phase03/import.js'
import { normalizeMerchant } from '../../../engine/phase03/metadata.js'
import { sha256 } from '../../../engine/application/canonical.js'
import { liquidityBreakdown } from '../../../engine/experimental/card-matching.js'
import { readHistory } from '../history/source.js'

export { KINDS, IMPORT_LIMIT }
const scopeNow = () => data.currentScope()

// The Radar state: plans, their lifecycle versions, decisions with the settlement of every decided due — read in one
// transaction by engine/phase03/read.js, with the rules the engine applies when it records a decision (D77). Decisions
// of earlier QA builds are checked the same way and never rewritten. Plus the configuration records of the screens.
// D87: the state carries the `scope` (book, generation) it was read from; every sheet opened on it is bound to it.
export async function readPlans() {
  const { value: state, scope } = await data.scopedRead(s => readRadar(data.store.port, s.activeBookId))
  const { records } = state
  return { ...state, scope, dismissed: new Set(records.filter(r => r.kind === 'dismissal' && r.state === 'active').map(r => r.key)),
    rules: records.filter(r => r.kind === 'rule'), merchants: records.filter(r => r.kind === 'merchant'),
    profiles: records.filter(r => r.kind === 'profile' && r.state === 'active'), imports: records.filter(r => r.kind === 'import').sort((a, b) => a.updatedAt < b.updatedAt ? 1 : -1) }
}
// FC-05 (D85): the dues an aggregated row summarizes, one page at a time (oldest first), and any one due of a plan.
const planOf = (plans, id) => [...plans.recurrences, ...plans.retired].find(x => x.id === id)
const optionsOf = (plans, r, today) => ({ decisions: plans.decisions[r.id] ?? {}, today, versions: versionsOf(r, plans.versions[r.id] ?? [], plans.changedOn[r.id] ?? null), retiredOn: r.retiredOn ?? null })
export function aggregatedDues(plans, recurrenceId, today, offset, size = 50) {
  const r = planOf(plans, recurrenceId)
  return r ? aggregatedPage(r, { ...optionsOf(plans, r, today), offset, size }) : []
}
export function dueItem(plans, recurrenceId, due, today) {
  const r = planOf(plans, recurrenceId)
  return r ? dueAt(r, optionsOf(plans, r, today), due) : null
}
// D86 (FC-02): the accounts or cards a movement of `date` may pay this due with — the engine's rule (dues.js).
export function instrumentsOfDue(plans, recurrenceId, due, date) {
  const r = planOf(plans, recurrenceId)
  return r ? dueInstruments(versionsOf(r, plans.versions[r.id] ?? [], plans.changedOn[r.id] ?? null), due, date) : []
}
// D68: the conditions of a due the person is looking at (its obligation, what is covered, the plan version).
export const conditionsOfDue = (plans, item) => conditionsIn(plans, item.recurrenceId, item.due)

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
// Phase 04 (F-6): a Phase 04 build places the card debts on their debit dates (engine/phase04/cards.js) and passes them
// here as `cards`; without them (Phase 03 builds) the debts stay «da verificare» at the end of the month, as before.
let cardHook = null
export const setCardHook = f => { cardHook = f }
// Phase 05 (D114): installments of the financings, appended to the card items by a Phase 05 build only.
let extraHook = null
export const setExtraHook = f => { extraHook = f }
// `days`: how far the financing installments are needed (at least the 44 days of the longest Piano horizon): a 90-day forecast
// that stopped at 44 left out the installments after it (M1, found while recovering A3/A6).
export const cardsFor = async (view, today, plans, days = 44) => {
  const cards = cardHook && view ? await cardHook(view, today, plans) : null
  const extra = extraHook ? await extraHook(today, Math.max(44, days)) : []
  return extra.length ? [...(cards ?? (view ? cardItems(view, today) : [])), ...extra] : cards
}
export function radarSummary(plans, prudential, view, today, days = 30, cards = null) {
  const items = [...calendar([...plans.recurrences, ...plans.retired], today, days, plans.decisions, { versions: plans.versions, changedOn: plans.changedOn }),
    ...(view ? cards ?? cardItems(view, today) : [])]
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
  // The lifecycle contract keeps each version of the plan with the day it was recorded (dues.js): a pause, an end or a
  // new schedule never erases the dues already matured nor invents past ones.
  return commit({ id: nextId('p03-rec'), action: 'meta.put', kind: 'recurrence', key, expectedVersion: version, value, contract: 'lifecycle' }, scope)
}
export async function dismiss(key, label, scope) {
  return commit({ id: nextId('p03-dismiss'), action: 'meta.put', kind: 'dismissal', key: slug(key), expectedVersion: 0, value: { label } }, scope)
}
// D68 for an occurrence: `input.confirmed` carries the conditions the person saw (conditionsOfDue); the engine refuses
// the decision if they changed meanwhile (OCCURRENCE_CONDITIONS_CHANGED) and the sheet asks again. The command id is
// kept by the sheet across retries so that a lost outcome returns the stored receipt.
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
  // DIF-IMP-01: a line identical to one already imported may be another real movement. It says which one it equals and
  // which import recorded it, and carries the usual category in case the person confirms it is a different one.
  const batchOf = new Map(plans.imports.filter(r => r.state === 'active').flatMap(r => [...r.value.created, ...r.value.linked].map(id => [id, r])))
  for (const r of rows) if (r.status === 'possible-duplicate' && !r.candidates.length) {
    const same = h.movements.filter(m => batchOf.has(m.id) && !m.reversedBy && m.date === r.date && m.effect === r.minor &&
      normalizeMerchant(m.reason) === normalizeMerchant((r.merchant || r.description).slice(0, 120)))
    if (same.length) r.reasons = [`Identica a ${same.length === 1 ? 'un movimento' : same.length + ' movimenti'} già nel libro, da «${batchOf.get(same[0].id).value.label}»: salta se è la stessa operazione, crea solo se è un’altra`]
    const category = categorize(r, { rules: plans.rules, merchants: plans.merchants, historyCategory: (text, dir) => byText.get(text + '|' + dir) ?? null })
    r.categoryId = category?.id ?? null; r.categoryReason = category?.reason ?? null
  }
  // The ordinal of identical lines starts again from zero in every file, so another real movement equal to an imported
  // one carried a source already taken and the engine (rightly) refused the whole file. Such a line keeps, for the case
  // the person records it, the first position free in the book of this preview. The engine and its rule are unchanged:
  // if the same position is taken meanwhile the whole file is refused and read again, never a third movement by itself.
  // A line with the bank's own identifier never changes source.
  const taken = new Set([...sources, ...rows.map(r => r.source?.key)])
  for (const r of rows) if (r.status === 'possible-duplicate' && sources.has(r.source.key)) for (let n = 0; ; n++) {
    const { key } = await sourceKey(r, n, sha256)
    if (!taken.has(key)) { r.position = key; taken.add(key); break }
  }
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
    const base = { ref, source: { key: r.position ?? r.source.key }, ...(r.occurrence ? { occurrence: r.occurrence } : {}) }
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
// `confirmed` (R1): checked on the revision the engine will write at (data.commit).
export const runImport = (command, scope, confirmed) => data.commit(command, scope, confirmed)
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
