export function registerServiceWorker(ui) {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return
  let requested = false
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!requested || reloading) return
    if (ui.hasDraft()) {
      requested = false
      ui.offerUpdate(() => location.reload(), 'Versione pronta. Salva o chiudi i campi prima di ricaricare.')
      return
    }
    reloading = true
    location.reload()
  })
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(registration => {
    const offer = () => {
      if (!registration.waiting || !navigator.serviceWorker.controller) return
      ui.offerUpdate(() => {
        if (requested) return
        const worker = registration.waiting
        if (!worker) { location.reload(); return }
        const { port1, port2 } = new MessageChannel()
        requested = true
        const timeout = setTimeout(() => {
          port1.close()
          requested = false
          ui.offerUpdate(() => location.reload(), 'Verifica l’aggiornamento ricaricando la pagina.')
        }, 8000)
        port1.onmessage = event => {
          clearTimeout(timeout)
          port1.close()
          if (event.data === 'other-clients') {
            requested = false
            offer()
            ui.updateNotice('Chiudi le altre schede Wealth OS prima di aggiornare.')
          }
        }
        worker.postMessage('activate-release', [port2])
      })
    }
    offer()
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', offer)
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {})
    })
  }).catch(() => {})
}
