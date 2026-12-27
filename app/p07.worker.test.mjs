// Phase 07 M5 (EB-05, EB-06) — the book worker in the real app: same bytes, same rows, same refusals as the page, with
// progress and without freezing it; and what happens when the worker is missing, dies or meets a newer build.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { context, corpus, DB, dump, file, harness, more, openApp, plant, root, rows, types } from './p07.helpers.mjs'
import { syntheticBook } from '../scripts/bench/p07-book.mjs'

let h
before(async () => { h = await harness() })
after(() => h?.close())
const limit = { timeout: 180000 }, day = { date: '2026-06-15T10:30:00+02:00' }
const keep = (page, raw) => page.evaluate(raw => new Promise((ok, no) => { const r = indexedDB.open('wealth-os-p06-qa-sicurezza', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('archives', { keyPath: 'id' }); r.onerror = () => no(r.error)
  r.onsuccess = () => { const tx = r.result.transaction('archives', 'readwrite'); tx.objectStore('archives').put({ id: 'prova', kind: 'backup', reason: 'capacità', detail: [], bookId: null, revision: null, generation: null, events: 1, at: '2026-06-15T08:00:00.000Z', build: null, raw })
    tx.oncomplete = () => { r.result.close(); ok() } } }), raw)
const names = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => !n.endsWith('-sicurezza')).sort())
const press = (page, name) => page.getByRole('button', { name }).first().click()
const exported = async page => { await more(page, 'Backup e ripristino'); await press(page, 'Prepara copia'); const link = page.getByRole('link', { name: 'Scarica copia di prova' }); await link.waitFor(); return link.evaluate(async a => (await fetch(a.href)).text()) }
const WITHOUT = 'delete globalThis.Worker'
// Rows without what differs by construction: the random id of the restored book.
const stored = async page => { const books = await rows(page, 'books'), active = (await rows(page, 'control'))[0].activeBookId
  return (await dump(page, DB)).replaceAll(active, 'LIBRO').replaceAll(books.find(b => b.id !== active)?.id ?? '—', 'PRECEDENTE') }

test('P07-W1 · esportazione e ripristino: stessi byte e stesse righe con e senza worker', limit, async () => {
  const seen = []
  for (const script of [null, WITHOUT]) {
    const { ctx, page } = await context(h, { ...day, script })
    await plant(h, page, 'demo-phase06')
    await keep(page, corpus('demo-phase06'))
    await openApp(h, page)
    assert.equal(page.workers().length, script ? 0 : 1)
    const raw = await exported(page)
    await more(page, 'Sicurezza dei dati'); await press(page, 'Anteprima del ripristino')
    await press(page, 'Prepara ripristino'); await press(page, 'Attiva copia preparata')
    await page.getByText('Copia attivata', { exact: false }).waitFor()
    seen.push({ raw, rows: await stored(page) })
    assert.deepEqual(page.errors, []); assert.deepEqual(page.outside, [])
    await ctx.close()
  }
  assert.equal(seen[0].raw, seen[1].raw)
  assert.equal(seen[0].rows, seen[1].rows)
})
test('P07-W2 · un’operazione lunga mostra l’avanzamento e lascia libera la pagina', limit, async () => {
  const { ctx, page } = await context(h, { ...day, script: `globalThis.longest = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) longest = Math.max(longest, e.duration) }).observe({ type: 'longtask' })` })
  await openApp(h, page)
  await keep(page, (await syntheticBook(10000)).raw)
  await more(page, 'Sicurezza dei dati')
  await page.evaluate(() => { longest = 0; globalThis.seen = new Set(); new MutationObserver(() => { const box = document.querySelector('#working'); if (box) seen.add(box.innerText.replace(/\s+/g, ' ')) }).observe(document.body, { childList: true, subtree: true, characterData: true }) })
  await press(page, 'Anteprima del ripristino'); await page.getByRole('button', { name: 'Prepara ripristino' }).waitFor()
  await press(page, 'Prepara ripristino'); await page.getByRole('button', { name: 'Attiva copia preparata' }).waitFor()
  await press(page, 'Attiva copia preparata'); await page.getByText('Copia attivata', { exact: false }).waitFor()
  const { longest, seen } = await page.evaluate(() => ({ longest, seen: [...seen] }))
  assert.ok(seen.some(s => /Controllo la copia… [\d.]+ operazioni rilette/.test(s)), seen.join(' | '))
  assert.ok(seen.some(s => /Preparo il ripristino… [\d.]+ righe scritte/.test(s)), seen.slice(-5).join(' | '))
  assert.ok(seen.some(s => /Verifico il libro… [\d.]+ di 10\.070 operazioni rilette/.test(s)), seen.slice(-5).join(' | '))
  assert.equal(await page.locator('#working').count(), 0)
  assert.ok(longest < 2000, 'blocco ' + longest + ' ms') // the M5 threshold; the measured value is in the bench
  await ctx.close()
})
test('P07-W3 · file del worker assente: la pagina fa il lavoro da sola', limit, async () => {
  const { ctx, page } = await context(h, day)
  await page.route('**/wealth-worker-*.js', route => route.fulfill({ status: 404, body: '' }))
  await plant(h, page, 'demo-phase06'); await openApp(h, page)
  assert.equal(JSON.parse(await exported(page)).format, JSON.parse(corpus('demo-phase06')).format)
  assert.equal(page.workers().length, 0)
  await ctx.close()
})
test('P07-W4 · worker che si ferma a metà: messaggio esplicito, libro attivo invariato, nuovo tentativo riuscito', limit, async () => {
  const { ctx, page } = await context(h, { ...day, script: `{ const post = Worker.prototype.postMessage; globalThis.failNext = false
    Worker.prototype.postMessage = function (m) { if (globalThis.failNext && m.method === 'prepareBackup') { globalThis.failNext = false; this.dispatchEvent(new ErrorEvent('error')); return } return post.call(this, m) } }` })
  await plant(h, page, 'demo-phase06'); await openApp(h, page)
  const book = await dump(page, DB)
  await more(page, 'Backup e ripristino')
  await page.evaluate(() => { failNext = true })
  await press(page, 'Prepara copia')
  await page.getByText('si è interrotta prima della fine', { exact: false }).waitFor()
  assert.equal(await dump(page, DB), book)
  await press(page, 'Prepara copia'); await page.getByRole('link', { name: 'Scarica copia di prova' }).waitFor()
  await ctx.close()
})
test('P07-W5 · scheda superata da un aggiornamento: il worker non scrive', limit, async () => {
  const { ctx, page } = await context(h, day)
  await plant(h, page, 'demo-phase06'); await keep(page, corpus('demo-phase06')); await openApp(h, page)
  await more(page, 'Sicurezza dei dati'); await press(page, 'Anteprima del ripristino'); await page.getByRole('button', { name: 'Prepara ripristino' }).waitFor()
  const book = await dump(page, DB)
  await page.evaluate(() => wealthUpdate.outdated())
  await press(page, 'Prepara ripristino')
  await page.getByText('versione più recente in un’altra scheda. Ricarica', { exact: false }).waitFor()
  assert.equal(await dump(page, DB), book)
  await ctx.close()
})
test('P07-W6 · copia alterata: stesso rifiuto e nessuna scrittura attraverso il worker', limit, async () => {
  const { ctx, page } = await context(h, day)
  await plant(h, page, 'demo-phase06'); await keep(page, corpus('demo-phase06').replace('"minor":"500000"', '"minor":"500001"')); await openApp(h, page)
  const book = await dump(page, DB)
  await more(page, 'Sicurezza dei dati'); await press(page, 'Anteprima del ripristino')
  await page.getByText('Il file è danneggiato o modificato', { exact: false }).waitFor()
  assert.equal(await dump(page, DB), book)
  await ctx.close()
})
test('P07-W8 · libro vuoto preparato dalla pagina: si attiva senza barriera e registra subito', limit, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'p07-normal-'))
  execFileSync(process.execPath, [join(root, 'app/build.mjs'), dir], { stdio: 'ignore' })
  const { ctx, page } = await context(h, day)
  await page.route(h.origin + 'normale/**', route => { const path = new URL(route.request().url()).pathname.slice('/normale/'.length) || 'index.html'
    return route.fulfill({ path: join(dir, path), contentType: types[extname(path)] ?? 'application/octet-stream' }) })
  await page.goto(h.origin + 'normale/'); await page.locator('nav').waitFor()
  const name = (await names(page))[0]
  assert.deepEqual((await rows(page, 'control', name))[0].unverified ?? [], [])
  await more(page, 'Backup e ripristino'); await press(page, 'Prepara copia'); await page.getByRole('link', { name: /^Scarica/ }).waitFor()
  assert.equal(page.workers().length, 1)
  assert.deepEqual(page.errors, [])
  await ctx.close()
})
test('P07-W9 · recupero di un libro grande nel worker: spazio esaurito a metà → rifiuto in parole, nessun archivio a metà, poi riesce', limit, async () => {
  const { raw } = await syntheticBook(3000)
  assert.ok(raw.length > 384 * 1024)
  const { ctx, page } = await context(h, day)
  let faults = 1 // the fault is inside the worker: the first one that starts writing runs out of space
  await page.route('**/wealth-worker-*.js', async route => { const response = await route.fetch()
    const fault = faults-- > 0 ? "{ const add = IDBObjectStore.prototype.add; let n = 0; IDBObjectStore.prototype.add = function (...args) { if (this.name === 'journal' && ++n === 500) { this.transaction.abort(); throw new DOMException('full', 'QuotaExceededError') } return add.apply(this, args) } }\n" : ''
    return route.fulfill({ response, body: fault + await response.text() }) })
  await plant(h, page, 'cap-p05-wealth', { change: data => { data.books = [] } })
  await openApp(h, page)
  const damaged = await dump(page)
  await page.locator('[data-field=recovery-file]').setInputFiles(file(raw)); await press(page, 'Controlla la copia')
  await press(page, 'Recupera da questa copia')
  await page.locator('[data-recovery=message]').waitFor()
  assert.equal(await dump(page), damaged)
  await page.reload(); await page.waitForSelector('[data-field=recovery-file]')
  await page.locator('[data-field=recovery-file]').setInputFiles(file(raw)); await press(page, 'Controlla la copia')
  await press(page, 'Recupera da questa copia')
  await page.waitForSelector('.home-links', { timeout: 60000 })
  assert.deepEqual(await names(page), [DB, DB + '-recupero-1'])
  assert.ok(faults <= -1, 'the second worker did the work')
  await ctx.close()
})
test('P07-W7 · il worker è un solo file di questa origine, con il nome del proprio contenuto, e non contiene indirizzi esterni', async () => {
  const names = readdirSync(join(h.dir, 'assets')).filter(n => n.endsWith('.js'))
  assert.equal(names.length, 1); assert.match(names[0], /^wealth-worker-[0-9a-f]{16}\.js$/)
  const code = readFileSync(join(h.dir, 'assets', names[0]), 'utf8')
  assert.ok(!/fetch\(|XMLHttpRequest|https?:\/\//.test(code)); assert.ok(readFileSync(join(h.dir, 'index.html'), 'utf8').includes(names[0]))
})
