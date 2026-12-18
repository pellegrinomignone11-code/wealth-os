// Shared harness of the Phase 03 browser tests: builds the Phase 03 QA bundle once per file, serves it, opens an iPhone-
// sized Chromium page on a fixed clock. Chromium is not Safari: these runs never stand for an iPhone certification.
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('.', import.meta.url))
const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp' }
export async function harness(prefix, flag = '--phase03') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  execFileSync(process.execPath, [join(here, 'build.mjs'), dir, '--qa', flag], { stdio: 'ignore' })
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://127.0.0.1/').pathname
    try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }); res.end(readFileSync(join(dir, p === '/' ? 'index.html' : p))) }
    catch { res.writeHead(404); res.end() } })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}/`
  const browser = await chromium.launch()
  return { dir, origin, browser, close: async () => { await browser.close(); server.close() } }
}
export async function open(h, date = '2026-12-10T10:30:00+01:00') {
  const ctx = await h.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await ctx.clock.setFixedTime(new Date(date))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && process.env.P03_DEBUG) console.log('[page]', m.text()) })
  await page.goto(h.origin)
  await page.waitForSelector('.home-links', { timeout: 120000 })
  return { ctx, page, errors }
}
export const text = async (page, sel = 'main') => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ')
export const settle = page => page.waitForFunction(() => globalThis.wealthIdle?.() !== false, null, { timeout: 1500 }).catch(() => {}).then(() => page.waitForTimeout(120))
// A tap waits for the app to redraw (or 8 s when nothing changes), then for the app to be idle.
export async function tap(page, selector, options) {
  const before = await page.evaluate(() => document.querySelector('#app').innerHTML)
  await page.locator(selector, options).first().click()
  await page.waitForFunction(b => document.querySelector('#app').innerHTML !== b, before, { timeout: 8000 }).catch(() => {})
  await settle(page)
}
// A real screenshot of the whole screen: the viewport grows to the content so the navigation stays at the bottom.
export async function shot(page, name) {
  const dir = process.env.P03_SHOTS
  if (!dir) return
  const height = await page.evaluate(() => Math.max(844, document.documentElement.scrollHeight))
  await page.setViewportSize({ width: 390, height: Math.min(height, 2600) })
  await page.waitForTimeout(150)
  await page.screenshot({ path: join(dir, name + '.png') })
  await page.setViewportSize({ width: 390, height: 844 })
}
export const homeFigures = async page => { await page.locator('nav [data-tab="home"]').click(); await page.waitForSelector('.home-links'); return text(page, '.hero') }
// Layout: nothing of a Phase 03 page lies under the bottom navigation when scrolled to the end.
export async function clearOfNavigation(page) {
  return page.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight)
    const nav = document.querySelector('nav'), main = document.querySelector('main')
    if (!nav || !main) return true
    const last = [...main.querySelectorAll('button, p, .ed-rows, section')].filter(el => el.offsetParent).at(-1)
    return !last || last.getBoundingClientRect().bottom <= nav.getBoundingClientRect().top + 1
  })
}
