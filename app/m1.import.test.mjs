// Functional mandate M1 · DIF-IMP-01 — identical real movements in different files. The correction lives in the app only
// (positions of identical lines); the engine is unchanged. Chromium, synthetic files; nothing here certifies an iPhone.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { harness, homeFigures, open, tap, text } from './p03-helpers.mjs'

let h
const head = 'Data;Descrizione;Importo;Identificativo\n', bar = '2026-12-08;Bar Identico;-1,20;'
const files = {}
before(async () => {
  h = await harness('m1-import-')
  for (const [name, rows] of Object.entries({
    uno: [bar], due: [bar, '2026-12-09;Mercato Nuovo;-9,00;'], tre: [bar, bar, bar], coppia: ['2026-12-07;Tram Doppio;-1,53;', '2026-12-07;Tram Doppio;-1,53;'],
    codice: ['2026-12-06;Con codice;-3,00;TX-9'] })) { files[name] = join(h.dir, name + '.csv'); writeFileSync(files[name], head + rows.join('\n') + '\n') }
})
after(async () => { await h?.close() })

async function load(page, file) {
  if (!await page.locator('[data-action=import]').count()) await tap(page, '[data-action=movements]')
  await tap(page, '[data-action=import]')
  await page.setInputFiles('[data-field=import-file]', files[file]); await page.waitForSelector('[data-action=import-target]')
  await tap(page, '[data-action=import-target]', { hasText: 'Conto principale' }); await tap(page, '[data-action=import-next]')
  if (await page.locator('[data-action=import-analyze]').isDisabled()) await tap(page, '[data-action=import-dateformat][data-id="YYYY-MM-DD"]')
  await tap(page, '[data-action=import-analyze]')
  return text(page)
}
const finish = async page => {
  if (await page.locator('[data-action=import-confirm]').isDisabled()) assert.fail(await text(page))
  if (/da scegliere/.test(await text(page))) await tap(page, '[data-action=import-bulk]', { hasText: 'Acquisti' })
  await tap(page, '[data-action=import-confirm]')
  const view = await text(page)
  assert.match(view, /Importazione completata/); await tap(page, '[data-action=import-done]')
  return view
}
const found = async (page, name) => { await page.fill('[data-field=history-query]', name); await page.waitForTimeout(600); const v = await text(page); await page.fill('[data-field=history-query]', ''); await page.waitForTimeout(600); return v }

test('IMP-01/02/04/05/10: movimenti identici nello stesso file e in file successivi, solo con conferma', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await load(page, 'coppia'); assert.match(await finish(page), /2 creati/)          // same file: both are real
  assert.match(await found(page, 'Tram Doppio'), /2 risultati · effetto −3,06 €/)
  await load(page, 'uno'); await finish(page)
  let view = await load(page, 'due')
  assert.match(view, /Possibile duplicato .*Identica a un movimento già nel libro, da «uno»/)
  assert.match(view, /1 da creare .* 1 possibili duplicati .* 2 da verificare/, 'an identical line is never recorded by itself')
  await tap(page, '[data-action=import-decide][data-id="0:create"]')
  assert.match(await finish(page), /2 creati/)                                          // before: the whole file was refused
  assert.match(await found(page, 'Bar Identico'), /2 risultati · effetto −2,40 €/)
  assert.match(await found(page, 'Mercato Nuovo'), /1 risultato · effetto −9,00 €/)
  view = await load(page, 'tre')                                                        // two in the book: only the third is new
  assert.match(view, /3 righe · 1 da creare .* 2 possibili duplicati/)
  await tap(page, '[data-action=import-confirm]'); assert.match(await text(page), /Decidi prima le righe «Da verificare»/)
  for (const i of [0, 1]) await tap(page, `[data-action=import-decide][data-id="${i}:skip"]`)
  await finish(page)
  assert.match(await found(page, 'Bar Identico'), /3 risultati · effetto −3,60 €/)
  await load(page, 'codice'); await finish(page)
  view = await load(page, 'codice')
  assert.match(view, /Duplicato certo/); assert.equal(await page.locator('[data-action=import-decide]').count(), 0, 'the bank’s identifier cannot be forced')
  assert.deepEqual(errors, []); await ctx.close()
})

test('IMP-03/11: stesso file due volte senza conferme non crea nulla; dopo l’annullamento la riga torna nuova', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  const start = await homeFigures(page)
  await load(page, 'uno'); await finish(page)
  await load(page, 'uno')
  assert.ok(await page.locator('[data-action=import-confirm]').isDisabled())
  for (let i = 0; i < 3; i++) await tap(page, '.ed-head [data-action=import-back]')
  await tap(page, '[data-action=m34-go][data-id=imports]'); await tap(page, '.ed-row[data-action=m34-open]')
  await tap(page, '[data-action=import-undo]')
  await page.locator('nav [data-tab=home]').click()
  assert.equal(await homeFigures(page), start, 'undo gives back the initial figures')
  assert.match(await load(page, 'uno'), /1 righe · 1 da creare/)
  assert.deepEqual(errors, []); await ctx.close()
})

test('IMP-09: due schede confermano la stessa riga — una passa, l’altra rilegge il file e non registra nulla', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await load(page, 'uno'); await finish(page)
  const other = await ctx.newPage(); await other.goto(page.url()); await other.waitForSelector('.home-links')
  for (const p of [page, other]) { await load(p, 'due'); await tap(p, '[data-action=import-decide][data-id="0:create"]'); if (/da scegliere/.test(await text(p))) await tap(p, '[data-action=import-bulk]', { hasText: 'Acquisti' }) }
  await tap(page, '[data-action=import-confirm]'); assert.match(await text(page), /Importazione completata/)
  await tap(other, '[data-action=import-confirm]')
  // «Bar Identico» would be a third one and «Mercato Nuovo» is already there: never silently.
  const view = await text(other)
  assert.doesNotMatch(view, /Importazione completata/)
  assert.match(view, /Il libro è cambiato nel frattempo: ho riletto il file.*0 da creare/)
  await tap(page, '[data-action=import-done]')
  assert.match(await found(page, 'Bar Identico'), /2 risultati/)
  assert.deepEqual(errors, []); await ctx.close()
})
