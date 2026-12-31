// M2 · Wealth Intelligence in the real app: figures equal to the pages they come from, choices kept after reopening, nothing
// written in the ledger, nothing sent out, amounts covered by the privacy mode. Synthetic book, Chromium.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { context, harness, openApp, rows, shot } from './p07.helpers.mjs'

const limit = { timeout: 300000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())
const go = async (page, sel, wait = '.insights') => { await page.locator(sel).first().click(); await page.waitForSelector(wait); await page.waitForTimeout(350) }
const read = async page => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
const open = async () => { const c = await context(h, { deviceScaleFactor: 1 }); await openApp(h, c.page); c.page.setDefaultTimeout(15000); return c }
const signal = id => `[data-action=wi-open][data-id="${id}"]`

test('WI-1 · dalla Home alle segnalazioni: numero aggiornato, ogni segnalazione si apre e si spiega, nessuna scrittura né richiesta esterna', limit, async () => {
  const { ctx, page } = await open()
  const before = JSON.stringify(await rows(page, 'journal'))
  await page.waitForFunction(() => /\d+ segnalazion/.test(document.querySelector('[data-action=insights]').innerText))
  const n = Number(/(\d+) segnalazion/.exec(await page.locator('[data-action=insights]').innerText())[1])
  await go(page, '[data-action=insights]'); await shot(page, 'm2-elenco')
  assert.match(await read(page), new RegExp(`Segnalazioni ${n} `)); assert.match(await read(page), /Nessun punteggio, nessun consiglio di investimento/)
  for (const b of await page.locator('[data-action=wi-all]').all()) await b.click()
  await page.waitForTimeout(400)
  const ids = await page.locator('[data-action=wi-open]').evaluateAll(l => l.map(e => e.dataset.id))
  assert.equal(ids.length, n); assert.equal(new Set(ids).size, n)
  for (const id of ids) { await go(page, signal(id)); assert.match(await read(page), /Come nasce/, id); await go(page, '[data-action=wi-back]') }
  await go(page, '[data-action=wi-go][data-id=checks]'); assert.equal(await page.locator('[data-action=wi-rule]').count(), 18)
  assert.equal(JSON.stringify(await rows(page, 'journal')), before); assert.deepEqual(page.outside, []); assert.deepEqual(page.errors, []); await ctx.close()
})
test('WI-2 · le cifre sono quelle delle pagine di origine (budget, investimenti)', limit, async () => {
  const { ctx, page } = await open()
  await go(page, '[data-action=insights]'); await go(page, signal('bud:2026-12:total:over'))
  const spent = /Speso finora ([\d.,]+ €)/.exec(await read(page))[1]
  await page.locator('[data-action=wi-do]').click(); await page.waitForFunction(() => /Budget/.test(document.querySelector('main h1')?.textContent ?? ''))
  assert.ok((await read(page)).includes(spent), 'lo stesso speso nel Budget')
  await page.locator('nav [data-tab=home]').click(); await go(page, '[data-action=insights]')
  const total = /su ([\d.,]+ €)/.exec(await page.locator(signal('conc:etf-world')).innerText())[1]
  await go(page, signal('conc:etf-world')); await page.locator('[data-action=wi-do]').click(); await page.waitForSelector('.wealth5'); await page.locator('nav [data-tab=home]').click(); await page.locator('nav [data-tab=wealth]').click(); await page.waitForTimeout(600)
  assert.ok((await read(page)).includes(total), 'lo stesso totale investimenti in Patrimonio'); assert.deepEqual(page.errors, []); await ctx.close()
})
test('WI-3 · ignora, ripristina, disattiva, riattiva: scelte conservate dopo la riapertura, movimenti intatti', limit, async () => {
  const { ctx, page } = await open()
  const before = JSON.stringify(await rows(page, 'journal')), ID = signal('review:2026-11')
  await go(page, '[data-action=insights]'); await go(page, ID); await go(page, '[data-action=wi-ignore]')
  assert.match(await read(page), /Segnalazione ignorata/); assert.equal(await page.locator(ID).count(), 0)
  await page.reload(); await page.waitForSelector('.home-links'); await go(page, '[data-action=insights]'); assert.equal(await page.locator(ID).count(), 0)
  await go(page, '[data-action=wi-go][data-id=hidden]'); await go(page, ID); await go(page, '[data-action=wi-restore]'); assert.equal(await page.locator(ID).count(), 1)
  await go(page, ID); await go(page, '[data-action=wi-ignore]'); assert.equal(await page.locator(ID).count(), 0, 'si può ignorare di nuovo')
  await go(page, '[data-action=wi-go][data-id=checks]'); await go(page, '[data-action=wi-rule][data-id=budget]'); await page.waitForSelector('.ed-notice:has-text("Verifica ")'); assert.match(await read(page), /Superamento del budget Disattivata/)
  await page.reload(); await page.waitForSelector('.home-links'); await go(page, '[data-action=insights]'); assert.doesNotMatch(await read(page), /budget superato/i); assert.match(await read(page), /1 disattivate/)
  await go(page, '[data-action=wi-go][data-id=checks]'); await go(page, '[data-action=wi-rule][data-id=budget]'); await page.waitForSelector('.ed-notice:has-text("Verifica ")'); await go(page, '[data-action=wi-back]'); assert.match(await read(page), /budget superato/i)
  assert.equal(JSON.stringify(await rows(page, 'journal')), before); assert.deepEqual(page.errors, []); await ctx.close()
})
test('WI-4 · «Nascondi importi» copre anche le segnalazioni; riduzione modificabile senza scrivere nulla', limit, async () => {
  const { ctx, page } = await open()
  await go(page, '[data-action=insights]'); await go(page, signal('small:BAR CENTRALE')); assert.match(await read(page), /15% risparmieresti circa 3,95 € al mese, 47,40 €/)
  await go(page, '[data-action=wi-reduction][data-id="1000"]'); assert.match(await read(page), /10% risparmieresti circa 2,63 € al mese, 31,56 €/)
  await page.locator('nav [data-tab=home]').click(); await page.locator('[data-action=privacy]').click(); await go(page, '[data-action=insights]')
  const clear = await page.evaluate(() => { const w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) if (/\d,\d{2}\s?€/.test(w.currentNode.data) && !w.currentNode.parentElement.closest('.covered, .digits')) out.push(w.currentNode.data); return out })
  assert.deepEqual(clear, []); assert.deepEqual(page.errors, []); await ctx.close()
})
