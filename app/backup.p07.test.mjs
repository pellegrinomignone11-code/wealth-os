// Phase 07 · V1-01 and V1-02 in the real screens (Altro → Backup e ripristino) of the Phase 06 QA build. Synthetic data.
//   UI1 a valid book: verified copy, restore, read again after reopening;
//   UI2 a diverging claim (injected in IndexedDB): the warning comes before any download, no link «Scarica copia»;
//   UI3 a D83 book (contract refused): protected, read-only, diagnostic copy only;
//   UI4 a build whose planner is stricter: diagnostic copies are refused by the restore screen; the older valid copy is
//       recovered, read-only; the previous book is kept.
// With STATIC_QA (an extracted QA package) UI1–UI3 run on that exact package.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { verifyLedger } from '../engine/compat/kernel.js'
import { PHASE06 } from '../engine/phase06/index.js'
import '../engine/compat/rules-p06.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const corpus = name => readFileSync(join(root, 'engine/compat/corpus/p07', name), 'utf8')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' }
const servers = []
let browser
async function serve(dir) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname
    try { const file = path.endsWith('/') ? path + 'index.html' : path
      const body = readFileSync(join(dir, file)); res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); res.end(body) }
    catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  return `http://127.0.0.1:${server.address().port}/`
}
const build = (from, args) => { const out = mkdtempSync(join(tmpdir(), 'backup-p07-')); execFileSync(process.execPath, [join(from, 'app/build.mjs'), out, ...args], { stdio: 'ignore' }); return out }
let origin
before(async () => {
  browser = await chromium.launch()
  origin = process.env.STATIC_QA ? await serve(process.env.STATIC_QA) + 'wealth-os/app-p06-qa/' : await serve(build(root, ['--qa', '--phase06']))
})
after(async () => { await browser?.close(); for (const s of servers) s.close() })

async function open(url, context = null) {
  const ctx = context ?? await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  if (!context) await ctx.clock.setFixedTime(new Date('2026-12-20T10:30:00+01:00'))
  const page = await ctx.newPage()
  page.errors = []
  page.on('pageerror', e => page.errors.push(e.message))
  await page.goto(url)
  await page.waitForSelector('.home-links, [data-action=protected-read], [data-action=legacy-ok]', { timeout: 120000 })
  return { ctx, page }
}
const backupScreen = async page => { await page.locator('nav [data-tab=more]').click(); await page.getByRole('button', { name: 'Backup e ripristino' }).click(); await page.getByRole('button', { name: 'Prepara copia' }).waitFor() }
const bytes = link => link.evaluate(async a => (await fetch(a.href)).text())
const shot = async (page, name) => { if (process.env.P03_SHOTS) await page.screenshot({ path: join(process.env.P03_SHOTS, name + '.png'), fullPage: true }) }
// Every row of the database, for «nothing was written».
const idb = (page, fn, arg) => page.evaluate(`(async () => {
  const db = await new Promise((ok, no) => { const r = indexedDB.open('wealth-os-p06-qa'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  try { return await (${fn})(db, ${JSON.stringify(arg ?? null)}) } finally { db.close() }
})()`)
const dump = page => idb(page, `async db => { const names = [...db.objectStoreNames]; const tx = db.transaction(names)
  return JSON.stringify(await Promise.all(names.map(n => new Promise((ok, no) => { const r = tx.objectStore(n).getAll(); r.onsuccess = () => ok([n, r.result]); r.onerror = () => no(r.error) })))) }`)
const control = page => idb(page, `async db => new Promise(ok => { const r = db.transaction('control').objectStore('control').getAll(); r.onsuccess = () => ok(r.result[0]) })`)

async function diagnostic(page, reason) {
  const before = await dump(page)
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  await page.getByRole('heading', { name: 'Questa copia non è un backup' }).waitFor()
  assert.equal(await page.getByRole('link').filter({ hasText: 'Scarica' }).count(), 0, 'nothing to download before the warning is accepted')
  assert.match(await page.locator('[data-copy=diagnostic]').innerText(), new RegExp(reason))
  assert.equal(await page.locator('[data-copy=backup]').count(), 0)
  await page.getByRole('button', { name: 'Prepara copia diagnostica' }).click()
  const link = page.getByRole('link', { name: 'Scarica copia diagnostica' })
  assert.match(await link.getAttribute('download'), /Diagnostica-NON-ripristinabile/)
  const raw = await bytes(link)
  assert.equal(await dump(page), before, 'the export writes nothing')
  return raw
}

test('P07-UI1 · libro valido: copia verificata, ripristino, riapertura', { timeout: 240000 }, async () => {
  const { ctx, page } = await open(origin)
  await backupScreen(page)
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  const link = page.getByRole('link', { name: 'Scarica copia di prova' })
  await link.waitFor()
  assert.match(await page.locator('[data-copy=backup]').innerText(), /Copia verificata: \d+ movimenti/)
  await shot(page, 'ui1-copia-verificata')
  const raw = await bytes(link)
  assert.equal(JSON.parse(raw).formatVersion, 2)
  await page.locator('input[type=file]').setInputFiles({ name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  assert.equal((await control(page)).unverified, undefined)
  await page.reload()
  await page.waitForSelector('.home-links')
  await backupScreen(page)
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  await link.waitFor()
  assert.equal(await bytes(link), raw, 'byte for byte after restore and reopening')
  assert.deepEqual(page.errors, [])
  await ctx.close()
})

test('P07-UI2 · claim divergente: avviso prima del download, copia diagnostica distinta, nessuna scrittura', { timeout: 240000 }, async () => {
  const { ctx, page } = await open(origin)
  await backupScreen(page)
  await idb(page, `async db => new Promise((ok, no) => { const tx = db.transaction(['claims', 'control'], 'readwrite'); const s = tx.objectStore('claims')
    const c = tx.objectStore('control').getAll(); const r = s.getAll()
    r.onsuccess = () => { const row = r.result.find(x => x.type === 'occurrence' && x.bookId === c.result[0].activeBookId); s.put({ ...row, value: { ...row.value, minor: '1' } }) }
    tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error) })`)
  const raw = await diagnostic(page, 'ARCHIVE_PARITY_MISMATCH')
  await shot(page, 'ui2-copia-diagnostica')
  const p = JSON.parse(raw).payload
  assert.ok(p.claims.some(c => c.type === 'occurrence' && c.value.minor === '1'), 'kept as stored')
  // Reopening: D83 protects the book, the diagnostic copy is still the only one offered.
  await page.reload()
  await page.locator('[data-action=protected-read]').click()
  await backupScreen(page)
  await diagnostic(page, 'ARCHIVE_PARITY_MISMATCH')
  assert.deepEqual(page.errors, [])
  await ctx.close()
})

test('P07-UI3 · libro D83 incompatibile: protetto, sola lettura, solo copia diagnostica', { timeout: 240000 }, async () => {
  const { ctx, page } = await open(origin)
  const p = JSON.parse(corpus('refused-book_contract_incompatible.archive.json')).payload
  const { balances, rows } = verifyLedger(p, { registry: PHASE06.capabilities, archive2: true })
  const id = 'd83-book', own = list => list.map(row => ({ ...row, bookId: id }))
  const data = { books: [{ id, lineageId: p.lineageId, timezone: p.timezone, status: 'active', purpose: 'restore', checksum: '0'.repeat(64), datasetVersion: 3,
    capabilities: p.capabilities, preparedGeneration: 1, preparedRevision: 0, meta: p.meta, guardLegacy: false, diverged: false, migrationKey: null }],
  accounts: own(p.accounts), journal: own(p.events), postings: own(rows), audit: own(p.audit), claims: own(p.claims),
  balances: own([...balances].map(([accountId, minor]) => ({ accountId, minor: minor.toString() }))),
  ...Object.fromEntries(Object.entries(p.extras).map(([store, list]) => [store, own(list)])) }
  await idb(page, `async (db, data) => new Promise((ok, no) => { const tx = db.transaction([...Object.keys(data), 'control'], 'readwrite')
    const c = tx.objectStore('control').getAll()
    c.onsuccess = () => { const now = c.result[0]
      const b = tx.objectStore('books').get(now.activeBookId); b.onsuccess = () => tx.objectStore('books').put({ ...b.result, status: 'retained' })
      for (const [store, rows] of Object.entries(data)) for (const row of rows) tx.objectStore(store).put(row)
      tx.objectStore('control').put({ ...now, activeBookId: 'd83-book', generation: now.generation + 1, revision: now.revision + 1, datasetVersion: 3 }) }
    tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error) })`, data)
  await page.reload()
  await page.locator('[data-action=protected-read]').click()
  await backupScreen(page)
  await diagnostic(page, 'BOOK_CONTRACT_INCOMPATIBLE')
  await shot(page, 'ui3-d83')
  await page.reload()
  await page.locator('[data-action=protected-read]').waitFor() // still protected: the copy authorizes nothing
  assert.deepEqual(page.errors, [])
  await ctx.close()
})

test('P07-UI4 · planner più restrittivo: la copia storica valida si recupera in sola lettura, il libro precedente resta', { timeout: 300000 }, async () => {
  const copy = mkdtempSync(join(tmpdir(), 'backup-p07-later-'))
  for (const dir of ['app', 'engine', 'js', 'assets']) cpSync(join(root, dir), join(copy, dir), { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'))
  // The next release: dividends without expense lines. Its QA seed would not pass either, so it opens a normal empty book.
  const file = join(copy, 'engine/domain/ledger.js')
  const text = readFileSync(file, 'utf8')
  const rule = "matching(i, 'income', false) ||\n        matching(i, 'expense', true)), 'INVALID_DIVIDEND'"
  assert.equal(text.split(rule).length, 2)
  writeFileSync(file, text.replace(rule, "matching(i, 'income', false)), 'INVALID_DIVIDEND'"))
  const builder = join(copy, 'app/build.mjs')
  const source = readFileSync(builder, 'utf8')
  writeFileSync(builder, source.replace('__QA_BUILD__: String(qa)', "__QA_BUILD__: 'false'"))
  assert.notEqual(readFileSync(builder, 'utf8'), source)
  const { ctx, page } = await open(await serve(build(copy, ['--qa', '--phase06'])))
  const first = (await control(page)).activeBookId
  await backupScreen(page)
  // A diagnostic copy brought to this device is refused in words, before anything is prepared.
  const start = await dump(page)
  for (const [name, message] of [['refused-archive_parity_mismatch', /non è coerente con il proprio registro/], ['refused-book_contract_incompatible', /D83/]]) {
    await page.locator('input[type=file]').setInputFiles({ name: name + '.json', mimeType: 'application/json', buffer: Buffer.from(corpus(name + '.archive.json')) })
    await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
    await page.locator('#feedback').filter({ hasText: message }).waitFor()
    assert.equal(await page.locator('[data-restore]').count(), 0)
  }
  assert.equal(await dump(page), start)
  await page.locator('input[type=file]').setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(corpus('demo-phase06.archive.json')) })
  await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  await page.getByText('Dopo l’attivazione si consulta in sola lettura', { exact: false }).waitFor()
  await shot(page, 'ui4-anteprima-storica')
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.locator('[data-action=protected-read]').waitFor()
  await shot(page, 'ui4-libro-protetto')
  await page.locator('[data-action=protected-read]').click()
  await page.waitForSelector('.home-links')
  const now = await control(page)
  assert.notEqual(now.activeBookId, first)
  const books = await idb(page, `async db => new Promise(ok => { const r = db.transaction('books').objectStore('books').getAll(); r.onsuccess = () => ok(r.result.map(b => [b.id, b.status])) })`)
  assert.deepEqual(books.find(([id]) => id === first), [first, 'retained'])
  await backupScreen(page)
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  await page.locator('[data-copy=backup]').waitFor()
  assert.match(await page.locator('[data-copy=backup]').innerText(), /sola lettura/)
  assert.deepEqual(page.errors, [])
  await ctx.close()
})
