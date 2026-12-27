// Phase 07 M3 (D145–D146) in the real screens: encrypted copy, reminder, verified against diagnostic, guided recovery
// with the five faults of the specification. Synthetic data, Chromium.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { bytes, context, corpus, DB, dump, file, harness, more, openApp, plant, rows, shot } from './p07.helpers.mjs'

let h
before(async () => { h = await harness() })
after(() => h?.close())
const limit = { timeout: 180000 }
const status = page => page.locator('[data-backup-status]').innerText()
const PASS = 'quattro parole a caso'
const names = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).sort())
const recover = async (page, raw) => {
  await page.locator('[data-field=recovery-file]').setInputFiles(file(raw))
  await page.getByRole('button', { name: 'Controlla la copia' }).click()
}

test('P07-REC1 · copia cifrata: scelta esplicita, prova di apertura, ripristino; passphrase errata e file manomesso rifiutati senza scritture', limit, async () => {
  const { ctx, page } = await context(h)
  await openApp(h, page)
  await more(page, 'Sicurezza dei dati')
  assert.match(await status(page), /Ultima copia scaricata\s+Nessuna/)
  await shot(page, 'p07-sicurezza')
  await page.getByRole('button', { name: 'Backup e ripristino' }).click()
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  const plain = await bytes(page.getByRole('link', { name: 'Scarica copia di prova' }))
  await page.getByRole('button', { name: 'Proteggi con passphrase' }).click()
  await page.getByText('Senza la passphrase questa copia non si apre più', { exact: false }).waitFor()
  await page.locator('[name=passphrase]').fill(PASS); await page.locator('[name=passphrase2]').fill(PASS + 'x')
  await page.getByRole('button', { name: 'Crea copia cifrata' }).click()
  await page.locator('#feedback').filter({ hasText: 'non coincidono' }).waitFor()
  await shot(page, 'p07-copia-cifrata')
  await page.locator('[name=passphrase2]').fill(PASS)
  await page.getByRole('button', { name: 'Crea copia cifrata' }).click()
  const link = page.getByRole('link', { name: 'Scarica copia cifrata' })
  await link.waitFor()
  assert.equal(await page.locator('[name=passphrase]').count(), 0)
  const sealed = await bytes(link)
  assert.equal(JSON.parse(sealed).format, 'wealth-os.encrypted-backup')
  await Promise.all([page.waitForEvent('download'), link.click()])
  assert.equal(await page.evaluate(p => JSON.stringify({ ...localStorage }).includes(p), PASS), false)

  const before_ = await dump(page), broken = JSON.parse(sealed)
  broken.data = (broken.data[0] === 'A' ? 'B' : 'A') + broken.data.slice(1)
  const pick = async (raw, pass) => {
    await page.locator('input[type=file]').setInputFiles(file(raw))
    if (pass !== null) await page.locator('[name=open-passphrase]').fill(pass)
    await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
  }
  const message = async pattern => { await page.locator('#feedback').filter({ hasText: pattern }).waitFor(); assert.equal(await page.locator('[data-restore]').count(), 0) }
  await pick(sealed, null); await message(/è cifrata: inserisci la passphrase/)
  await pick(sealed, 'passphrase sbagliata'); await message(/passphrase non è corretta/)
  await page.locator('[name=open-passphrase]').fill('')
  await pick(JSON.stringify(broken), PASS); await message(/passphrase non è corretta oppure il file è stato modificato/)
  assert.equal(await dump(page), before_, 'no write')
  await pick(sealed, PASS)
  await page.getByRole('button', { name: 'Prepara ripristino' }).click()
  await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
  await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
  await more(page, 'Backup e ripristino')
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  assert.equal(await bytes(page.getByRole('link', { name: 'Scarica copia di prova' })), plain, 'identical book')
  assert.deepEqual([page.errors, page.outside], [[], []])
  await ctx.close()
})

test('P07-REC2 · promemoria: 14 giorni oppure 200 movimenti; solo una copia verificata lo azzera, mai una diagnostica', limit, async () => {
  const { ctx, page } = await context(h)
  await openApp(h, page)
  const reminder = page.locator('[data-reminder]')
  const reopen = async date => { await ctx.clock.setFixedTime(new Date(date)); await page.reload(); await page.waitForSelector('.home-links') }
  assert.equal(await reminder.count(), 0)
  await reopen('2027-01-02T10:00:00+01:00'); assert.equal(await reminder.count(), 0, 'day 13')
  await reopen('2027-01-03T00:30:00+01:00'); assert.equal(await reminder.count(), 1, 'day 14, civil date in Rome')
  await shot(page, 'p07-promemoria')
  await reminder.getByRole('button').click()
  await page.getByRole('button', { name: 'Prepara copia' }).click()
  const link = page.getByRole('link', { name: 'Scarica copia di prova' }); await link.waitFor()
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links'); assert.equal(await reminder.count(), 1, 'prepared is not downloaded')
  await more(page, 'Backup e ripristino'); await page.getByRole('button', { name: 'Prepara copia' }).click()
  await Promise.all([page.waitForEvent('download'), link.click()])
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links'); assert.equal(await reminder.count(), 0)
  // 199 and 200 movements since the copy: the stored count is moved back, the book is untouched.
  for (const [moves, shown] of [[199, 0], [200, 1]]) {
    await page.evaluate(moves => { const key = 'wealth-os-experience-ui-v1', p = JSON.parse(localStorage.getItem(key))
      const target = Object.values(p.backups).find(b => b.kind === 'export'); target.real ??= target.events; target.events = target.real - moves; localStorage.setItem(key, JSON.stringify(p)) }, moves)
    await page.reload(); await page.waitForSelector('.home-links'); assert.equal(await reminder.count(), shown, String(moves))
  }
  // A claim that diverges: only a diagnostic copy exists, and downloading it changes nothing.
  await page.evaluate(name => new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => { const db = r.result, tx = db.transaction(['claims', 'control'], 'readwrite'), s = tx.objectStore('claims')
    const c = tx.objectStore('control').get('active'), all = s.getAll()
    all.onsuccess = () => { const row = all.result.find(x => x.type === 'occurrence' && x.bookId === c.result.activeBookId); s.put({ ...row, value: { ...row.value, minor: '1' } }) }
    tx.oncomplete = () => { db.close(); ok() }; tx.onabort = () => no(tx.error) } }), DB)
  await more(page, 'Backup e ripristino'); await page.getByRole('button', { name: 'Prepara copia' }).click()
  await page.getByRole('button', { name: 'Prepara copia diagnostica' }).click()
  await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Scarica copia diagnostica' }).click()])
  await page.locator('nav [data-tab=home]').click(); await page.waitForSelector('.home-links'); assert.equal(await reminder.count(), 1)
  assert.deepEqual(page.errors, [])
  await ctx.close()
})

test('P07-REC3 · guasto 1, archivio corrotto: nessuna scrittura, copia diagnostica, recupero in un archivio nuovo; quello corrotto resta identico', limit, async () => {
  const { ctx, page } = await context(h)
  await plant(h, page, 'cap-p05-wealth', { change: data => { data.books = [] } })
  const damaged = await dump(page)
  await openApp(h, page)
  await page.getByRole('heading', { name: 'Il libro non si apre' }).waitFor()
  await shot(page, 'p07-recupero')
  assert.equal(await dump(page), damaged)
  await page.getByRole('button', { name: 'Prepara copia diagnostica' }).click()
  const diagnostic = await bytes(page.getByRole('link', { name: 'Scarica copia diagnostica' }))
  assert.equal(JSON.parse(diagnostic).restorable, false)
  assert.ok(JSON.parse(diagnostic).stores.journal.length > 0)
  // Fault 5, damaged file: truncated, altered, diagnostic. Refused in words; no database is created.
  const raw = corpus('cap-p05-wealth')
  const altered = raw.replace(/"minor":"(\d)/, (_, d) => '"minor":"' + (d === '9' ? 8 : Number(d) + 1))
  assert.notEqual(altered, raw)
  for (const [name, bad] of Object.entries({ truncated: raw.slice(0, -9), altered, diagnostic })) {
    await page.evaluate(() => document.querySelector('[data-recovery=message]')?.remove()) // the message of this attempt, not the previous one
    await recover(page, bad)
    await page.locator('[data-recovery=message]').filter({ hasText: name === 'diagnostic' ? /Nulla è stato modificato/ : /danneggiato/ }).waitFor()
    assert.equal(await page.locator('[data-recovery=preview]').count(), 0)
  }
  assert.equal(await dump(page), damaged)
  await recover(page, raw)
  await page.locator('[data-recovery=preview]').waitFor()
  await shot(page, 'p07-recupero-anteprima')
  assert.equal(await dump(page), damaged, 'the preview writes nothing')
  await page.getByRole('button', { name: 'Recupera da questa copia' }).click()
  await page.waitForSelector('.home-links')
  assert.equal(await dump(page, DB), damaged, 'the damaged archive is still there, byte for byte')
  await page.reload(); await page.waitForSelector('.home-links')
  // Every operation of the copy; the app may then add its own structure (the fee category), as at any opening.
  const recovered = new Set((await rows(page, 'audit', DB + '-recupero-1')).map(r => r.command.id))
  assert.deepEqual(JSON.parse(raw).payload.audit.filter(a => !recovered.has(a.command.id)), [])
  await more(page, 'Sicurezza dei dati')
  await page.locator('[data-aside]').getByRole('button').click()
  await page.locator('[data-aside]').getByRole('link').waitFor()
  await shot(page, 'p07-sicurezza-recuperato')
  assert.deepEqual([page.errors, page.outside], [[], []])
  await ctx.close()
})

test('P07-REC4 · guasto 2, migrazione interrotta: versione e dati precedenti intatti; al nuovo tentativo riesce, con archivio di sicurezza verificato', limit, async () => {
  const { ctx, page } = await context(h, { script: `(() => { const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (name, version) { const r = open.call(this, name, version)
      if (name === '${DB}' && version === 4 && sessionStorage.fault) r.addEventListener('upgradeneeded', () => queueMicrotask(() => { try { r.transaction.abort() } catch {} }))
      return r } })()` })
  await plant(h, page, 'cap-d77-association', { version: 3 })
  const old = await dump(page, DB)
  await page.evaluate(() => { sessionStorage.fault = '1' })
  await openApp(h, page)
  await page.locator('[data-action=recovery-retry]').waitFor()
  assert.equal(await dump(page, DB), old, 'still version 3, same rows')
  const [archive] = await rows(page, 'archives', DB + '-sicurezza')
  assert.deepEqual([archive.kind, archive.reason], ['backup', 'migrazione'])
  await page.evaluate(() => { delete sessionStorage.fault })
  await page.getByRole('button', { name: 'Riprova' }).click()
  await page.waitForSelector('.home-links')
  assert.equal(JSON.parse(await dump(page, DB))[0][1], 4)
  assert.equal((await rows(page, 'archives', DB + '-sicurezza')).length, 1, 'one archive for one revision')
  // The injected abort falls inside the upgrade's own callback: that is the only error the page may report.
  assert.deepEqual(page.errors.filter(e => !/The transaction has finished/.test(e)), [])
  await ctx.close()
})

test('P07-REC5 · guasto 3, spazio esaurito durante il recupero: rifiuto in parole, nessun archivio a metà, poi riesce', limit, async () => {
  const { ctx, page } = await context(h, { script: `(() => { const put = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) { if (sessionStorage.quota && this.name === 'journal') { this.transaction.abort(); throw new DOMException('full', 'QuotaExceededError') } return put.apply(this, args) } })()` })
  await plant(h, page, 'cap-p05-wealth', { change: data => { data.books = [] } })
  const damaged = await dump(page)
  await page.evaluate(() => { sessionStorage.quota = '1' })
  await openApp(h, page)
  await recover(page, corpus('cap-p05-wealth'))
  await page.getByRole('button', { name: 'Recupera da questa copia' }).click()
  await page.locator('[data-recovery=message]').waitFor()
  assert.equal(await dump(page), damaged)
  await page.evaluate(() => { delete sessionStorage.quota })
  await page.getByRole('button', { name: 'Recupera da questa copia' }).click()
  await page.waitForSelector('.home-links')
  assert.deepEqual(await names(page), [DB, DB + '-recupero-1'])
  await ctx.close()
})

test('P07-REC6 · guasto 4, versione futura (archivio e libro): rifiuto atomico spiegato, nessun ripristino proposto, nulla cambia', limit, async () => {
  for (const [options, expected] of [[{ version: 5 }, 'INCOMPATIBLE_DATABASE'], [{ change: data => { data.books[0].capabilities = [...data.books[0].capabilities, 'p08-futura'] } }, 'BOOK_FROM_NEWER_RELEASE']]) {
    const { ctx, page } = await context(h)
    await plant(h, page, 'cap-p05-wealth', options)
    const start = await dump(page)
    await openApp(h, page)
    await page.getByRole('heading', { name: 'Serve una versione più recente' }).waitFor()
    assert.match(await page.locator('[role=alertdialog]').innerText(), new RegExp(expected))
    assert.equal(await page.locator('[data-recovery=choose]').count(), 0)
    await page.getByRole('button', { name: 'Riprova' }).click()
    await page.locator('[data-action=recovery-retry]:not([disabled])').waitFor()
    assert.equal(await dump(page), start, expected)
    await shot(page, 'p07-versione-futura')
    await ctx.close()
  }
})

test('P07-REC7 · migrazione di un libro che non supera la verifica: non parte, l’archivio resta alla versione precedente, recupero da una copia valida', limit, async () => {
  const { ctx, page } = await context(h)
  await plant(h, page, 'cap-d77-association', { version: 3, change: data => { data.claims[0] = { ...data.claims[0], value: 'diverso' } } })
  const old = await dump(page)
  await openApp(h, page)
  await page.getByText('non supera la verifica', { exact: false }).waitFor()
  assert.equal(await dump(page), old, 'version 3, nothing written, no diagnostic kept as an archive')
  await recover(page, corpus('cap-d77-association'))
  await page.getByRole('button', { name: 'Recupera da questa copia' }).click()
  await page.waitForSelector('.home-links')
  assert.equal(await dump(page, DB), old)
  await ctx.close()
})
