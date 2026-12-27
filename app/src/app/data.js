// Application layer of the prototype: talks to the engine and to the experimental modules, returns plain data.
// No HTML here. Presentation lives in ../ui, the ledger in /engine.
//
// D35 — Durable Financial Operations (approved 12 December 2026). IndexedDB, through the engine, is the ONLY
// authoritative source of financial data. engine.dispatch() resolves only after the IndexedDB transaction completed:
// an operation is confirmed to the user only after that. Nothing financial is kept elsewhere:
// - the Quick Entry index (merchant, method, kind, date, hour) is DERIVED from the engine's command log (audit);
// - localStorage keeps interface preferences only (demo hold labels, dismissed items, visual pairing, timings):
//   losing them never changes a figure.
// Tabs: the engine's revision CAS refuses a stale write (STALE_CONTEXT); the same command id is retried with a fresh
// context, so nothing is lost and nothing is recorded twice. Other tabs are told through a BroadcastChannel.
import { createEngine } from '../../../engine/application/engine.js'
import { memoryStore } from '../../../engine/persistence/memory.js'
import { clockIn } from '../../../engine/domain/calendar.js'
import { duplicateRisk, frequentCategories, repeatLast, suggest } from '../../../engine/experimental/quick-entry.js'
import { metric, monthFigures } from '../../../engine/experimental/metric-quality.js'
import { classifyUnexplained, monthMetrics, suspenseDifferences } from '../../../engine/experimental/reconciliation2.js'
import { holdEvidence, liquidityBreakdown, probableDuplicates } from '../../../engine/experimental/card-matching.js'
import { seedBook } from '../seed.js'
import { createEmptyBook, ensureFees, FEES } from './structure.js'
import { setCategoryIcons } from '../ui/glyphs.js'

// D46: the single authoritative book of the unified app. Earlier QA archives (wealth-os-experience,
// wealth-os-v5-accounts-qa) are preserved untouched and reported by the legacy notice; never migrated.
export { DATABASE } from './database.js'
import { DATABASE, ENGINE_EXTENSION, openBookDatabase } from './database.js'
import { archiveBeforeUpgrade, copyOf, currentDatabase, discardRecovery, isCompanion, reserveRecovery, saveSafetyArchive } from '../security/archives.js'
import { refuseNewerBook, safeguard, verifiedCopy } from '../security/safeguard.js'
import { lockedPort } from '../security/update.js'
import { releaseDatabase, SMALL_COPY, withWorker } from '../worker/client.js'
import { before, ledgerWindow } from './window.js'
import { isVault, MAX_VAULT_BYTES, openVault } from '../../../engine/compat/vault.js'
// Build variant (app/build.mjs --qa): only QA builds prepare the synthetic demo book and carry the QA Center.
export const QA_BUILD = typeof __QA_BUILD__ !== 'undefined' && __QA_BUILD__ === true
const PREFERENCES = 'wealth-os-experience-ui-v1' // interface preferences only, never financial data
const zone = 'Europe/Rome'
export const store = { choices: { methods: {}, expense: [], income: [], categories: {}, expenseCategories: [], incomeCategories: [] }, engine: null, port: null, index: [], holds: {}, timings: [], dismissed: [], linked: {}, legacy: [], legacyAcknowledged: null, backups: {}, database: DATABASE }
const ctx = () => ({ engine: store.engine, port: store.port })

export function now() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]))
  const date = `${p.year}-${p.month}-${p.day}`
  return { date, hour: Number(p.hour), weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: new Date().toISOString() }
}
export const shiftDate = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
const hours = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }) // one formatter: building it costs far more than using it
const romeHour = iso => Number(hours.format(new Date(iso)))
// Expenses and income are kept apart: suggestions, duplicates and card matching only see movements of their own kind.
const live = (kind = 'expense') => store.index.filter(i => !i.reversed && (i.kind ?? 'expense') === kind)
// Card expenses not linked to a hold, with the evidence the matcher needs: effective date and recording sequence.
const unlinkedCard = (view, since) => live().filter(i => !store.linked[i.id] && i.cardId && (!since || i.date >= since))
  .map(i => ({ id: i.id, cardId: i.cardId, minor: i.minor, date: i.date, holdId: null, sequence: view.sequenceOf(i.id) ?? null }))
// D50: a hold has no merchant (the command carries none; the merchant lives in a movement's reason): it is shown by its
// card, its amount and its expiry. Labels come from the book, not from interface preferences.
export const holdLabel = id => store.choices.holdCards?.[id] ?? 'Carta'

// ---------- Interface preferences (localStorage, non-financial) ----------
function readPreferences() {
  try { return JSON.parse(globalThis.localStorage?.getItem(PREFERENCES) ?? 'null') ?? {} } catch { return {} }
}
function savePreferences() {
  try { globalThis.localStorage?.setItem(PREFERENCES, JSON.stringify({ dismissed: store.dismissed, linked: store.linked, timings: store.timings, legacyAcknowledged: store.legacyAcknowledged, backups: store.backups })) }
  catch { /* preferences only: a failure changes no figure */ }
}

// ---------- Ledger-derived index ----------
// D49 (Unified Suggestions): every economically relevant expense and income of the book, whatever screen recorded it
// (Quick Entry, Conti e Carte, a reconciliation that found a missing movement). Transfers, refunds, card settlements and
// technical adjustments are other movement types or other commands, so they never enter; a reversed (cancelled)
// movement is excluded. One audit row per command id: nothing is counted twice.
const ECONOMIC = ['expense', 'income']
// ---------- Methods and categories: the book's own (UF2) ----------
// Quick Entry offers the cards and accounts that Conti e Carte shows and the categories the ledger holds: a card added
// in Conti is a method at once, an archived one disappears. Nothing is kept beside the book.
const CARD_TYPE = { debit: 'Debito', credit: 'Credito', prepaid: 'Prepagata' }
const EXPENSE_ACCOUNTS = ['cash', 'current', 'prepaid']
const INCOME_ACCOUNTS = ['current', 'cash', 'savings', 'deposit', 'prepaid']
async function rebuildChoices(created = []) {
  const control = await store.engine.context()
  if (!control.activeBookId) { store.choices = { methods: {}, expense: [], income: [], categories: {}, expenseCategories: [], incomeCategories: [] }; return }
  const [view, ledger, records] = await Promise.all([store.engine.accountsView(),
    store.port.transaction(['accounts'], 'readonly', tx => tx.list('accounts', [control.activeBookId])),
    // P03-T2/T3: the person's names, icons, order and archive of the categories (Phase 03 build only).
    ENGINE_EXTENSION !== null ? store.port.transaction(['records'], 'readonly', tx => tx.list('records', [control.activeBookId])) : []])
  const contracts = new Map(view.contracts.map(c => [c.id, c]))
  // D53: the account's own name, as Conti e Carte shows it (a renamed account shows its new name).
  const nameOf = a => a?.profile?.displayName ?? a?.label ?? ''
  const label = id => nameOf(view.cash.find(a => a.id === id))
  const methods = {}
  const cardLabel = card => (card.label || CARD_TYPE[contracts.get(card.contractId)?.type] || 'Carta') + (card.lastFour ? ' •• ' + card.lastFour : '')
  const holdCards = Object.fromEntries(view.holds.map(h => [h.id, cardLabel(view.cards.find(c => c.id === h.cardId) ?? {})]))
  const cards = view.cards.filter(card => card.state === 'active' && contracts.get(card.contractId)?.state === 'active')
    .sort((a, b) => ['debit', 'prepaid', 'credit'].indexOf(contracts.get(a.contractId).type) - ['debit', 'prepaid', 'credit'].indexOf(contracts.get(b.contractId).type))
  for (const card of cards) {
    const contract = contracts.get(card.contractId)
    methods[card.id] = { cardId: card.id, icon: 'accounts', label: cardLabel(card),
      detail: contract.type === 'credit' ? 'Addebito mensile sul conto' : contract.type === 'debit' ? label(contract.funding) : 'Carta prepagata' }
  }
  const accounts = view.cash.filter(a => a.class === 'asset' && a.profile?.state === 'active')
  for (const a of accounts) methods[a.id] = { accountId: a.id, type: a.profile.type, icon: a.profile.type === 'cash' ? 'cash' : 'bank', label: nameOf(a),
    detail: ({ cash: 'Portafoglio', current: 'Addebito diretto', prepaid: 'Conto prepagato' })[a.profile.type] ?? '',
    incomeDetail: ({ cash: 'Portafoglio', current: 'Accredito sul conto', savings: 'Risparmi', deposit: 'Deposito', prepaid: 'Conto prepagato' })[a.profile.type] ?? '' }
  const ofTypes = types => accounts.filter(a => types.includes(a.profile.type)).sort((x, y) => types.indexOf(x.profile.type) - types.indexOf(y.profile.type)).map(a => a.id)
  // Categories in the order the book created them (the ledger store lists them by id).
  const order = new Map(created.map((id, i) => [id, i]))
  ledger.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
  const meta = new Map(records.filter(r => r.kind === 'category' && r.state === 'active').map(r => [r.key, r.value]))
  if (meta.size) {
    for (const row of ledger) if (meta.has(row.id)) row.label = meta.get(row.id).label
    const rank = row => { const v = meta.get(row.id); const parent = v?.parentId ? meta.get(v.parentId) : null
      return [parent ? parent.order : v?.order ?? 5000, v?.parentId ? 1 : 0, v?.order ?? 5000] }
    ledger.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] })
  }
  const active = ledger.filter(row => row.state !== 'archived' && !meta.get(row.id)?.archived)
  setCategoryIcons(Object.fromEntries([...meta].map(([k, v]) => [k, v.icon])))
  store.choices = { hasFees: ledger.some(row => row.id === FEES), holdCards, methods, expense: [...cards.map(c => c.id), ...ofTypes(EXPENSE_ACCOUNTS)], income: ofTypes(INCOME_ACCOUNTS),
    categories: Object.fromEntries(ledger.filter(row => ['expense', 'income'].includes(row.class)).map(row => [row.id, row.label])),
    expenseCategories: active.filter(row => row.class === 'expense').map(row => row.id),
    incomeCategories: active.filter(row => row.class === 'income').map(row => row.id),
    ...(meta.size ? { icons: Object.fromEntries([...meta].map(([k, v]) => [k, v.icon])), parents: Object.fromEntries([...meta].filter(([, v]) => v.parentId).map(([k, v]) => [k, v.parentId])) } : {}) }
}
export const choices = () => store.choices

async function rebuildIndex() {
  const rows = await store.port.transaction(['control', 'audit'], 'readonly', async tx => {
    const control = await tx.get('control', 'active')
    // D87: the book and generation the index, the choices and the screens built on them were read from.
    store.scope = control?.activeBookId ? { activeBookId: control.activeBookId, generation: control.generation } : null
    return control?.activeBookId ? tx.list('audit', [control.activeBookId]) : []
  })
  await rebuildChoices(rows.filter(r => r.command.action === 'account').map(r => r.command.account.id))
  // D52: a book opened before D52 (demo, restored copy) receives the Commissioni category once.
  if ((await store.engine.context()).activeBookId && !store.choices.hasFees && !protectedBook()) { await ensureFees(store.engine); stale = false; return rebuildIndex() }
  const reversed = new Set(rows.filter(r => r.command.action === 'money.reverse').map(r => r.command.originalId))
  store.index = rows.filter(r => r.command.action === 'money.record' && ECONOMIC.includes(r.command.movement.type))
    .map(({ command: { id, movement: m }, clock }) => ({ kind: m.type, id, merchant: m.reason ?? '', categoryId: m.categoryId,
      method: m.cardId ?? m.accountId, cardId: m.cardId ?? null, minor: m.minor, date: m.date, hour: romeHour(clock.timestamp),
      weekday: new Date(m.date + 'T12:00:00Z').getUTCDay(), at: clock.timestamp, reversed: reversed.has(id) }))
}

// ---------- Engine, opening and other tabs ----------
let channel = null
const listeners = new Set()
export const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener) }
function connectTabs() {
  if (!globalThis.BroadcastChannel || channel) return
  channel = new BroadcastChannel(DATABASE)
  channel.unref?.() // Node: never keeps the process alive
  // 005-B: a message only marks the index stale and tells the UI; nothing is read here, so nothing can reject here. The
  // UI redraws when nothing is being edited, and its render() rebuilds through fresh(): a failed read shows the
  // Signature message with Riprova there; with a draft open, the rebuild waits for the next view.
  channel.onmessage = () => {
    stale = true
    try { Object.assign(store, pick(readPreferences())) } catch { /* preferences are optional */ }
    for (const l of listeners) l()
  }
}
const pick = p => ({ holds: p.holds ?? store.holds, dismissed: p.dismissed ?? store.dismissed, linked: p.linked ?? store.linked, timings: p.timings ?? store.timings,
  legacyAcknowledged: p.legacyAcknowledged ?? store.legacyAcknowledged, backups: p.backups ?? store.backups })

// ---------- Legacy archives (F002-2) ----------
// Data of an earlier Wealth OS build on this origin: the pre-D35 Signature record in localStorage, or another Wealth OS
// IndexedDB database. They are NEVER read, migrated, modified or deleted here, and never shown as if they were the
// current book: the UI states that they exist and that the figures shown are a new synthetic book. The migration of
// real V4.2 data to V5.0 is a separate, future workstream.
const LEGACY_RECORD = 'wealth-os-experience-v1'
async function detectLegacy() {
  const found = []
  try { if (globalThis.localStorage?.getItem(LEGACY_RECORD) !== null && globalThis.localStorage) found.push('Signature precedente (' + LEGACY_RECORD + ')') } catch { /* not readable: nothing claimed */ }
  try {
    // The QA runner's synthetic databases (wealth-os-qa-runner-v1-<uuid>) are not archives of an earlier build.
    for (const { name } of await globalThis.indexedDB?.databases?.() ?? []) {
      if (name && name !== DATABASE && /wealth/i.test(name) && !name.startsWith('wealth-os-qa-runner-') && !isCompanion(name)) found.push('archivio IndexedDB ' + name)
    }
  } catch { /* databases() unsupported: only the localStorage check applies */ }
  return found
}
export const legacyNoticeDue = () => store.legacy.length > 0 && store.legacyAcknowledged !== store.legacy.join('|')
export function acknowledgeLegacy() { store.legacyAcknowledged = store.legacy.join('|'); savePreferences() }
const announce = () => { try { channel?.postMessage('commit') } catch { /* other tabs refresh on reopen */ } }
// Every screen writes through the same engine (Quick Entry, Conti e Carte, reconciliation, restore): any commit marks the
// ledger-derived index stale, and the next view rebuilds it before reading. One book, no per-screen copies.
let stale = false
export const invalidate = () => { stale = true } // a restore or a purge changes the active book without a commit
// A rebuild that fails leaves the index stale, so Riprova rebuilds again (005-B).
export async function fresh() {
  if (!stale) return
  stale = false
  try { await rebuildIndex() } catch (error) { stale = true; throw error }
}

// The demo book is prepared in memory and enters IndexedDB with ONE activation: an interrupted first opening never
// leaves a partial book. Demo history keeps its synthetic recording times (engine clock during seeding only).
async function seedDurably(progress) {
  let instant = null
  const memory = memoryStore({ extraStores: ENGINE_EXTENSION?.stores ?? {} })
  const seeding = createEngine(memory, { accountsEnabled: true, phase03: ENGINE_EXTENSION, clock: z => clockIn(z)(instant ?? new Date()) })
  const at = moment => { instant = moment ? new Date(moment) : null }
  // C5 (Phase 05 QA): the demo book comes from a Foundation book holding an aggregate «Investimenti», promoted to accounts.
  const legacy = typeof __PHASE05__ !== 'undefined' && __PHASE05__ === true ? (await import('../p05/seed.js')).legacyBook(memory, seeding, z => clockIn(z)(instant ?? new Date())) : null
  const seeded = await seedBook({ engine: seeding, port: memory }, now().date, progress, at, { days: typeof __PHASE04__ !== 'undefined' && __PHASE04__ === true ? 140 : 75, legacy })
  // D89: the Phase 04 QA book also holds a plan (synthetic): coverage, classification, recurrences, budgets, reserves.
  if (typeof __PHASE04__ !== 'undefined' && __PHASE04__ === true) await (await import('../p04/seed.js')).seedPlanning(seeding, now().date, seeded.start, at)
  if (typeof __PHASE05__ !== 'undefined' && __PHASE05__ === true) await (await import('../p05/seed.js')).seedWealth(seeding, now().date, seeded.start)
  // Phase 07 M1: the demo book enters through the Ledger Archive 2 restore path (kernel + parity with the replay).
  const raw = await seeding.exportArchive()
  const e = store.engine
  const p = await e.previewRestore(raw)
  const bookId = 'demo-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  try {
    const staged = await e.stageRestore({ raw, bookId, expected: p.expected, confirmation: p.confirmation })
    await e.activate(bookId, p.expected, staged.checksum)
  } catch (error) {
    // Two tabs opened together for the first time: the other one activated its book first. Use that one.
    if (error.code !== 'STALE_CONTEXT' || !(await e.context()).activeBookId) throw error
    return
  }
  Object.assign(store, { holds: seeded.holds, dismissed: [], linked: {}, timings: [] })
  savePreferences()
}

const build = () => globalThis.WEALTH_QA?.version ?? null
const engineOn = port => {
  const safe = safeguard(ENGINE_EXTENSION) // D147: a verified archive before the first use of a new capability
  const notify = message => { if (message.type === 'commit') { stale = true; announce() } }
  return safe.protect(withWorker(createEngine(port, { accountsEnabled: true, phase03: safe.extension, notify }), store.database, notify), port, build())
}
// The database of the book: the main one, or the last completed recovery (M3). An upgrade is preceded by its archive.
async function openBook(options) {
  store.database = await currentDatabase()
  await archiveBeforeUpgrade(store.database, build())
  return openBookDatabase({ ...options, name: store.database })
}
export async function boot(progress, { open = openBook, onBlocked = () => {}, onVersionChange = () => {} } = {}) {
  store.port?.close?.() // a retry after a failed opening
  store.port = null
  store.port = lockedPort(await open({ name: DATABASE, onBlocked, onVersionChange }))
  store.engine = engineOn(store.port)
  try { await globalThis.navigator?.storage?.persist?.() } catch { /* best effort: the browser decides */ }
  Object.assign(store, pick(readPreferences()))
  store.legacy = await detectLegacy()
  await refuseNewer()
  // D83: the active book is checked before anything else writes to it (structure, fees, screens).
  await guard()
  if (!(await store.engine.context()).activeBookId) { await (QA_BUILD ? seedDurably(progress) : createEmptyBook(store.engine)); await startBackupClock() }
  await rebuildIndex()
  connectTabs()
}
export async function reset(progress) {
  await seedDurably(progress)
  await startBackupClock()
  await guard()
  await rebuildIndex()
  announce()
}
// ---------- D83 · protected book ----------
// A Phase 03 QA book written under earlier rules that this build cannot replay is protected (engine/phase03/guard.js):
// readable, never written again. The way out is explicit: a new book; the protected one stays on the device, retained.
async function guard() {
  store.protection = null
  if (ENGINE_EXTENSION === null) return
  const { activeBookId, unverified = [] } = await store.engine.context()
  // V1-02-R: a marked book is replayed whatever its capabilities: only a replay that passes lifts the barrier.
  if (unverified.includes(activeBookId)) await store.engine.verify(activeBookId).catch(error => { if (!error?.code) throw error })
  try { store.protection = await ENGINE_EXTENSION.guard(store.engine, store.port) } catch (error) {
    if (error.code !== 'BOOK_VERIFICATION_REQUIRED') throw error
    store.protection = { state: 'protected', kind: 'barrier', bookId: activeBookId } // a book without capabilities: the engine's barrier itself keeps it read-only
  }
}
// D148: a book that a newer release has written is refused before anything is written, the guard's protection included.
async function refuseNewer() {
  const { activeBookId } = await store.engine.context()
  if (!activeBookId) return
  const book = await store.port.transaction(['books'], 'readonly', tx => tx.get('books', activeBookId))
  refuseNewerBook(book, ENGINE_EXTENSION)
}
// V1-02: a restored book becomes active without a new boot: the same check runs before the screens or any write use it.
export async function checkActiveBook() { await guard(); await startBackupClock(); return protectedBook() }
export const protectedBook = () => store.protection?.state === 'protected'
export const protection = () => store.protection
export async function leaveProtectedBook(progress) {
  if (QA_BUILD) return reset(progress)
  await createEmptyBook(store.engine)
  await startBackupClock()
  await guard()
  await rebuildIndex()
  announce()
}

// ---------- Phase 07 M3 · backup reminder (D146) and copies ----------
// Interface preferences hold a date and a count of movements, no amount and no description. Only the DOWNLOAD of a copy of
// kind 'backup' counts as an export (V1-01 contract). If the record is lost the reminder comes earlier, never later.
export const REMINDER = Object.freeze({ days: 14, moves: 200 })
const activeRow = async () => {
  const { activeBookId } = await store.engine.context()
  return activeBookId ? store.port.transaction(['books'], 'readonly', tx => tx.get('books', activeBookId)) : null
}
async function startBackupClock() {
  const book = await activeRow()
  if (!book || store.backups[book.id]) return
  store.backups = { ...store.backups, [book.id]: { kind: 'start', at: new Date().toISOString(), events: book.meta.events } }
  savePreferences()
}
export function backupDownloaded({ bookId, events, encrypted = false }) {
  store.backups = { ...store.backups, [bookId]: { kind: 'export', at: new Date().toISOString(), events, encrypted } }
  savePreferences()
}
export async function backupStatus() {
  const book = await activeRow()
  const last = book ? store.backups[book.id] : null
  if (!book || !last) return { kind: null, due: (book?.meta.events ?? 0) > 0, days: null, moves: null }
  const from = new Date(last.at).toLocaleDateString('sv-SE', { timeZone: zone })
  const days = Math.round((Date.parse(now().date) - Date.parse(from)) / 86400000)
  const moves = book.meta.events - last.events
  return { ...last, days, moves, due: days >= REMINDER.days || days < 0 || moves >= REMINDER.moves } // days < 0: the clock went back
}
// Reads a copy chosen by the person: plain, or encrypted with its passphrase (D145).
export async function openCopy(file, passphrase = '') {
  if (!file || file.size > MAX_VAULT_BYTES) throw Object.assign(new Error('BACKUP_SIZE'), { code: 'BACKUP_SIZE' })
  const raw = await file.text()
  if (!isVault(raw)) return raw
  if (!QA_BUILD) throw Object.assign(new Error('ENCRYPTION_NOT_ENABLED'), { code: 'ENCRYPTION_NOT_ENABLED' })
  return openVault(raw, passphrase)
}
// What the active book holds and a copy does not (D148): by command id, never by count alone.
const ACTION = { 'money.record': 'Movimento', 'money.reverse': 'Annullamento', 'reconcile.record': 'Verifica saldo', account: 'Conto o categoria',
  'plan.budget': 'Budget', 'plan.occurrence': 'Scadenza', 'money.correct': 'Correzione', 'money.reclassify': 'Riclassificazione', 'period.close': 'Chiusura del mese', 'import.batch': 'Importazione' }
const AREA = { plan: 'Pianificazione', wealth: 'Patrimonio', account: 'Conto', card: 'Carta', hold: 'Preautorizzazione', meta: 'Categorie e schede' }
export async function missingFrom(raw) {
  const book = await activeRow()
  if (!book) return { same: false, count: 0, rows: [] }
  const { payload } = JSON.parse(raw)
  const ids = new Set((payload.audit ?? payload.log).map(row => row.command.id))
  const audit = await store.port.transaction(['audit'], 'readonly', tx => tx.list('audit', [book.id]))
  const missing = audit.filter(row => !ids.has(row.command.id)).reverse()
  return { same: payload.lineageId === book.lineageId, count: missing.length, rows: missing.slice(0, 8).map(({ command, clock }) => ({
    label: ACTION[command.action] ?? AREA[command.action.split('.')[0]] ?? 'Altra operazione', date: clock.today ?? clock.timestamp.slice(0, 10), minor: command.movement?.minor ?? null })) }
}
let preloaded = null
export const preload = copy => { preloaded = copy }
export const takePreloaded = () => { const copy = preloaded; preloaded = null; return copy }
// D147: before the copy of a dataset 1 book is promoted.
export async function archiveBeforePromotion() {
  await saveSafetyArchive({ copy: await verifiedCopy(store.engine), reason: 'promozione', build: build() })
}
// D147: a dataset 1 book stops the opening (PROMOTION_REQUIRED). On request: archive, compatible copy, activation; the
// original book stays on the device, retained.
export async function promoteBook() {
  const { engine } = store, expected = await engine.context()
  await archiveBeforePromotion()
  const bookId = 'compatibile-' + crypto.randomUUID()
  const staged = await engine.stagePromotion(bookId, expected)
  await engine.activate(bookId, expected, staged.checksum)
}
// A book too damaged even for the archive format: the rows as they are, never offered as a backup.
export const diagnosticCopy = code => copyOf(store.database, code)
// Guided recovery: the copy is judged on an empty book in memory; the device is written only after the confirmation,
// in a new database. A recovery that fails removes the database it had just created, and nothing else.
// V2-01: one recovery at a time on the device (Web Locks), each attempt in a database only it can have created, and the
// book this tab was asked to recover must still be the one that does not open: what another tab has recovered in the
// meantime, and everything recorded there since, is never replaced nor hidden by a later confirmation.
const RECOVERING = 'wealth-os-recupero:' + DATABASE
const oneRecovery = action => globalThis.navigator?.locks
  ? navigator.locks.request(RECOVERING, { ifAvailable: true }, lock => { if (!lock) throw refusal('RECOVERY_IN_PROGRESS'); return action() }) : action()
const refusal = code => Object.assign(new Error(code), { code })
const forCopy = (raw, engine, database) => raw.length < SMALL_COPY ? engine : withWorker(engine, database)
export const previewCopy = raw => forCopy(raw, createEngine(memoryStore({ extraStores: ENGINE_EXTENSION?.stores ?? {} }), { accountsEnabled: true, phase03: ENGINE_EXTENSION }), null).previewRestore(raw)
export const recoverInto = raw => oneRecovery(async () => {
  const unchanged = async () => { if (await currentDatabase() !== store.database) throw refusal('RECOVERY_SUPERSEDED') }
  await unchanged()
  const name = await reserveRecovery()
  let port = null
  try {
    port = await openBookDatabase({ name })
    const engine = forCopy(raw, createEngine(port, { accountsEnabled: true, phase03: ENGINE_EXTENSION }), name)
    const p = await engine.previewRestore(raw)
    const bookId = 'recupero-' + crypto.randomUUID()
    const staged = await engine.stageRestore({ raw, bookId, expected: p.expected, confirmation: p.confirmation })
    await unchanged()
    await engine.activate(bookId, p.expected, staged.checksum)
    await releaseDatabase(name); port.close()
  } catch (error) { await releaseDatabase(name); port?.close(); await discardRecovery(name); throw error }
})

// One durable command. A stale context (another tab committed first) is retried with the SAME id and a fresh context:
// the engine either records it once or returns the stored result. Any other error, QUOTA included, reaches the UI.
// Phase 03: an operation prepared on one book carries its `scope` (book and activation generation) and is recorded only
// there. The retry after STALE_CONTEXT happens only while that same book is active; after a restore or a change of book
// it stops with BOOK_CHANGED and nothing is written. The engine's CAS binds each dispatch to the context it was given,
// so a change between the check and the dispatch is refused by the engine and reaches the check again.
export const scopeOf = context => ({ activeBookId: context.activeBookId, generation: context.generation })
export const sameScope = (a, b) => Boolean(a && b) && a.activeBookId === b.activeBookId && a.generation === b.generation
export const currentScope = async () => scopeOf(await store.engine.context())
// D87: the scope of what the screens show (the last index rebuild): a sheet opened on it is bound to it, never to the
// book active at the moment of the tap.
export const shownScope = () => store.scope ?? null
// D87: a read bound to one scope. The scope is read before and after; a read that crossed a change of book or generation
// is repeated, so the data returned and the scope returned always belong to the same activation of the same book.
export async function scopedRead(read) {
  for (let attempt = 0; ; attempt++) {
    const scope = await currentScope()
    const value = await read(scope)
    if (sameScope(scope, await currentScope())) return { value, scope }
    if (attempt === 2) throw Object.assign(new Error('Il libro attivo è cambiato'), { code: 'BOOK_CHANGED' })
  }
}
// `confirmed` (D68) checks, on the state of `context`, that the economic conditions the person confirmed still hold; it
// throws (CONDITIONS_CHANGED) otherwise. The engine accepts the write only at that same revision, so a commit landing in
// between fails with STALE_CONTEXT and the check runs again: a retry resends the same command, never a different meaning.
export async function commit(command, scope, confirmed = null) {
  // D87: every operation is written only with the scope (book, generation) the person saw when it was prepared: without
  // one it is refused before any read, never sent to whichever book happens to be active.
  if (!scope) throw Object.assign(new Error('Conferma non vincolata a un libro'), { code: 'SCOPE_REQUIRED' })
  for (let attempt = 0; ; attempt++) {
    const context = await store.engine.context()
    if (scope && !sameScope(scope, context)) throw Object.assign(new Error('Il libro attivo è cambiato'), { code: 'BOOK_CHANGED' })
    // Gate M1: a command already written (outcome lost, then resent) returns its receipt, with no second write and no
    // re-check of conditions it has itself changed. The engine compares book, generation and canonical payload.
    // D87: the scope travels with the command; the engine checks it against the active book and generation inside the
    // write transaction (a re-read context can never move the confirmation to another book), and never stores it.
    const sent = { ...command, scope: { activeBookId: scope.activeBookId, generation: scope.generation } }
    if (confirmed) {
      const receipt = await store.engine.receipt(sent, context).catch(error => {
        if (error.code === 'STALE_CONTEXT') return undefined // another book/generation now: the scope check above decides
        throw error
      })
      if (receipt === undefined) { if (attempt === 2) throw Object.assign(new Error('Contesto cambiato'), { code: 'STALE_CONTEXT' }); continue }
      if (receipt) return receipt
      await confirmed(context)
    }
    try { return await store.engine.dispatch(sent, context) }
    catch (error) { if (error.code !== 'STALE_CONTEXT' || attempt === 2) throw error }
  }
}
async function settled(result) {
  await rebuildIndex()
  savePreferences()
  return result
}

// Daily net worth for the last `days` days, read from the ledger (verified, not interpolated).
export async function netWorthSeries(days = 30) {
  const t = now()
  const dates = Array.from({ length: days + 1 }, (_, i) => shiftDate(t.date, i - days))
  const window = await ledgerWindow(store.port, dates[0])
  const values = await Promise.all(dates.map(date => window.query({ through: date }).then(q => q.totals.netWorth)))
  return dates.map((date, i) => ({ date, minor: values[i] }))
}

// D76: months with reconciliation differences still to classify (the same source as monthStatus), month → amount.
export async function incompleteMonths() {
  const out = new Map()
  for (const d of await suspenseDifferences(ctx())) {
    const m = d.effectiveDate.slice(0, 7), delta = BigInt(d.delta)
    out.set(m, (out.get(m) ?? 0n) + (delta < 0n ? -delta : delta))
  }
  return out
}

// The month's metrics (reconciliation2) read from the month's own days instead of two replays of the whole journal.
const monthOf = async month => monthMetrics({ ...ctx(), engine: { ...store.engine, query: (await ledgerWindow(store.port, before(month))).query } }, month)

// Quality of a month's figures, as Home states it for the current month (metric-quality): incomplete while
// unexplained differences are open, with their amount (Phase 03 · Movimenti, any month).
export async function monthStatus(month) {
  const m = await monthOf(month)
  const f = monthFigures({ income: m.income, expenses: m.expenses, unexplained: m.unexplained })
  return { quality: f.income.quality, gap: f.income.gap }
}

// Phase 03 (D69, D71, D72): the month's figures leave out historical adjustments recorded in it (the shared projection
// of Movimenti does the same). Foundation builds: unchanged figures (the define folds the branch away).
async function ordinaryMonth(month) {
  if (!(typeof __PHASE03__ !== 'undefined' && __PHASE03__ === true)) return month
  const id = (await store.engine.context()).activeBookId
  const { income, expenses } = await store.port.transaction(['claims', 'journal', 'accounts'], 'readonly', async tx => {
    const classes = new Map((await tx.list('accounts', [id])).map(a => [a.id, a.class]))
    let income = 0n, expenses = 0n
    for (const claim of await tx.list('claims', [id, 'historical-adjustment'])) {
      const event = await tx.get('journal', [id, claim.key], 'eventId')
      if (!event?.date.startsWith(month.month)) continue
      for (const line of event.postings) {
        if (classes.get(line.accountId) === 'income') income -= BigInt(line.minor)
        else if (classes.get(line.accountId) === 'expense') expenses += BigInt(line.minor)
      }
    }
    return { income, expenses }
  })
  return { ...month, income: (BigInt(month.income) - income).toString(), expenses: (BigInt(month.expenses) - expenses).toString() }
}

export async function homeData() {
  await fresh()
  const t = now()
  const e = store.engine
  const [{ totals }, view, series] = await Promise.all([e.query(), e.accountsView(), netWorthSeries(30)])
  const evidence = await holdEvidence(store.port, view)
  const duplicates = probableDuplicates(evidence, unlinkedCard(evidence, shiftDate(t.date, -10)), t.at).filter(d => !store.dismissed.includes(d.holdId))
  // D28 / Codex review of 67418aa: the confirmed figure is the engine's own; the estimate is separate and never replaces it.
  const liquidity = liquidityBreakdown(evidence, duplicates)
  const month = await ordinaryMonth(await monthOf(t.date.slice(0, 7)))
  const backup = await backupStatus()
  const open = new Set((await suspenseDifferences(ctx())).map(d => d.reconciliationId))
  const differences = view.reconciliations.filter(r => open.has(r.id))
  const first = series[0].minor, change = BigInt(totals.netWorth) - BigInt(first)
  return {
    t, view, duplicates, differences, series, backup,
    accountLabel: id => { const a = view.cash.find(x => x.id === id); return a?.profile?.displayName ?? a?.label ?? id },
    netWorth: metric({ id: 'net-worth', label: 'Patrimonio netto', value: totals.netWorth, quality: 'verified', sources: ['Libro contabile'] }),
    change: { minor: change.toString(), percent: BigInt(first) === 0n ? null : Number(change * 10000n / BigInt(first)) / 100 },
    cash: totals.cash, debts: totals.liabilities,
    prudent: liquidity.availablePrudential, committed: liquidity.committed,
    estimated: duplicates.some(d => !d.ambiguous) && liquidity.availableEstimated !== liquidity.availablePrudential ? liquidity.availableEstimated : null,
    unknownAccess: liquidity.unknownAccess.map(id => view.cash.find(a => a.id === id)?.label ?? id),
    overdraft: liquidity.overdraftUsable, cardCredit: liquidity.cardCreditAvailable,
    month, figures: monthFigures({ income: month.income, expenses: month.expenses, unexplained: month.unexplained, fullMonths: 2 })
  }
}

// ---------- Quick Entry ----------
export function quickContext(kind = 'expense') {
  const t = now()
  const history = live(kind)
  return { t, suggestions: suggest(history, t, { limit: 6 }), categories: frequentCategories(history, t, 10), last: repeatLast(history) }
}
export const duplicateOf = (draft, kind = 'expense') => duplicateRisk(live(kind), draft, now())
// One command id per sheet: a second tap returns the stored result instead of a second movement.
// Returned only after the IndexedDB transaction completed: a storage error never shows "Registrata".
export async function recordMovement({ kind = 'expense', id, merchant, minor, categoryId, method, date, openedAt, scope = shownScope() }) {
  const target = store.choices.methods[method]
  if (!target) throw Object.assign(new Error('Metodo non disponibile'), { code: 'METHOD_NOT_AVAILABLE' })
  const result = await commit({ id, action: 'money.record', movement: { type: kind, date, categoryId, minor, reason: merchant,
    ...(target.cardId ? { cardId: target.cardId } : { accountId: target.accountId }) } }, scope)
  if (!result.retry) store.timings.push(Math.round(performance.now() - openedAt))
  await settled()
  const item = store.index.find(i => i.id === id)
  return { item, ms: store.timings.at(-1) }
}
export async function undoExpense(item, scope = shownScope()) {
  await commit({ id: 'undo-' + item.id, action: 'money.reverse', originalId: item.id, date: item.date, reason: 'Annullata subito dopo l’inserimento' }, scope)
  store.timings.pop()
  return settled()
}

// ---------- Items to check ----------
export async function holdDetail(holdId) {
  const evidence = await holdEvidence(store.port, await store.engine.accountsView())
  const dup = probableDuplicates(evidence, unlinkedCard(evidence), now().at).find(d => d.holdId === holdId)
  return { hold: evidence.holds.find(h => h.id === holdId), paid: store.index.find(i => i.id === dup?.movementId) }
}
// Explicit confirmation only (D28): one command, no second expense. The visual pairing is an interface preference.
export async function releaseHold(holdId, movementId, scope = shownScope()) {
  await commit({ id: 'release-' + holdId, action: 'hold.release', holdId }, scope)
  if (movementId) store.linked[movementId] = holdId
  return settled()
}
export async function keepHold(holdId) { if (!store.dismissed.includes(holdId)) store.dismissed.push(holdId); return settled() }
export async function differenceRow(id) { return (await store.engine.accountsView()).reconciliations.find(r => r.id === id) }
// Smart Reconciliation (#11, D36 later): one deterministic key per difference, so a retry resumes instead of duplicating.
export async function classifyDifference(row, choice, categoryId, scope) {
  // D87: the plan is bound to the context read here (engine CAS); that context must be the book the sheet was opened on.
  const bound = { ...ctx(), engine: Object.create(store.engine, { context: { value: async () => {
    const c = await store.engine.context()
    if (!sameScope(scope, c)) throw Object.assign(new Error('Il libro attivo è cambiato'), { code: 'BOOK_CHANGED' })
    return c
  } } }) }
  await classifyUnexplained(bound, { key: 'classify-' + row.id, reconciliationId: row.id, choice,
    ...(choice === 'opening' ? {} : { date: row.date, categoryId }) })
  return settled()
}
