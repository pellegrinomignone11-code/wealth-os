const HOME = '/wealth-os/phase01/'
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE)
  try {
    await Promise.all(Object.entries(FILES).map(async ([path, fingerprint]) => {
      const response = await fetch(path, { cache: 'reload', redirect: 'error' })
      if (!response.ok || response.redirected ||
          hex(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())) !== fingerprint) {
        throw new Error('Asset QA incoerente: ' + path)
      }
      await cache.put(path, response)
    }))
  } catch (error) {
    await caches.delete(CACHE)
    throw error
  }
  // Recover clients whose navigation is blocked by RC1, only after every asset is verified.
  await self.skipWaiting()
})()))

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith('wealth-v5-core-qa-') && name !== CACHE) await caches.delete(name)
  }
  await self.clients.claim()
})()))

self.addEventListener('message', event => {
  if (event.data === 'qa-navigation-version') event.ports[0]?.postMessage('RC2')
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = event.request.mode === 'navigate' && url.pathname === HOME + 'index.html' ? HOME : url.pathname
  if (!(path in FILES)) return
  event.respondWith(caches.open(CACHE).then(async cache => {
    const response = await cache.match(path)
    return response && !response.redirected ? response : fetch(event.request)
  }))
})
