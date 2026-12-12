// QA Center only: the suites' memoryStore() runs on a REAL IndexedDB database in the device's browser.
// Every store is a new synthetic database owned by the QA runner (wealth-os-qa-runner-v1-<uuid>), never the active
// book. beforeOperation, the fault-injection hook of the reference adapter, is kept: it is called with the same
// { name, action, value } before each operation, and a throw aborts the real transaction.
import { openAccountsIndexedDB } from '../../../../../engine/persistence/indexed-db.js'

const WRAPPED = ['get', 'list', 'put', 'add', 'remove', 'removePrefix']
export function memoryStore({ beforeOperation = () => {} } = {}) {
  const name = globalThis.__wealthQaDatabase?.()
  if (!name) throw new Error('QA_DATABASE_UNAVAILABLE')
  let opening = null
  const open = () => opening ??= openAccountsIndexedDB({ name }).then(port => { globalThis.__wealthQaPorts?.push(port); return port })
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
