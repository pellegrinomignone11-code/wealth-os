/* BEGIN RELEASE */
const RELEASE = "4.2.0-cca198ade08b1ef253b8"
const ASSETS = {
  "./css/app.css": "55e507b35db013c1d84391e247c1a9b642c00578535196ad8018b56e4cd8486c",
  "./css/motion.css": "7b89b4a7130c73f1a3d970ba43f3886b8dd594adc690ad39575435d5587bb0f4",
  "./css/tokens.css": "e77335ea811efa32c9347ae9e007f828b67b474c0e25d463c8374438953eb29b",
  "./icon.png": "25fb400afb022f2713a6e284ee1bcf3395e25fd067e28ce42a33d090f7a12217",
  "./index.html": "a9242ade4dd50336fd07d57cd8593c69fb201f94f974a3451914479292514f9e",
  "./js/dates/local.js": "621449ec1de4969f9c9ae6a868b8eed4a3b1e4ec76b3a66bebbec73f85962bd2",
  "./js/finance/amortization.js": "e5e93a7ac2497d20d1ac4cd60afb4ce89f685bb3ac2d5e555194474b443815dd",
  "./js/finance/budget.js": "0810814d95e540fb71cc0a668650526b536c0835eb81d58c4353c7ec7309e5f5",
  "./js/finance/compound.js": "269a28c77984603327a7802248338d981ecc06a3dcb55ec36b9891b385cc364a",
  "./js/finance/freedom.js": "a10660c284a646ba56fcf8fc9948e0285410100846bf0058128072d95b77d9c7",
  "./js/finance/goals.js": "a039984650929543e9b5176d4ea8ba506cc47aeefb3f75e7485f64307d776a9f",
  "./js/finance/ledger.js": "b1558fd2177c700d65a0b555dcdc5617acca03c1d466a3b3275244bbca671187",
  "./js/finance/networth.js": "ea42558c5bdc4096197028fabda611d1ceee994149057ab176ac02a5bdae78b1",
  "./js/finance/property.js": "0e6038100234393a459f693cfabbfd6c5db004e3699bff2b2ff1217f043e50bf",
  "./js/finance/stress.js": "5645058b80a72b9aea53c2fe63c27b8ecc6719bfc375b48e7bd66ed9a539c1b2",
  "./js/format/format.js": "ee173ff8bc17573a4b518216a57c17a400508698580f78b66cdcac09a52cc7b7",
  "./js/main.js": "156568805422ccc659be44f2768b8a2f83ab11f5e15083cb9a0b343764559c59",
  "./js/migrate/migrate.js": "94844196236271b5db7da9c29c165a9dff5e8c100393bf6fc2931281d51c8daf",
  "./js/money/cents.js": "ad7b341dd68825c82887083b7f4cce550b0007fe9905d57dfa1682d4b9b86ad2",
  "./js/persist/backup.js": "418a1a63260e4b6ebfdb6d24187cb40ad7ff0e2503c7bb517704a70cb9ce5dbb",
  "./js/persist/boot.js": "56f30ef39a15e1ba80216c06384d4db3938053483376e8d3c78714329371a9b3",
  "./js/persist/controller.js": "dbed60fe3f22a123e41d28acf13fe086cd7e5a36486378d91066da27fd620126",
  "./js/persist/keys.js": "20c3ed43c7c923aa38cef4286fa0891a41da81644ef80acbcd32ca24c4d2b908",
  "./js/persist/session.js": "e5f8d71d13478a3a7ee1a7b5702bbe56c9a3c254fbeb41f52ce01b729d3b2062",
  "./js/persist/storage.js": "cfa6c8b8639ab067251c7bd38e3590addd3f739c26d31bf044f515212835906a",
  "./js/pwa/register.js": "80eea1f3cdc9bbf759833f903c494e844b93a1827b06af852c78154610c6b457",
  "./js/schema/fields.js": "a60ef732ecf0d75a91f1cb61809104f95e4bb90540b316326840fb0399135218",
  "./js/security/vault.js": "73c2a329cfe11cd4733c7b7da07157dd48e45d9e95277508841875e04a431fbe",
  "./js/ui/app.js": "a7663d46e462a0c1b7643168494e07ebbe51429f74e358b6f62e04cd6edd62a4",
  "./js/ui/charts.js": "245d55e6c7af3ad0396634c6ec9aaea9e62d6cdf44e799eb40ee835f3a992472",
  "./js/ui/clock.js": "0d358bbd30a94eb2cd6cbe505166ed1fc0247e4adfa2c2e37969fe8ecd4fc5dd",
  "./js/ui/dom.js": "01c2071b86d992a6ef979dc89ef1f640b7f4b78104c7ad9fe1138d49e1c2b3d8",
  "./js/ui/icons.js": "2174d5a329e730ae1fbc210d6845530033acb66e0efd37873743f13c74ab39a2",
  "./js/validate/validate.js": "54ca524ac6f5916ca7befcbb5208d20af744971d701f50ee2e6cac8e43dc91ee",
  "./manifest.json": "a24fa02e6db7563419ac6f58093d72f8957ad4be66ea0d6363b1d588c6255ee1",
  "./manifest.webmanifest": "a24fa02e6db7563419ac6f58093d72f8957ad4be66ea0d6363b1d588c6255ee1",
  "./": "a9242ade4dd50336fd07d57cd8593c69fb201f94f974a3451914479292514f9e"
}
/* END RELEASE */
const CACHE_PREFIX = 'wealth42:' + self.registration.scope + ':'
const CACHE = CACHE_PREFIX + RELEASE

async function verifiedAsset(path, expected) {
  const url = new URL(path, self.registration.scope)
  const response = await fetch(url, { cache: 'reload' })
  if (!response.ok) throw new Error('Asset non disponibile: ' + path)
  const bytes = await response.clone().arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  if (actual !== expected) throw new Error('Asset incompatibile: ' + path)
  return [url.href, response]
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const entries = await Promise.all(Object.entries(ASSETS).map(([path, digest]) => verifiedAsset(path, digest)))
    const cache = await caches.open(CACHE)
    try {
      await Promise.all(entries.map(([url, response]) => cache.put(url, response)))
    } catch (error) {
      await caches.delete(CACHE)
      throw error
    }
  })())
})

self.addEventListener('message', event => {
  if (event.data !== 'activate-release' || !event.ports[0] || !event.source?.url?.startsWith(self.registration.scope)) return
  const reply = event.ports[0]
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const others = clients.some(client => client.id !== event.source?.id && client.url.startsWith(self.registration.scope))
    if (others) { reply.postMessage('other-clients'); return }
    reply.postMessage('activating')
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE && key.startsWith(CACHE_PREFIX)) await caches.delete(key)
      // Remove legacy caches only when all their entries belong to this installation.
      if (/^(wealth-os-v|wealth-v4-)/.test(key)) {
        const requests = await (await caches.open(key)).keys()
        const shell = requests.some(request => request.url === self.registration.scope)
        if (shell && requests.every(request => request.url.startsWith(self.registration.scope))) await caches.delete(key)
      }
    }
    await self.clients.claim()
  })())
})

function fromNetwork(request) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer))
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return
  if (new URL(event.request.url).pathname.endsWith('/sw.js')) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(event.request)
    if (hit) return hit
    try {
      return await fromNetwork(event.request)
    } catch {
      if (event.request.mode === 'navigate') {
        const shell = await cache.match(new URL('./index.html', self.registration.scope).href)
        if (shell) return shell
      }
      return Response.error()
    }
  })())
})
