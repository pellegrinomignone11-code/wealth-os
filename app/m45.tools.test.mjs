// M4–M5 in the real app: deadlines, costs, subscriptions, property, IBAN, report. Synthetic book, Chromium.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { context, harness, openApp, press, rows, shot } from './p07.helpers.mjs'

// The repository never holds a formally valid IBAN (security check): the tests make one for an account that cannot exist
// (all zeros), computing its check digits here.
const sample = (country, account) => { let rest = 0; for (const c of account + country + '00') for (const d of String(parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97; return country + String(98 - rest).padStart(2, '0') + account }
const limit = { timeout: 400000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())
const act = (a, id) => `[data-action=${a}]${id !== undefined ? `[data-id="${id}"]` : ''}`
const go = press
// The list of movements follows the text typed, without a tap: it is ready when every row matches.
const filtered = (page, name) => page.waitForFunction(name => [...document.querySelectorAll('main [data-action=tl-link-save]')].every(r => r.innerText.includes(name)), name)
const read = async page => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
const fill = (page, name, value) => page.fill(`[data-field=tl-${name}]`, value)
const start = async () => { const c = await context(h, { deviceScaleFactor: 1 }); await openApp(h, c.page); c.page.setDefaultTimeout(15000); return c }
const menu = async (page, id) => { await go(page, 'nav [data-tab=more]'); await go(page, act('tl-open', id)) }
const again = async page => { await page.reload(); await page.waitForSelector('.home-links') }
const journal = async page => JSON.stringify(await rows(page, 'journal'))

test('TL-1 · scadenze: senza importo, con importo contato una volta nel Radar, fatta, modificata, eliminata; avviso in Wealth Intelligence', limit, async () => {
  const { ctx, page } = await start(), before = await journal(page)
  await menu(page, 'deadlines'); await go(page, act('tl-deadline-new')); await go(page, act('tl-deadline-save')); assert.match(await read(page), /Dai un nome/)
  await fill(page, 'label', 'Revisione auto'); await fill(page, 'date', '31/02/2027'); await go(page, act('tl-deadline-save')); assert.match(await read(page), /data valida/)
  await fill(page, 'date', '15/01/2027'); await go(page, act('tl-type', 'inspection')); await go(page, act('tl-every', '24')); await go(page, act('tl-notice', '60')); await go(page, act('tl-deadline-save'))
  await go(page, act('tl-deadline-new')); await fill(page, 'label', 'Bollo auto'); await fill(page, 'date', '31/01/2027'); await fill(page, 'amount', '250'); await go(page, act('tl-type', 'road-tax')); await go(page, act('tl-every', '12')); await go(page, act('tl-notice', '60')); await go(page, act('tl-deadline-save'))
  assert.match(await read(page), /Revisione · 15 gen 2027.*Bollo · 31 gen 2027.*250,00 €/); await shot(page, 'm4-scadenze')
  const recs = (await rows(page, 'records')).filter(r => r.kind === 'recurrence' && r.value.label === 'Bollo auto'); assert.equal(recs.length, 1); assert.equal(recs[0].value.minor, '25000')
  await go(page, 'nav [data-tab=home]'); await go(page, act('insights')); const wi = await page.locator('main').innerText(); assert.match(wi, /Revisione auto tra/); assert.equal(wi.split('Bollo auto').length, 2, 'una sola segnalazione')
  await again(page); await menu(page, 'deadlines'); await go(page, 'main [data-action=tl-deadline]:has-text("Revisione")')
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(act('tl-calendar')).click()]); assert.match(readFileSync(await file.path(), 'utf8'), /DTSTART;VALUE=DATE:20270115[\s\S]*TRIGGER:-P60D/)
  await go(page, act('tl-deadline-done')); assert.match(await read(page), /La prossima è il 15 gen 2029/)
  await go(page, act('tl-deadline-delete')); assert.match(await read(page), /Tocca di nuovo/); await go(page, act('tl-deadline-delete')); assert.doesNotMatch(await read(page), /Revisione auto/)
  await go(page, act('tl-deadline')); await go(page, act('tl-radar')); assert.match(await read(page), /Bollo auto/)
  assert.equal(await journal(page), before); assert.deepEqual(page.errors, []); assert.deepEqual(page.outside, []); await ctx.close()
})
test('TL-2 · costi: condizioni salvate, confronto con N/D dichiarati, giacenza stimata; valori errati rifiutati', limit, async () => {
  const { ctx, page } = await start(), before = await journal(page)
  await menu(page, 'costs'); const row = name => `main [data-action=tl-terms]:has-text("${name}")`
  await go(page, row('Debito')); await fill(page, 'paymentFee', '0'); await fill(page, 'cashbackBps', '101'); await go(page, act('tl-terms-save')); assert.match(await read(page), /Controlla importi/)
  await fill(page, 'cashbackBps', '1'); await fill(page, 'cashbackCap', '1,50'); await fill(page, 'annualFee', '36'); await go(page, act('tl-terms-save'))
  await go(page, row('Credito')); await fill(page, 'paymentFee', '2'); await go(page, act('tl-terms-save'))
  await go(page, row('Conto deposito')); await fill(page, 'creditBps', '1'); await fill(page, 'promoBps', '3'); await fill(page, 'promoUntil', '31/03/2027'); await go(page, act('tl-terms-save'))
  const t = await read(page); assert.match(t, /Canoni annuali registrati 36,00 €/); assert.match(t, /tasso promozionale fino al 31 mar 2027/); assert.match(t, /Stima all’anno al 3,0 % lordo/)
  await go(page, act('tl-go', 'compare')); await fill(page, 'amount', '200'); await go(page, act('tl-compare-run')); const c = await read(page); await shot(page, 'm4-confronto')
  assert.match(c, /Dal meno costoso Debito •• 4821 Più conveniente costi 0,00 €/); assert.match(c, /Credito •• 7710 costi 2,00 €/); assert.match(c, /Conto principale manca: commissione sui pagamenti/)
  await go(page, act('tl-operation', 'foreign')); await go(page, act('tl-compare-run')); assert.match(await read(page), /N\/D: nessun conto o carta/)
  await again(page); await menu(page, 'costs'); assert.match(await read(page), /36,00 €/); assert.equal(await journal(page), before); assert.deepEqual(page.errors, []); await ctx.close()
})
test('TL-3 · abbonamenti: simulazione senza disdire nulla; «non lo uso» solo se lo dice la persona, conservato', limit, async () => {
  const { ctx, page } = await start()
  await menu(page, 'subs'); assert.doesNotMatch(await read(page), /Non lo uso/)
  await go(page, act('tl-sub-choose', 'netflix')); await go(page, act('tl-sub-choose', 'spotify')); assert.match(await read(page), /Risparmio al mese 24,98 € Risparmio all’anno 299,76 €/)
  await go(page, act('tl-sub-unused', 'gym')); await again(page); await menu(page, 'subs'); assert.match(await read(page), /Palestra FitLife Non lo uso/); assert.match(await read(page), /Costo annuale 767,76 €/)
  assert.deepEqual((await rows(page, 'records')).filter(r => r.kind === 'recurrence' && ['netflix', 'spotify', 'gym'].includes(r.key)).map(r => r.value.state), ['active', 'active', 'active']); assert.deepEqual(page.errors, []); await ctx.close()
})
test('TL-4 · immobile: movimento collegato una volta, tipo di costo, scollegato; il libro non cambia', limit, async () => {
  const { ctx, page } = await start(), before = await journal(page)
  await menu(page, 'properties'); await go(page, act('tl-property')); assert.match(await read(page), /N\/D: collega i canoni/)
  await go(page, act('tl-link')); await go(page, act('tl-role', 'condo')); await fill(page, 'query', 'farmacia'); await filtered(page, 'Farmacia'); assert.equal(await page.locator('main [data-action=tl-link-save]:not(:has-text("Farmacia"))').count(), 0)
  await go(page, act('tl-link-save')); assert.match(await read(page), /Condominio −27,30 €/); await shot(page, 'm5-immobile')
  await go(page, act('tl-link')); await go(page, act('tl-role', 'maintenance')); await fill(page, 'query', 'farmacia'); await filtered(page, 'Farmacia'); assert.equal(await page.locator('main [data-action=tl-link-save]:has-text("27,30")').count(), 0, 'già collegato'); await go(page, act('tl-back'))
  await go(page, act('tl-linked')); await go(page, act('tl-cost-type', 'maintenance')); await go(page, act('tl-back')); assert.match(await read(page), /Manutenzione −27,30 €/)
  await go(page, act('tl-linked')); await go(page, act('tl-unlink')); assert.match(await read(page), /N\/D: collega i canoni/); assert.equal(await journal(page), before); assert.deepEqual(page.errors, []); await ctx.close()
})
test('TL-5 · IBAN: cifrato nel libro, chiuso alla riapertura, passphrase errata, copia, blocco quando l’app va in secondo piano', limit, async () => {
  const { ctx, page } = await start(), PASS = 'quattro parole a caso', IBAN = sample('IT', 'X' + '0'.repeat(20) + '12')
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
  await menu(page, 'iban'); await fill(page, 'pass', 'corta'); await fill(page, 'again', 'corta'); await go(page, act('tl-iban-create')); assert.match(await read(page), /almeno 12 caratteri/)
  await fill(page, 'pass', PASS); await fill(page, 'again', PASS); await go(page, act('tl-iban-create')); await page.waitForSelector(act('tl-iban-new'))
  await go(page, act('tl-iban-new')); await fill(page, 'name', 'Mario Rossi'); await fill(page, 'iban', IBAN.slice(0, -1) + '3'); await fill(page, 'note', 'affitto di casa'); await go(page, act('tl-iban-save')); assert.match(await read(page), /cifre di controllo/)
  await fill(page, 'iban', IBAN); await go(page, act('tl-iban-save')); assert.match(await read(page), new RegExp(`Mario Rossi ${IBAN.slice(0, 4)} •••• 0012`))
  await go(page, act('tl-iban-entry')); await go(page, act('tl-iban-copy')); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), IBAN); await shot(page, 'm5-iban')
  // Everything the device keeps: no name, no IBAN, no note, no passphrase in clear.
  const stored = await page.evaluate(async () => { const out = [JSON.stringify({ ...localStorage })]; for (const { name } of await indexedDB.databases()) { const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = no })
    for (const s of db.objectStoreNames) out.push(JSON.stringify(await new Promise(ok => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result) }))); db.close() } return out.join('\n') })
  assert.ok(stored.includes('m4-iban')); for (const secret of [IBAN, IBAN.slice(4), 'Mario Rossi', 'affitto di casa', PASS]) assert.ok(!stored.includes(secret), secret)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }); await page.waitForFunction(() => /La rubrica è chiusa/.test(document.querySelector('main').innerText)); assert.match(await read(page), /La rubrica è chiusa/)
  await again(page); await menu(page, 'iban'); await fill(page, 'pass', PASS + 'x'); await go(page, act('tl-iban-open')); await page.waitForFunction(() => /Passphrase errata/.test(document.querySelector('main').innerText))
  await fill(page, 'pass', PASS); await go(page, act('tl-iban-open')); await page.waitForSelector(act('tl-iban-entry')); await go(page, act('tl-iban-entry')); assert.match(await read(page), /affitto di casa/)
  await go(page, act('tl-iban-delete')); await go(page, act('tl-iban-delete')); assert.match(await read(page), /Nessun IBAN salvato/); assert.deepEqual(page.errors, []); assert.deepEqual(page.outside, []); await ctx.close()
})
test('TL-6 · report: stesse cifre di Analisi e Patrimonio, PDF e CSV creati sul dispositivo; «Nascondi importi» copre le pagine', limit, async () => {
  const { ctx, page } = await start()
  await menu(page, 'report'); const t = await read(page), [, income, expenses] = /Entrate ([\d.,]+ €) prima [\d.,]+ € Uscite ([\d.,]+ €)/.exec(t); await shot(page, 'm5-report')
  const [p] = await Promise.all([page.waitForEvent('download'), page.locator(act('tl-report-pdf')).click()]), pdf = readFileSync(await p.path(), 'latin1'); assert.match(p.suggestedFilename(), /^Wealth-OS-Report-2026-11\.pdf$/); assert.ok(pdf.startsWith('%PDF') && pdf.includes(income.replace(' €', '').trim().replace(/\u00a0/g, ' ')))
  const [c] = await Promise.all([page.waitForEvent('download'), page.locator(act('tl-report-csv')).click()]); assert.match(readFileSync(await c.path(), 'utf8'), /Patrimonio netto;/)
  await go(page, act('tl-report-kind', 'year')); const net = /Patrimonio netto ([\d.,]+ €)/.exec(await read(page))[1]
  await go(page, 'nav [data-tab=home]'); assert.ok((await page.locator('#app').innerText()).replace(/\s+/g, '').includes(net.replace(/\s+/g, '').split(',')[0]), 'patrimonio di oggi uguale alla Home')
  await go(page, act('analysis')); await go(page, 'main ' + act('m5-shift', '-1')); const a = await read(page); if (/Novembre/.test(a)) assert.ok(a.includes(expenses))
  await go(page, 'nav [data-tab=home]'); await go(page, act('privacy'))
  for (const id of ['deadlines', 'costs', 'subs', 'properties', 'report']) { await menu(page, id)
    const clear = await page.evaluate(() => { const w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) if (/\d,\d{2}\s?€/.test(w.currentNode.data) && !w.currentNode.parentElement.closest('.covered, .digits')) out.push(w.currentNode.data); return out }); assert.deepEqual(clear, [], id) }
  assert.deepEqual(page.errors, []); await ctx.close()
})
