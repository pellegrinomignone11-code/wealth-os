const button = document.querySelector('#update')
const status = document.querySelector('#status')
const open = document.querySelector('#open')

function isRC2(worker) {
  if (worker?.state !== 'activated') return false
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel()
    const finish = result => {
      clearTimeout(timeout)
      port1.close()
      resolve(result)
    }
    const timeout = setTimeout(() => finish(false), 350)
    port1.onmessage = event => finish(event.data === 'RC2')
    try { worker.postMessage('qa-navigation-version', [port2]) }
    catch { finish(false) }
  })
}

// Tests may shorten the deadline; the page itself always uses 15 s.
const TIMEOUT_MS = Number(globalThis.QA_RECOVERY_TIMEOUT_MS) || 15000
let attempt = 0

// The work of one attempt. `alive()` turns false when the watchdog has already reported a timeout for it.
async function activateRC2(alive) {
  const registration = await navigator.serviceWorker.register('./phase01/sw.js', { updateViaCache: 'none' })
  await registration.update()
  // FLAKY-001 — while RC2 is waiting, do not message the still-active RC1: keeping the old worker busy can postpone
  // the skipWaiting activation past the deadline (A/B under load: 30/30 without the pings, 25/30 with them).
  while (alive() && (registration.waiting || !await isRC2(registration.active))) {
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  return alive()
}

// Codex review of f1fb422: the watchdog starts BEFORE the first await. A register() or update() that never settles
// can no longer leave the button disabled without a message. A completion that arrives after the timeout is reported
// as late, never as an ordinary success, and the timeout message is never overwritten by a stale attempt.
button.onclick = () => {
  const id = ++attempt
  let timedOut = false
  button.disabled = true
  open.hidden = true
  status.textContent = 'Verifica e installazione degli asset in corso…'
  const watchdog = setTimeout(() => {
    if (id !== attempt) return
    timedOut = true
    status.textContent = 'Aggiornamento non completato. RC2 non risulta attivo entro il tempo massimo. Controlla il deploy e riprova online.'
    button.disabled = false
  }, TIMEOUT_MS)
  activateRC2(() => !timedOut && id === attempt).then(done => {
    clearTimeout(watchdog)
    if (id !== attempt) return
    if (done) {
      status.textContent = 'Worker RC2 attivo. I dati sintetici sono stati conservati.'
      open.hidden = false
    } else if (timedOut) {
      // The flow finished after the watchdog fired: say so, but keep it distinct from an on-time activation.
      navigator.serviceWorker.getRegistration('./phase01/').then(async registration => {
        if (id === attempt && await isRC2(registration?.active)) {
          status.textContent = 'RC2 è diventato attivo dopo il tempo massimo (completamento tardivo). Riapri la pagina per verificarlo.'
        }
      }).catch(() => {})
    }
  }, error => {
    clearTimeout(watchdog)
    if (id !== attempt || timedOut) return
    status.textContent = 'Aggiornamento non completato. ' + error.message
  }).finally(() => { if (id === attempt) button.disabled = false })
}
