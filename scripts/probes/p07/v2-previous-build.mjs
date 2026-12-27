// Official ZIPs on one origin: V1 (a6029a6) → V2 → V1. The book of the demo is the same in every store at each step, and
// the number of operations never decreases. A book of a later capability is then refused by V2 without a write.
// env: V1_QA, STATIC_QA (extracted ZIPs). Synthetic data only.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { DB, dump, rows, types } from '../../../app/p07.helpers.mjs'

const { V1_QA, STATIC_QA } = process.env
const SCOPE = '/wealth-os/app-p06-qa/'
test('V1 ZIP → V2 ZIP → V1 ZIP: same origin, same book', { timeout: 100000 }, async () => {
  let dir = V1_QA
  const server = createServer((q, s) => { const p = new URL(q.url, 'http://x').pathname; try { const b = readFileSync(join(dir, p.endsWith('/') ? p + 'index.html' : p)); s.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); s.end(b) } catch { s.writeHead(404); s.end() } })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const browser = await chromium.launch(), url = `http://127.0.0.1:${server.address().port}${SCOPE}`
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.clock.setFixedTime(new Date('2026-12-20T10:30:00+01:00'))
    let page
    const errors = [], open = async () => { page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); await page.goto(url); await page.waitForSelector('.home-links', { timeout: 60000 }) }
    const wanted = root => JSON.parse(readFileSync(join(root, 'BUILD.json'), 'utf8')).version
    const running = () => page.evaluate(() => window.WEALTH_QA.version)
    const change = async root => {
      dir = root
      for (let i = 0; i < 10 && await running() !== wanted(root); i++) {
        await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r?.update())).catch(() => {}); await page.waitForTimeout(700)
        await page.close(); await open() // at the reopening (D147)
      }
      assert.equal(await running(), wanted(root))
    }
    await open(); await page.waitForFunction(() => navigator.serviceWorker.controller)
    const book = await dump(page, DB), operations = (await rows(page, 'audit')).length
    await change(STATIC_QA); assert.equal(await dump(page, DB), book, 'V1 → V2')
    await change(V1_QA); assert.equal(await dump(page, DB), book, 'V2 → V1'); assert.equal((await rows(page, 'audit')).length, operations)
    await change(STATIC_QA)
    await page.evaluate(name => new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => { const db = r.result, tx = db.transaction('books', 'readwrite'), s = tx.objectStore('books'), all = s.getAll()
      all.onsuccess = () => { const b = all.result.find(x => x.status === 'active'); s.put({ ...b, capabilities: [...b.capabilities, 'p08-futura'] }) }; tx.oncomplete = () => { db.close(); ok() }; tx.onabort = () => no(tx.error) } }), DB)
    const newer = await dump(page, DB)
    await page.reload(); await page.getByText('BOOK_FROM_NEWER_RELEASE', { exact: false }).waitFor()
    assert.equal(await dump(page, DB), newer, 'refused atomically')
    assert.deepEqual(errors, [])
    console.log('operazioni:', operations, '· invariate in ogni passaggio')
  } finally { await browser.close(); server.close() }
})
