// The guide of the physical tests followed by hand on the official ZIPs, in Chromium: M7-01, M7-02 (C03), M7-04, M7-16.
// It proves that the steps can be followed as written, not that they pass on an iPhone. env: V3_QA, STATIC_QA (extracted ZIPs).
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { types } from '../../../app/p07.helpers.mjs'

const { V3_QA, STATIC_QA } = process.env, SCOPE = '/wealth-os/app-p06-qa/'
const version = root => JSON.parse(readFileSync(join(root, 'BUILD.json'), 'utf8')).version
test('Guida M7: installazione, aggiornamento con importo digitato, copia e ripristino, rollback e ritorno', { timeout: 150000 }, async () => {
  let dir = V3_QA
  const server = createServer((q, s) => { const p = new URL(q.url, 'http://x').pathname; try { const b = readFileSync(join(dir, p.endsWith('/') ? p + 'index.html' : p)); s.writeHead(200, { 'content-type': types[extname(p)] ?? (extname(p) ? 'application/octet-stream' : 'text/html'), 'cache-control': 'no-cache' }); s.end(b) } catch { s.writeHead(404); s.end() } })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const browser = await chromium.launch(), url = `http://127.0.0.1:${server.address().port}${SCOPE}`, errors = []
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true })
    let page
    const open = async () => { await page?.close(); page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message)); await page.goto(url); await page.waitForSelector('.home-links', { timeout: 60000 }) }
    const button = name => page.getByRole('button', { name })
    const tab = id => page.locator(`nav [data-tab=${id}]`).click()
    const type = async digit => { await page.locator('[data-action=quick]').first().click(); await page.locator(`[data-key="${digit}"]`).click() }
    const record = async () => { await page.locator('[data-action=confirm]').click(); await page.locator('[data-action=undo]').waitFor(); await page.locator('[data-action=close]').first().click(); await page.waitForSelector('.home-links') }
    const worth = async () => { await tab('home'); return page.locator('.worth .display').innerText() }
    const running = () => page.evaluate(() => window.WEALTH_QA.version)
    const cents = text => Number(text.replace(/[^\d]/g, ''))
    const update = async to => { await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update())); await page.getByText('Aggiornamento pronto').waitFor({ timeout: 40000 })
      await page.locator('#update button').click(); await page.waitForFunction(v => window.WEALTH_QA?.version === v && document.querySelector('.home-links'), version(to), { timeout: 40000 }) }
    // M7-01
    await open(); await page.waitForFunction(() => navigator.serviceWorker.controller); await open()
    assert.equal(await running(), version(V3_QA)); const start = cents(await worth())
    await type(1); await record(); assert.equal(start - cents(await worth()), 100, 'one euro, as the guide says')
    await tab('more'); await button('QA Center').click(); await button('Prepara C03').click(); await page.getByText('IN ATTESA', { exact: true }).waitFor()
    // M7-02
    dir = STATIC_QA; await open(); await type(2)
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()))
    await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(r => Boolean(r.waiting)), null, { timeout: 40000 }); await page.waitForTimeout(2000)
    assert.equal(await page.locator('[data-action=confirm]').count(), 1, 'the amount being typed is not interrupted')
    await record(); await update(STATIC_QA)
    assert.equal(start - cents(await worth()), 300)
    await open(); await tab('more'); await button('QA Center').click(); await page.waitForSelector('[data-m7=tools]')
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wealth-os-qa-center-checkpoints-v1')).C03.status === 'PASS', null, { timeout: 20000 })
    await page.locator('[data-qa=close]').click()
    // M7-04
    await tab('more'); await button('Sicurezza dei dati').click(); await button('Backup e ripristino').click(); await button('Prepara copia').click()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Scarica copia di prova' }).click()]), file = join(mkdtempSync(join(tmpdir(), 'walk-')), 'copia.json'); await download.saveAs(file)
    await tab('home'); await type(6); await record(); assert.equal(start - cents(await worth()), 900)
    await tab('more'); await button('Backup e ripristino').click(); await page.locator('input[type=file]').setInputFiles(file); await button('Mostra anteprima ripristino').click()
    await button('Prepara ripristino').waitFor(); assert.match(await page.locator('[data-restore]').innerText(), /6,00/, 'the later expense is listed before any confirmation')
    await button('Prepara ripristino').click(); await button('Attiva copia preparata').click(); await page.getByText('Copia attivata').first().waitFor()
    assert.equal(start - cents(await worth()), 300)
    // M7-16
    await type(8); await record(); dir = V3_QA; await update(V3_QA); assert.equal(start - cents(await worth()), 1100)
    await type(9); await record(); dir = STATIC_QA; await update(STATIC_QA); assert.equal(start - cents(await worth()), 2000)
    assert.deepEqual(errors, [])
  } finally { await browser.close(); server.close() }
})
