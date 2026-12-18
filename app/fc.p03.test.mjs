// Phase 03 · Final Corrective FC-03 (D87) — the app's side, in the Phase 03 QA build (Chromium, iPhone viewport, native
// IndexedDB). A sheet prepared on book A is confirmed after a restore activated book B (a second IndexedDB connection,
// as another tab or the QA Center would): nothing is written anywhere, the person reads why, the sheet closes and a new
// explicit confirmation on B is needed. Synthetic demo data only. Chromium is not Safari/iPhone: physical certification
// NOT RUN.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { harness, homeFigures, open, settle, shot, tap, text } from './p03-helpers.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
let h
before(async () => { h = await harness('fc-p03-') })
after(async () => { await h?.close() })

// The engine modules of this tree, for the second connection opened inside the page.
async function serveEngine(page) {
  await page.route('**/engine/**/*.js', async route => {
    const file = resolve(root, '.' + new URL(route.request().url()).pathname)
    if (!file.startsWith(root + sep + 'engine' + sep) || !file.endsWith('.js')) return route.abort()
    await route.fulfill({ contentType: 'text/javascript', body: await readFile(file) })
  })
}
// A concurrent restore: the active book exported, restored as `bookId` and activated through another connection.
async function restoreAs(page, bookId) {
  return page.evaluate(async bookId => {
    const p = await import('/engine/persistence/indexed-db.js')
    const a = await import('/engine/application/engine.js')
    const { PHASE03 } = await import('/engine/phase03/index.js')
    const port = await p.openPhase03IndexedDB({ name: 'wealth-os-p03-qa' }, PHASE03)
    const e = a.createEngine(port, { accountsEnabled: true, phase03: PHASE03 })
    const original = await e.context()
    const raw = await e.exportBackup()
    const q = await e.previewRestore(raw)
    const s = await e.stageRestore({ raw, bookId, expected: q.expected, confirmation: q.confirmation })
    await e.activate(s.bookId, q.expected, s.checksum)
    const activated = await e.context(); port.close()
    return { original, activated }
  }, bookId)
}
// Rows of one store, by book.
const rows = (page, store) => page.evaluate(store => new Promise((resolve, reject) => {
  const r = indexedDB.open('wealth-os-p03-qa')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => { const g = r.result.transaction([store]).objectStore(store).getAll(); g.onsuccess = () => { resolve(g.result); r.result.close() } }
}), store)
const auditCount = async (page, bookId) => (await rows(page, 'audit')).filter(x => x.bookId === bookId).length

async function gymPlan(page) {
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=suggestions]')
  await tap(page, '[data-action=radar-analyze]')
  await tap(page, '.ed-row', { hasText: 'Palestra FitLife' })
  await tap(page, '[data-action=radar-accept]')
  await page.fill('[data-field=radar-anchor]', '03/12/2026')
  await tap(page, '[data-action=radar-save]')
}
async function openGym(page) {
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Palestra FitLife' })
}

test('FC03-UI-1 · D87 Radar: conferma preparata nel libro A, ripristino concorrente attiva B → nulla registrato, messaggio, nuova conferma su B', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await serveEngine(page)
  await gymPlan(page)
  await openGym(page)
  await page.fill('[data-field=radar-date]', '10/12/2026')
  const { original, activated } = await restoreAs(page, 'fc-other-book')
  assert.notEqual(original.activeBookId, activated.activeBookId)
  const before = { a: await auditCount(page, original.activeBookId), b: await auditCount(page, activated.activeBookId) }
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  // Codex reproduction (restore-browser.mjs): the 39 € were recorded in B. Now: no occurrence claim in either book.
  const claims = (await rows(page, 'claims')).filter(x => x.type === 'occurrence' && x.key.endsWith(':2026-12-03'))
  assert.deepEqual(claims, [])
  assert.deepEqual({ a: await auditCount(page, original.activeBookId), b: await auditCount(page, activated.activeBookId) }, before, 'no write in A nor in B')
  const shown = await text(page)
  assert.match(shown, /Il libro attivo è cambiato dopo l’apertura: nulla è stato registrato/)
  assert.equal(await page.locator('[data-action=radar-confirm]').count(), 0, 'the sheet of book A is closed')
  await shot(page, 'fc03-book-changed')
  // A new, explicit confirmation on B records the due there, once.
  await openGym(page)
  await page.fill('[data-field=radar-date]', '10/12/2026')
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  const after = (await rows(page, 'claims')).filter(x => x.type === 'occurrence' && x.key.endsWith(':2026-12-03')).map(x => [x.bookId, x.value.state])
  assert.deepEqual(after, [[activated.activeBookId, 'confirmed']])
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('FC03-UI-2 · D87 Spesa rapida e modifica del piano preparate in A non scrivono in B', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await serveEngine(page)
  await gymPlan(page)
  // A plan edit opened in A.
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=subscriptions]')
  await tap(page, '.ed-row', { hasText: 'Palestra FitLife' })
  await tap(page, '[data-action=m34-edit]')
  await page.fill('[data-field=radar-amount]', '45,00')
  const first = await restoreAs(page, 'fc-plan-b')
  const records = async () => (await rows(page, 'records')).filter(x => x.key?.startsWith('recurrence:')).map(x => [x.bookId, x.value?.minor])
  const beforePlan = await records()
  await tap(page, '[data-action=radar-save]')
  await settle(page)
  assert.deepEqual(await records(), beforePlan, 'the edit of A is not written into B')
  assert.match(await text(page), /Il libro attivo è cambiato dopo l’apertura/)

  // Quick Entry opened on one book, confirmed after another restore.
  await homeFigures(page)
  await page.click('[data-action=quick]')
  await page.waitForSelector('[data-action=confirm]')
  for (const k of ['1', '2']) await page.click(`[data-key="${k}"]`)
  const second = await restoreAs(page, 'fc-quick-c')
  const beforeQuick = await auditCount(page, second.activated.activeBookId)
  await page.click('[data-action=confirm]')
  await page.waitForSelector('.toast')
  assert.match(await text(page, '.toast'), /il libro attivo è cambiato dopo l’apertura/)
  assert.equal(await auditCount(page, second.activated.activeBookId), beforeQuick)
  assert.equal(await auditCount(page, second.original.activeBookId), beforeQuick, 'B (now retained) unchanged too')
  assert.equal(await page.locator('[data-action=confirm]').count(), 0, 'the sheet closes')
  assert.deepEqual(errors, [])
  assert.notEqual(first.activated.activeBookId, second.activated.activeBookId)
  await ctx.close()
})

test('FC03-UI-3 · D87 Smart Import: anteprima analizzata in A, conferma dopo il ripristino di B → nessuna riga importata', { timeout: 400000 }, async () => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const csv = join(h.dir, 'fc-import.csv')
  writeFileSync(csv, 'Data contabile;Descrizione;Dare;Avere\n02/12/2026;Supermercato Sintetico FC;45,20;\n')
  const { ctx, page, errors } = await open(h)
  await serveEngine(page)
  await homeFigures(page)
  await tap(page, '[data-action=movements]')
  await tap(page, '[data-action=import]')
  await page.setInputFiles('[data-field=import-file]', csv); await page.waitForSelector('[data-action=import-target]')
  await tap(page, '[data-action=import-target]', { hasText: 'Conto principale' })
  await tap(page, '[data-action=import-next]')
  await tap(page, '[data-action=import-dateformat][data-id="DD/MM/YYYY"]')
  await tap(page, '[data-action=import-analyze]')
  await tap(page, '[data-action=import-bulk]', { hasText: 'Acquisti' })
  const { activated } = await restoreAs(page, 'fc-import-b')
  const before = await auditCount(page, activated.activeBookId)
  await tap(page, '[data-action=import-confirm]')
  await settle(page)
  assert.equal(await auditCount(page, activated.activeBookId), before, 'nothing imported into B')
  assert.equal((await rows(page, 'journal')).some(x => x.reason === 'Supermercato Sintetico FC' || JSON.stringify(x).includes('Supermercato Sintetico FC')), false)
  assert.match(await text(page), /Il libro attivo è cambiato dopo l’apertura: nulla è stato registrato/)
  assert.deepEqual(errors, [])
  await ctx.close()
})

// A command through a second connection, as another tab of this build would send it (with its scope, D87).
async function viaEngine(page, build) {
  return page.evaluate(async source => {
    const p = await import('/engine/persistence/indexed-db.js')
    const a = await import('/engine/application/engine.js')
    const { PHASE03 } = await import('/engine/phase03/index.js')
    const port = await p.openPhase03IndexedDB({ name: 'wealth-os-p03-qa' }, PHASE03)
    const e = a.createEngine(port, { accountsEnabled: true, phase03: PHASE03 })
    const c = await e.context()
    const records = await port.transaction(['records'], 'readonly', tx => tx.list('records', [c.activeBookId]))
    const cmd = new Function('records', 'return (' + source + ')(records)')(records)
    const result = await e.dispatch({ ...cmd, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c)
    port.close()
    return result
  }, build.toString())
}

test('FC05-UI · D85 riga aggregata → elenco delle singole scadenze → apertura e pagamento di una scadenza aggregata (Codex aggregate-browser)', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=suggestions]')
  await tap(page, '[data-action=radar-analyze]')
  await tap(page, '.ed-row', { hasText: 'Palestra FitLife' })
  await tap(page, '[data-action=radar-accept]')
  await page.getByText('Settimanale', { exact: true }).click()
  await page.fill('[data-field=radar-anchor]', '01/01/2018')
  await tap(page, '[data-action=radar-save]')
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  const row = page.locator('[data-action=m34-open][data-id^="aggregate|"]')
  const summary = (await row.innerText()).replace(/\s+/g, ' ')
  const [, count] = summary.match(/(\d+) scadenze maturate/)
  await shot(page, 'fc05-calendar-aggregated')
  await tap(page, '[data-action=m34-open][data-id^="aggregate|"]')
  let shown = await text(page)
  assert.match(shown, new RegExp(`${count} scadenze maturate da confermare`))
  assert.match(shown, new RegExp(`Scadenze 1–${Math.min(50, Number(count))} di ${count}`))
  assert.equal(await page.locator('[data-action=m34-open][data-id^="occurrence|"]').count(), Math.min(50, Number(count)))
  await shot(page, 'fc05-aggregate-list')
  if (Number(count) > 50) { await tap(page, '[data-action=radar-agg-page][data-id="1"]'); assert.match(await text(page), new RegExp(`Scadenze 51–`)); await tap(page, '[data-action=radar-agg-page][data-id="-1"]') }
  // The oldest due, on its own: the ordinary sheet, then a real payment.
  await tap(page, '[data-action=m34-open][data-id^="occurrence|"]')
  shown = await text(page)
  assert.match(shown, /Dettaglio scadenza/)
  assert.match(shown, /1 gen 2018/)
  await shot(page, 'fc05-aggregated-due')
  await page.fill('[data-field=radar-date]', '10/12/2026')
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  shown = await text(page)
  assert.match(shown, new RegExp(`${Number(count) - 1} scadenze maturate da confermare`), 'one due less in the aggregated figure')
  const claims = (await rows(page, 'claims')).filter(x => x.type === 'occurrence' && x.key.endsWith(':2018-01-01')).map(x => x.value.state)
  assert.deepEqual(claims, ['confirmed'])
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('FC01-UI · D86 piano eliminato: la scadenza maturata e mai decisa resta nel calendario e si paga dal suo dettaglio', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await serveEngine(page)
  await gymPlan(page)
  // The plan is deleted (meta.retire, another connection of this build): no deletion screen exists in Phase 03.
  await viaEngine(page, records => { const r = records.find(x => x.kind === 'recurrence' && x.state === 'active' && x.value.label.includes('Palestra'))
    return { id: 'fc-retire-gym', action: 'meta.retire', kind: 'recurrence', key: r.key, expectedVersion: r.version } })
  await openGym(page)
  const shown = await text(page)
  assert.match(shown, /Piano eliminato: questa scadenza è maturata prima dell’eliminazione e resta dovuta/)
  assert.match(shown, /39,00/)
  await shot(page, 'fc01-deleted-plan-due')
  await page.fill('[data-field=radar-date]', '10/12/2026')
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  const claims = (await rows(page, 'claims')).filter(x => x.type === 'occurrence' && x.key.endsWith(':2026-12-03')).map(x => x.value.state)
  assert.deepEqual(claims, ['confirmed'])
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('FC04-UI · D83 tra build: scheda della build precedente aperta → «Aggiornamento in attesa», mai «pronto»; chiusa → libro verificato e protetto', { timeout: 300000 }, async () => {
  const { STORES } = await import('../engine/persistence/schema.js')
  const { ACCOUNT_STORES } = await import('../engine/accounts/schema.js')
  const { P03_STORES } = await import('../engine/phase03/schema.js')
  const dump = JSON.parse(await readFile(resolve(root, 'engine/phase03/fixtures/prev-27be097-out-of-order.json'), 'utf8'))
  const ctx = await h.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await ctx.clock.setFixedTime(new Date('2026-12-10T10:30:00+01:00'))
  // The earlier build's tab: same origin, database version 3 with the book it wrote, connection kept open.
  const old = await ctx.newPage()
  await old.goto(h.origin + 'assets/signature-gold-wave.webp') // any document of the same origin that is not this build
  await old.evaluate(({ stores, dump }) => new Promise((resolve, reject) => {
    const r = indexedDB.open('wealth-os-p03-qa', 3)
    r.onupgradeneeded = () => { for (const [s, { key, indexes = [] }] of Object.entries(stores)) { const o = r.result.createObjectStore(s, { keyPath: key }); for (const [i, p, u] of indexes) o.createIndex(i, p, { unique: u }) } }
    r.onerror = () => reject(r.error)
    r.onsuccess = () => {
      const tx = r.result.transaction(Object.keys(dump.rows), 'readwrite')
      for (const [s, rows] of Object.entries(dump.rows)) for (const row of rows) tx.objectStore(s).put(row)
      tx.oncomplete = () => { window.earlier = r.result; resolve() }
    }
  }), { stores: { ...STORES, ...ACCOUNT_STORES, ...P03_STORES }, dump })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(h.origin)
  await page.getByText('Aggiornamento in attesa', { exact: false }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.home-links').count(), 0, 'a blocked upgrade is never reported as done')
  await shot(page, 'fc04-upgrade-blocked')
  await old.evaluate(() => window.earlier.close())
  await page.getByRole('alertdialog', { name: 'Libro protetto' }).waitFor({ timeout: 60000 })
  // FC-06: a difference of the derived payment date only, said as such (not a corruption, not an economic refusal).
  assert.match(await text(page, '[data-protection=projection]'), /^Date ricostruite: una data di pagamento derivata differisce \(scadenza 03\/07: 05\/07 → 09\/07\)\. Registro e importi identici\./)
  await shot(page, 'fc04-protected-after-barrier')
  // The earlier build can never open the database again.
  const reopen = await old.evaluate(() => new Promise(resolve => { const r = indexedDB.open('wealth-os-p03-qa', 3); r.onsuccess = () => { r.result.close(); resolve('OK') }; r.onerror = () => resolve(r.error.name) }))
  assert.equal(reopen, 'VersionError')
  const control = (await rows(page, 'control'))[0]
  assert.equal(control.unverified, undefined, 'the barrier mark is lifted by the guard once the book is protected')
  // Conti e Carte on the protected book: a readable message instead of BOOK_PROTECTED, nothing written.
  const audit = (await rows(page, 'audit')).length
  await page.getByRole('button', { name: 'Consulta in sola lettura' }).click()
  await page.locator('nav [data-tab="accounts"]').click()
  const host = page.locator('.phase02-host')
  await host.locator('.account-row').first().click()
  await host.getByRole('button', { name: 'Verifica saldo' }).first().click()
  await host.locator('input[name=amount]').fill('1,00')
  await host.getByRole('button', { name: 'Confronta saldi' }).click()
  await host.getByRole('button', { name: /Conferma saldi uguali|Lascia da verificare/ }).first().click()
  const message = host.getByText('Questo libro è protetto', { exact: false })
  await message.waitFor({ timeout: 20000 })
  assert.doesNotMatch(await host.innerText(), /BOOK_PROTECTED/)
  assert.equal((await rows(page, 'audit')).length, audit, 'nothing written')
  await shot(page, 'fc-conti-book-protected')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('FC06-UI · anteprima del ripristino (build Phase 03 ordinaria): copia 27be097 con pagamenti fuori ordine → «Date ricostruite» 06/07 → 10/07, importi invariati', { timeout: 300000 }, async () => {
  // The ordinary Phase 03 build accepts any copy (the QA build only the copy of its own session).
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join, extname } = await import('node:path')
  const { execFileSync } = await import('node:child_process')
  const { createServer } = await import('node:http')
  const dir = mkdtempSync(join(tmpdir(), 'fc06-'))
  execFileSync(process.execPath, [join(root, 'app/build.mjs'), dir, '--phase03'], { stdio: 'ignore' })
  const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp' }
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://127.0.0.1/').pathname; let body
    try { body = readFileSync(join(dir, p === '/' ? 'index.html' : p)) } catch { return res.writeHead(404).end() }
    res.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(body) })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const ctx = await h.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  try {
    await ctx.clock.setFixedTime(new Date('2026-12-10T10:30:00+01:00'))
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    await page.waitForSelector('nav [data-tab="more"]', { timeout: 120000 })
    await tap(page, 'nav [data-tab="more"]')
    await tap(page, '[data-action=backup]')
    await page.locator('input[type=file]').first().setInputFiles(resolve(root, 'engine/phase03/fixtures/prev-27be097-out-of-order.backup.json'))
    await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click()
    const notice = page.getByText('Date ricostruite:', { exact: false })
    await notice.waitFor({ timeout: 20000 })
    assert.equal((await notice.innerText()).replace(/\s+/g, ' '), 'Date ricostruite: per una scadenza la data di pagamento sarà la più recente tra i pagamenti validi, non quella dell’ultimo pagamento registrato (scadenza 01/07: 06/07 → 10/07). Importi e movimenti invariati.')
    await page.getByText('Prepara ripristino').scrollIntoViewIfNeeded()
    await shot(page, 'fc06-restore-preview-dates')
    assert.deepEqual(errors, [])
  } finally { await ctx.close(); server.close() }
})

test('FC-UI · «Pagato più del dovuto»: scadenza saldata, rimborso, regolarizzazione e storno del rimborso → eccedenza effettiva mostrata, nessuna nuova operazione', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await serveEngine(page)
  await gymPlan(page)
  await openGym(page)
  await page.fill('[data-field=radar-date]', '10/12/2026')
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  // Another connection of this build: refund 10 € of the payment, regularize the 10 €, then reverse the refund.
  const outcome = await page.evaluate(async () => {
    const p = await import('/engine/persistence/indexed-db.js')
    const a = await import('/engine/application/engine.js')
    const { PHASE03 } = await import('/engine/phase03/index.js')
    const { bound } = await import('/engine/phase03/qa/bound.js')
    const { allocateRefund, text } = await import('/engine/phase03/allocation.js')
    const port = await p.openPhase03IndexedDB({ name: 'wealth-os-p03-qa' }, PHASE03)
    const e = bound(a.createEngine(port, { accountsEnabled: true, phase03: PHASE03 }), port)
    const c = await e.context()
    const claims = await port.transaction(['claims'], 'readonly', tx => tx.list('claims', [c.activeBookId]))
    const due = claims.find(x => x.type === 'occurrence' && x.key.endsWith(':2026-12-03'))
    const [recurrenceId] = due.key.split(':')
    const paid = due.value.payments[0].eventId
    const plan = (await port.transaction(['records'], 'readonly', tx => tx.get('records', [c.activeBookId, 'recurrence:' + recurrenceId]))).value
    const categoryId = plan.categoryId
    const instrument = plan.cardId ? { cardId: plan.cardId } : { accountId: plan.accountId }
    const send = async command => e.dispatch(command, await e.context())
    const list = [{ categoryId, minor: 3900n }]
    await send({ id: 'fc-over-refund', action: 'money.record', movement: { type: 'refund', date: '2026-12-10', minor: '1000', reason: 'Rimborso sintetico', originalId: paid,
      confirmed: { version: 0, residuals: text(list), parts: text(allocateRefund(1000n, list)) } } })
    await send({ id: 'fc-over-regularize', action: 'plan.occurrence', contract: 'd77', recurrenceId, due: '2026-12-03', decision: 'confirm',
      movement: { type: 'expense', date: '2026-12-10', minor: '1000', ...instrument, categoryId, reason: 'Regolarizzazione' } })
    await send({ id: 'fc-over-reverse', action: 'money.reverse', originalId: 'fc-over-refund', date: '2026-12-10', reason: 'Rimborso annullato' })
    port.close()
    return { categoryId }
  })
  assert.ok(outcome.categoryId)
  await page.reload(); await page.waitForSelector('.home-links', { timeout: 120000 })
  await homeFigures(page); await tap(page, '[data-action=radar]')
  await tap(page, '[data-action=m34-go][data-id=calendar]')
  const row = page.locator('.ed-row[data-action=m34-open]', { hasText: 'Palestra FitLife' }).first()
  assert.match((await row.innerText()).replace(/\s+/g, ' '), /Pagato più del dovuto.*eccedenza 10,00/)
  await tap(page, '.ed-row[data-action=m34-open]', { hasText: 'Pagato più del dovuto' })
  const shown = await text(page)
  assert.match(shown, /Pagato più del dovuto: i pagamenti coprono 49,00 € su 39,00 € previsti, 10,00 € in più\. Nulla resta da pagare; l’eccedenza non viene usata per altre scadenze\./)
  assert.equal(await page.locator('[data-action=radar-confirm]').count(), 0, 'no operation on the surplus')
  await shot(page, 'fc-overpaid')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('FT02-UI · D86 scadenza del 3/12 sulla carta di debito, piano spostato sulla carta di credito il 10/12: la scheda propone solo movimenti della carta di debito e paga con essa (Codex, Final Targeted Fix)', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await serveEngine(page)
  await gymPlan(page)
  // A 39 € purchase on the credit card (the plan's new instrument), then the plan moves to it — after the 3/12 due matured.
  await viaEngine(page, () => ({ id: 'ft-credit-gym', action: 'money.record', movement: { type: 'expense', date: '2026-12-04', cardId: 'credit-card', categoryId: 'leisure', minor: '3900', reason: 'Palestra carta credito' } }))
  await viaEngine(page, records => { const r = records.find(x => x.kind === 'recurrence' && x.state === 'active' && x.value.label.includes('Palestra'))
    return { id: 'ft-move-gym', action: 'meta.put', kind: 'recurrence', key: r.key, contract: 'lifecycle', expectedVersion: r.version, value: { ...r.value, accountId: null, cardId: 'credit-card' } } })
  await openGym(page)
  await tap(page, '[data-action=radar-mode][data-id=link]')
  const offered = await page.$$eval('[data-action=radar-link-pick]', list => list.map(x => x.textContent))
  assert.ok(offered.length > 0, 'the debit purchase of 3/12 is offered')
  assert.ok(!offered.some(t => t.includes('carta credito')), 'the credit card purchase is never offered for a due of the debit card')
  await shot(page, 'ft02-due-own-card')
  await tap(page, '[data-action=radar-mode][data-id=view]')
  await page.fill('[data-field=radar-date]', '10/12/2026')
  await tap(page, '[data-action=radar-confirm]')
  await settle(page)
  const claims = await rows(page, 'claims')
  const due = claims.filter(x => x.type === 'occurrence' && x.key.endsWith(':2026-12-03')).map(x => x.value)
  assert.equal(due.length, 1)
  assert.equal(due[0].state, 'confirmed')
  const card = claims.find(x => x.type === 'card-event' && x.key === due[0].eventId)?.value?.cardId
  assert.equal(card, 'debit-card', 'paid with the due\'s own card, not the plan\'s current one')
  assert.deepEqual(errors, [])
  await ctx.close()
})
