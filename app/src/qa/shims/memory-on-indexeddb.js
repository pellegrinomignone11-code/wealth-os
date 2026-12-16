// QA Center only: the suites' memoryStore() runs on a REAL IndexedDB database in the device's browser.
// Every store is a new synthetic database owned by the QA runner (wealth-os-qa-runner-v1-<uuid>), never the active
// book. beforeOperation, the fault-injection hook of the reference adapter, is kept: it is called with the same
// { name, action, value } before each operation, and a throw aborts the real transaction.
import { openAccountsIndexedDB } from '../../../../engine/persistence/indexed-db.js'

const WRAPPED = ['get', 'list', 'put', 'add', 'remove', 'removePrefix']
// Phase 03 suites ask for the extra stores (records): their database is opened with the Phase 03 schema (version 3)
// by the opener the Phase 03 QA Center installs; without it (normal QA build) the request is refused.
export function memoryStore({ beforeOperation = () => {}, extraStores = {} } = {}) {
  const name = globalThis.__wealthQaDatabase?.()
  if (!name) throw new Error('QA_DATABASE_UNAVAILABLE')
  const phase03 = Object.keys(extraStores).length > 0
  if (phase03 && !globalThis.__wealthQaPhase03Open) throw new Error('QA_PHASE03_UNAVAILABLE')
  let opening = null
  const open = () => opening ??= (phase03 ? globalThis.__wealthQaPhase03Open(name) : openAccountsIndexedDB({ name })).then(port => { globalThis.__wealthQaPorts?.push(port); return port })
  return {
    close() { opening?.then(port => port.close()).catch(() => {}) },
    async transaction(stores, mode, operation) {
      const port = await open()
      return port.transaction(stores, mode, tx => operation(Object.fromEntries(WRAPPED.map(action => [action, (storeName, value, index) => {
        beforeOperation({ name: storeName, action, value })
        return tx[action](storeName, value, index)
      }]))))
    }
  }
}
