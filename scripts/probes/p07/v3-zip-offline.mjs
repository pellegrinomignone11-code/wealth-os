// Official ZIPs on one origin: V2 (f8300a2) → V3, then offline: the page and the book worker come from the cache; the
// verified copy and its restore work without a network. Synthetic data only.
// env: V2_QA, STATIC_QA (extracted ZIPs)
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { DB, dump, more, rows, types } from '../../../app/p07.helpers.mjs'

const { V2_QA, STATIC_QA } = process.env, SCOPE = '/wealth-os/app-p06-qa/'
const version = root => JSON.parse(readFileSync(join(root, 'BUILD.json'), 'utf8')).version
test('V2 ZIP → V3 ZIP, offline: worker dalla cache, copia verificata e ripristino', { timeout: 100000 }, async () => {
  let dir = V2_QA
  const server = createServer((q, s) => { const p = new URL(q.url, 'http://127.0.0.1').pathname; try { const b = readFileSync(join(dir, p.endsWith('/') ? p + 'index.html' : p)); s.writeHead(200, { 'content-type': types[extname(p)] ?? (p.endsWith('/') ? 'text/html' : 'application/octet-stream'), 'cache-control': 'no-store' }); s.end(b) } catch { s.writeHead(404); s.end() } })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const browser = await chromium.launch(), url = `http://127.0.0.1:${server.address().port}${SCOPE}`
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.clock.setFixedTime(new Date('2026-12-20T10:30:00+01:00'))
    const errors = []; let page
    const open = async () => { page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); await page.goto(url); await page.waitForSelector('.home-links', { timeout: 60000 }) }
    await open(); await page.waitForFunction(() => navigator.serviceWorker.controller)
    const book = await dump(page, DB)
    dir = STATIC_QA
    for (let i = 0; i < 10 && await page.evaluate(() => WEALTH_QA.version) !== version(STATIC_QA); i++) {
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r?.update())).catch(() => {}); await page.waitForTimeout(700); await page.close(); await open()
    }
    assert.equal(await page.evaluate(() => WEALTH_QA.version), version(STATIC_QA)); assert.equal(await dump(page, DB), book)
    await new Promise(r => { server.close(r); server.closeAllConnections() }); await ctx.setOffline(true)
    await page.close(); await open()
    await more(page, 'Backup e ripristino'); await page.getByRole('button', { name: 'Prepara copia' }).first().click(); await page.getByRole('link', { name: 'Scarica copia di prova' }).waitFor()
    assert.equal(page.workers().length, 1, 'the worker of this build, from the cache')
    const raw = await page.getByRole('link', { name: 'Scarica copia di prova' }).evaluate(async a => (await fetch(a.href)).text())
    await page.locator('input[type=file]').setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
    await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click(); await page.getByRole('button', { name: 'Prepara ripristino' }).click(); await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
    await page.waitForFunction(async name => { const db = await new Promise(ok => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result) }); const n = await new Promise(ok => { const r = db.transaction('control').objectStore('control').get('active'); r.onsuccess = () => ok(r.result.generation) }); db.close(); return n > 1 }, DB)
    assert.equal((await rows(page, 'books')).length, 2); assert.deepEqual((await rows(page, 'control'))[0].unverified ?? [], [])
    assert.deepEqual(errors, [])
  } finally { await browser.close(); server.close() }
})
