export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return
  const hadController = Boolean(navigator.serviceWorker.controller)
  if (hadController) {
    let reloaded = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return
      reloaded = true
      location.reload()
    })
  }
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}
