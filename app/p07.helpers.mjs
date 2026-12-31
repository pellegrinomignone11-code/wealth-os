// Phase 07 M3–M4 browser harness: the Phase 06/07 QA build, databases planted before the first opening, faults injected
// in the page. Synthetic books only (corpus of M1). Chromium is not Safari: nothing here certifies an iPhone.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { verifyLedger } from '../engine/compat/kernel.js'
import { STORES } from '../engine/persistence/schema.js'
import { ACCOUNT_STORES } from '../engine/accounts/schema.js'
import { PHASE06 } from '../engine/phase06/index.js'
import '../engine/compat/rules-p06.js'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const DB = 'wealth-os-p06-qa'
export const corpus = name => readFileSync(join(root, 'engine/compat/corpus/p07', name + '.archive.json'), 'utf8')
export const types = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' }

export async function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'p07-'))
  execFileSync(process.execPath, [join(root, 'app/build.mjs'), dir, '--qa', '--phase06'], { stdio: 'ignore' })
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    if (path === '/blank.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html><title>blank</title>') }
    try { const file = path === '/' ? 'index.html' : path; const body = readFileSync(join(dir, file)); res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); res.end(body) }
    catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  return { dir, browser, origin: `http://127.0.0.1:${server.address().port}/`, close: async () => { await browser.close(); server.close() } }
}
export async function context(h, { date = '2026-12-20T10:30:00+01:00', script = null, ...options } = {}) {
  const ctx = await h.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, ...options })
  await ctx.clock.setFixedTime(new Date(date))
  if (script) await ctx.addInitScript(script)
  const page = await ctx.newPage()
  page.errors = []; page.logs = []; page.outside = []
  page.on('pageerror', e => page.errors.push(e.message))
  page.on('console', m => page.logs.push(m.text()))
  page.on('request', r => { if (!r.url().startsWith(h.origin) && !/^(data|blob):/.test(r.url())) page.outside.push(r.url()) })
  return { ctx, page }
}
export const READY = '.home-links, [data-action=protected-read], [data-action=recovery-retry]'
export const openApp = async (h, page) => { await page.goto(h.origin); await page.waitForSelector(READY, { timeout: 60000 }) }
// A tap ends when the app says so: its click handler announces «wealth:worked» after the action and the redraw (worker/
// progress.js); one that began before this tap is not the answer to it. Never a fixed time: on a slow machine a pause reads the screen before it changes (O3: WI-3, PL-1, TL-1, TL-4).
export async function press(page, selector, options) {
  await page.evaluate(() => { const at = performance.now(); globalThis.tapDone = new Promise(ok => addEventListener('wealth:worked', e => { if (e.detail.since >= at && /^(Registro l|Preparo la schermata)/.test(e.detail.label)) ok(true) })) })
  await page.locator(selector, options).first().click()
  assert.ok(await Promise.race([page.evaluate(() => globalThis.tapDone), new Promise(ok => setTimeout(ok, 60000, false).unref())]), selector + ': the tap never ended')
}
// A second connection to the same database, from a page that is not the app: the engine of this build on native IndexedDB.
// It is what another tab, or a tool, does between the moment something is shown and the moment it is confirmed.
export async function second(h, ctx, today = '2026-12-20') {
  const { build } = await import('esbuild')
  h.second ??= (await build({ stdin: { resolveDir: root, contents: `
    import { createEngine } from './engine/application/engine.js'
    import { openPhase03IndexedDB } from './engine/persistence/indexed-db.js'
    import { PHASE06M } from './engine/personal/index.js'
    import './engine/compat/rules-m4.js'
    globalThis.connect = async (name, today) => createEngine(await openPhase03IndexedDB({ name }, PHASE06M), { accountsEnabled: true, phase03: PHASE06M, clock: () => ({ today, timestamp: today + 'T09:00:00.000Z' }) })` },
    bundle: true, write: false, format: 'iife', define: { __PHASE05__: 'true', __PHASE06__: 'true' } })).outputFiles[0].text
  const page = await ctx.newPage(); await page.goto(h.origin + 'blank.html'); await page.addScriptTag({ content: h.second })
  await page.evaluate(async ([name, today]) => { globalThis.engine = await connect(name, today) }, [DB, today])
  return {
    page,
    // → 'OK' or the code of the refusal
    send: command => page.evaluate(async command => { const c = await engine.context(); try { await engine.dispatch({ ...command, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c); return 'OK' } catch (e) { return e.code ?? e.message } }, command),
    revision: () => page.evaluate(async () => (await engine.context()).revision),
    backup: () => page.evaluate(async () => (await engine.prepareBackup()).raw),
    restore: (raw, bookId) => page.evaluate(async ([raw, bookId]) => { const p = await engine.previewRestore(raw), s = await engine.stageRestore({ raw, bookId, expected: p.expected, confirmation: p.confirmation }); await engine.activate(bookId, p.expected, s.checksum); await engine.verify() }, [raw, bookId])
  }
}
export const shot = async (page, name) => { if (process.env.P03_SHOTS) await page.screenshot({ path: join(process.env.P03_SHOTS, name + '.png'), fullPage: true }) }
export const more = async (page, name) => { await page.locator('nav [data-tab=more]').click(); await page.getByRole('button', { name }).first().click() }
export const bytes = link => link.evaluate(async a => (await fetch(a.href)).text())
export const file = (raw, name = 'copia.json') => ({ name, mimeType: 'application/json', buffer: Buffer.from(raw) })

// Every database of the origin, every row, as text: «nothing was written».
export const dump = (page, only = null) => page.evaluate(async only => {
  const out = []
  for (const { name, version } of (await indexedDB.databases()).filter(d => !only || d.name === only).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const names = [...db.objectStoreNames], tx = db.transaction(names)
    out.push([name, version, await Promise.all(names.map(n => new Promise((ok, no) => { const r = tx.objectStore(n).getAll(); r.onsuccess = () => ok([n, r.result]); r.onerror = () => no(r.error) })))])
    db.close()
  }
  return JSON.stringify(out)
}, only)
export const rows = async (page, store, name = DB) => JSON.parse(await dump(page, name))[0]?.[2].find(([n]) => n === store)?.[1] ?? null

// A device database written by an earlier build, planted on a page of the origin that is not the app.
export async function plant(h, page, name, { version = 4, stores = { ...STORES, ...ACCOUNT_STORES, ...PHASE06.stores }, database = DB, change = null } = {}) {
  const p = JSON.parse(corpus(name)).payload
  const { balances, rows } = verifyLedger(p, { registry: PHASE06.capabilities, archive2: true })
  const id = 'planted', own = list => list.map(row => ({ ...row, bookId: id }))
  const data = { books: [{ id, lineageId: p.lineageId, timezone: p.timezone, status: 'active', purpose: 'restore', checksum: '0'.repeat(64), datasetVersion: p.datasetVersion,
    ...(p.capabilities?.length ? { capabilities: p.capabilities } : {}), preparedGeneration: 1, preparedRevision: 0, meta: p.meta, guardLegacy: false, diverged: false, migrationKey: null }],
  accounts: own(p.accounts), journal: own(p.events), postings: own(rows), audit: own(p.audit), claims: own(p.claims),
  balances: own([...balances].map(([accountId, minor]) => ({ accountId, minor: minor.toString() }))),
  ...Object.fromEntries(Object.entries(p.extras).map(([store, list]) => [store, own(list)])),
  control: [{ id: 'active', activeBookId: id, revision: p.audit.length, generation: 2, purge: null, lastPurge: null, datasetVersion: p.datasetVersion }] }
  change?.(data)
  for (const [store, list] of Object.entries(data)) assert.ok(stores[store] || !list.length, name + ': store ' + store)
  await page.goto(h.origin + 'blank.html')
  await page.evaluate(({ database, version, stores, data }) => new Promise((ok, no) => {
    const request = indexedDB.open(database, version)
    request.onupgradeneeded = () => { for (const [name, { key, indexes = [] }] of Object.entries(stores)) {
      const store = request.result.createObjectStore(name, { keyPath: key }); for (const [index, path, unique] of indexes) store.createIndex(index, path, { unique }) } }
    request.onerror = () => no(request.error)
    request.onsuccess = () => { const db = request.result, tx = db.transaction([...db.objectStoreNames], 'readwrite')
      for (const [store, list] of Object.entries(data)) if (list.length) for (const row of list) tx.objectStore(store).put(row)
      tx.oncomplete = () => { db.close(); ok() }; tx.onabort = () => no(tx.error) }
  }), { database, version, stores: JSON.parse(JSON.stringify(stores)), data })
  return p
}
