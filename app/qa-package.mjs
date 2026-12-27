// QA package of the Experience prototype for iPhone, kept apart from production.
//   node app/qa-package.mjs OUTPUT.zip
// Output: a static ZIP for a NEW Cloudflare Pages project (same procedure as docs/v5/QA-CLOUDFLARE.md).
// Contents under wealth-os/app-qa/: the prototype, web manifest, icons, versioned service worker.
// Synthetic data only; the book lives in this origin's localStorage (key wealth-os-experience-v1), never in production.
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync, utimesSync, copyFileSync, chmodSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as bundle } from 'esbuild'
import { withPolicy } from './csp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const output = process.argv[2]
if (!output) throw new Error('usage: node app/qa-package.mjs OUTPUT.zip')
// --phase03 (D64): the Phase 03 QA package — its own scope, name, caches and database, never the Foundation's.
// --phase04 (D89): the Phase 04 QA package — its own scope, name, caches and database (it contains the Phase 03 features).
// --phase05 (D120): the Phase 05 QA package — its own scope, name, caches and database (it contains Phase 03 and 04).
// --phase06: isolated QA shell, without new financial features before the integration gate.
const PHASE06 = process.argv.includes('--phase06')
// --m7 (with --phase06): adds the synthetic books of the physical tests under /prove-m7/, outside the scope of the app: never
// precached, fetched only when the person asks for one in the QA Center.
const M7 = PHASE06 && process.argv.includes('--m7')
const PHASE05 = PHASE06 || process.argv.includes('--phase05')
const PHASE04 = PHASE05 || process.argv.includes('--phase04')
const PHASE03 = PHASE04 || process.argv.includes('--phase03')
const SCOPE = PHASE06 ? 'wealth-os/app-p06-qa' : PHASE05 ? 'wealth-os/app-p05-qa' : PHASE04 ? 'wealth-os/app-p04-qa' : PHASE03 ? 'wealth-os/app-p03-qa' : 'wealth-os/app-qa'
const NAME = PHASE06 ? 'Wealth OS · Phase 06 QA' : PHASE05 ? 'Wealth OS · Phase 05 QA' : PHASE04 ? 'Wealth OS · Phase 04 QA' : PHASE03 ? 'Wealth OS · Phase 03 QA' : 'Wealth OS · QA'
const CACHE_PREFIX = PHASE06 ? 'wealth-os-app-p06-qa-' : PHASE05 ? 'wealth-os-app-p05-qa-' : PHASE04 ? 'wealth-os-app-p04-qa-' : PHASE03 ? 'wealth-os-app-p03-qa-' : 'wealth-os-app-qa-'
const git = args => execSync('git ' + args, { cwd: here }).toString().trim()
const commitFull = git('rev-parse HEAD')
const commit = commitFull.slice(0, 7)
// --release: the definitive package must come from a clean tree, so that it corresponds exactly to the commit.
const dirty = git('status --porcelain --untracked-files=no -- ' + JSON.stringify(git('rev-parse --show-toplevel'))) !== ''
if (process.argv.includes('--release') && dirty) throw new Error('--release: the working tree has changes; commit them first')
const version = commit + (dirty ? '-modificato' : '')
// Reproducible: the build time is the commit time, so the same commit always yields the same files.
const built = git('show -s --format=%cI HEAD').replace('T', ' ').slice(0, 16) + ' (commit)'

const stage = mkdtempSync(join(tmpdir(), 'app-qa-'))
const dir = join(stage, SCOPE)
execFileSync('node', [join(here, 'build.mjs'), dir, '--qa', ...(PHASE06 ? ['--phase06'] : PHASE05 ? ['--phase05'] : PHASE04 ? ['--phase04'] : PHASE03 ? ['--phase03'] : [])], { stdio: 'ignore' })

// QA Center (QA builds only): its own ES-module bundle with chunks under qa/. Only here, node:test and
// node:assert/strict resolve to browser stand-ins, and the suites' memoryStore to a runner-owned IndexedDB database.
const shims = join(here, 'src/qa/shims')
await bundle({
  entryPoints: { center: join(here, 'src/qa/center.js') }, outdir: join(dir, 'qa'), bundle: true, splitting: true, format: 'esm',
  target: 'es2022', minify: true, legalComments: 'none', chunkNames: 'chunks/[name]-[hash]', logLevel: 'silent', define: { __PHASE03__: String(PHASE03), __PHASE04__: String(PHASE04), __PHASE05__: String(PHASE05), __PHASE06__: String(PHASE06) },
  alias: { 'node:test': join(shims, 'node-test.js'), 'node:assert/strict': join(shims, 'assert.js') },
  plugins: [{ name: 'suites-on-indexeddb', setup(b) {
    b.onResolve({ filter: /persistence\/memory\.js$/ }, args => /\.test\.js$/.test(args.importer) ? { path: join(shims, 'memory-on-indexeddb.js') } : undefined)
    // The Phase 02 runner imports with the layout of the deployed QA site (/qa next to /engine): map it to the repo.
    const repo = join(here, '..')
    b.onResolve({ filter: /^(\.\.\/)+engine\// }, args => args.importer.includes('/engine/accounts/qa/')
      ? { path: join(repo, 'engine', args.path.replace(/^(\.\.\/)+engine\//, '')) } : undefined)
  } }]
})

// Icons: obsidian square, gold W monogram, "QA" mark, so the home-screen icon cannot be mistaken for production.
// Committed sources (app/qa-icons, rendered by its render.mjs), copied as they are: the package does not rasterise,
// so the PNGs and BUILD.json are the same on every machine (Certification 005).
for (const name of ['icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png']) copyFileSync(join(here, 'qa-icons', name), join(dir, name))

writeFileSync(join(dir, 'manifest.webmanifest'), JSON.stringify({
  name: NAME, short_name: PHASE06 ? 'WOS P06' : PHASE05 ? 'WOS P05' : PHASE04 ? 'WOS P04' : PHASE03 ? 'WOS P03' : 'WOS QA', id: './', start_url: './', scope: './', display: 'standalone',
  background_color: '#080A0D', theme_color: '#080A0D',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }]
}, null, 2))

// F002-3: canonical URLs only. index.html is never precached: Cloudflare Pages answers /index.html with a 308 to ./
const files = ['./', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...['assets', 'qa'].flatMap(folder => readdirSync(join(dir, folder), { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => join(f.parentPath ?? f.path, f.name).slice(dir.length + 1)).sort())]
writeFileSync(join(dir, 'sw.js'), `// Experience QA service worker (F002-3).
// - Precache of this build, canonical URLs only, fetched past the HTTP cache; any non-OK answer fails the install.
// - A redirected answer is stored as a clean copy under its canonical URL (Safari refuses redirected responses for
//   navigations); every navigation inside the scope is answered with the cached './'.
// - The new worker WAITS: the page tells it when to take over, never while a draft is open, so no draft is ever lost.
// - The page can ask which build controls it ('VERSION').
const VERSION = ${JSON.stringify(version)}
const CACHE = ${JSON.stringify(CACHE_PREFIX)} + VERSION
const FILES = ${JSON.stringify(files)}
const canonical = path => new URL(path, self.registration.scope).href
async function fresh(path) {
  const response = await fetch(new Request(canonical(path), { cache: 'reload', redirect: 'follow' }))
  if (!response.ok) throw new Error('PRECACHE ' + response.status + ' ' + path)
  return response.redirected ? new Response(await response.blob(), { status: 200, statusText: 'OK', headers: response.headers }) : response
}
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(async cache => {
  for (const path of FILES) await cache.put(canonical(path), await fresh(path))
})))
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys
  .filter(key => key.startsWith(${JSON.stringify(CACHE_PREFIX)}) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())))
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
  if (event.data === 'VERSION') event.ports[0]?.postMessage(VERSION)
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || !request.url.startsWith(self.registration.scope)) return
  if (request.mode === 'navigate') {
    event.respondWith(caches.match(canonical('./')).then(hit => hit || fetch(request)))
    return
  }
  event.respondWith(caches.match(request, { ignoreSearch: true }).then(hit => hit || fetch(request)))
})
`)

// Page: install metadata, build identity, a small "QA" mark in the status-bar area.
const head = `<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="WOS QA">
<style>.qa-mark{position:fixed;z-index:20;top:max(2px,calc(env(safe-area-inset-top) - 14px));left:50%;transform:translateX(-50%);padding:1px 8px;border-radius:8px;
  background:#C4A87526;color:#C4A875;font:600 10px/1.4 Manrope,system-ui,sans-serif;letter-spacing:.12em;pointer-events:none}</style>
<script>window.WEALTH_QA=${JSON.stringify({ version, built })}</script>`
const tail = `<p class="qa-mark" aria-hidden="true">QA</p>
<script type="module" src="qa/center.js"></script>
<script>
// F002-3: registration, controller check and update that never interrupts an open sheet (draft protection).
(() => {
  const qa = window.WEALTH_QA
  qa.worker = { state: 'non supportato', version: null }
  if (!('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  const hadController = Boolean(sw.controller)
  const idle = () => typeof window.wealthIdle !== 'function' || window.wealthIdle()
  const whenIdle = run => idle() ? run() : addEventListener('wealth:idle', () => whenIdle(run), { once: true })
  async function check() {
    if (!sw.controller) { qa.worker = { state: 'non attivo', version: null }; return }
    const channel = new MessageChannel()
    const version = await new Promise(resolve => { channel.port1.onmessage = event => resolve(event.data); sw.controller.postMessage('VERSION', [channel.port2]); setTimeout(() => resolve(null), 3000) })
    qa.worker = { state: version === qa.version ? 'attivo' : version ? 'versione diversa' : 'non risponde', version }
  }
${PHASE06 ? `  // Phase 07 M4 (D147): the new build waits. It takes over when the person confirms in the app (wealthUpdate, which first
  // waits for every write in progress) or at the next opening, once every tab is closed. Never by itself.
  let taken = null
  let controlled = hadController // also the tab that installed the first worker receives the following updates
  const apply = registration => {
    if (!registration.waiting || !sw.controller) return
    const offer = () => window.wealthUpdate.ready(() => new Promise((resolve, reject) => {
      if (!registration.waiting) return reject(new Error('NO_UPDATE'))
      const late = setTimeout(() => { taken = null; reject(new Error('UPDATE_TIMEOUT')) }, 15000)
      taken = () => { clearTimeout(late); resolve() }
      registration.waiting.postMessage('SKIP_WAITING')
    }))
    if (window.wealthUpdate) offer()
    else addEventListener('wealth:update', offer, { once: true })
  }
  sw.addEventListener('controllerchange', () => {
    if (!controlled) { controlled = true; check(); return } // first install: nothing to reload
    if (taken) taken() // the tab that confirmed: the app reloads itself
    else window.wealthUpdate?.outdated() // another tab confirmed: this one becomes read-only
  })` : `  const apply = registration => { if (registration.waiting && sw.controller) whenIdle(() => registration.waiting?.postMessage('SKIP_WAITING')) }
  let reloading = false
  sw.addEventListener('controllerchange', () => {
    if (!hadController) { check(); return } // first install: nothing to reload
    whenIdle(() => { if (!reloading) { reloading = true; location.reload() } })
  })`}
  addEventListener('load', async () => {
    try {
      const registration = await sw.register('sw.js')
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') apply(registration) })
      })
      apply(registration)
      await check()
    } catch (error) { qa.worker = { state: 'errore: ' + error.message, version: null } }
  })
})()
</script>`
let html = readFileSync(join(dir, 'index.html'), 'utf8')
html = html.replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="icon.svg" type="image/svg+xml">').replace(/<title>[^<]*<\/title>/, `<title>${NAME}</title>`).replace('</head>', head + '\n</head>').replace('</body>', tail + '\n</body>')
writeFileSync(join(dir, 'index.html'), PHASE06 ? withPolicy(html) : html)
// The header adds what a meta policy cannot say (no framing) and keeps the answers from leaking or being reinterpreted.
if (PHASE06) writeFileSync(join(stage, '_headers'), `/${SCOPE}/*\n  Content-Security-Policy: frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n`)
writeFileSync(join(stage, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/${SCOPE}/"><title>${NAME}</title><a href="/${SCOPE}/">Apri ${NAME}</a>`)

if (M7) {
  const { syntheticBook } = await import('../scripts/bench/p07-book.mjs')
  mkdirSync(join(stage, 'prove-m7'))
  for (const size of [10000, 50000]) writeFileSync(join(stage, 'prove-m7', `libro-${size}.json`), (await syntheticBook(size)).raw)
}

// BUILD.json: exact commit and SHA-256 of every file, for the check between sources and artifact (verify-qa-package.mjs).
const list = dir2 => readdirSync(dir2, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
  .map(f => join(f.parentPath ?? f.path, f.name)).sort()
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
writeFileSync(join(stage, 'BUILD.json'), JSON.stringify({ commit: commitFull, version, built, clean: !dirty, ...(PHASE03 ? { phase03: true } : {}), ...(PHASE04 ? { phase04: true } : {}), ...(PHASE05 ? { phase05: true } : {}), ...(M7 ? { m7: true } : {}), ...(PHASE06 ? { phase06: true } : {}),
  files: Object.fromEntries(list(stage).map(path => [path.slice(stage.length + 1), sha(path)])) }, null, 2) + '\n')
rmSync(output, { force: true })
// Byte-reproducible archive (F004-2, evidence): fixed order, no directory entries, no extra attributes and every file
// dated at the commit (UTC), so anyone rebuilding this commit obtains the same ZIP and the same checksum.
const stamp = new Date(Number(git('show -s --format=%ct HEAD')) * 1000)
const entries = list(stage).map(path => path.slice(stage.length + 1))
for (const name of entries) { utimesSync(join(stage, name), stamp, stamp); chmodSync(join(stage, name), 0o644) } // permissions too: a copy keeps its source's mode
execFileSync('zip', ['-qX', '-D', output, '-@'], { cwd: stage, input: entries.join('\n') + '\n', env: { ...process.env, TZ: 'UTC' } })
writeFileSync(output + '.sha256', `${sha(output)}  ${output.split('/').pop()}\n`)
rmSync(stage, { recursive: true, force: true })
console.log(`${output} · build ${version} · commit ${commitFull} · sha256 ${sha(output)}`)
