// Phase 07 · M7 readiness — the tools of the physical tests, on the real QA package served with its service worker. What is
// checked here is that the tools tell the truth in Chromium: a loss is reported as a loss, an outcome is never invented.
// Nothing here is a physical test: on the iPhones every one of them is NOT RUN until a person does it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { chromium } from 'playwright'
import { DB, root, types } from './p07.helpers.mjs'
import { documents } from '../scripts/m7-docs.mjs'
import { TESTS } from './src/qa/m7-tests.js'

const limit = { timeout: 240000 }, APP = 'wealth-os/app-p06-qa/'
let site, server, browser, origin
before(async () => {
  site = mkdtempSync(join(tmpdir(), 'm7-'))
  execFileSync(process.execPath, [join(root, 'app/qa-package.mjs'), join(site, 'p.zip'), '--phase06', '--m7'], { stdio: 'ignore' })
  execFileSync('unzip', ['-q', join(site, 'p.zip'), '-d', join(site, 'www')])
  server = createServer((req, res) => { const path = new URL(req.url, 'http://127.0.0.1').pathname, file = join(site, 'www', path.endsWith('/') ? path + 'index.html' : path)
    if (!existsSync(file)) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/json', 'cache-control': 'no-cache' }); res.end(readFileSync(file)) })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  origin = `http://127.0.0.1:${server.address().port}/`
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.close() })

const phone = async () => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true }); ctx.errors = []; return ctx }
// A new tab is a new browsing session: the app closed and opened again.
const openApp = async ctx => { const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => ctx.errors.push(e.message)); await page.goto(origin + APP); await page.waitForSelector('.home-links, [data-action=recovery-retry]', { timeout: 60000 }); return page }
const tab = (page, id) => page.locator(`nav [data-tab=${id}]`).click()
const center = async page => { await tab(page, 'more'); await page.locator('[data-action=qa-center]').click(); await page.waitForSelector('[data-m7=tools]') }
const leave = async page => { await page.locator('[data-qa=close]').click(); await tab(page, 'home'); await page.waitForSelector('.home-links') }
const tool = (page, what, id) => page.locator(`[data-qa=m7-${what}]${id === undefined ? '' : `[data-id="${id}"]`}`)
const report = page => page.evaluate(() => WEALTH_QA_CENTER.report())
const confirmExpense = async page => { await page.locator('[data-action=quick]').first().click(); for (let i = 0; i < 9; i++) await page.locator('[data-key=del]').click(); await page.locator('[data-key="7"]').click()
  await page.locator('[data-action=pick-merchant]').click(); await page.locator('[data-field=merchant]').fill('Prova'); await page.locator('[data-action=close-picker].primary').click(); await page.locator('[data-action=category]').first().click(); await page.locator('[data-action=confirm]').click() }
const shot = async (page, name) => { if (process.env.P03_SHOTS) await page.screenshot({ path: join(process.env.P03_SHOTS, name + '.png'), fullPage: true }) }
const count = (page, name = DB, store = 'journal') => page.evaluate(([name, store]) => new Promise((ok, no) => { const r = indexedDB.open(name); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).count(); q.onsuccess = () => { r.result.close(); ok(q.result) } } }), [name, store])

describe('strumenti M7 nel pacchetto QA', { concurrency: 3 }, () => {
  test('M7-T1 · ogni prova nasce NOT RUN; l’esito lo scrive la persona, resta dopo la riapertura ed entra nel report', limit, async () => {
    const ctx = await phone()
    let page = await openApp(ctx); await center(page); await shot(page, 'm7-qa-center')
    let r = await report(page)
    assert.equal(r.m7.tests.length, TESTS.length); assert.ok(r.m7.tests.every(t => t.status === 'NOT RUN'))
    assert.deepEqual(r.physical.map(p => p.status), ['BLOCKED', 'BLOCKED', 'NOT RUN', 'NOT RUN', 'NOT RUN'])
    await tool(page, 'person').fill('PO')
    await page.locator('[data-m7-test=P05] summary').click()
    await tool(page, 'note', 'P05').fill('riavviato alle 10')
    await page.locator('[data-qa=m7-outcome][data-id=P05][data-value=PASS]').click()
    assert.equal(await page.locator('[data-qa=m7-outcome][data-id=P01]').count(), 0, 'P01 is measured, not declared')
    assert.equal(await page.locator('[data-qa=m7-outcome][data-id^=C0]').count(), 0, 'so are the checkpoints')
    await page.close(); page = await openApp(ctx); r = await report(page)
    assert.equal(r.m7.person, 'PO')
    assert.deepEqual(r.m7.tests.filter(t => t.status !== 'NOT RUN').map(t => [t.id, t.status, t.note]), [['P05', 'PASS', 'riavviato alle 10']])
    assert.equal(r.physical.find(p => p.id === 'P05').status, 'PASS'); assert.equal(r.productionBlocks.every(b => b.status === 'OPEN'), true)
    assert.deepEqual(ctx.errors, []); await ctx.close()
  })
  test('M7-T2 · P01: vale solo dopo la chiusura; una conferma letta e poi assente è una perdita', limit, async () => {
    const ctx = await phone()
    let page = await openApp(ctx); await center(page); await tool(page, 'p01', 'chiusura').click()
    await page.getByText('CONFERMATA 1').waitFor(); await page.waitForTimeout(200)
    const box = await page.locator('[data-m7=confirmed]').boundingBox(); assert.ok(box.y >= 0 && box.y + box.height <= 844, 'on the screen at once'); await shot(page, 'm7-p01')
    assert.equal((await report(page)).m7.p01.pass, 0, 'not yet: the app has not been closed')
    await page.close(); page = await openApp(ctx); await center(page)
    await page.getByText('1/20 · perse 0').waitFor()
    // Confirmed on the screen, then missing: the row is taken away as a power cut would.
    await tool(page, 'p01', 'spegnimento').click(); await page.getByText('CONFERMATA 2').waitFor()
    await page.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('wealth-os-qa-runner-m7-p01'); r.onsuccess = () => { const tx = r.result.transaction('journal', 'readwrite'), s = tx.objectStore('journal'), q = s.openCursor()
      q.onsuccess = () => { const c = q.result; if (!c) return; if (c.value.id === 'p01-2') c.delete(); c.continue() }; tx.oncomplete = () => { r.result.close(); ok() }; tx.onabort = () => no(tx.error) } }))
    await page.close(); page = await openApp(ctx); await center(page)
    await page.getByText('La prova 2 non è nell’archivio').waitFor(); await tool(page, 'p01-seen').click(); await page.getByText('1/20 · perse 1').waitFor()
    const r = await report(page)
    assert.equal(r.m7.tests.find(t => t.id === 'P01').status, 'FAIL'); assert.equal(r.physical.find(p => p.id === 'P01').status, 'FAIL')
    assert.deepEqual(ctx.errors, []); await ctx.close()
  })
  test('M7-T3 · P02: spazio esaurito (limite simulato: Chromium non applica una quota ridotta), spesa rifiutata in parole e senza traccia; dopo Svuota si registra', limit, async () => {
    const ctx = await phone(), page = await openApp(ctx)
    // 100 MB for the filler; once a block is refused every write of the origin is, until the filler is removed.
    await page.evaluate(() => { let left = 100e6, full = false
      for (const name of ['add', 'put']) { const native = IDBObjectStore.prototype[name]; IDBObjectStore.prototype[name] = function (...args) {
        if (this.name === 'blocchi') { if (args[0].byteLength > left) full = true; else { left -= args[0].byteLength; return native.apply(this, args) } }
        if (full) throw new DOMException('full', 'QuotaExceededError')
        return native.apply(this, args) } }
      const remove = IDBFactory.prototype.deleteDatabase; IDBFactory.prototype.deleteDatabase = function (name) { if (/riempimento/.test(name)) full = false; return remove.call(this, name) } })
    await center(page); await tool(page, 'fill').click(); await page.getByText('Spazio esaurito. Ora prova').waitFor({ timeout: 60000 })
    const p02 = (await report(page)).m7.p02; assert.equal(p02.full, true); assert.equal(p02.refused, 'QuotaExceededError')
    await leave(page); const before = await count(page)
    await confirmExpense(page); await page.locator('.toast').waitFor(); assert.match(await page.locator('.toast').innerText(), /spazio del dispositivo è esaurito. Nulla è stato salvato/)
    assert.equal(await count(page), before)
    await page.locator('.quick [data-action=close]').click(); await center(page); await tool(page, 'empty').click(); await page.getByText('Spazio liberato.').waitFor(); await leave(page)
    await confirmExpense(page); await page.locator('[data-action=undo]').waitFor(); assert.equal(await count(page), before + 1)
    assert.deepEqual(ctx.errors, []); await ctx.close()
  })
  test('M7-T4 · libro da 10.000: verificato, ripristinato dall’app, misurato dal registratore senza cifre del libro', limit, async () => {
    const ctx = await phone(); let page = await openApp(ctx)
    const build = JSON.parse(readFileSync(join(site, 'www/BUILD.json'), 'utf8'))
    for (const size of [10000, 50000]) assert.equal(createHash('sha256').update(readFileSync(join(site, `www/prove-m7/libro-${size}.json`))).digest('hex'), build.files[`prove-m7/libro-${size}.json`])
    assert.ok(!readFileSync(join(site, 'www', APP, 'sw.js'), 'utf8').includes('prove-m7'), 'never precached')
    await center(page); await tool(page, 'rec-start').click(); await tool(page, 'book', 10000).click(); await page.getByText('Libro pronto').waitFor(); await leave(page)
    await tab(page, 'more'); await page.getByRole('button', { name: 'Sicurezza dei dati' }).click()
    const long = { timeout: 90000 }
    await page.getByRole('button', { name: 'Anteprima del ripristino' }).click(long); await page.getByRole('button', { name: 'Prepara ripristino' }).click(long)
    await page.getByRole('button', { name: 'Attiva copia preparata' }).click(long); await page.getByText('Copia attivata', { exact: false }).waitFor(long)
    await page.close(); page = await openApp(ctx)
    await page.locator('.home-links [data-action=movements]').click(); await page.waitForSelector('[data-action^=history-]'); await tab(page, 'home'); await page.waitForSelector('.home-links')
    await confirmExpense(page); await page.locator('[data-action=undo]').waitFor(); await page.locator('[data-action=close]').click()
    await center(page); await shot(page, 'm7-registratore')
    const { recorder } = (await report(page)).m7, large = recorder.rows.filter(r => r.movements >= 10000)
    for (const name of ['avvio', 'movements', 'confirm', 'barra home']) assert.ok(large.some(r => r.name === name), name + ' ' + JSON.stringify(recorder.rows.map(r => [r.movements, r.name])))
    assert.ok(large.find(r => r.name === 'confirm').medianMs > 200); assert.deepEqual(recorder.at10k.silent, [])
    assert.deepEqual(recorder.interrupted, [])
    const words = await page.evaluate(() => { const out = []; JSON.parse(localStorage.getItem('wealth-os-qa-m7-v1'), (k, v) => { out.push(k); if (typeof v === 'string') out.push(v); return v }); return out })
    assert.deepEqual(words.filter(w => /€|\d,\d{2}/.test(w)), [], 'times and names of commands only')
    assert.deepEqual(ctx.errors, []); await ctx.close()
  })
  test('M7-T5 · un’operazione interrotta dalla chiusura è dichiarata, non dimenticata', limit, async () => {
    const ctx = await phone(); let page = await openApp(ctx); await center(page); await tool(page, 'rec-start').click(); await leave(page)
    await page.evaluate(name => { void navigator.locks.request(name, { mode: 'exclusive' }, () => new Promise(() => {})) }, 'wealth-os-scrittura:' + DB)
    await confirmExpense(page); await page.locator('#working').waitFor(); await page.close()
    page = await openApp(ctx); assert.deepEqual((await report(page)).m7.recorder.interrupted.map(x => x.name), ['confirm'])
    await ctx.close()
  })
  test('M7-T6 · guasto di prova: chiede conferma, il libro non si apre, si recupera dalla copia scaricata', limit, async () => {
    const ctx = await phone(), page = await openApp(ctx)
    const worth = await page.locator('.worth .display').innerText()
    await tab(page, 'more'); await page.getByRole('button', { name: 'Backup e ripristino' }).click(); await page.getByRole('button', { name: 'Prepara copia' }).click()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Scarica copia di prova' }).click()]), file = join(site, 'copia.json'); await download.saveAs(file)
    await tab(page, 'home'); await center(page); await tool(page, 'fault').click(); await page.getByText('Hai scaricato una copia?').waitFor()
    await tool(page, 'fault-no').click(); await tool(page, 'fault-yes').waitFor({ state: 'detached' })
    await tool(page, 'fault').click(); await tool(page, 'fault-yes').click(); await page.getByText('Il libro non si apre').waitFor()
    await page.locator('[data-field=recovery-file]').setInputFiles(file); await page.locator('[data-action=recovery-preview]').click(); await page.locator('[data-action=recovery-confirm]').click()
    await page.waitForSelector('.home-links'); assert.equal(await page.locator('.worth .display').innerText(), worth)
    await tab(page, 'more'); await page.getByRole('button', { name: 'Sicurezza dei dati' }).click(); await page.locator('[data-aside]').waitFor()
    assert.deepEqual(ctx.errors, []); await ctx.close()
  })
})
test('M7-T7 · guida e checklist corrispondono alle prove del QA Center; nessun esito prima di eseguirle', () => {
  for (const [name, text] of Object.entries(documents())) assert.equal(readFileSync(join(root, 'docs/v5/phase07', name), 'utf8'), text, name + ': node scripts/m7-docs.mjs')
  const checklist = documents()['M7-CHECKLIST.md']
  for (const t of TESTS) assert.ok(checklist.includes(`| ${t.id} |`), t.id)
  assert.doesNotMatch(checklist.replace(/PASS \/ FAIL \/ BLOCKED/g, ''), /\| (PASS|FAIL) \|/)
})
