import assert from 'node:assert/strict'
import { test } from 'node:test'
import { harness, open, tap, text, shot } from './p03-helpers.mjs'

const fixed = '2026-12-20T10:30:00+01:00'
const ledgerState = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('wealth-os-p06-qa')
  request.onerror = () => reject(request.error)
  request.onsuccess = () => {
    const db = request.result
    const names = ['journal', 'balances', 'books']
    const tx = db.transaction(names)
    const reads = names.map(name => tx.objectStore(name).getAll())
    tx.oncomplete = () => { db.close(); resolve(reads.map(read => read.result)) }
    tx.onabort = () => { db.close(); reject(tx.error) }
  }
}))

test('P06-U01 · twelve synthetic views, D138, editable assumptions and unchanged ledger', { timeout: 180000 }, async () => {
  const h = await harness('p06-demo-', '--phase06')
  try {
    const { page, errors } = await open(h, fixed)
    const before = await ledgerState(page)
    await tap(page, 'nav [data-tab=wealth]')
    await tap(page, '[data-action=p5-mode][data-id=piano]')
    await tap(page, '[data-action=p06-open]')
    assert.match(await text(page), /15\.600,00 €/)
    assert.equal(await page.locator('nav.signature-nav button').count(), 5)
    await shot(page, '01-previsioni')
    const visit = async (id, title, expected, screenshot) => {
      await tap(page, `[data-action=p06-go][data-id=${id}]`)
      assert.equal(await page.locator('main h1').innerText(), title)
      assert.match(await text(page), expected)
      await shot(page, screenshot)
      await tap(page, '[data-action=p06-back]')
    }
    await visit('cash', 'Liquidità', /15\.600,00 €/, '02-liquidita')
    await visit('wealth', 'Patrimonio futuro', /74\.000,00 €/, '03-patrimonio')
    await visit('debt', 'Debiti futuri', /55\.200,00 €/, '04-debiti')
    await visit('assumptions', 'Ipotesi', /31 dicembre 2026/, '05-ipotesi')
    await visit('calendar', 'Calendario', /12\.300,00 €/, '06-calendario')
    await tap(page, '[data-action=p06-go][data-id=scenarios]')
    assert.match(await text(page), /3\.900,00 €/)
    await shot(page, '07-scenari')
    await tap(page, '[data-action=p06-go][data-id=edit]')
    await shot(page, '08-modifica')
    await page.locator('[data-field=p06-income]').fill('100')
    await tap(page, '[data-action=p06-recalculate]')
    assert.match(await text(page), /16\.800,00 €/)
    await tap(page, '[data-action=p06-back]')
    await visit('stress', 'Stress test', /10\.800,00 €/, '09-stress')
    await visit('goal', 'Obiettivo futuro', /9\.600,00 €/, '10-obiettivo')
    await visit('income', 'Senza reddito', /4 mesi.*8 mag 2027/, '11-senza-reddito')
    await tap(page, '[data-action=p06-go][data-id=independence]')
    assert.match(await text(page), /N\/D/)
    assert.equal(await page.locator('[data-field=p06-rate]').inputValue(), '')
    await shot(page, '12-indipendenza')
    await page.locator('[data-field=p06-rate]').fill('4')
    await tap(page, '[data-action=p06-capital]')
    assert.match(await text(page), /450\.000,00 €/)
    await tap(page, 'nav [data-tab=more]')
    await tap(page, '[data-action=p06-open]')
    assert.equal(await page.locator('main h1').innerText(), 'Previsioni')
    await tap(page, 'nav [data-tab=wealth]')
    await tap(page, '[data-action=p5-mode][data-id=patrimonio]')
    await tap(page, '[data-action=p06-open]')
    assert.equal(await page.locator('main h1').innerText(), 'Previsioni')
    assert.deepEqual(await ledgerState(page), before)
    assert.deepEqual(errors, [])
  } finally { await h.close() }
})
