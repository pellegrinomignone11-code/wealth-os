// Phase 03 · Structural Hardening — the app's side of § 2, § 3 and § 4 in the Phase 03 QA build (Chromium, iPhone
// viewport, native IndexedDB, two tabs on the same database). Synthetic demo data and the synthetic fixture of the
// previous build only. Chromium is not Safari/iPhone: physical certification NOT RUN.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { harness, homeFigures, open, settle, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('sh-p03-') })
after(async () => { await h?.close() })

async function gymPlan(page) {
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=suggestions]')
  await tap(page, '[data-action=radar-analyze]')
  await tap(page, '.ed-row', { hasText: 'Palestra FitLife' })
  await tap(page, '[data-action=radar-accept]')
  await page.fill('[data-field=radar-anchor]', '03/12/2026')
  await tap(page, '[data-action=radar-save]')
}
async function openGym(page) {
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Palestra FitLife' })
}

test('SH-UI-1 · §3 D68 tra due schede: conferma su condizioni superate respinta e scadenza riaperta con i nuovi valori; §2 chiusura al coperto', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await gymPlan(page)
  await openGym(page)
  assert.match(await text(page), /39,00/)
  // Another tab of the same book records a partial payment of the same due meanwhile.
  const other = await ctx.newPage()
  await other.goto(h.origin); await other.waitForSelector('.home-links', { timeout: 120000 })
  await openGym(other)
  await other.fill('[data-field=radar-amount]', '10,00')
  await other.locator('[data-action=radar-difference][data-id=partial]').click()
  await other.fill('[data-field=radar-date]', '05/12/2026')
  await tap(other, '[data-action=radar-confirm]')
  await other.close()
  // The first tab still shows 39,00 owed: its confirmation is refused, nothing is recorded, the due is shown again.
  await page.fill('[data-field=radar-date]', '06/12/2026')
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  const reopened = await text(page)
  assert.match(reopened, /La scadenza è cambiata nel frattempo/)
  assert.match(reopened, /Pagato in parte/)
  assert.match(reopened, /29,00/)
  // § 2: the person closes the due at the covered amount, explicitly.
  assert.equal(await page.locator('[data-action=radar-settle]').count(), 1)
  await tap(page, '[data-action=radar-settle]')
  await settle(page)
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  const calendarText = await text(page)
  assert.doesNotMatch(calendarText, /3 dic[^]*Palestra FitLife[^]*29,00/, 'the closed due is no longer owed')
  const claim = await page.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open('wealth-os-p03-qa')
    r.onerror = reject
    r.onsuccess = () => {
      const db = r.result
      const tx = db.transaction(['claims'], 'readonly')
      const all = tx.objectStore('claims').getAll()
      all.onsuccess = () => { resolve(all.result.find(c => c.type === 'occurrence' && c.key.endsWith(':2026-12-03'))?.value); db.close() }
    }
  }))
  assert.deepEqual([claim.state, claim.minor, claim.expected, claim.settled], ['confirmed', '1000', '3900', true])
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('SH-UI-2 · §4 D83: libro incompatibile della build precedente protetto all’avvio, consultabile, recupero esplicito', { timeout: 400000 }, async () => {
  const dump = JSON.parse(readFileSync(new URL('../engine/phase03/fixtures/prev-27be097-out-of-order.json', import.meta.url)))
  const { ctx, page, errors } = await open(h)
  // The device holds the book of the previous build, active (synthetic fixture written into the app's own database).
  await page.evaluate(rows => new Promise((resolve, reject) => {
    const r = indexedDB.open('wealth-os-p03-qa')
    r.onerror = reject
    r.onsuccess = () => {
      const db = r.result
      const tx = db.transaction(Object.keys(rows), 'readwrite')
      // As an activation would: the book active until now is kept, retained.
      const current = tx.objectStore('books').getAll()
      current.onsuccess = () => { for (const b of current.result) if (b.status === 'active') tx.objectStore('books').put({ ...b, status: 'retained' }) }
      for (const [store, list] of Object.entries(rows)) for (const row of list) {
        if (store === 'control') { const current = tx.objectStore('control').get(row.key ?? 'active'); current.onsuccess = () => tx.objectStore('control').put({ ...current.result, activeBookId: row.activeBookId, generation: current.result.generation + 1, revision: current.result.revision + 1 }) }
        else tx.objectStore(store).put(row)
      }
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  }), dump.rows)
  const demoBook = await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('wealth-os-p03-qa'); r.onsuccess = () => { const g = r.result.transaction(['books']).objectStore('books').getAll(); g.onsuccess = () => { resolve(g.result.map(b => [b.bookId ?? b.id, b.status])); r.result.close() } } }))
  await page.reload()
  await page.waitForSelector('[role=alertdialog][aria-label="Libro protetto"]', { timeout: 120000 })
  assert.match(await text(page, '[role=alertdialog]'), /non accetta nuove registrazioni.*niente viene cancellato o modificato/)
  // Read-only consultation, then the way back from Altro.
  await tap(page, '[data-action=protected-read]')
  await page.waitForSelector('.home-links')
  await page.locator('nav [data-tab="more"]').click()
  await tap(page, '[data-action=protected-open]')
  await tap(page, '[data-action=protected-new]')
  await page.waitForSelector('.home-links', { timeout: 120000 })
  await settle(page)
  const books = await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('wealth-os-p03-qa'); r.onsuccess = () => { const g = r.result.transaction(['books', 'records']).objectStore('books').getAll(); g.onsuccess = () => { resolve(g.result.map(b => [b.bookId ?? b.id, b.status])); r.result.close() } } }))
  const prev = books.find(([id]) => id === 'prev')
  // Nothing was written to the protected book but its protection (no fees category, no seeding, no screen write).
  const written = await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('wealth-os-p03-qa'); r.onsuccess = () => { const tx = r.result.transaction(['journal', 'accounts', 'claims']); const out = {}
    for (const s of ['journal', 'accounts', 'claims']) { const g = tx.objectStore(s).getAll(); g.onsuccess = () => { out[s] = g.result.filter(x => x.bookId === 'prev').length } }
    tx.oncomplete = () => { resolve(out); r.result.close() } } }))
  assert.deepEqual(written, { journal: dump.rows.journal.length, accounts: dump.rows.accounts.length, claims: dump.rows.claims.length + 1 })
  assert.deepEqual(prev, ['prev', 'retained'], 'the protected book stays on the device')
  assert.equal(books.filter(([, status]) => status === 'active').length, 1)
  assert.ok(books.length > demoBook.length, 'a new book was created')
  assert.deepEqual(errors, [])
  await ctx.close()
})
