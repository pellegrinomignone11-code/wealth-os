// R1 and R7 closure on native IndexedDB: the app and a second connection to the same database. What changes between the
// moment something is shown and the moment it is confirmed is never overwritten, deleted or duplicated: the app says so,
// reads again and asks again. Synthetic book, Chromium; nothing here certifies an iPhone.
import assert from 'node:assert/strict'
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
const record = async (page, id) => (await rows(page, 'records')).find(r => r.id === id && !r.bookId.startsWith('altro'))
const ledger = async page => JSON.stringify(await rows(page, 'journal'))
const end = async ({ ctx, page }) => { assert.deepEqual(page.errors, []); assert.deepEqual(page.outside, []); await ctx.close() }

// ---------- R1 ----------
const HEAD = 'Data;Descrizione;Importo;Identificativo\n', DELTA = '2026-12-08;Acquisto Delta;-1,20;\n', OTHER = '2026-12-09;Mercato Nuovo;-9,00;\n'
async function analyzed(page, csv, name = 'estratto') {
  await press(page, 'nav [data-tab=home]'); await press(page, act('movements')); await press(page, act('import'))
  await page.setInputFiles('[data-field=import-file]', { name: name + '.csv', mimeType: 'text/csv', buffer: Buffer.from(HEAD + csv) }); await page.waitForSelector(act('import-target'))
  await press(page, act('import-target'), { hasText: 'Conto principale' }); await press(page, act('import-next'))
  if (await page.locator(act('import-analyze')).isDisabled()) await press(page, act('import-dateformat', 'YYYY-MM-DD'))
  await press(page, act('import-analyze')); await page.waitForSelector(act('import-confirm'))
  if (/da scegliere/.test(await read(page))) await press(page, act('import-bulk'), { hasText: 'Acquisti' })
}
const manual = (id = 'manuale', reason = 'Acquisto Delta', minor = '120', date = '2026-12-08') => ({ id, action: 'money.record', movement: { accountId: 'bank', categoryId: 'shopping', reason, type: 'expense', minor, date } })
const named = async (page, name) => (await rows(page, 'journal')).filter(e => e.reason === name)
const OBSOLETE = /Il libro è cambiato nel frattempo: ho riletto il file.*Nulla è stato registrato/

test('R1-1 · movimento registrato dopo l’anteprima, doppio clic: nessuna scrittura, nuova analisi, poi un solo movimento; copia e ripristino identici', limit, async () => {
  const s = await start(), { page, other } = s
  await analyzed(page, DELTA); assert.match(await read(page), /1 da creare/)
  assert.equal(await other.send(manual()), 'OK'); const before = await ledger(page), at = await other.revision()
  await page.evaluate(() => { globalThis.tapDone = new Promise(ok => addEventListener('wealth:worked', () => { if (/ho riletto/.test(document.querySelector('main').innerText)) ok() })) })
  await page.locator(act('import-confirm')).evaluate(b => { b.click(); b.click() }); await page.evaluate(() => globalThis.tapDone)
  assert.match(await read(page), OBSOLETE); assert.match(await read(page), /0 da creare · 1 da associare.*Già registrato/)
  assert.equal(await ledger(page), before); assert.equal(await other.revision(), at, 'nessuna scrittura, nemmeno accessoria')
  await press(page, act('import-confirm')); assert.match(await read(page), /Importazione completata.*0 creati 1 associati/)
  assert.equal((await named(page, 'Acquisto Delta')).length, 1)
  const raw = await other.backup(); await other.restore(raw, 'altro-copia'); assert.equal(await other.backup(), raw)
  assert.equal(JSON.parse(raw).payload.events.filter(e => e.reason === 'Acquisto Delta').length, 1); await end(s)
})
test('R1-2 · due operazioni autentiche e identiche: la seconda si registra solo scegliendola dopo la nuova analisi, senza alterarla', limit, async () => {
  const s = await start(), { page, other } = s
  await analyzed(page, DELTA); await other.send(manual()); await press(page, act('import-confirm')); assert.match(await read(page), OBSOLETE)
  await press(page, act('import-decide', '0:create')); if (/da scegliere/.test(await read(page))) await press(page, act('import-bulk'), { hasText: 'Acquisti' })
  await press(page, act('import-confirm')); assert.match(await read(page), /Importazione completata.*1 creati/)
  const both = await named(page, 'Acquisto Delta'); assert.deepEqual(both.map(e => [e.date, e.postings.map(p => p.minor).sort().join()]), [['2026-12-08', '-120,120'], ['2026-12-08', '-120,120']])
  // The same file again: the line is a repetition of the file, not a third purchase.
  await analyzed(page, DELTA); assert.match(await read(page), /0 da creare/); assert.ok(await page.locator(act('import-confirm')).isDisabled()); await end(s)
})
test('R1-3 · import lasciato a metà: le scelte ancora valide restano, la riga cambiata torna da vedere, tutto in una sola operazione', limit, async () => {
  const s = await start(), { page, other } = s
  await analyzed(page, DELTA + OTHER); await other.send(manual()); const before = await ledger(page)
  await press(page, act('import-confirm')); const view = await read(page); assert.match(view, OBSOLETE); assert.match(view, /1 da creare · 1 da associare/); assert.doesNotMatch(view, /da scegliere/); assert.equal(await ledger(page), before)
  // Any later write makes this second preview old as well.
  assert.equal(await other.send(manual('manuale-2', 'Mercato Nuovo', '900', '2026-12-09')), 'OK'); await press(page, act('import-confirm')); assert.match(await read(page), /0 da creare · 2 da associare/)
  await press(page, act('import-confirm')); assert.match(await read(page), /0 creati 2 associati/)
  assert.deepEqual([(await named(page, 'Acquisto Delta')).length, (await named(page, 'Mercato Nuovo')).length], [1, 1]); await end(s)
})
test('R1-4 · cambio di libro dopo l’anteprima: nulla è scritto, né nel libro nuovo né nel vecchio (D87)', limit, async () => {
  const s = await start(), { page, other } = s
  await analyzed(page, DELTA); await other.restore(await other.backup(), 'altro-libro'); const before = await ledger(page)
  await press(page, act('import-confirm')); assert.equal(await ledger(page), before); assert.equal((await named(page, 'Acquisto Delta')).length, 0); assert.doesNotMatch(await read(page), /Importazione completata/); await end(s)
})
test('R1-5 · l’archivio cede a metà dell’import: nessuna riga registrata; riprovando, tutte e una volta sola', limit, async () => {
  const s = await start(), { page, other } = s
  await analyzed(page, DELTA + OTHER); if (/da scegliere/.test(await read(page))) await press(page, act('import-bulk'), { hasText: 'Acquisti' })
  const before = await other.backup(), at = await other.revision()
  await page.evaluate(() => { const add = IDBObjectStore.prototype.add; globalThis.hit = 0; IDBObjectStore.prototype.add = function (...a) { if (this.name === 'postings' && ++globalThis.hit === 3) { IDBObjectStore.prototype.add = add; this.transaction.abort(); throw new DOMException('prova', 'QuotaExceededError') } return add.apply(this, a) } })
  await press(page, act('import-confirm')); assert.equal(await page.evaluate(() => globalThis.hit), 3, 'il guasto è avvenuto a metà'); assert.doesNotMatch(await read(page), /Importazione completata/)
  assert.equal(await other.backup(), before); assert.equal(await other.revision(), at)
  await press(page, act('import-confirm')); assert.match(await read(page), /Importazione completata.*2 creati/); assert.deepEqual([(await named(page, 'Acquisto Delta')).length, (await named(page, 'Mercato Nuovo')).length], [1, 1]); await end(s)
})

// ---------- R7 ----------
const CHANGED = /Il dato è cambiato nel frattempo e nulla è stato modificato/
const deadline = async (page, label, date, amount = '') => { await press(page, act('tl-deadline-new')); await fill(page, 'label', label); await fill(page, 'date', date); if (amount) await fill(page, 'amount', amount); await press(page, act('tl-deadline-save')) }
const mine = async (page, kind) => (await rows(page, 'records')).filter(r => r.kind === kind && !r.bookId.startsWith('altro'))
const change = (r, value) => ({ id: 'altra-' + r.kind + r.version, action: 'personal.put', kind: r.kind.slice(3), key: r.key, expectedVersion: r.version, value: { ...r.value, ...value } })

test('R7-1 · eliminazione preparata su gennaio e confermata dopo la modifica a luglio: luglio resta, serve una nuova conferma', limit, async () => {
  const s = await start(), { page, other } = s
  await menu(page, 'deadlines'); await deadline(page, 'Prima', '15/01/2027'); await press(page, act('tl-deadline')); await press(page, act('tl-deadline-edit')); await fill(page, 'label', 'Prima aggiornata'); await press(page, act('tl-deadline-save'))
  await press(page, act('tl-deadline-delete')); assert.match(await read(page), /Tocca di nuovo per eliminare/)
  const [r] = await mine(page, 'm4-deadline'); assert.equal(await other.send(change(r, { label: 'Seconda', date: '2027-07-04' })), 'OK')
  await press(page, act('tl-deadline-delete')); let view = await read(page); assert.match(view, CHANGED); assert.match(view, /Seconda.*4 lug 2027/); assert.doesNotMatch(view, /Tocca di nuovo/)
  let [now] = await mine(page, 'm4-deadline'); assert.deepEqual([now.state, now.version, now.value.label], ['active', 3, 'Seconda'])
  // Changed before the first tap: the page shows the new data and the first tap has prepared nothing.
  await other.send(change(now, { label: 'Terza' })); await press(page, act('tl-deadline-delete')); view = await read(page); assert.match(view, /Terza/); assert.match(view, CHANGED); assert.doesNotMatch(view, /Tocca di nuovo/)
  // «Fatta» on something changed meanwhile: not done.
  ;[now] = await mine(page, 'm4-deadline'); await other.send(change(now, { label: 'Quarta', date: '2027-08-01' })); await press(page, act('tl-deadline-done')); assert.match(await read(page), CHANGED); [now] = await mine(page, 'm4-deadline'); assert.equal(now.value.doneOn, null)
  // Two clicks in the same instant prepare the deletion, they do not confirm it; the second tap, read, deletes.
  await page.locator(act('tl-deadline-delete')).evaluate(b => { b.click(); b.click() }); await page.waitForFunction(() => /Tocca di nuovo/.test(document.querySelector('main').innerText)); assert.equal((await mine(page, 'm4-deadline'))[0].state, 'active')
  await press(page, act('tl-deadline-delete')); assert.match(await read(page), /Scadenza eliminata/); assert.equal((await mine(page, 'm4-deadline'))[0].state, 'retired')
  const raw = await other.backup(); await other.restore(raw, 'altro-copia'); assert.equal(await other.backup(), raw); await end(s)
})
test('R7-2 · scadenza legata al Radar: se cambia l’importo della ricorrenza l’eliminazione si ferma; la ricorrenza resta comunque', limit, async () => {
  const s = await start(), { page, other } = s
  await menu(page, 'deadlines'); await deadline(page, 'Bollo', '31/01/2027', '250'); await press(page, act('tl-deadline')); await press(page, act('tl-deadline-delete'))
  const r = (await rows(page, 'records')).find(x => x.kind === 'recurrence' && x.value.label === 'Bollo')
  assert.equal(await other.send({ id: 'altra-ric', action: 'meta.put', contract: 'lifecycle', kind: 'recurrence', key: r.key, expectedVersion: r.version, value: { ...r.value, minor: '31000' } }), 'OK')
  await press(page, act('tl-deadline-delete')); assert.match(await read(page), CHANGED); assert.match(await read(page), /310,00 €/); assert.equal((await mine(page, 'm4-deadline'))[0].state, 'active')
  await press(page, act('tl-deadline-delete')); await press(page, act('tl-deadline-delete')); assert.equal((await mine(page, 'm4-deadline'))[0].state, 'retired')
  assert.equal((await record(page, r.id)).state, 'active', 'la ricorrenza si termina nel Radar'); await end(s)
})
test('R7-3 · IBAN: voce cambiata, voce aggiunta prima di svuotare, rubrica già creata altrove — nulla è eliminato né sostituito', limit, async () => {
  const s = await start(), { page, other } = s, PASS = 'quattro parole a caso', body = '0'.repeat(22)
  const iban = (() => { let rest = 0; for (const c of 'X' + body + 'IT00') for (const d of String(parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97; return 'IT' + String(98 - rest).padStart(2, '0') + 'X' + body })()
  const b64 = n => Buffer.alloc(n, 7).toString('base64'), key = { cipher: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 600000, salt: b64(16), iv: b64(12), data: b64(48) }
  // Another tab creates the address book while this one is choosing the passphrase: that key is not replaced.
  await menu(page, 'iban'); assert.equal(await other.send({ id: 'altra-chiave', action: 'personal.put', kind: 'iban-key', key: 'book', expectedVersion: 0, value: key }), 'OK')
  await fill(page, 'pass', PASS); await fill(page, 'again', PASS); await press(page, act('tl-iban-create')); assert.deepEqual((await mine(page, 'm4-iban-key')).map(r => [r.version, r.value.data]), [[1, key.data]]); assert.match(await read(page), /La rubrica è chiusa/)
  await press(page, act('tl-iban-erase')); await press(page, act('tl-iban-erase')); assert.match(await read(page), /Scegli una passphrase/)
  await fill(page, 'pass', PASS); await fill(page, 'again', PASS); await press(page, act('tl-iban-create')); await press(page, act('tl-iban-new')); await fill(page, 'name', 'Mario Rossi'); await fill(page, 'iban', iban); await press(page, act('tl-iban-save'))
  await press(page, act('tl-iban-entry')); await press(page, act('tl-iban-delete')); let [r] = await mine(page, 'm4-iban')
  assert.equal(await other.send(change(r, { iv: b64(12), data: b64(90) })), 'OK'); await press(page, act('tl-iban-delete')); assert.match(await read(page), CHANGED); [r] = await mine(page, 'm4-iban'); assert.deepEqual([r.state, r.version], ['active', 2])
  assert.match(await read(page), /Voce non leggibile.*conservata nel libro/, 'una voce che non si apre è detta, non nascosta')
  // Emptying the address book, prepared on one entry and confirmed when there are two.
  await press(page, act('tl-back')); await press(page, act('tl-iban-lock')); await press(page, act('tl-iban-erase')); assert.match(await read(page), /Tocca di nuovo/)
  await other.send({ id: 'altra-voce', action: 'personal.put', kind: 'iban', key: 'nuova', expectedVersion: 0, value: { iv: b64(12), data: b64(80) } })
  await press(page, act('tl-iban-erase')); assert.deepEqual((await mine(page, 'm4-iban')).map(x => x.state), ['active', 'active']); assert.equal((await mine(page, 'm4-iban-key'))[0].state, 'active')
  await press(page, act('tl-iban-erase')); await press(page, act('tl-iban-erase')); assert.deepEqual((await mine(page, 'm4-iban')).map(x => x.state), ['retired', 'retired']); await end(s)
})
test('R7-4 · scelte sugli abbonamenti, verifiche, desideri e costi dell’immobile: si scrive solo su ciò che era mostrato', limit, async () => {
  const s = await start(), { page, other } = s, before = await ledger(page)
  const pref = (key, value, expectedVersion = 0) => ({ id: 'altra-' + key.replace(/\W/g, '') + expectedVersion, action: 'personal.put', kind: 'preference', key, expectedVersion, value: { value } })
  await menu(page, 'subs'); assert.equal(await other.send(pref('unused-subscription:gym', 'yes')), 'OK'); await press(page, act('tl-sub-unused', 'gym')); assert.match(await read(page), CHANGED); assert.match(await read(page), /Palestra FitLife Non lo uso/)
  await press(page, 'nav [data-tab=home]'); await press(page, act('insights')); await press(page, act('wi-go', 'checks')); await other.send(pref('insight-off:fees', 'yes')); await press(page, act('wi-rule', 'fees'))
  assert.deepEqual((await record(page, 'm4-preference:insight-off:fees')).value, { value: 'yes' }); assert.equal((await record(page, 'm4-preference:insight-off:fees')).version, 1)
  await press(page, 'nav [data-tab=wealth]'); await press(page, act('p04-go', 'wishes')); await press(page, act('plan-wish-new')); await page.fill('[data-field=plan-label]', 'Bici'); await page.fill('[data-field=plan-price]', '900'); await press(page, act('plan-priority', 'alta')); await press(page, act('plan-wish-save'))
  const wish = (await mine(page, 'm4-preference')).find(r => r.key.startsWith('wish-priority:')); await press(page, act('plan-wish-edit')); await other.send(pref(wish.key, 'media', 1)); await page.fill('[data-field=plan-label]', 'Bicicletta'); await press(page, act('plan-priority', 'bassa')); await press(page, act('plan-wish-save'))
  assert.match(await read(page), /cambiato nel frattempo/); assert.equal((await record(page, wish.id)).value.value, 'media'); assert.ok(!(await rows(page, 'records')).some(r => r.value?.label === 'Bicicletta'), 'nemmeno il nome: tutto o nulla')
  await menu(page, 'properties'); await press(page, act('tl-property')); await press(page, act('tl-link')); await press(page, act('tl-role', 'condo')); await press(page, act('tl-link-save'), { hasText: 'Farmacia' }); await press(page, act('tl-linked'))
  const cost = (await mine(page, 'm4-property-cost'))[0]; await other.send(change(cost, { type: 'tax' })); await press(page, act('tl-cost-type', 'maintenance')); assert.match(await read(page), CHANGED); assert.equal((await record(page, cost.id)).value.type, 'tax')
  assert.equal(await ledger(page), before); await end(s)
})
test('R7-5 · libro cambiato o protetto dopo la preparazione: nessuna eliminazione (D87, D83)', limit, async () => {
  const s = await start(), { page, other } = s
  await menu(page, 'deadlines'); await deadline(page, 'Garanzia', '15/01/2027'); await press(page, act('tl-deadline')); await press(page, act('tl-deadline-delete')); await other.restore(await other.backup(), 'altro-libro'); await press(page, act('tl-deadline-delete'))
  assert.deepEqual((await rows(page, 'records')).filter(r => r.kind === 'm4-deadline').map(r => r.state), ['active', 'active'])
  await page.reload(); await page.waitForSelector('.home-links'); await menu(page, 'deadlines'); await press(page, act('tl-deadline')); await press(page, act('tl-deadline-delete'))
  assert.equal(await other.send({ id: 'protetto', action: 'book.protect', rule: 'D83', reason: 'prova' }), 'OK'); await press(page, act('tl-deadline-delete')); assert.deepEqual((await rows(page, 'records')).filter(r => r.kind === 'm4-deadline').map(r => r.state), ['active', 'active']); await end(s)
})
