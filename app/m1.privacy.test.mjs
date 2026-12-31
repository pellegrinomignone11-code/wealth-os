// M1 (functional mandate, EB-43): «Nascondi importi» covers every consultation page of the app. What is being entered or
// confirmed stays readable. Synthetic book; the tree given to assistive technologies is read, not the HTML.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { context, harness, openApp, shot } from './p07.helpers.mjs'

const limit = { timeout: 400000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())
const AMOUNT = /\d+,\d{2}(?!\d)(?! ?(%|quot[ae]))|\d ?(€|euro\b|EUR\b)/
const act = (action, id) => `[data-action=${action}]${id === undefined ? '' : `[data-id="${id}"]`}`
const tab = id => `nav [data-tab=${id}]`
const press = async (page, ...selectors) => { for (const s of selectors) {
  await page.evaluate(() => { globalThis.tapDone = new Promise(ok => addEventListener('wealth:worked', e => { if (/^(Registro l|Preparo la schermata)/.test(e.detail.label)) ok(true) })) })
  await page.locator(s).first().click()
  assert.ok(await Promise.race([page.evaluate(() => tapDone), new Promise(ok => setTimeout(ok, 40000, false))]), s + ': the tap never ended')
} }
async function heard(page) {
  const cdp = page.cdp ??= await page.context().newCDPSession(page)
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  return nodes.filter(n => !n.ignored).flatMap(n => [n.name?.value, n.value?.value, n.description?.value]).filter(x => typeof x === 'string' && AMOUNT.test(x.replace(/[\s\u00a0]+/g, ' ')))
}
const seen = page => page.evaluate(() => {
  const out = [], roots = [document.querySelector('#app'), document.querySelector('.phase02-host')?.shadowRoot].filter(Boolean)
  for (const root of roots) { const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) { const el = walk.currentNode.parentElement, text = walk.currentNode.data
      if (!/\d,\d{2}(?!\d)(?! ?(%|quot))|\d\s?€/.test(text) || el.closest('.visually-hidden, style, script') || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue
      let covered = false; for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).filter.includes('blur')) covered = true
      if (!covered) out.push(text.trim()) } }
  return out
})
const hidden = async (page, name) => { assert.deepEqual(await seen(page), [], name + ': visibile'); assert.deepEqual(await heard(page), [], name + ': letto') }
const open = async () => { const c = await context(h, { deviceScaleFactor: 1 }); await openApp(h, c.page); c.page.setDefaultTimeout(9000); return c }

test('PRV-1 · Movimenti, dettaglio, ricerca: importi coperti; di nuovo leggibili quando la modalità è spenta', limit, async () => {
  const { ctx, page } = await open()
  await press(page, act('movements')); assert.ok((await seen(page)).length > 3)
  await press(page, tab('home'), act('privacy'), act('movements')); await hidden(page, 'Movimenti'); await shot(page, 'm1-privacy-movimenti')
  await page.locator('[data-field=history-query]').fill('a'); await page.waitForTimeout(400); await hidden(page, 'Movimenti, ricerca')
  await press(page, act('history-open')); await hidden(page, 'Dettaglio')
  await page.reload(); await page.waitForSelector('.home-links'); await press(page, act('movements')); assert.ok((await seen(page)).length > 3)
  assert.deepEqual(page.errors, []); await ctx.close()
})
test('PRV-2 · Radar, Analisi e Piano: ogni pagina raggiungibile in un tocco', limit, async () => {
  const { ctx, page } = await open()
  await press(page, act('privacy'))
  let pages = 0
  for (const [name, path] of [['Radar', [tab('home'), act('radar')]], ['Analisi', [tab('home'), act('analysis')]], ['Piano', [tab('home'), tab('wealth')]]]) {
    await press(page, ...path); await hidden(page, name); await shot(page, 'm1-privacy-' + name.toLowerCase())
    const doors = await page.locator('main .ed-row[data-action], main .list-row[data-action], main .link[data-action], main [data-action=p04-go], main [data-action=m5-go]').evaluateAll(list => [...new Set(list.map(e => `[data-action=${e.dataset.action}]${e.dataset.id ? `[data-id="${CSS.escape(e.dataset.id)}"]` : ''}`))])
    for (const door of doors.slice(0, 14)) {
      await press(page, ...path); if (!await page.locator(door).count()) continue
      await press(page, door)
      if (await page.locator('[data-action$=-confirm], [data-action$=-save], [data-action$=-apply], [data-action$=-accept]').count()) continue // confirmation: stays readable by design
      await hidden(page, name + ' › ' + door); pages++
    }
  }
  assert.ok(pages > 10, 'pagine: ' + pages); assert.deepEqual(page.errors, []); await ctx.close()
})
test('PRV-3 · Conti e Carte coperti; quello che si inserisce o si conferma resta leggibile', limit, async () => {
  const { ctx, page } = await open()
  await press(page, act('privacy'), tab('accounts')); await page.waitForTimeout(1200)
  await hidden(page, 'Conti e Carte'); await shot(page, 'm1-privacy-conti')
  assert.ok(await page.evaluate(() => document.querySelector('.phase02-host').shadowRoot.querySelectorAll('.covered').length) > 3)
  await press(page, tab('home'), act('quick')); await page.locator('[data-key=del]').click(); await page.locator('[data-key="7"]').click()
  assert.match(await page.locator('.entry').innerText(), /7/); assert.equal(await page.locator('.entry .covered').count(), 0)
  await press(page, act('pick-merchant')); assert.equal((await seen(page)).filter(x => !/^7/.test(x)).length, 0)
  assert.deepEqual(page.errors, []); await ctx.close()
})
