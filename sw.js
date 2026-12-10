const CACHE = 'wealth-os-v4.1.0'
const ASSETS = [
  "./",
  "./css/app.css",
  "./css/motion.css",
  "./css/tokens.css",
  "./icon.png",
  "./index.html",
  "./js/dates/local.js",
  "./js/finance/amortization.js",
  "./js/finance/budget.js",
  "./js/finance/compound.js",
  "./js/finance/freedom.js",
  "./js/finance/goals.js",
  "./js/finance/ledger.js",
  "./js/finance/networth.js",
  "./js/finance/property.js",
  "./js/finance/stress.js",
  "./js/format/format.js",
  "./js/main.js",
  "./js/migrate/migrate.js",
  "./js/money/cents.js",
  "./js/persist/backup.js",
  "./js/persist/boot.js",
  "./js/persist/controller.js",
  "./js/persist/keys.js",
  "./js/persist/storage.js",
  "./js/pwa/register.js",
  "./js/schema/fields.js",
  "./js/security/vault.js",
  "./js/ui/app.js",
  "./js/ui/charts.js",
  "./js/ui/clock.js",
  "./js/ui/dom.js",
  "./js/ui/icons.js",
  "./js/validate/validate.js",
  "./manifest.json",
  "./manifest.webmanifest"
]

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(ASSETS)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys
      .filter(key => /^(wealth-os-|wealth-v)/.test(key) && key !== CACHE)
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

function fromNetwork(request) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer))
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.endsWith('/sw.js')) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(event.request)
    if (hit) return hit
    try {
      return await fromNetwork(event.request)
    } catch {
      if (event.request.mode === 'navigate') {
        const shell = (await cache.match('./index.html')) || (await cache.match('./'))
        if (shell) return shell
      }
      return Response.error()
    }
  })())
})
