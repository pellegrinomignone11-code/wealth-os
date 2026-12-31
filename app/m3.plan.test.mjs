// M3 · annual plan, wishes and payment comparison in the real app. Synthetic book, Chromium.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { context, harness, openApp, rows, shot } from './p07.helpers.mjs'

const limit = { timeout: 300000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())
const go = async (page, sel) => { await page.locator(sel).first().click(); await page.waitForTimeout(550) }
const read = async page => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
const open = async () => { const c = await context(h, { deviceScaleFactor: 1 }); await openApp(h, c.page); c.page.setDefaultTimeout(15000); return c }
const PIANO = 'nav [data-tab=wealth]', act = (a, id) => `[data-action=${a}]${id ? `[data-id="${id}"]` : ''}`

test('PL-1 · desiderio: crea, accantona con conferma, rinvia, confronta, chiudi; mai un movimento; conservato e contato una volta', limit, async () => {
  const { ctx, page } = await open()
  const journal = JSON.stringify(await rows(page, 'journal'))
  await go(page, PIANO); await go(page, act('p04-go', 'wishes')); await go(page, act('plan-wish-new'))
  await go(page, act('plan-wish-save')); assert.match(await read(page), /Dai un nome/)
  await page.fill('[data-field=plan-label]', 'Bicicletta'); await page.fill('[data-field=plan-price]', '900'); await page.fill('[data-field=plan-date]', '30/09/2027'); await go(page, act('plan-priority', 'alta')); await go(page, act('plan-wish-save'))
  assert.match(await read(page), /Priorità alta 900,00 €.*100,00 € al mese.*aprile 2027/); await shot(page, 'm3-desiderio')
  await go(page, act('p04-move', 'allocate')); await page.fill('[data-field=p04-amount]', '90'); await go(page, act('p04-move-save'))
  assert.match(await read(page), /90,00 € già accantonati · mancano 810,00 €/)
  await go(page, act('plan-postpone')); assert.equal(await page.inputValue('[data-field=plan-date]'), '30/12/2027'); await go(page, act('plan-priority', 'bassa')); await go(page, act('plan-wish-save'))
  assert.match(await read(page), /Priorità bassa.*30 dic 2027.*67,50 € al mese/)
  await page.reload(); await page.waitForSelector('.home-links'); await go(page, PIANO); assert.match(await read(page), /Desideri 1 in lista/)
  await go(page, act('p04-go', 'goals')); assert.equal((await read(page)).split('Bicicletta').length, 2, 'una volta sola negli obiettivi'); await go(page, act('p04-back'))
  await go(page, act('p04-go', 'wishes')); await go(page, act('plan-wish')); await go(page, act('p04-close')); await go(page, act('p04-settle', 'release')); await go(page, act('p04-close-save'))
  await page.reload(); await page.waitForSelector('.home-links'); await go(page, PIANO); assert.match(await read(page), /Desideri Nessun desiderio/)
  assert.equal(JSON.stringify(await rows(page, 'journal')), journal); assert.deepEqual(page.errors, []); assert.deepEqual(page.outside, []); await ctx.close()
})
test('PL-2 · «Posso permettermelo?» → tre modi di pagare; condizioni errate rifiutate; nessuna scrittura', limit, async () => {
  const { ctx, page } = await open()
  const all = JSON.stringify([await rows(page, 'journal'), await rows(page, 'records')].map(x => x.length))
  await go(page, PIANO); await go(page, act('p04-go', 'afford')); await page.fill('[data-field=p04-afford-amount]', '900'); await go(page, act('p04-afford-run')); await go(page, act('plan-pay'))
  assert.equal(await page.inputValue('[data-field=plan-price]'), '900,00')
  await page.fill('[data-field=plan-rate]', 'x'); await go(page, act('plan-pay-run')); assert.match(await read(page), /TAN non valido/)
  await page.fill('[data-field=plan-three]', '9'); await page.fill('[data-field=plan-rate]', '8,9'); await page.fill('[data-field=plan-setup]', '30'); await page.fill('[data-field=plan-monthly]', '1,50'); await go(page, act('plan-pay-run'))
  const t = await read(page); assert.match(t, /Subito Costo complessivo 900,00 €/); assert.match(t, /In 3 rate Costo complessivo 909,00 €/); assert.match(t, /Finanziamento Costo complessivo 991,97 €.*Interessi 43,97 €.*48,00 €.*80,16 € al mese/); await shot(page, 'm3-confronto')
  assert.equal(JSON.stringify([await rows(page, 'journal'), await rows(page, 'records')].map(x => x.length)), all); assert.deepEqual(page.errors, []); await ctx.close()
})
test('PL-3 · anno: cifre di Analisi, rate comprese, proposta applicata solo con conferma; vacanza → obiettivo', limit, async () => {
  const { ctx, page } = await open()
  await go(page, PIANO); await go(page, act('p04-go', 'year')); await shot(page, 'm3-anno')
  const t = await read(page); assert.match(t, /9\.932,00 € entrate · 9\.430,80 € uscite/); assert.match(t, /servono due anni completi/)
  const due = /Totale previsto ([\d.]+),(\d\d) €/.exec(t); assert.ok(Number(due[1].replace(/\./g, '')) > 289 * 12, 'le rate del leasing sono nell’anno')
  await go(page, act('plan-allocate')); assert.equal(await page.inputValue('[data-field=p04-amount]'), '325,00'); await go(page, act('p04-back'))
  await go(page, act('plan-trip')); await page.fill('[data-field=plan-date]', '30/06/2027'); await page.fill('[data-field=plan-trip-travel]', '400'); await page.fill('[data-field=plan-trip-stay]', '800,50')
  assert.match(await read(page), /1\.200,50 €.*200,09 € al mese/); await go(page, act('plan-trip-save')); assert.match(await read(page), /1\.200,50 €.*200,09 € al mese/)
  await page.locator('nav [data-tab=home]').click(); await page.waitForTimeout(400)
  await go(page, '[data-action=analysis]'); await go(page, '[data-action=m5-kind][data-id=year]'); assert.match(await read(page), /9\.430,80 €/, 'lo stesso totale in Analisi'); assert.deepEqual(page.errors, []); await ctx.close()
})
test('PL-4 (M1) · Radar a 90 giorni: comprende tutte le rate dei finanziamenti, non solo quelle dei primi 44', limit, async () => {
  const { ctx, page } = await open()
  await go(page, '[data-action=radar]'); await go(page, '[data-action=radar-horizon][data-id="90"]')
  // Before: 21 dues and 13.077,77 €. The mortgage and leasing installments of 20 Feb … 10 Mar (2.178,62 €) were left out.
  assert.equal(await page.locator('.ed-count').first().innerText(), '27'); assert.match(await read(page), /Saldo previsto (Stima )?10\.899,15 €/); assert.deepEqual(page.errors, []); await ctx.close()
})
