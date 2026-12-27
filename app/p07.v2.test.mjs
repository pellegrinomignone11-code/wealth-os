// Phase 07 V2 closure on native IndexedDB (Chromium, real screens, two tabs with their own connections).
//   V2-01  guided recovery in two tabs: a failed attempt never removes, replaces or hides what another one completed;
//   V2-02  a safety archive already on the device counts only if its bytes are read again and are the verified ones.
// Written against f8300a2, where they fail (docs/v5/evidence/p07/v2-native-before.log). Synthetic data only.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { context, corpus, DB, dump, file, harness, more, openApp, plant, rows } from './p07.helpers.mjs'

let h
before(async () => { h = await harness() })
after(() => h?.close())
const limit = { timeout: 120000 }
const names = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).sort())

// Two holds inside the real recovery: `list` after the names were read, `judge` once its database is open and the copy
// is being checked. window.go(name) releases one. NOLOCKS: a browser without Web Locks.
const HOLDS = `(() => {
  const waits = {}; window.held = {}; window.holding = new Set()
  window.go = name => { holding.delete(name); waits[name]?.() }
  const stop = name => holding.has(name) ? new Promise(ok => { held[name] = true; waits[name] = ok }) : null
  const list = IDBFactory.prototype.databases, open = IDBFactory.prototype.open, digest = SubtleCrypto.prototype.digest
  IDBFactory.prototype.databases = async function () { const out = await list.call(this); await stop('list'); return out }
  let recovering = false
  IDBFactory.prototype.open = function (name, ...rest) { if (/-recupero-/.test(name) && rest.length) recovering = true; return open.call(this, name, ...rest) }
  SubtleCrypto.prototype.digest = async function (...args) { if (recovering) await stop('judge'); return digest.apply(this, args) }
  if (sessionStorage.nolocks) Object.defineProperty(Navigator.prototype, 'locks', { value: undefined })
})()`
const choose = async page => {
  await page.locator('[data-field=recovery-file]').setInputFiles(file(corpus('demo-phase06')))
  await page.getByRole('button', { name: 'Controlla la copia' }).click()
  await page.locator('[data-recovery=preview]').waitFor()
}
const confirm = page => page.getByRole('button', { name: 'Recupera da questa copia' }).click()
const ended = page => page.waitForSelector('.home-links, [data-recovery=message]', { timeout: 30000 })
async function expense(page) {
  await page.locator('[data-action=quick]').first().click()
  await page.locator('[data-key="7"]').click()
  await page.locator('[data-action=pick-merchant]').click()
  await page.locator('[data-field=merchant]').fill('Edicola di prova')
  await page.locator('[data-action=close-picker].primary').click()
  await page.locator('[data-action=category]').first().click()
  await page.locator('[data-action=confirm]').click()
  await page.locator('[data-action=undo]').waitFor()
}
async function pair(nolocks = false) {
  const { ctx, page: a } = await context(h, { script: HOLDS })
  await plant(h, a, 'cap-p05-wealth', { change: data => { data.books = [] } })
  const original = await dump(a, DB)
  const b = await ctx.newPage()
  for (const page of [a, b]) page.setDefaultTimeout(15000)
  b.errors = []; b.on('pageerror', e => b.errors.push(e.message))
  await b.goto(h.origin + 'blank.html')
  for (const page of [a, b]) { await page.evaluate(on => { if (on) sessionStorage.nolocks = '1' }, nolocks); await openApp(h, page); await choose(page) }
  return { ctx, a, b, original }
}
// Both connections closed, a new tab: the recovered book and what was recorded in it are there.
async function survives({ ctx, a, b, original }, audit, database) {
  await a.close(); await b.close()
  const page = await ctx.newPage()
  await openApp(h, page)
  const kept = await rows(page, 'audit', database)
  assert.deepEqual({ databases: await names(page), operations: kept?.length ?? 0 }, { databases: [DB, database], operations: audit.length }, 'the completed recovery is still there')
  assert.equal(await page.locator('.home-links').count(), 1)
  assert.deepEqual(kept, audit, 'the completed recovery and the later operation')
  assert.equal(await dump(page, DB), original, 'the archive that did not open is untouched')
  return page
}

for (const nolocks of [false, true]) test(`P07-V201 · due recuperi simultanei${nolocks ? ' senza Web Locks' : ''}: quello che fallisce non tocca quello riuscito né la spesa registrata dopo`, limit, async () => {
  const tabs = await pair(nolocks), { ctx, a, b } = tabs
  for (const page of [a, b]) await page.evaluate(() => holding.add('list'))
  await b.evaluate(() => holding.add('judge'))
  await confirm(a); await a.waitForFunction(() => held.list)
  await confirm(b); await b.waitForFunction(() => held.list || document.querySelector('[data-recovery=message]'))
  await b.evaluate(() => go('list'))
  await b.waitForFunction(() => held.judge || document.querySelector('[data-recovery=message]'))
  await a.evaluate(() => go('list'))
  await a.waitForSelector('.home-links')
  await expense(a)
  // The database A completed: the one with rows (the other attempt may already hold an empty one).
  let database, audit
  for (const name of [DB + '-recupero-1', DB + '-recupero-2']) { const found = await rows(a, 'audit', name); if (found?.length) { database = name; audit = found } }
  await b.evaluate(() => go('judge'))
  await ended(b)
  const said = await b.locator('body').innerText()
  const page = await survives(tabs, audit, database)
  assert.match(said, /altra scheda/, 'the outcome is said')
  assert.deepEqual([a.errors, b.errors], [[], []])
  await ctx.close()
})

test('P07-V201 · scheda rimasta indietro: una conferma tardiva non sostituisce il libro già recuperato; Riprova lo apre', limit, async () => {
  const tabs = await pair(), { ctx, a, b } = tabs
  await confirm(a); await a.waitForSelector('.home-links')
  await expense(a)
  const audit = await rows(a, 'audit', DB + '-recupero-1')
  await confirm(b); await ended(b)
  assert.deepEqual(await names(b), [DB, DB + '-recupero-1'], 'no second book takes its place')
  assert.match(await b.locator('[data-recovery=message]').innerText(), /altra scheda/)
  await b.getByRole('button', { name: 'Riprova' }).click(); await b.waitForSelector('.home-links')
  const page = await survives(tabs, audit, DB + '-recupero-1')
  assert.deepEqual(await names(page), [DB, DB + '-recupero-1'])
  await ctx.close()
})

// ---------- V2-02 ----------
const SAFETY = DB + '-sicurezza'
const damaged = { illeggibile: () => '{"damaged":true}', troncato: raw => raw.slice(0, -40), alterato: raw => raw.replace(/"minor":"\d/, '"minor":"9') }
// The very row a copy of the current revision would use, with other bytes.
const put = (page, row) => page.evaluate(({ name, row }) => new Promise((ok, no) => { const r = indexedDB.open(name, 1)
  r.onupgradeneeded = () => r.result.createObjectStore('archives', { keyPath: 'id' }); r.onerror = () => no(r.error)
  r.onsuccess = () => { const tx = r.result.transaction('archives', 'readwrite'); tx.objectStore('archives').put(row); tx.oncomplete = () => { r.result.close(); ok() } } }), { name: SAFETY, row })
const spoiled = async (page, raw, reason) => {
  const c = (await rows(page, 'control'))[0]
  const row = { id: [c.activeBookId, c.generation, c.revision, 'backup'].join(':'), kind: 'backup', reason, detail: [], bookId: c.activeBookId, revision: c.revision, generation: c.generation, events: 1, at: '2026-12-19T09:00:00.000Z', build: 'prova', raw }
  await put(page, row); return row.id
}
const lineage = raw => { const { payload } = JSON.parse(raw); return payload.audit.map(x => x.command.id) }
async function budget(page, total) {
  await page.locator('nav [data-tab=wealth]').click()
  await page.locator('[data-action=p04-go][data-id=budget]').click()
  await page.locator('[data-action=p04-budget-edit]').click()
  await page.locator('[data-field=p04-total]').fill(total)
  await page.locator('[data-action=p04-budget-save]').click()
}
// What was kept is this very book: same commands, and a restore accepts it (the real preview of the app).
async function recoverable(page, id, commands) {
  const kept = (await rows(page, 'archives', SAFETY)).filter(row => row.id === id)
  assert.equal(kept.length, 1)
  assert.deepEqual(lineage(kept[0].raw), commands, 'the bytes on the device are the book of that revision')
  await more(page, 'Sicurezza dei dati')
  await page.locator(`[data-archive="${id}"]`).getByRole('button', { name: 'Anteprima del ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara ripristino' }).waitFor()
}

for (const [name, spoil] of Object.entries(damaged)) test(`P07-V202 · primo uso di una capacità con archivio già presente ma ${name}: viene rifatto e riletto prima di scrivere`, limit, async () => {
  const { ctx, page } = await context(h)
  await plant(h, page, 'cap-d77-association')
  await openApp(h, page)
  const commands = (await rows(page, 'audit')).map(x => x.command.id)
  const id = await spoiled(page, spoil(corpus('cap-d77-association')), 'capacità')
  await budget(page, '500')
  await page.locator('[data-action=p04-budget-edit]').waitFor()
  assert.equal((await rows(page, 'audit')).length, commands.length + 1, 'recorded once')
  await recoverable(page, id, commands)
  assert.deepEqual(page.errors, [])
  await ctx.close()
})

test('P07-V202 · archivio presente ma danneggiato che non si può rifare (spazio esaurito): rifiuto, nessuna modifica al libro', limit, async () => {
  const { ctx, page } = await context(h, { script: `(() => { const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) { if (window.full && this.name === 'archives' && this.transaction.db.name === '${SAFETY}') { this.transaction.abort(); throw new DOMException('full', 'QuotaExceededError') } return put.apply(this, args) } })()` })
  await plant(h, page, 'cap-d77-association')
  await openApp(h, page)
  await spoiled(page, damaged.troncato(corpus('cap-d77-association')), 'capacità')
  const start = await dump(page)
  await page.evaluate(() => { window.full = true })
  await budget(page, '500')
  await page.locator('.toast, .ed-error:not(:empty)').first().waitFor()
  assert.equal(await dump(page), start)
  await ctx.close()
})

test('P07-V202 · migrazione e promozione: stesso controllo dell’archivio già presente', limit, async () => {
  for (const [name, options, reason] of [['cap-d77-association', { version: 3 }, 'migrazione'], ['dataset-1', {}, 'promozione']]) {
    const { ctx, page } = await context(h)
    await plant(h, page, name, options)
    const commands = (await rows(page, 'audit')).map(x => x.command.id)
    const id = await spoiled(page, damaged.troncato(corpus(name)), reason)
    await openApp(h, page).catch(() => {})
    if (reason === 'promozione') await page.getByRole('button', { name: 'Prepara e apri la copia compatibile' }).click()
    await page.waitForSelector('.home-links')
    await recoverable(page, id, commands)
    await ctx.close()
  }
})

test('P07-V202 · archivio eliminato fra due tentativi sulla stessa revisione: viene rifatto', limit, async () => {
  // The first attempt archives and is then refused by the storage; the archive is removed; the second must not trust the first.
  const { ctx, page } = await context(h, { script: `(() => { const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) { if (window.full && this.name === 'audit') { this.transaction.abort(); throw new DOMException('full', 'QuotaExceededError') } return add.apply(this, args) } })()` })
  await plant(h, page, 'cap-d77-association')
  await openApp(h, page)
  const commands = (await rows(page, 'audit')).map(x => x.command.id)
  await page.evaluate(() => { window.full = true })
  await budget(page, '500')
  await page.locator('.toast, .ed-error:not(:empty)').first().waitFor()
  const [{ id }] = await rows(page, 'archives', SAFETY)
  await page.evaluate(name => new Promise(ok => { const r = indexedDB.open(name); r.onsuccess = () => { const tx = r.result.transaction('archives', 'readwrite'); tx.objectStore('archives').clear(); tx.oncomplete = () => { r.result.close(); ok() } } }), SAFETY)
  await page.evaluate(() => { window.full = false })
  await page.locator('[data-action=p04-budget-save]').click()
  await page.locator('[data-action=p04-budget-edit]').waitFor()
  await recoverable(page, id, commands)
  await ctx.close()
})
