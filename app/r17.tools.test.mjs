// R2–R6 closure in the real app: far deadlines (R2), the cash of a property (R3), the exported report (R4), interest
// received (R6), malformed sealed data already in a copy (R5). Synthetic book, Chromium.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { context, harness, openApp, press, rows, second } from './p07.helpers.mjs'

const limit = { timeout: 300000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())
const act = (a, id) => `[data-action=${a}]${id !== undefined ? `[data-id="${id}"]` : ''}`
const read = async page => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
const fill = (page, name, value) => page.fill(`[data-field=tl-${name}]`, value)
const start = async () => { const c = await context(h, { deviceScaleFactor: 1 }); await openApp(h, c.page); c.page.setDefaultTimeout(20000); return { ...c, other: await second(h, c.ctx) } }
const menu = async (page, id) => { await press(page, 'nav [data-tab=more]'); await press(page, act('tl-open', id)) }
const again = async page => { await page.reload(); await page.waitForSelector('.home-links') }
const ledger = async page => JSON.stringify(await rows(page, 'journal'))
const end = async ({ ctx, page }) => { assert.deepEqual(page.errors, []); assert.deepEqual(page.outside, []); await ctx.close() }
const deadline = async (page, label, date, { amount, every } = {}) => { await press(page, act('tl-deadline-new')); await fill(page, 'label', label); await fill(page, 'date', date); if (amount) await fill(page, 'amount', amount); if (every) await press(page, act('tl-every', every)); await press(page, act('tl-deadline-save')) }

test('R2 · scadenze lontanissime attive finché non sono concluse; nel Radar solo entro l’orizzonte e una volta; riapertura, copia e ripristino', limit, async () => {
  const s = await start(), { page, other } = s, before = await ledger(page)
  await menu(page, 'deadlines')
  await deadline(page, 'Singola con importo', '31/12/2030', { amount: '17,43' }); await deadline(page, 'Singola senza importo', '31/12/2030'); await deadline(page, 'Ogni due anni', '30/06/2031', { amount: '80', every: '24' })
  await deadline(page, 'Lontanissima', '31/12/2199', { amount: '5' }); await deadline(page, 'Vicina', '21/01/2027', { amount: '17,43' }); await deadline(page, 'Annuale', '10/03/2027', { amount: '44,01', every: '12' })
  const active = view => { assert.match(view, /6 scadenze attive/); assert.doesNotMatch(view, /Concluse/); assert.match(view, /Singola con importo Altro · 31 dic 2030, tra 1472 giorni 17,43 €/); assert.match(view, /Lontanissima Altro · 31 dic 2199/); assert.match(view, /Ogni due anni Altro · 30 giu 2031/) }
  active(await read(page)); await again(page); await menu(page, 'deadlines'); active(await read(page))
  await press(page, 'nav [data-tab=home]'); await press(page, act('radar'))
  // The demo's own projection, minus what falls inside the horizon, once: 17,43 (21 Jan) + 44,01 (10 Mar) = 61,44 at 90 days.
  for (const [days, balance] of [['7', '9.967,22 €'], ['30', '8.751,53 €'], ['90', '10.837,71 €']]) { await press(page, act('radar-horizon', days)); assert.match(await read(page), new RegExp('Saldo previsto ' + balance.replace(/[.]/g, '\\.')), days) }
  // Paid early or skipped in the Radar: concluded. Suspended: still there, without a date. Deleted there: concluded.
  const records = await rows(page, 'records'), rec = name => records.find(r => r.kind === 'recurrence' && r.value.label === name), put = (name, value) => ({ id: 'altra-' + name.replace(/\W/g, ''), action: 'meta.put', contract: 'lifecycle', kind: 'recurrence', key: rec(name).key, expectedVersion: 1, value: { ...rec(name).value, ...value } })
  assert.equal(await other.send(put('Ogni due anni', { state: 'suspended' })), 'OK'); assert.equal(await other.send({ id: 'altra-via', action: 'meta.retire', kind: 'recurrence', key: rec('Lontanissima').key, expectedVersion: 1 }), 'OK'); assert.equal(await other.send(put('Annuale', { state: 'ended', endedOn: '2026-12-20' })), 'OK')
  await menu(page, 'deadlines'); let view = await read(page); assert.match(view, /4 scadenze attive/); assert.match(view, /Ogni due anni Altro · senza data, vedi il Radar/); assert.match(view, /Concluse 2/); assert.match(view.slice(view.indexOf('Concluse')), /Annuale/); assert.match(view.slice(view.indexOf('Concluse')), /Lontanissima/)
  await press(page, 'main [data-action=tl-deadline]:has-text("senza importo")'); await press(page, act('tl-deadline-done')); await press(page, act('tl-back')); assert.match(await read(page), /3 scadenze attive/)
  const raw = await other.backup(); await other.restore(raw, 'altro-copia'); assert.equal(await other.backup(), raw); await again(page); await menu(page, 'deadlines'); view = await read(page); assert.match(view, /3 scadenze attive/); assert.match(view, /Singola con importo Altro · 31 dic 2030/)
  assert.equal(JSON.stringify((await rows(page, 'journal')).filter(e => e.bookId !== 'altro-copia')), before); await end(s)
})
test('R3 · Via Verdi: cinque rate uscite per intero e il condominio, −2.734,10 €; quote ignote dette; stornata la rata in verifica, esce dal conto', limit, async () => {
  const s = await start(), { page, other } = s
  await menu(page, 'properties'); await press(page, act('tl-property')); await press(page, act('tl-link')); await press(page, act('tl-role', 'condo')); await press(page, act('tl-link-save'), { hasText: 'Farmacia' })
  let view = await read(page); assert.match(view, /Interessi e spese pagati −947,76 € Capitale rimborsato −1\.217,68 € Rate da ripartire −541,36 € Rimasto in tasca −2\.734,10 €/); assert.match(view, /Una rata è in verifica.*restano N\/D/); assert.match(view, /Netto dei costi registrati −27,30 €/)
  const e = (await rows(page, 'journal')).find(x => x.id === 'p5-imp-4'); assert.equal(await other.send({ id: 'altra-storno', action: 'money.reverse', originalId: e.id, date: '2026-12-20', reason: 'prova' }), 'OK')
  await press(page, act('tl-back')); await press(page, act('tl-property')); view = await read(page); assert.doesNotMatch(view, /Rate da ripartire/); assert.match(view, /Rimasto in tasca −2\.192,74 €/); await end(s)
})
test('R4 · il CSV e il PDF dello stesso periodo dicono le stesse cose: avvertenze, 12,40 €, intestazioni, date; il mese chiuso è completo', limit, async () => {
  const s = await start(), { page } = s, get = async ext => { const [d] = await Promise.all([page.waitForEvent('download'), press(page, act('tl-report-' + ext))]); return readFileSync(await d.path(), ext === 'csv' ? 'utf8' : 'latin1') }
  const words = pdf => [...pdf.matchAll(/\((.*?)\) Tj/g)].map(m => m[1].replace(/\\(.)/g, '$1').replace(/\x80/g, '€').replace(/\x92/g, '’').replace(/\x96/g, '–'))
  const cells = csv => csv.replace('\ufeff', '').split('\r\n').flatMap(r => r.split(';')).filter(Boolean).map(c => c.replace(/−/g, '-').replace(/\u00a0/g, ' '))
  await menu(page, 'report')
  for (const kind of ['month', 'year']) { if (kind === 'year') await press(page, act('tl-report-kind', 'year'))
    const csv = await get('csv'), text = words(await get('pdf')).join('\n'), missing = cells(csv).filter(c => !['Avvertenze', 'Dati', 'completi e confermati'].includes(c) && c.length < 48 && !text.includes(c)); assert.deepEqual(missing, [], kind); assert.match(csv, /\r\n;Periodo;Prima\r\n/); assert.match(csv, /\r\n;Fine periodo;Prima\r\n/); assert.match(csv, /Sezioni «a oggi»;20 dic 2026/)
    if (kind === 'month') { assert.match(csv, /Dati;completi e confermati/); assert.match(csv, /Periodo;1 nov 2026 – 30 nov 2026\r\nPrima;1 ott 2026 – 31 ott 2026/) }
    else { assert.match(csv, /Avvertenze;Periodo ancora in corso/); assert.match(csv, /Avvertenze;Differenze ancora da classificare: 12,40 €/); assert.match(csv, /Avvertenze;Alcuni giorni non hanno la copertura confermata/); assert.match(csv, /Periodo;1 gen 2026 – 20 dic 2026/); assert.match(csv, /Tasso di risparmio;N\/D;N\/D/) } }
  await end(s)
})
test('R6 · interessi ricevuti: N/D senza categoria di entrata; zero solo se osservato; conto, periodo, storno e nome della categoria', limit, async () => {
  const s = await start(), { page, other } = s, got = async () => { await menu(page, 'costs'); return /Ricevuti in 12 mesi (N\/D|[\d.,]+ €)/.exec(await read(page))[1] }
  await menu(page, 'costs'); await press(page, act('tl-terms'), { hasText: 'Conto deposito' }); await fill(page, 'creditBps', '1'); await press(page, act('tl-terms-save'))
  const view = await read(page); assert.match(view, /42,00 € Stima al mese 3,50 € Ricevuti in 12 mesi N\/D/); assert.match(view, /categoria di entrata chiamata «Interessi»/)
  let n = 0; const account = (id, label, cls) => other.send({ id: 'altra-cat' + ++n, action: 'account', account: { id, class: cls, monetary: false, currency: 'EUR', openingDate: '2026-08-01', label } })
  const income = (accountId, minor, date, categoryId = 'int') => other.send({ id: 'altra-int' + ++n, action: 'money.record', movement: { type: 'income', accountId, categoryId, minor, date, reason: 'Accredito' } })
  assert.equal(await account('int', 'Interessi attivi', 'income'), 'OK'); assert.equal(await got(), 'N/D', 'nessun movimento e copertura non confermata: non è uno zero')
  assert.equal(await income('bank', '900', '2026-12-01'), 'OK'); assert.equal(await got(), 'N/D', 'un altro conto'); assert.equal(await income('savings', '350', '2026-12-01'), 'OK'); assert.equal(await got(), '3,50 €'); assert.equal(await income('savings', '99', '2026-12-02', 'salary'), 'OK'); assert.equal(await got(), '3,50 €')
  assert.equal(await income('savings', '100', '2026-12-03'), 'OK'); assert.equal(await got(), '4,50 €'); assert.equal(await other.send({ id: 'altra-storno', action: 'money.reverse', originalId: 'altra-int' + n, date: '2026-12-20', reason: 'prova' }), 'OK'); assert.equal(await got(), '3,50 €')
  // The name in use decides: renamed to something else, the app no longer knows that they are interest.
  assert.equal(await other.send({ id: 'altra-nome', action: 'meta.put', kind: 'category', key: 'int', expectedVersion: 0, value: { label: 'Accrediti vari', icon: 'coins', order: 1, parentId: null, archived: false } }), 'OK'); assert.equal(await got(), 'N/D'); await end(s)
})
test('R5 · nell’app: una copia con la chiave malformata si apre, la rubrica lo dice e si elimina solo su richiesta; i movimenti restano', limit, async () => {
  const s = await start(), { page, other } = s, b = n => Buffer.alloc(n, 7).toString('base64')
  const { withoutSealedCheck } = await import('../engine/personal/fixtures.js'), raw = await withoutSealedCheck(await other.backup(), { cipher: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 600000, salt: b(18), iv: b(10), data: b(46) })
  await other.restore(raw, 'altro-malformato'); await again(page); const before = await ledger(page); await menu(page, 'iban'); assert.match(await read(page), /La chiave salvata non ha la forma prevista.*movimenti e saldi non sono toccati/)
  assert.equal(await other.backup(), raw, 'nulla è eliminato da solo'); await press(page, act('tl-iban-erase')); await press(page, act('tl-iban-erase')); assert.match(await read(page), /Scegli una passphrase/); assert.equal(await ledger(page), before); await end(s)
})
