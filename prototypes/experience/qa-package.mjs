// QA package of the Experience prototype for iPhone, kept apart from production.
//   node prototypes/experience/qa-package.mjs OUTPUT.zip
// Output: a static ZIP for a NEW Cloudflare Pages project (same procedure as docs/v5/QA-CLOUDFLARE.md).
// Contents under wealth-os/experience-qa/: the prototype, web manifest, icons, versioned service worker.
// Synthetic data only; the book lives in this origin's localStorage (key wealth-os-experience-v1), never in production.
import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const output = process.argv[2]
if (!output) throw new Error('usage: node prototypes/experience/qa-package.mjs OUTPUT.zip')
const SCOPE = 'wealth-os/experience-qa'
const commit = execSync('git rev-parse --short HEAD', { cwd: here }).toString().trim()
const dirty = execSync('git status --porcelain -- .', { cwd: here }).toString().trim() !== ''
const version = commit + (dirty ? '-modificato' : '')
const built = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

const stage = mkdtempSync(join(tmpdir(), 'experience-qa-'))
const dir = join(stage, SCOPE)
execFileSync('node', [join(here, 'build.mjs'), dir], { stdio: 'ignore' })

// Icons: obsidian square, gold W monogram, "QA" mark, so the home-screen icon cannot be mistaken for production.
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#080A0D"/>
  <path d="M96 150 L176 362 L256 206 L336 362 L416 150" fill="none" stroke="#C4A875" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="256" y="452" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="64" font-weight="600" letter-spacing="10" fill="#E8DFCD">QA</text></svg>`
writeFileSync(join(dir, 'icon.svg'), icon)
const browser = await chromium.launch()
const page = await browser.newPage()
for (const size of [180, 192, 512]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0}</style><img src="data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}" width="${size}" height="${size}">`)
  await page.screenshot({ path: join(dir, `icon-${size}.png`) })
}
await browser.close()

writeFileSync(join(dir, 'manifest.webmanifest'), JSON.stringify({
  name: 'Wealth OS · Experience QA', short_name: 'WOS QA', id: './', start_url: './', scope: './', display: 'standalone',
  background_color: '#080A0D', theme_color: '#080A0D',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }]
}, null, 2))

const files = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...readdirSync(join(dir, 'assets')).map(name => 'assets/' + name)]
writeFileSync(join(dir, 'sw.js'), `// Experience QA service worker: precache of this build only; old QA caches are removed on activation.
const CACHE = 'wealth-experience-qa-${version}'
const FILES = ${JSON.stringify(files)}
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys
  .filter(k => k.startsWith('wealth-experience-qa-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)))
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
<script>if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(error => console.error('Service worker non registrato', error)))</script>`
let html = readFileSync(join(dir, 'index.html'), 'utf8')
html = html.replace(/<title>[^<]*<\/title>/, '<title>Wealth OS · Experience QA</title>').replace('</head>', head + '\n</head>').replace('</body>', tail + '\n</body>')
writeFileSync(join(dir, 'index.html'), html)
writeFileSync(join(stage, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/${SCOPE}/"><title>Wealth OS · Experience QA</title><a href="/${SCOPE}/">Apri Experience QA</a>`)

rmSync(output, { force: true })
execFileSync('zip', ['-qrX', output, '.'], { cwd: stage })
rmSync(stage, { recursive: true, force: true })
console.log(`${output} · build ${version} · ${built}`)
