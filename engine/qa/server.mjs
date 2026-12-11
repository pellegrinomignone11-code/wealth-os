import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'

const repository = fileURLToPath(new URL('../..', import.meta.url))
const AREA = '/wealth-os/phase01/'
const types = { '.js': 'text/javascript', '.html': 'text/html' }
const shell = '<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Wealth OS — Phase 01 QA</title><h1>Wealth OS — Phase 01 QA</h1><p id="status">Avvio</p><script type="module" src="bootstrap.js"></script></html>'

async function files(directory) {
  const names = await readdir(resolve(repository, directory), { withFileTypes: true })
  const paths = await Promise.all(names.map(entry => {
    const path = directory + '/' + entry.name
    if (entry.isDirectory()) return files(path)
    return entry.isFile() && path.endsWith('.js') ? [path] : []
  }))
  return paths.flat()
}

export async function serveQA() {
  const routes = new Map([
    [AREA, { type: 'text/html', body: shell }],
    [AREA + 'bootstrap.js', { type: 'text/javascript', body:
      "import { openIndexedDB } from '../engine/persistence/indexed-db.js';\n" +
      "import { createEngine } from '../engine/application/engine.js';\n" +
      "const port = await openIndexedDB({name:'wealth-phase01-shell'});\n" +
      "const control = await createEngine(port).context(); port.close();\n" +
      "document.getElementById('status').textContent = 'Motore QA pronto · generazione ' + control.generation;\n" +
      "navigator.serviceWorker.register('./sw.js');\n" }]
  ])
  const modules = [...await files('engine'), ...await files('js')].sort()
  for (const path of modules) {
    const target = resolve(repository, path)
    if (!target.startsWith(resolve(repository) + sep)) throw new Error('Invalid harness path')
    routes.set('/wealth-os/' + path, { type: types[extname(path)], body: await readFile(target) })
  }
  const hashes = [...routes].map(([path, { body }]) => [path, createHash('sha256').update(body).digest('hex')])
  const revision = createHash('sha256').update(JSON.stringify(hashes)).digest('hex').slice(0, 20)
  const worker = `
const assets = ${JSON.stringify(hashes)}
const key = 'wealth-phase01-qa-${revision}'
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(key)
  await Promise.all(assets.map(async ([path, hash]) => {
    const response = await fetch(path, {cache:'no-store'})
    if (!response.ok) throw new Error('Asset not available')
    const bytes = await response.clone().arrayBuffer()
    const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('')
    if (hash !== actual) throw new Error('Asset mismatch')
    await cache.put(path, response)
  }))
})()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.method === 'GET' && assets.some(([path]) => new URL(path, self.location.origin).href === event.request.url)) {
    event.respondWith(caches.open(key).then(async cache => await cache.match(event.request) ?? fetch(event.request)))
  }
})
`
  routes.set(AREA + 'sw.js', { type: 'text/javascript', body: worker })
  const http = createServer((req, res) => {
    const entry = routes.get(new URL(req.url, 'http://localhost').pathname)
    if (!entry || req.method !== 'GET') return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': entry.type + '; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'"
    }).end(entry.body)
  })
  await new Promise((ok, fail) => {
    http.once('error', fail)
    http.listen(0, '127.0.0.1', ok)
  })
  const origin = 'http://127.0.0.1:' + http.address().port
  return { origin, url: origin + AREA, close: () => new Promise(ok => {
    http.close(ok)
    http.closeAllConnections()
  }) }
}
