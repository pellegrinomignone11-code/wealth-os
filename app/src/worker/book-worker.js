// Phase 07 M5 — the same engine, extension and database as the page, on another thread. It holds no rule and no figure of
// its own: it opens the database the page has already opened, runs one operation at a time, and reports how far it is.
import { createEngine } from '../../../engine/application/engine.js'
import { memoryStore } from '../../../engine/persistence/memory.js'
import { clockIn } from '../../../engine/domain/calendar.js'
import { ENGINE_EXTENSION, openBookDatabase } from '../app/database.js'
import { METHODS } from './methods.js'

const engines = new Map() // database name → Promise of { engine, port }; the state of one engine serves a whole restore
let now = 0 // the page's clock, sent with every call: one clock for the whole app
let current = null, commands = 0, rows = 0, total = null, told = 0

const tell = () => {
  const t = performance.now()
  if (current === null || t - told < 100) return
  told = t
  postMessage({ id: current, progress: { commands, rows, total } })
}
const extension = ENGINE_EXTENSION && { ...ENGINE_EXTENSION, planner: (...args) => { commands++; tell(); return ENGINE_EXTENSION.planner(...args) } }
const counted = port => ({ ...port, transaction: (stores, mode, operation) => mode !== 'readwrite' ? port.transaction(stores, mode, operation)
  : port.transaction(stores, mode, tx => operation({ ...tx, add: (name, value) => { rows++; tell(); return tx.add(name, value) } })) })
const engineOn = port => createEngine(counted(port), { accountsEnabled: true, phase03: extension, clock: zone => clockIn(zone)(new Date(now)), notify: message => postMessage({ notify: message }) })

function open(database) {
  if (database === null) return { engine: engineOn(memoryStore({ extraStores: ENGINE_EXTENSION?.stores ?? {} })), port: null } // a copy judged on an empty book
  if (!engines.has(database)) {
    const opening = openBookDatabase({ name: database, onVersionChange: () => engines.delete(database) }).then(port => ({ engine: engineOn(port), port }))
    engines.set(database, opening)
    opening.catch(() => engines.delete(database))
  }
  return engines.get(database)
}
// The commands to replay, when the book on the device says it: only for the progress shown.
const entries = (port, method, args) => port && ['verify', 'prepareBackup', 'exportArchive', 'exportBackup'].includes(method)
  ? port.transaction(['control', 'books'], 'readonly', async tx => (await tx.get('books', args[0] ?? (await tx.get('control', 'active')).activeBookId))?.meta.entries ?? null) : null

async function run({ id, database, method, args, at }) {
  try {
    if (method === 'release') { const held = engines.get(database); engines.delete(database); (await held)?.port?.close(); return postMessage({ id, value: true }) }
    if (!Object.hasOwn(METHODS, method)) throw Object.assign(new Error('UNKNOWN_METHOD'), { code: 'UNKNOWN_METHOD' })
    now = at
    const { engine, port } = await open(database)
    commands = 0; rows = 0; total = await entries(port, method, args); current = id
    const value = await engine[method](...args)
    current = null
    postMessage({ id, value })
  } catch (error) {
    current = null
    postMessage({ id, error: { ...error, name: error?.name ?? 'Error', message: String(error?.message ?? error), ...(error?.code ? { code: error.code } : {}) } })
  }
}
let queue = Promise.resolve()
self.onmessage = event => { queue = queue.then(() => run(event.data)) }
postMessage({ ready: true })
