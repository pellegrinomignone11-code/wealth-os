// Phase 07 M5 — the operations a person performs, in the real app (Phase 06/07 QA build, native IndexedDB, Chromium), on
// synthetic books: node scripts/bench/p07-app-bench.mjs 10000 --cpu 4 [--app DIR] [--out FILE]
// For each: ms from the tap to the result on screen; blockMs, the longest single task of the page meanwhile (what a person
// feels as a frozen screen); said, whether a progress message was on screen while it lasted more than 2 s.
// --cpu 4 slows the page's main thread only (Chromium does not slow workers): worker times are those of this computer.
// Not an iPhone measurement: the thresholds of M5 are certified on the older iPhone, in M7.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os, { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { syntheticBook, TODAY } from './p07-book.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const option = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1] }
const size = Number(process.argv[2] ?? 1000), cpu = Number(option('cpu', 1)), rounds = Number(option('rounds', size >= 50000 ? 1 : 3))
let dir = option('app', null)
if (!dir) { dir = mkdtempSync(join(tmpdir(), 'p07-bench-')); execFileSync(process.execPath, [join(root, 'app/build.mjs'), dir, '--qa', '--phase06'], { stdio: 'ignore' }) }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const server = createServer((req, res) => { const p = new URL(req.url, 'http://127.0.0.1').pathname
  try { const body = readFileSync(join(dir, p === '/' ? 'index.html' : p)); res.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }); res.end(body) } catch { res.writeHead(404); res.end() } })
await new Promise(ok => server.listen(0, '127.0.0.1', ok))
const origin = `http://127.0.0.1:${server.address().port}/`

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await ctx.clock.setFixedTime(new Date(TODAY + 'T10:30:00+02:00'))
await ctx.addInitScript(() => { globalThis.longest = 0; globalThis.said = false
  new PerformanceObserver(list => { for (const e of list.getEntries()) longest = Math.max(longest, e.duration) }).observe({ type: 'longtask', buffered: true })
  setInterval(() => { if (document.querySelector('progress, [data-progress]')) said = true }, 100) })
const page = await ctx.newPage()
page.setDefaultTimeout(Number(option('timeout', 600000)))
const errors = []; page.on('pageerror', e => errors.push(e.message))
const cdp = await ctx.newCDPSession(page)
const results = {}
async function measure(name, action, done) {
  await page.evaluate(() => { longest = 0; said = false })
  const start = performance.now()
  await action(); await done()
  const ms = performance.now() - start
  await page.waitForTimeout(60)
  const seen = await page.evaluate(() => ({ longest, said }))
  if (process.env.TRACE) console.error(name, Math.round(ms), Math.round(seen.longest))
  ;(results[name] ??= []).push({ ms: Math.round(ms), blockMs: Math.round(seen.longest), said: seen.said })
}
const home = async () => { await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links') }
const see = selector => () => page.waitForSelector(selector)
const leftHome = () => page.waitForFunction(() => !document.querySelector('.home-links') && document.querySelector('main h1, main h2, .phase02-host'))
const heading = name => () => page.getByRole('heading', { name, exact: true }).first().waitFor()

const book = await syntheticBook(size)
await page.goto(origin); await page.waitForSelector('.home-links')
await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
// The QA build previews only copies of its own session, or an archive kept on the device: the book enters as one.
await page.evaluate(raw => new Promise((ok, no) => { const r = indexedDB.open('wealth-os-p06-qa-sicurezza', 1); r.onupgradeneeded = () => r.result.createObjectStore('archives', { keyPath: 'id' }); r.onerror = () => no(r.error)
  r.onsuccess = () => { const tx = r.result.transaction('archives', 'readwrite'); tx.objectStore('archives').put({ id: 'bench', kind: 'backup', reason: 'capacità', detail: [], bookId: null, revision: null, generation: null, events: 1, at: '2026-06-15T08:00:00.000Z', build: null, raw }); tx.oncomplete = () => { r.result.close(); ok() } } }), book.raw)
const more = async name => { await page.locator('nav [data-tab=more]').click(); await page.getByRole('button', { name }).first().click() }
await more('Sicurezza dei dati')
await measure('ripristino: anteprima', () => page.getByRole('button', { name: 'Anteprima del ripristino' }).click(), () => page.getByRole('button', { name: 'Prepara ripristino' }).waitFor())
await measure('ripristino: preparazione', () => page.getByRole('button', { name: 'Prepara ripristino' }).click(), () => page.getByRole('button', { name: 'Attiva copia preparata' }).waitFor())
await measure('ripristino: attivazione e verifica', () => page.getByRole('button', { name: 'Attiva copia preparata' }).click(), () => page.getByText('Copia attivata', { exact: false }).waitFor())
let serial = 0
const quick = async days => {
  await page.locator('[data-action=quick]').first().click(); await page.waitForSelector('[data-key=del]')
  for (let i = 0; i < 9; i++) await page.locator('[data-key=del]').click()
  await page.locator('[data-key="7"]').click()
  await page.locator('[data-action=pick-merchant]').click(); await page.locator('[data-field=merchant]').fill('Prova ' + ++serial); await page.locator('[data-action=close-picker].primary').click()
  await page.locator('[data-action=category]').first().click()
  if (days) { await page.locator('[data-action=pick-date]').click(); await page.locator('input[data-field=date]').fill(days) }
}
const mode = name => page.waitForSelector(`[data-action=p5-mode][data-id=${name}][aria-checked=true], [data-action=p5-mode][data-id=${name}][aria-pressed=true]`)
const planning = async name => { await page.locator('nav [data-tab=wealth]').click(); await page.locator(`[data-action=p5-mode][data-id=${name}]`).click(); await mode(name) }
for (let round = 0; round < rounds; round++) {
  await measure('avvio', () => page.reload({ waitUntil: 'commit' }), see('.home-links'))
  await measure('Movimenti', () => page.locator('.home-links [data-action=movements]').click(), see('[data-action^=history-]')); await home()
  await measure('Movimenti (di nuovo)', () => page.locator('.home-links [data-action=movements]').click(), see('[data-action^=history-]')); await home()
  await measure('Analisi', () => page.locator('[data-action=analysis]').first().click(), leftHome); await page.waitForTimeout(150); await home()
  await measure('Radar', () => page.locator('[data-action=radar]').first().click(), leftHome); await home()
  await measure('Conti', () => page.locator('nav [data-tab=accounts]').click(), () => page.locator('.phase02-host .account-row').first().waitFor()); await home()
  await planning('piano')
  await measure('Budget', () => page.locator('[data-action=p04-go][data-id=budget]').click(), heading('Budget')); await home()
  await measure('Piano', () => page.locator('nav [data-tab=wealth]').click(), see('[data-action=p04-go]'))
  await measure('Patrimonio', () => page.locator('[data-action=p5-mode][data-id=patrimonio]').click(), () => mode('patrimonio')); await planning('piano')
  await measure('Previsioni', () => page.locator('[data-action=p06-open]').click(), see('[data-action=p06-go]')); await home()
  await quick(); await measure('conferma spesa', () => page.locator('[data-action=confirm]').click(), see('[data-action=undo]')); await page.locator('[data-action=close]').click(); await page.waitForSelector('.home-links')
  await quick('2026-06-02'); await measure('conferma retrodatata', () => page.locator('[data-action=confirm]').click(), see('[data-action=undo]')); await page.locator('[data-action=close]').click(); await page.waitForSelector('.home-links')
  await measure('Movimenti dopo una scrittura', () => page.locator('.home-links [data-action=movements]').click(), see('[data-action^=history-]')); await home()
}
await more('Backup e ripristino')
await measure('esportazione verificata', () => page.getByRole('button', { name: 'Prepara copia' }).click(), () => page.getByRole('link', { name: 'Scarica copia di prova' }).waitFor())
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const summary = Object.fromEntries(Object.entries(results).map(([name, list]) => [name, { samples: list.length, ms: median(list.map(x => x.ms)), blockMs: Math.max(...list.map(x => x.blockMs)), said: list.some(x => x.said) }]))
const heap = await cdp.send('Runtime.getHeapUsage')
const report = { movements: book.events, commands: book.commands, backupMB: +(book.raw.length / 1e6).toFixed(1), cpuSlowdown: cpu, environment: { browser: 'Chromium ' + browser.version(), node: process.version, cpu: os.cpus()[0].model, cpus: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30), storage: 'IndexedDB', note: 'PC, not an iPhone; workers are not slowed by cpuSlowdown' }, pageHeapMB: Math.round(heap.usedSize / 1e6), errors, results: summary }
await browser.close(); server.close()
if (option('out', null)) writeFileSync(option('out'), JSON.stringify(report, null, 1) + '\n')
console.log(size, 'cpu ×' + cpu); console.table(summary); if (errors.length) console.log(errors)
