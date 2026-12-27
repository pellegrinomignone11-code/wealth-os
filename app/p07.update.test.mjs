// Phase 07 M4 (D147–D148) on the real Phase 06/07 QA package with its service worker: banner and confirmation, never by
// itself, never during a write, offline, two tabs, reopening; safety archive before a new capability; restore of it with
// the later operations listed. Synthetic data, Chromium.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { withPolicy } from './csp.mjs'
import { bytes, context, DB, dump, harness, more, plant, root, rows, shot, types } from './p07.helpers.mjs'

const SCOPE = '/wealth-os/app-p06-qa/'
let site, next, browser, h
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'p07-pkg-'))
  site = join(dir, 'site')
  if (process.env.STATIC_QA) cpSync(process.env.STATIC_QA, site, { recursive: true })
  else { execFileSync(process.execPath, [join(root, 'app/qa-package.mjs'), join(dir, 'p.zip'), '--phase06'], { stdio: 'ignore' }); execFileSync('unzip', ['-q', join(dir, 'p.zip'), '-d', site]) }
  // The next deployment: same content, another version (page hashes recomputed, as a real build would).
  next = join(dir, 'next'); cpSync(site, next, { recursive: true })
  const sw = join(next, SCOPE, 'sw.js'), index = join(next, SCOPE, 'index.html')
  writeFileSync(sw, readFileSync(sw, 'utf8').replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"'))
  writeFileSync(index, withPolicy(readFileSync(index, 'utf8').replace(/"version":"([^"]+)"/, '"version":"$1-next"')))
  browser = await chromium.launch(); h = await harness()
})
after(async () => { await browser?.close(); await h?.close() })

async function deployment() {
  const state = { root: site }
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    try { const body = readFileSync(join(state.root, path.endsWith('/') ? path + 'index.html' : path)); res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html', 'cache-control': 'no-cache' }); res.end(body) }
    catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}${SCOPE}`
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Rome' })
  const errors = []
  const tab = async () => { const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) }); await page.goto(url); await page.waitForSelector('.home-links', { timeout: 60000 }); return page }
  return { ctx, tab, errors, url, publish: () => { state.root = next }, close: async () => { await ctx.close(); server.close() } }
}
const version = page => page.evaluate(() => window.WEALTH_QA.version)
const banner = page => page.locator('#update')
const controlled = page => page.waitForFunction(() => window.WEALTH_QA.worker?.state === 'attivo' || navigator.serviceWorker.controller, null, { timeout: 20000 })
async function waiting(page) {
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()))
  await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(r => Boolean(r?.waiting)), null, { timeout: 30000 })
}
const operations = async page => (await rows(page, 'audit')).length
async function record(page, amount = '7') {
  await page.locator('[data-action=quick]').first().click()
  for (let i = 0; i < 12; i++) await page.click('[data-key=del]')
  await page.click(`[data-key="${amount}"]`)
}

test('P07-AG1 · l’aggiornamento aspetta la conferma, protegge la bozza, funziona offline e conserva il libro', { timeout: 180000 }, async () => {
  const d = await deployment()
  try {
    const page = await d.tab(); await controlled(page); await page.reload(); await page.waitForSelector('.home-links')
    const first = await version(page), before_ = await dump(page, DB)
    d.publish()
    await record(page); await waiting(page); await page.waitForTimeout(500)
    assert.equal(await banner(page).count(), 0, 'nothing over a draft')
    await page.click('[data-action=close]'); await banner(page).waitFor()
    await shot(page, 'p07-aggiornamento')
    await page.waitForTimeout(1500)
    assert.equal(await version(page), first, 'never by itself, even when idle')
    await d.ctx.setOffline(true) // the new build is already on the device
    await Promise.all([page.waitForEvent('load'), banner(page).getByRole('button', { name: 'Aggiorna' }).click()])
    await page.waitForSelector('.home-links')
    assert.equal(await version(page), first + '-next')
    assert.equal(await dump(page, DB), before_, 'every store identical')
    assert.equal(await banner(page).count(), 0)
    assert.deepEqual(d.errors.filter(e => !/ERR_INTERNET_DISCONNECTED|Failed to update a ServiceWorker/.test(e)), [])
  } finally { await d.close() }
})

test('P07-AG2 · mai durante una scrittura (Web Locks); la scheda rimasta indietro diventa di sola lettura', { timeout: 180000 }, async () => {
  const d = await deployment()
  try {
    const a = await d.tab(); await controlled(a); const b = await d.tab()
    const first = await version(a)
    d.publish(); await waiting(a); await banner(a).waitFor()
    // A write in progress in the other tab: the same shared lock the app's port takes.
    await b.evaluate(name => { navigator.locks.request('wealth-os-scrittura:' + name, { mode: 'shared' }, () => new Promise(ok => { window.finish = ok })) }, DB)
    await b.waitForFunction(() => window.finish)
    await record(b, '9') // a draft on the tab that will be outdated
    await banner(a).getByRole('button', { name: 'Aggiorna' }).click()
    await a.waitForTimeout(1200)
    assert.equal(await version(a), first, 'the update waits for the write')
    assert.equal(await a.evaluate(() => navigator.serviceWorker.getRegistration().then(r => Boolean(r.waiting))), true)
    const before_ = await operations(b)
    await Promise.all([a.waitForEvent('load'), b.evaluate(() => window.finish())])
    await a.waitForSelector('.home-links')
    assert.equal(await version(a), first + '-next')
    await banner(b).filter({ hasText: 'sola lettura' }).waitFor()
    assert.equal(await version(b), first, 'not reloaded under the person')
    await b.locator('[data-action=confirm]').click()
    await b.getByText('è attiva una versione più recente', { exact: false }).first().waitFor()
    assert.equal(await operations(b), before_, 'the write is refused')
    await shot(b, 'p07-scheda-superata')
    await Promise.all([b.waitForEvent('load'), banner(b).getByRole('button', { name: 'Ricarica' }).click()])
    await b.waitForSelector('.home-links'); assert.equal(await version(b), first + '-next')
    assert.equal(await operations(b), before_)
  } finally { await d.close() }
})

test('P07-AG3 · senza conferma, la nuova versione entra alla riapertura dell’app', { timeout: 180000 }, async () => {
  const d = await deployment()
  try {
    const page = await d.tab(); await controlled(page); const first = await version(page), count = await operations(page)
    d.publish(); await waiting(page); await banner(page).waitFor()
    await page.close()
    let again = await d.tab()
    for (let i = 0; i < 5 && await version(again) === first; i++) { await again.close(); again = await d.tab() }
    assert.equal(await version(again), first + '-next')
    assert.equal(await operations(again), count)
  } finally { await d.close() }
})

async function budget(page, total) {
  await page.locator('nav [data-tab=wealth]').click()
  await page.locator('[data-action=p04-go][data-id=budget]').click()
  await page.locator('[data-action=p04-budget-edit]').click()
  await page.locator('[data-field=p04-total]').fill(total)
  await page.locator('[data-action=p04-budget-save]').click()
}
test('P07-AG4 · primo uso di una capacità: archivio verificato prima; ripristino con le operazioni successive elencate; il libro attuale resta, esportabile', { timeout: 120000 }, async () => {
  const { ctx, page } = await context(h)
  await plant(h, page, 'cap-d77-association')
  await page.goto(h.origin); await page.waitForSelector('.home-links')
  assert.equal(await rows(page, 'archives', DB + '-sicurezza'), null, 'no archive without a reason')
  const start = await operations(page)
  await budget(page, '500')
  await page.locator('[data-action=p04-budget-edit]').waitFor()
  assert.ok((await rows(page, 'books'))[0].capabilities.includes('p04-planning'))
  assert.equal(await operations(page), start + 1, 'recorded once')
  const kept = await rows(page, 'archives', DB + '-sicurezza')
  assert.deepEqual(kept.map(a => [a.kind, a.reason, a.detail]), [['backup', 'capacità', ['p04-planning']]])
  assert.equal(JSON.parse(kept[0].raw).payload.capabilities.includes('p04-planning'), false, 'the book as it was')
  await budget(page, '600'); await page.waitForFunction(() => /600,00/.test(document.querySelector('main')?.innerText ?? ''))
  assert.equal((await rows(page, 'archives', DB + '-sicurezza')).length, 1, 'only before the first use')
  const current = await rows(page, 'audit')

  await more(page, 'Sicurezza dei dati')
  await page.locator('[data-safety]').getByRole('button', { name: 'Anteprima del ripristino' }).click()
  await page.locator('[data-later="2"]').waitFor()
  await shot(page, 'p07-ripristino-archivio')
  assert.deepEqual(await rows(page, 'audit'), current, 'the preview changes nothing')
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  const books = await rows(page, 'books'), all = await rows(page, 'audit')
  assert.deepEqual(books.map(b => [b.id === 'planted', b.status]).sort(), [[false, 'active'], [true, 'retained']])
  assert.deepEqual(all.filter(a => a.bookId === 'planted'), current, 'no operation of the replaced book is lost')
  await more(page, 'Sicurezza dei dati')
  await page.locator('[data-retained]').getByRole('button', { name: 'Prepara una copia' }).click()
  const raw = await bytes(page.locator('[data-retained]').getByRole('link'))
  assert.equal(JSON.parse(raw).payload.audit.length, current.length)
  await shot(page, 'p07-sicurezza-completa')
  assert.deepEqual([page.errors, page.outside], [[], []])
  await ctx.close()
})

test('P07-AG5 · archivio di sicurezza non verificabile: la funzione nuova non parte e nulla è scritto', { timeout: 120000 }, async () => {
  const { ctx, page } = await context(h)
  await plant(h, page, 'cap-d77-association')
  await page.goto(h.origin); await page.waitForSelector('.home-links')
  await page.evaluate(name => new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => { const db = r.result, tx = db.transaction('claims', 'readwrite'), s = tx.objectStore('claims'), all = s.getAll()
    all.onsuccess = () => { const row = all.result[0]; s.put({ ...row, value: 'diverso' }) }
    tx.oncomplete = () => { db.close(); ok() }; tx.onabort = () => no(tx.error) } }), DB)
  const start = await dump(page)
  await budget(page, '500')
  await page.getByText('serve un archivio di sicurezza verificato', { exact: false }).first().waitFor()
  assert.equal(await dump(page), start)
  await ctx.close()
})

test('P07-AG6 · copia per una versione precedente: file completo oppure elenco di ciò che andrebbe perso, senza file', { timeout: 120000 }, async () => {
  const { ctx, page } = await context(h)
  await plant(h, page, 'cap-p05-wealth')
  await page.goto(h.origin); await page.waitForSelector('.home-links')
  await more(page, 'Sicurezza dei dati')
  const start = await dump(page), section = page.locator('[data-rollback]')
  await section.locator('[data-id=r83571c1]').click()
  await section.locator('[data-legacy=ok]').waitFor()
  assert.equal(JSON.parse(await bytes(section.getByRole('link'))).backupVersion, 4)
  await section.locator('[data-id=r245bf7e]').click()
  await section.locator('[data-legacy=refused]').waitFor()
  assert.match(await section.locator('[data-legacy=refused]').innerText(), /p05-wealth[\s\S]*LEGACY_EXPORT_LOSSY/)
  assert.equal(await section.getByRole('link').count(), 0)
  assert.equal(await dump(page), start)
  await shot(page, 'p07-versione-precedente')
  await ctx.close()
})

test('P07-AG7 · v(n−1) → v(n): i libri di ogni dataset si aprono con gli stessi dati', { timeout: 120000 }, async () => {
  for (const name of ['dataset-1', 'dataset-2', 'demo-phase06']) {
    const { ctx, page } = await context(h)
    await plant(h, page, name)
    const old = {}; for (const store of ['audit', 'journal', 'postings', 'claims']) old[store] = await rows(page, store)
    await page.goto(h.origin); await page.waitForSelector('.home-links, [data-action=recovery-promote]')
    if (name === 'dataset-1') { // an older format: explained, archived, promoted on request only; the original book stays
      const start = await dump(page); await page.waitForTimeout(300); assert.equal(await dump(page), start)
      await shot(page, 'p07-promozione')
      await page.getByRole('button', { name: 'Prepara e apri la copia compatibile' }).click()
      await page.waitForSelector('.home-links')
      assert.deepEqual((await rows(page, 'archives', DB + '-sicurezza')).map(a => [a.kind, a.reason]), [['backup', 'promozione']])
      assert.deepEqual((await rows(page, 'books')).map(b => b.status).sort(), ['active', 'retained'])
    }
    for (const store of Object.keys(old)) {
      const now = new Set((await rows(page, store)).map(r => JSON.stringify(r)))
      assert.deepEqual(old[store].filter(r => !now.has(JSON.stringify(r))), [], name + ' ' + store)
    }
    assert.deepEqual(page.errors, [], name)
    await ctx.close()
  }
})
