// Official QA ZIPs, same origin: in the M0 ZIP (83571c1) the QA screen takes only copies prepared in the session, so the
// file is stopped by that guard (NOT evidence about the format: see v1-previous-build.mjs). Replaced by the V1 closure
// ZIP the book is unchanged; then, offline: verified copy, restore, reopening. Synthetic data only.
// env: M0_QA, STATIC_QA (extracted ZIPs), CORPUS (engine/compat/corpus/p07), VERSION (short commit)
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
const { M0_QA, STATIC_QA, CORPUS, VERSION } = process.env
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const dump = page => page.evaluate(() => new Promise(ok => { const r = indexedDB.open('wealth-os-p06-qa'); r.onsuccess = () => { const db = r.result, names = [...db.objectStoreNames], tx = db.transaction(names), q = names.map(n => tx.objectStore(n).getAll())
  tx.oncomplete = () => { const v = db.version; db.close(); ok(JSON.stringify([v, names, q.map(x => x.result)])) } } }))
test('M0 ZIP → V1 ZIP, same origin, same book; backup and restore offline', { timeout: 150000 }, async () => {
  let dir = M0_QA; const outside = []
  const server = createServer((q, s) => { const p = new URL(q.url, 'http://x/').pathname; try { const b = readFileSync(join(dir, p.endsWith('/') ? p + 'index.html' : p)); s.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); s.end(b) } catch { s.writeHead(404); s.end() } })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${server.address().port}`, url = origin + '/wealth-os/app-p06-qa/', browser = await chromium.launch()
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.clock.setFixedTime(new Date('2026-12-20T10:30:00+01:00'))
    const page = await ctx.newPage(), errors = []
    page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
    const ready = () => page.waitForSelector('.home-links', { timeout: 60000 })
    const backup = async () => { await page.locator('nav [data-tab=more]').click(); await page.getByRole('button', { name: 'Backup e ripristino' }).click(); await page.locator('input[type=file]').waitFor() }
    const pick = async raw => { await page.locator('input[type=file]').setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(raw) }); await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click() }
    await page.goto(url); await ready(); await page.waitForFunction(() => navigator.serviceWorker.controller)
    const before = await dump(page)
    await backup(); await pick(readFileSync(join(CORPUS, 'demo-phase06.archive.json'), 'utf8'))
    await page.locator('#feedback').filter({ hasText: /\S/ }).waitFor()
    console.log('M0 QA screen (session guard):', await page.locator('#feedback').innerText())
    assert.equal(await page.locator('[data-restore]').count(), 0)
    assert.equal(await dump(page), before, 'nothing written')
    dir = STATIC_QA
    const active = async () => (await page.evaluate(() => caches.keys())).some(c => c.endsWith(VERSION))
    for (let k = 0; k < 8 && !(await active() && await page.evaluate(v => document.documentElement.outerHTML.includes(v), VERSION)); k++) {
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update().catch(() => {}) }); await page.waitForTimeout(700); await page.goto(url); await ready()
      const b = page.locator('[data-action*=update], [data-action*=reload]').first(); if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(700); await ready() }
    }
    assert.ok(await active(), 'V1 cache active')
    assert.equal(await dump(page), before, 'every store identical after the update')
    await ctx.setOffline(true); server.closeAllConnections(); await page.reload(); await ready()
    await backup(); await page.getByRole('button', { name: 'Prepara copia' }).click()
    const link = page.getByRole('link', { name: 'Scarica copia di prova' }); await link.waitFor()
    const raw = await link.evaluate(async a => (await fetch(a.href)).text())
    await pick(raw); await page.getByRole('button', { name: 'Prepara ripristino' }).click(); await page.getByRole('button', { name: 'Attiva copia preparata' }).click()
    await page.getByText('Copia attivata. I dati precedenti sono conservati.').waitFor()
    await page.reload(); await ready(); await backup(); await page.getByRole('button', { name: 'Prepara copia' }).click(); await link.waitFor()
    assert.equal(await link.evaluate(async a => (await fetch(a.href)).text()), raw)
    assert.deepEqual([errors, outside], [[], []]); console.log('offline: copia verificata, ripristino e riapertura, byte identici')
  } finally { await browser.close(); server.close() }
})
