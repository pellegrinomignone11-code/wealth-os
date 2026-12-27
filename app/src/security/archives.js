// Phase 07 M3–M4 — storage around the book, never inside it. No change to the book's schema or version.
//   <DATABASE>-sicurezza       safety archives (D147): one store, one row per archive; nothing is deleted automatically;
//   <DATABASE>-recupero-<n>    a book restored while the main database could not be opened: the damaged one stays as it is.
// Raw reading of a database (any version, no upgrade, no write) for the diagnostic copy and for the archive that
// precedes an upgrade. Financial data stays in IndexedDB and in the files the person exports.
import { createEngine } from '../../../engine/application/engine.js'
import { DATABASE, DATABASE_VERSION, ENGINE_EXTENSION } from '../app/database.js'

const SAFETY = DATABASE + '-sicurezza'
const RECOVERY = new RegExp('^' + DATABASE + '-recupero-(\\d+)$')
// Databases of this feature, of any build on this origin: not archives of an earlier Wealth OS (F002-2 notice).
export const isCompanion = name => /-(sicurezza|recupero-\d+)$/.test(name)
const fail = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra })
const codeOf = error => typeof error?.code === 'string' ? error.code : { QuotaExceededError: 'QUOTA', VersionError: 'INCOMPATIBLE_DATABASE', AbortError: 'ABORTED' }[error?.name] ?? 'STORAGE_ERROR'
const result = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })

async function names() {
  try { return (await indexedDB.databases()).map(db => db.name).filter(Boolean) } catch { return null }
}
// Opens a database at the version it has. One that does not exist is not created. → null
function openRaw(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name)
    let absent = false
    request.onupgradeneeded = () => { absent = true; request.transaction.abort() }
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result) }
    request.onerror = event => { event.preventDefault?.(); absent ? resolve(null) : reject(request.error) }
  })
}
// The engine's port on a raw connection: reads only. A store the old version does not have is empty.
function readOnlyPort(db) {
  const range = prefix => IDBKeyRange.bound(prefix, [...prefix, []], false, true)
  return { async transaction(stores, mode, operation) {
    if (mode !== 'readonly') throw fail('READ_ONLY')
    const present = stores.filter(name => db.objectStoreNames.contains(name))
    const tx = db.transaction(present, 'readonly')
    const from = (name, index) => { const store = tx.objectStore(name); return index ? store.index(index) : store }
    return operation({
      get: (name, key, index) => present.includes(name) ? result(from(name, index).get(key)) : Promise.resolve(undefined),
      list: (name, prefix, index) => present.includes(name) ? result(from(name, index).getAll(prefix && range(prefix))) : Promise.resolve([])
    })
  } }
}

// Everything readable, as stored. Says what it is; no restore accepts it.
async function dump(db, reason) {
  const stores = {}, unreadable = []
  for (const name of db.objectStoreNames) {
    try { stores[name] = await result(db.transaction(name, 'readonly').objectStore(name).getAll()) } catch (error) { unreadable.push({ store: name, code: codeOf(error) }) }
  }
  return JSON.stringify({ format: 'wealth-os.diagnostic-dump', restorable: false, reason, database: db.name, databaseVersion: db.version, unreadable, stores })
}
// A copy of a database that is not the one in use, or that does not open: a verified backup when the content allows it,
// otherwise a diagnostic copy. Reads only. → { kind, raw, reason, events } | null (no database)
export async function copyOf(name, reason = null) {
  const db = await openRaw(name).catch(error => { throw fail(codeOf(error)) })
  if (!db) return null
  try {
    let cause = reason
    if (!cause) {
      try {
        const engine = createEngine(readOnlyPort(db), { accountsEnabled: true, phase03: ENGINE_EXTENSION })
        if (!(await engine.context()).activeBookId) return null
        return await engine.prepareBackup()
      } catch (error) { cause = codeOf(error) }
    }
    return { kind: 'diagnostic', raw: await dump(db, cause), reason: cause, events: null }
  } finally { db.close() }
}

// ---------- Which database holds the book ----------
// The last recovery that was completed (it has an active book). An interrupted one has none and is ignored.
export async function currentDatabase() {
  const found = (await names() ?? []).map(name => [name, Number(RECOVERY.exec(name)?.[1] ?? 0)]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
  for (const [name] of found) {
    const db = await openRaw(name).catch(() => null)
    if (!db) continue
    try { if ((await result(db.transaction('control', 'readonly').objectStore('control').get('active')))?.activeBookId) return name }
    catch { /* not a completed recovery */ } finally { db.close() }
  }
  return DATABASE
}
// V2-01 — a name belongs to one attempt only. IndexedDB itself decides: the creation of a database is atomic, so of two
// tabs that ask for the same name exactly one sees it created (oldVersion 0); the other one takes the next number.
// Reserved at version 1, without stores: the normal opening then upgrades it, and nobody reads it as a book.
export async function reserveRecovery() {
  const all = await names()
  if (!all) throw fail('RECOVERY_UNAVAILABLE')
  for (let n = Math.max(0, ...all.map(name => Number(RECOVERY.exec(name)?.[1] ?? 0))) + 1; ; n++) {
    const name = `${DATABASE}-recupero-${n}`
    if (await created(name)) return name
  }
}
const created = name => new Promise((resolve, reject) => {
  const request = indexedDB.open(name, 1)
  let mine = false
  request.onupgradeneeded = event => { mine = event.oldVersion === 0 }
  request.onsuccess = () => { request.result.close(); resolve(mine) }
  request.onerror = event => { event.preventDefault?.(); request.error?.name === 'VersionError' ? resolve(false) : reject(fail(codeOf(request.error))) }
})
// Only for a name this very attempt has reserved, and only while it holds no active book.
export async function discardRecovery(name) {
  const db = await openRaw(name).catch(() => null)
  if (!db) return
  let active = false
  try { active = Boolean(db.objectStoreNames.contains('control') && (await result(db.transaction('control', 'readonly').objectStore('control').get('active')))?.activeBookId) } catch { active = true } finally { db.close() }
  if (!active) await dropDatabase(name)
}
export const setAside = async current => (await names() ?? []).filter(name => name !== current && (name === DATABASE || RECOVERY.test(name)))
const dropDatabase = name => new Promise(resolve => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve() })

// ---------- Safety archives (D147) ----------
function openSafety() {
  const request = indexedDB.open(SAFETY, 1)
  request.onupgradeneeded = () => request.result.createObjectStore('archives', { keyPath: 'id' })
  return result(request)
}
async function safety(mode, action) {
  const db = await openSafety().catch(error => { throw fail(codeOf(error)) })
  try {
    const tx = mode === 'readwrite' ? db.transaction('archives', mode, { durability: 'strict' }) : db.transaction('archives', mode)
    const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error ?? fail('ABORTED')) })
    done.catch(() => {})
    const value = await action(tx.objectStore('archives'))
    await done
    return value
  } catch (error) { throw fail(codeOf(error)) } finally { db.close() }
}
export async function safetyArchives() {
  const all = await names()
  if (all && !all.includes(SAFETY)) return []
  return (await safety('readonly', store => result(store.getAll()))).map(({ raw, ...row }) => ({ ...row, size: raw.length }))
    .sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
}
export const safetyArchive = id => safety('readonly', store => result(store.get(id)))
export const removeSafetyArchive = id => safety('readwrite', store => result(store.delete(id)))
// Written, then read again from storage: the archive exists only if the bytes that come back are the verified ones.
// V2-02: one already there for this revision is held to the same rule. If its bytes are not those of the copy verified
// now, that copy replaces them in one transaction; if it cannot, the operation that needed the archive does not start.
export async function saveSafetyArchive({ copy, reason, detail = [], build }) {
  const { bookId, generation, revision } = copy.context ?? {}
  const id = [bookId ?? 'archivio', generation ?? 0, revision ?? 0, copy.kind].join(':')
  const kept = async () => { const row = await safetyArchive(id); return row?.raw === copy.raw && row.kind === copy.kind }
  if (await kept()) return id // this very revision is already kept, and readable
  await safety('readwrite', store => result(store.put({ id, kind: copy.kind, reason, detail, bookId: bookId ?? null, revision: revision ?? null, generation: generation ?? null,
    events: copy.events, at: new Date().toISOString(), build, raw: copy.raw })))
  if (!await kept()) throw fail('SAFETY_ARCHIVE_FAILED')
  return id
}

// Before the database is upgraded (a migration): the active book as the old version holds it.
//   · verified copy → archive, then the upgrade;
//   · a sound book that today's rules do not accept (D83, FC-04, FC-06) → its copy is kept, declared diagnostic, and the
//     upgrade goes on as approved: it only adds stores, and the guard then makes the book read-only for good;
//   · a book so damaged that no archive of it can even be built → no upgrade: the database stays as it is and the guided
//     recovery explains it.
export async function archiveBeforeUpgrade(name, build) {
  const known = await names()
  if (known && !known.includes(name)) return null
  const db = await openRaw(name).catch(() => null) // unreadable: the normal opening reports why
  if (!db) return null
  const version = db.version
  db.close()
  if (version >= DATABASE_VERSION) return null
  const copy = await copyOf(name)
  if (!copy) return null
  if (!copy.context) throw fail('SAFETY_ARCHIVE_FAILED', { reason: copy.reason })
  return saveSafetyArchive({ copy, reason: 'migrazione', detail: ['archivio ' + version + ' → ' + DATABASE_VERSION], build })
}
