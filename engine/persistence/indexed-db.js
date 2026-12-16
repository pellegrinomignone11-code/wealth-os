import { requireThat } from '../domain/money.js'
import { VERSIONS } from '../versions.js'
import { ACCOUNT_STORES, ACCOUNT_VERSIONS } from '../accounts/schema.js'
import { STORES } from './schema.js'

function storageError(error) {
  if (error?.code && typeof error.code === 'string') return error
  const code = {
    QuotaExceededError: 'QUOTA', VersionError: 'INCOMPATIBLE_DATABASE',
    AbortError: 'ABORTED', ConstraintError: 'DUPLICATE_KEY',
    InvalidStateError: 'CONNECTION_CLOSED', SecurityError: 'STORAGE_DENIED'
  }[error?.name] ?? 'STORAGE_ERROR'
  return Object.assign(new Error(code, { cause: error }), { code })
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(storageError(request.error))
  })
}

export function openAccountsIndexedDB(options = {}) {
  return openDatabase({ name: 'wealth-os-phase02', ...options, version: ACCOUNT_VERSIONS.database }, ACCOUNT_VERSIONS.database, ACCOUNT_STORES)
}

// D66 barrier: a Phase 03 database is IndexedDB version 3 (Phase 02 stores plus the Phase 03 ones, created additively on
// upgrade). A release that knows only version 2 cannot open it (VersionError → INCOMPATIBLE_DATABASE) and writes nothing.
export function openPhase03IndexedDB(options = {}, phase03) {
  requireThat(phase03?.versions?.database > ACCOUNT_VERSIONS.database, 'INCOMPATIBLE_DATABASE')
  return openDatabase({ name: 'wealth-os-phase03', ...options, version: phase03.versions.database }, phase03.versions.database,
    { ...ACCOUNT_STORES, ...phase03.stores })
}

export function openIndexedDB(options = {}) {
  return openDatabase(options, VERSIONS.database, {})
}

function openDatabase({
  factory = globalThis.indexedDB, range = globalThis.IDBKeyRange,
  name = 'wealth-os-phase01', version = VERSIONS.database, storage = globalThis.navigator?.storage,
  onBlocked = () => {}, onVersionChange = () => {}
} = {}, supportedVersion, extraStores) {
  requireThat(factory && range, 'INDEXEDDB_UNAVAILABLE')
  // Only versions known to this adapter are writable. Upgrade tests seed a separate older DB.
  requireThat(version === supportedVersion, 'INCOMPATIBLE_DATABASE')
  const opening = factory.open(name, version)
  opening.onblocked = () => onBlocked({ name, version })
  opening.onupgradeneeded = () => {
    const db = opening.result
    for (const [store, { key, indexes = [] }] of Object.entries({ ...STORES, ...extraStores })) {
      if (db.objectStoreNames.contains(store)) continue
      const objectStore = db.createObjectStore(store, { keyPath: key })
      for (const [index, path, unique] of indexes) objectStore.createIndex(index, path, { unique })
    }
  }
  return requestResult(opening).then(db => {
    let closed = false
    const close = () => { closed = true; db.close() }
    db.onversionchange = event => {
      close()
      onVersionChange({ oldVersion: event.oldVersion, newVersion: event.newVersion })
    }
    db.onclose = () => { closed = true }
    const prefixRange = (prefix) => range.bound(prefix, [...prefix, []], false, true)
    return {
      close,
      async diagnostics() {
        let persisted = null
        let capacity = null
        try { persisted = await storage?.persisted() ?? null } catch { /* Not observable in this context. */ }
        try {
          const estimate = await storage?.estimate()
          if (estimate) capacity = { usage: estimate.usage ?? null, quota: estimate.quota ?? null }
        } catch { /* Estimates are optional. */ }
        return { connection: closed ? 'closed' : 'open', persisted, capacity }
      },
      async transaction(stores, mode, operation) {
        requireThat(!closed, 'CONNECTION_CLOSED')
        let tx
        try { tx = db.transaction(stores, mode) } catch (error) { throw storageError(error) }
        const complete = new Promise((resolve, reject) => {
          tx.oncomplete = resolve
          tx.onabort = () => reject(storageError(tx.error ?? { name: 'AbortError' }))
        })
        // A request may reject before the application callback returns.
        complete.catch(() => {})
        const store = (name, index) => {
          const object = tx.objectStore(name)
          return index ? object.index(index) : object
        }
        const port = {
          get: (name, key, index) => requestResult(store(name, index).get(key)),
          list: (name, prefix, index) => requestResult(store(name, index).getAll(prefix && prefixRange(prefix))),
          put: (name, value) => requestResult(store(name).put(value)),
          add: (name, value) => requestResult(store(name).add(value)),
          remove: (name, key) => requestResult(store(name).delete(key)),
          removePrefix: (name, prefix) => requestResult(store(name).delete(prefixRange(prefix)))
        }
        try {
          const result = await operation(port)
          await complete
          return result
        } catch (error) {
          try { tx.abort() } catch { /* transaction already inactive */ }
          await complete.catch(() => {})
          throw error instanceof DOMException ? storageError(error) : error
        }
      }
    }
  })
}
