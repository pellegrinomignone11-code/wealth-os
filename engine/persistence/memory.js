import { requireThat } from '../domain/money.js'
import { ACCOUNT_STORES } from '../accounts/schema.js'
import { STORES as CORE_STORES } from './schema.js'

const BASE_STORES = { ...CORE_STORES, ...ACCOUNT_STORES }

const valuesFor = (data, path) => Array.isArray(path) ? path.map(key => data[key]) : data[path]
const id = value => JSON.stringify(value)
const comparable = (a, b) => a < b ? -1 : a > b ? 1 : 0
const order = (x, y) => {
  if (!Array.isArray(x)) return comparable(x, y)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const n = comparable(x[i], y[i])
    if (n) return n
  }
  return comparable(x.length, y.length)
}
const inPrefix = (key, prefix) => !prefix || prefix.every((part, i) => part === key[i])

// Deterministic reference adapter for Node. It models abort and serial execution, not browser durability.
// `extraStores`: the Phase 03 stores (engine/phase03), for a Phase 03 engine only.
export function memoryStore({ beforeOperation = () => {}, extraStores = {} } = {}) {
  const STORES = { ...BASE_STORES, ...extraStores }
  const STORE_NAMES = Object.keys(STORES)
  let committed = new Map(STORE_NAMES.map(name => [name, new Map()]))
  let tail = Promise.resolve()
  return {
    close() {},
    transaction(stores, mode, operation) {
      const run = async () => {
        const working = new Map(committed)
        if (mode === 'readwrite') for (const name of stores) working.set(name, new Map(committed.get(name)))
        const map = (name, action, value) => {
          requireThat(stores.includes(name), 'STORE_OUTSIDE_TRANSACTION')
          beforeOperation({ name, action, value })
          return working.get(name)
        }
        const lookupPath = (name, index) => index ? STORES[name].indexes.find(x => x[0] === index)[1] : STORES[name].key
        function write(name, value, add) {
          requireThat(mode === 'readwrite', 'READ_ONLY_TRANSACTION')
          const target = map(name, add ? 'add' : 'put', value)
          const key = id(valuesFor(value, STORES[name].key))
          requireThat(!add || !target.has(key), 'DUPLICATE_KEY')
          for (const [, path, unique] of STORES[name].indexes ?? []) {
            if (unique) requireThat(![...target].some(([storedKey, stored]) =>
              storedKey !== key && id(valuesFor(stored, path)) === id(valuesFor(value, path))), 'DUPLICATE_KEY')
          }
          target.set(key, structuredClone(value))
        }
        const result = await operation({
          get: async (name, key, index) => {
            const target = map(name, 'get', key)
            const item = index ? [...target.values()].find(x => id(valuesFor(x, lookupPath(name, index))) === id(key)) : target.get(id(key))
            return structuredClone(item)
          },
          list: async (name, prefix, index) => {
            const path = lookupPath(name, index)
            return structuredClone([...map(name, 'list', prefix).values()].filter(row => inPrefix(valuesFor(row, path), prefix))
              .sort((a, b) => order(valuesFor(a, path), valuesFor(b, path))))
          },
          put: async (name, value) => write(name, value, false),
          add: async (name, value) => write(name, value, true),
          remove: async (name, key) => {
            requireThat(mode === 'readwrite', 'READ_ONLY_TRANSACTION')
            map(name, 'remove', key).delete(id(key))
          },
          removePrefix: async (name, prefix) => {
            requireThat(mode === 'readwrite', 'READ_ONLY_TRANSACTION')
            const target = map(name, 'removePrefix', prefix)
            for (const [key, row] of target) if (inPrefix(valuesFor(row, STORES[name].key), prefix)) target.delete(key)
          }
        })
        if (mode === 'readwrite') committed = working
        return structuredClone(result)
      }
      const result = tail.then(run)
      tail = result.catch(() => {})
      return result
    }
  }
}
