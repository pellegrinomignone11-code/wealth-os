// Phase 07 M4 (D147) — updates and tabs.
//   · A new build waits. It takes over when the person confirms here, or when the app is reopened after every tab was
//     closed (the browser's own rule). Never by itself, never during a write: every write holds a shared Web Lock and
//     the confirmation takes it exclusively before the new worker is allowed in.
//   · A tab left on the earlier build becomes read-only: writes are refused inside the lock, before any transaction.
// The package's page script (qa-package.mjs) owns the service worker; it calls globalThis.wealthUpdate.
import { DATABASE } from '../app/database.js'

// Told inside the lock, before any other write can start: the other tabs do not wait for their controller to change.
let channel = null

const LOCK = 'wealth-os-scrittura:' + DATABASE
let outdated = false
let ready = null // applies the waiting build
let busy = false
let note = ''
let isIdle = () => true

// Every write of the app, on the page or in the book worker, runs inside this lock and is refused on an outdated tab.
export function lockedWrite(work) {
  const write = () => {
    if (outdated) throw Object.assign(new Error('APP_OUTDATED'), { code: 'APP_OUTDATED' })
    return work()
  }
  return globalThis.navigator?.locks ? navigator.locks.request(LOCK, { mode: 'shared' }, write) : (async () => write())()
}
export const lockedPort = port => ({ ...port, transaction: (stores, mode, operation) => mode !== 'readwrite'
  ? port.transaction(stores, mode, operation) : lockedWrite(() => port.transaction(stores, mode, operation)) })

export function drawBanner() {
  if (typeof document === 'undefined') return
  const shown = outdated || (ready && isIdle())
  let box = document.querySelector('#update')
  if (!shown) { box?.remove(); return }
  if (!box) { box = document.createElement('div'); box.id = 'update'; box.className = 'update-banner'; box.setAttribute('role', 'status'); document.body.append(box) }
  const text = outdated ? 'In un’altra scheda è attiva una versione più recente: questa si consulta in sola lettura.' : note || 'Aggiornamento pronto. I tuoi dati restano su questo dispositivo.'
  const label = outdated ? 'Ricarica' : 'Aggiorna'
  if (box.dataset.text === text + busy) return
  box.dataset.text = text + busy
  box.classList.toggle('outdated', outdated)
  const p = document.createElement('p'); p.textContent = text
  const button = document.createElement('button'); button.type = 'button'; button.className = 'primary'; button.textContent = label; button.disabled = busy
  button.addEventListener('click', () => void (outdated ? location.reload() : confirm()))
  box.replaceChildren(p, button)
}
async function confirm() {
  if (busy || !ready || !isIdle()) return
  busy = true; note = ''; drawBanner()
  const take = async () => { await ready(); channel?.postMessage('outdated') }
  try {
    // Waits for the writes in progress in every tab; those that come later find the tab outdated.
    if (globalThis.navigator?.locks) await navigator.locks.request(LOCK, { mode: 'exclusive' }, take)
    else await take()
    location.reload()
    return
  } catch { note = 'Aggiornamento non riuscito: la versione attuale continua a funzionare. Riprova più tardi.' }
  busy = false; drawBanner()
}

export function installUpdate(idle) {
  isIdle = idle
  addEventListener('wealth:idle', drawBanner)
  if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(DATABASE + ':aggiornamento')
  if (channel) channel.onmessage = event => { if (event.data === 'outdated') globalThis.wealthUpdate.outdated() }
  globalThis.wealthUpdate = {
    ready: apply => { ready = apply; drawBanner() },
    outdated: () => { outdated = true; drawBanner() }
  }
  dispatchEvent(new Event('wealth:update'))
}
