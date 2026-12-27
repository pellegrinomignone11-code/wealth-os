// Phase 07 M5 (EB-05, EB-06) — the page's side: an engine whose heavy operations run in the book worker. Same names, same
// arguments, same results and error codes; everything else stays on the page's own engine. Where a worker cannot start
// (an old page after an update, a browser that refuses it, Node) the page does the work itself, as before.
import { METHODS } from './methods.js'
import { begin } from './progress.js'
import { lockedWrite } from '../security/update.js'

const FILE = typeof __WORKER__ !== 'undefined' && __WORKER__ ? './assets/' + __WORKER__ : null
const IDLE = 60000 // the memory of a large book goes back to the device; a copy prepared before is verified again (V1-02-R)
let starting = null, unavailable = FILE === null || typeof Worker === 'undefined' || typeof document === 'undefined'
let serial = 0, sleeping = null
const pending = new Map()
// The engine that judged a prepared copy is the one that activates it without a barrier (V1-02-R): a book prepared by the
// page is activated by the page, one prepared by this worker by this worker. If the worker has stopped in the meantime the
// page activates it behind the barrier, and the check of the active book replays it.
const staged = new Set()

const failure = code => Object.assign(new Error(code), { code })
function stop(worker, error) {
  worker.terminate()
  starting = null
  staged.clear()
  for (const { reject } of pending.values()) reject(error)
  pending.clear()
}
function start() {
  if (unavailable) return Promise.resolve(null)
  clearTimeout(sleeping)
  return starting ??= new Promise(resolve => {
    let worker, ready = false
    const give = () => { unavailable = true; starting = null; worker?.terminate(); resolve(null) }
    try { worker = new Worker(FILE, { type: 'module' }) } catch { return give() }
    const slow = setTimeout(give, 15000)
    worker.onerror = event => { event.preventDefault?.(); clearTimeout(slow); ready ? stop(worker, failure('WORKER_STOPPED')) : give() }
    worker.onmessageerror = () => stop(worker, failure('WORKER_STOPPED'))
    worker.onmessage = ({ data }) => {
      if (data.ready) { ready = true; clearTimeout(slow); return resolve(worker) }
      const call = pending.get(data.id)
      if (data.notify) { for (const listener of listeners) listener(data.notify); return }
      if (!call) return
      if (data.progress) return call.progress(data.progress)
      pending.delete(data.id)
      if (!pending.size) sleeping = setTimeout(() => { if (!pending.size) stop(worker, failure('WORKER_STOPPED')) }, IDLE)
      if (data.error) { const { message, ...rest } = data.error; call.reject(Object.assign(new Error(message), rest)) } else call.resolve(data.value)
    }
  })
}
const listeners = new Set()

async function call(database, method, args, local) {
  const { label, write = false } = METHODS[method]
  if (method === 'activate' && !staged.has(args[0])) return local(...args)
  const shown = begin(label)
  try {
    const worker = await start()
    if (worker && (method === 'stageRestore' || method === 'stagePromotion')) staged.add(method === 'stageRestore' ? args[0].bookId : args[0])
    const work = () => worker ? new Promise((resolve, reject) => {
      const id = ++serial
      pending.set(id, { resolve, reject, progress: shown.update })
      worker.postMessage({ id, database, method, args, at: Date.now() })
    }) : local(...args)
    return await (write && worker && database !== null ? lockedWrite(work) : work())
  } finally { shown.end() }
}
// Below this size a copy is judged and written on the page in less time than a thread takes to start.
export const SMALL_COPY = 384 * 1024
// `database`: the name the page opened, or null for an empty book in memory.
export function withWorker(engine, database, notify = null) {
  if (notify) { listeners.clear(); listeners.add(notify) } // one book per page: a new opening replaces the previous one
  return { ...engine, ...Object.fromEntries(Object.keys(METHODS).filter(name => engine[name])
    .map(name => [name, (...args) => call(database, name, args, engine[name])])) }
}
// Closes the worker's connection to a database the page is about to close or remove.
export async function releaseDatabase(database) {
  if (!starting) return
  const worker = await starting
  if (worker) await new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject, progress: () => {} }); worker.postMessage({ id, database, method: 'release' }) }).catch(() => {})
}
