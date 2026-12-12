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

button.onclick = async () => {
  button.disabled = true
  open.hidden = true
  status.textContent = 'Verifica e installazione degli asset in corso…'
  try {
    const registration = await navigator.serviceWorker.register('./phase01/sw.js', { updateViaCache: 'none' })
    await registration.update()
    const deadline = Date.now() + 15000
    // FLAKY-001 — while RC2 is waiting, do not message the still-active RC1: keeping the old worker busy can postpone
    // the skipWaiting activation past the deadline (A/B under load: 30/30 without the pings, 25/30 with them).
    while (registration.waiting || !await isRC2(registration.active)) {
      if (Date.now() >= deadline) throw new Error('RC2 non risulta attivo. Controlla il deploy e riprova online.')
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    status.textContent = 'Worker RC2 attivo. I dati sintetici sono stati conservati.'
    open.hidden = false
  } catch (error) {
    status.textContent = 'Aggiornamento non completato. ' + error.message
  } finally { button.disabled = false }
}
