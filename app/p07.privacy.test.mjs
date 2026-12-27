// Phase 07 · EB-40 and V3-M5-01. EB-40: with «Nascondi importi» what is covered on the screen is covered for a screen reader:
// checked on the accessibility tree the browser gives to assistive technologies, not on the HTML. V3-M5-01: a confirmation
// that takes long says so, once, and is recorded once. Synthetic data; VoiceOver on the iPhone is NOT covered here (M7).
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { context, DB, harness, more, openApp, rows, shot } from './p07.helpers.mjs'

const limit = { timeout: 240000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())

const act = (action, id) => `[data-action=${action}]${id === undefined ? '' : `[data-id="${id}"]`}`
const tab = id => `nav [data-tab=${id}]`
// A tap is over when the app says so (worker/progress.js), however slow the computer is: a fixed wait read the screen before.
const press = async (page, ...selectors) => { for (const s of selectors) {
  await page.evaluate(() => { globalThis.tapDone = new Promise(ok => addEventListener('wealth:worked', e => { if (/^(Registro l|Preparo la schermata)/.test(e.detail.label)) ok(true) })) }) // not a step inside it
  await page.locator(s).first().click()
  assert.ok(await Promise.race([page.evaluate(() => tapDone), new Promise(ok => setTimeout(ok, 30000, false))]), s + ': the tap never ended')
} }
// Everything the browser hands to a screen reader: names, values, descriptions.
async function heard(page) {
  const cdp = page.cdp ??= await page.context().newCDPSession(page)
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  return nodes.filter(n => !n.ignored).flatMap(n => [n.name?.value, n.value?.value, n.description?.value, ...(n.properties ?? []).filter(p => p.name === 'valuetext').map(p => p.value?.value)])
    .filter(x => typeof x === 'string' && x).map(x => x.replace(/[\s\u00a0]+/g, ' '))
}
const AMOUNT = /\d+,\d{2}(?!\d)(?! ?(%|quot[ae]))|\d ?(€|euro\b|EUR\b)/
const amounts = async page => (await heard(page)).filter(x => AMOUNT.test(x))
// What a person sees uncovered: amounts in elements without a blur, not hidden otherwise.
const seen = page => page.evaluate(() => {
  const out = [], walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) { const el = walk.currentNode.parentElement, text = walk.currentNode.data
    if (!/\d,\d{2}\s*€|\d\s€/.test(text) || el.closest('.visually-hidden') || getComputedStyle(el).visibility === 'hidden') continue
    let covered = false; for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).filter.includes('blur')) covered = true
    if (!covered) out.push(text.trim()) }
  return out
})

describe('EB-40 · «Nascondi importi» vale anche per chi ascolta', { concurrency: 3 }, () => {
  const wealth = [tab('home'), tab('wealth'), act('p5-mode', 'patrimonio')], forecast = [tab('home'), tab('wealth'), act('p5-mode', 'piano'), act('p06-open')]
  const PLACES = {
    'Home e Patrimonio': [['Home', [tab('home')]], ['Home, dettagli', [tab('home'), act('prudent')]], ['Patrimonio', wealth]],
    Previsioni: [['Previsioni', forecast], ...['cash', 'wealth', 'debt', 'calendar', 'scenarios', 'assumptions', 'stress', 'income', 'independence'].map(id => ['Previsioni: ' + id, [...forecast, act('p06-go', id)]])]
  }
  for (const [group, places] of Object.entries(PLACES)) test('PV1 · ' + group + ': nessun importo nell’albero di accessibilità', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    assert.ok((await amounts(page)).length > 5, 'with the mode off the amounts are read')
    await press(page, act('privacy'))
    for (const [name, path] of places) {
      await press(page, ...path)
      assert.deepEqual(await amounts(page), [], name)
      assert.deepEqual(await seen(page), [], name + ': visible')
      if (['Home', 'Patrimonio'].includes(name)) assert.ok((await heard(page)).filter(x => x.includes('importo nascosto')).length > 3, name)
    }
    if (group === 'Previsioni') await shot(page, 'privacy-previsioni')
    await press(page, tab('home')); if (group !== 'Previsioni') await shot(page, 'privacy-home')
    await press(page, act('privacy'))
    assert.ok((await amounts(page)).length > 5, 'off again: everything is read as before')
    assert.equal(await page.locator('.covered').count(), 0)
    assert.deepEqual(page.errors, [])
    await ctx.close()
  })
  test('PV2 · ogni pagina di Patrimonio raggiungibile in due tocchi', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    await press(page, act('privacy'), ...wealth)
    const doors = await page.locator('main [data-action^=p5-]:not([data-action=p5-mode]):not([data-action=p5-range])').evaluateAll(list => [...new Set(list.map(e => `[data-action=${e.dataset.action}]${e.dataset.id ? `[data-id="${CSS.escape(e.dataset.id)}"]` : ''}`))])
    assert.ok(doors.length > 4, String(doors))
    let pages = 0
    for (const door of doors) {
      await press(page, ...wealth, door); pages++
      assert.deepEqual([await amounts(page), await seen(page)], [[], []], door)
      const inside = await page.locator('main [data-action^=p5-]:is(.ed-row, .list-row)').evaluateAll(list => [...new Set(list.map(e => `[data-action=${e.dataset.action}]${e.dataset.id ? `[data-id="${CSS.escape(e.dataset.id)}"]` : ''}`))].slice(0, 4))
      for (const next of inside) { await press(page, ...wealth, door, next); pages++; assert.deepEqual([await amounts(page), await seen(page)], [[], []], door + ' › ' + next) }
    }
    assert.ok(pages > 12, String(pages))
    assert.deepEqual(page.errors, [])
    await ctx.close()
  })
  test('PV3 · le ipotesi coperte restano valide e la cifra digitata sostituisce quella coperta', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    await press(page, ...forecast, act('p06-go', 'independence'))
    await page.locator('[data-field=p06-annual]').fill('24000'); await page.locator('[data-field=p06-rate]').fill('4'); await page.locator('[data-field=p06-investable]').fill('100000')
    await press(page, act('p06-capital'))
    assert.match(await page.locator('main').innerText(), /600\.000,00/)
    await press(page, tab('home'), act('privacy'), ...forecast, act('p06-go', 'independence'))
    assert.equal(await page.locator('[data-field=p06-annual]').inputValue(), '')
    await page.locator('[data-field=p06-annual]').fill('24000'); await page.locator('[data-field=p06-rate]').fill('4'); await page.locator('[data-field=p06-investable]').fill('100000')
    await press(page, act('p06-capital'))
    assert.deepEqual(await amounts(page), [])
    await press(page, act('p06-capital')) // the covered fields, not typed again, keep their values
    assert.ok(await page.locator('.digits, .covered', { hasText: '600.000,00' }).count(), 'the result is the same, covered')
    assert.deepEqual(page.errors, [])
    await ctx.close()
  })
})

describe('V3-M5-01 · conferme lunghe', { concurrency: 3 }, () => {
  // The archive stays busy for a while: the app's own write lock is held, as another tab that is writing would.
  const hold = (page, ms) => page.evaluate(([name, ms]) => new Promise(ready => { void navigator.locks.request(name, { mode: 'exclusive' }, () => { ready(); return new Promise(ok => setTimeout(ok, ms)) }) }), ['wealth-os-scrittura:' + DB, ms])
  const box = page => page.locator('#working')
  test('PC1 · una conferma lunga si dichiara e registra un solo movimento', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1, reducedMotion: 'reduce' })
    await openApp(h, page); page.setDefaultTimeout(8000)
    const count = (await rows(page, 'journal')).length
    await press(page, act('quick')); for (let i = 0; i < 9; i++) await page.locator('[data-key=del]').click()
    await page.locator('[data-key="7"]').click()
    await page.evaluate(() => { globalThis.said = []; new MutationObserver(() => { const t = document.querySelector('#working [role=status]')?.textContent; if (t && said.at(-1) !== t) said.push(t) }).observe(document.body, { childList: true, subtree: true, characterData: true }) })
    await hold(page, 2500)
    await page.locator(act('confirm')).click()
    await box(page).waitFor()
    await shot(page, 'conferma-in-corso')
    assert.ok((await heard(page)).includes('Registro l’operazione…'))
    assert.equal(await box(page).locator('progress').count(), 1)
    assert.equal(await page.locator(act('confirm')).isDisabled(), true)
    await page.locator(act('confirm')).dispatchEvent('click') // a second tap while the first is running
    await page.locator(act('undo')).waitFor({ timeout: 20000 })
    assert.equal(await box(page).count(), 0)
    assert.deepEqual(await page.evaluate(() => said), ['Registro l’operazione…'], 'said once')
    assert.equal((await rows(page, 'journal')).length, count + 1)
    assert.deepEqual(page.errors, [])
    await ctx.close()
  })
  test('PC2 · una conferma veloce non mostra nulla; anche Conti e Carte dichiara una scrittura lunga', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    await page.evaluate(() => { globalThis.shown = 0; new MutationObserver(() => { if (document.querySelector('#working')) shown++ }).observe(document.body, { childList: true }) })
    await press(page, act('quick'), '[data-key="7"]', act('confirm')); await page.locator(act('undo')).waitFor()
    assert.equal(await page.evaluate(() => shown), 0)
    await press(page, act('close'), tab('accounts'))
    const host = page.locator('.phase02-host')
    await host.locator('.account-row').first().click()
    await host.getByRole('button', { name: 'Sposta denaro' }).click()
    await host.locator('[name=amount]').fill('1'); await host.locator('[name=reason]').fill('Prova')
    await host.getByRole('button', { name: 'Controlla registrazione' }).click()
    const confirm = host.getByRole('button', { name: 'Conferma registrazione' }); await confirm.waitFor()
    await hold(page, 1800)
    await confirm.click()
    await box(page).waitFor(); assert.ok((await heard(page)).includes('Operazione in corso…'))
    await box(page).waitFor({ state: 'detached' })
    assert.deepEqual(page.errors, [])
    await ctx.close()
  })
  test('PC3 · se la scrittura è rifiutata l’indicatore sparisce e l’errore si vede', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    const count = (await rows(page, 'journal')).length
    await press(page, act('quick'), '[data-key="7"]')
    await page.evaluate(() => { IDBObjectStore.prototype.add = IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') } })
    await hold(page, 1200)
    await page.locator(act('confirm')).click(); await box(page).waitFor()
    await page.locator('.toast').waitFor()
    assert.match(await page.locator('.toast').innerText(), /Nulla è stato salvato/)
    assert.equal(await box(page).count(), 0)
    assert.equal((await rows(page, 'journal')).length, count)
    await ctx.close()
  })
})
