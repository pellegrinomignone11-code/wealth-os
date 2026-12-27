// The app of the M0 commit (83571c1) built with --qa --phase06 and only __QA_BUILD__ = false, so that its restore screen
// takes any file: an Archive 2 must be refused by the previous engine, with IndexedDB unchanged. Control: the same screen
// accepts its own format (envelope 4 of the same book). env: M0_OPEN (built dir), CORPUS
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
const { M0_OPEN, CORPUS } = process.env
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
const dump = page => page.evaluate(() => new Promise(ok => { const r = indexedDB.open('wealth-os-p06-qa'); r.onsuccess = () => { const db = r.result, names = [...db.objectStoreNames], tx = db.transaction(names), q = names.map(n => tx.objectStore(n).getAll())
  tx.oncomplete = () => { const v = db.version; db.close(); ok(JSON.stringify([v, names, q.map(x => x.result)])) } } }))
test('previous build: Archive 2 refused atomically, envelope 4 accepted (control)', { timeout: 60000 }, async () => {
  const server = createServer((q, s) => { const p = new URL(q.url, 'http://x/').pathname; try { const b = readFileSync(join(M0_OPEN, p.endsWith('/') ? p + 'index.html' : p)); s.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }); s.end(b) } catch { s.writeHead(404); s.end() } })
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const browser = await chromium.launch()
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.clock.setFixedTime(new Date('2026-12-24T10:30:00+01:00')); const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForSelector('.home-links, [data-action=legacy-ok]')
    await page.locator('nav [data-tab=more]').click(); await page.getByRole('button', { name: 'Backup e ripristino' }).click()
    const before = await dump(page)
    const pick = async name => { await page.locator('input[type=file]').setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: readFileSync(join(CORPUS, name)) }); await page.getByRole('button', { name: 'Mostra anteprima ripristino' }).click() }
    await pick('demo-phase06.archive.json')
    await page.locator('#feedback').filter({ hasText: /\S/ }).waitFor()
    console.log('Archive 2 in the previous build:', await page.locator('#feedback').innerText())
    assert.equal(await page.locator('[data-restore]').count(), 0); assert.equal(await dump(page), before)
    await pick('demo-phase06.envelope.json')
    await page.getByRole('button', { name: 'Prepara ripristino' }).waitFor(); console.log('control: envelope 4 previewed')
  } finally { await browser.close(); server.close() }
})
