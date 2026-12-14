// UF: deterministic visual comparison of the approved screens. The unified app (QA build, demo book) must draw Home,
// Quick Entry · Spesa and Quick Entry · Entrata pixel for pixel as the approved prototype (404640f, "Spesa · Entrata").
// Both builds run in the same browser at the same frozen instant, so the synthetic book and the suggestions are equal.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { execFileSync, execSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const APPROVED = '404640f32d29000830c36a81f63e25ee1c593b12'
const here = fileURLToPath(new URL('.', import.meta.url))
const repo = join(here, '..')
const shots = process.env.WEALTH_UNIFIED_SCREENSHOTS
const current = mkdtempSync(join(tmpdir(), 'visual-app-'))
execFileSync(process.execPath, [join(here, 'build.mjs'), current, '--qa'], { stdio: 'ignore' })
const source = mkdtempSync(join(tmpdir(), 'visual-approved-'))
execSync(`git -C "${repo}" archive ${APPROVED} | tar -x -C "${source}"`)
symlinkSync(join(repo, 'node_modules'), join(source, 'node_modules'))
const approved = join(source, 'out')
execFileSync(process.execPath, [join(source, 'prototypes/experience/build.mjs'), approved], { stdio: 'ignore' })

const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' }
const serve = dir => createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  try { res.writeHead(200, { 'content-type': types[extname(path) || '.html'] }); res.end(readFileSync(join(dir, path === '/' ? 'index.html' : path))) }
  catch { res.writeHead(404); res.end() }
})
const servers = [], origins = {}
let browser
before(async () => {
  for (const [name, dir] of [['approved', approved], ['current', current]]) {
    const server = serve(dir); servers.push(server)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    origins[name] = `http://127.0.0.1:${server.address().port}/`
  }
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); for (const server of servers) server.close() })

const INSTANT = new Date('2026-12-10T10:30:00+01:00') // a weekday morning: suggestions of the demo book are stable
async function screens(origin) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.setFixedTime(INSTANT)
  await page.goto(origin)
  await page.waitForSelector('.worth', { timeout: 120000 })
  await page.evaluate(() => document.fonts.ready)
  const out = { home: await page.screenshot({ animations: 'disabled' }) }
  // Home's sections that D50 does not touch; "Da verificare" (second block) is read as text.
  for (const [name, selector] of [['home-masthead', '.masthead'], ['home-hero', '.hero'], ['home-prudent', 'section.block >> nth=0'],
    ['home-nav', 'nav']]) out[name] = await page.locator(selector).screenshot({ animations: 'disabled',
    style: name === 'home-nav' ? '' : 'nav { visibility: hidden }' })
  out.tasks = (await page.locator('section.block >> nth=1').innerText()).replace(/\s+/g, ' ')
  // The month section, at the same position in both: the tasks block (D50 text, other height) set aside for this shot.
  await page.locator('section.block >> nth=1').evaluate(block => { block.style.display = 'none' })
  out['home-month'] = await page.locator('section.block >> nth=2').screenshot({ animations: 'disabled', style: 'nav { visibility: hidden }' })
  await page.locator('section.block >> nth=1').evaluate(block => { block.style.display = '' })
  await page.evaluate(() => scrollTo(0, 0))
  await page.click('[data-action=quick]')
  await page.waitForSelector('.quick[role=dialog]')
  out.quick = await page.screenshot({ animations: 'disabled' })
  await page.getByRole('radio', { name: 'Entrata' }).click()
  await page.waitForSelector('.quick[aria-label="Nuova entrata"]')
  out.income = await page.screenshot({ animations: 'disabled' })
  // Entrata's frame, independent of the book's history: selector, account and date, keypad.
  for (const [name, selector] of [['income-mode', '.mode'], ['income-meta', '.meta'], ['income-keypad', '.keypad']])
    out[name] = await page.locator('.quick ' + selector).screenshot({ animations: 'disabled' })
  out.incomeMerchant = await page.locator('.quick .merchant-name').innerText()
  await ctx.close()
  return { out, errors }
}

async function differentPixels(a, b) {
  const page = await browser.newPage()
  try {
    return await page.evaluate(async ([a, b]) => {
      const load = async base64 => { const image = new Image(); image.src = 'data:image/png;base64,' + base64; await image.decode(); return image }
      const [x, y] = await Promise.all([load(a), load(b)])
      if (x.width !== y.width || x.height !== y.height) return `size ${x.width}x${x.height} vs ${y.width}x${y.height}`
      const pixels = image => { const c = new OffscreenCanvas(image.width, image.height).getContext('2d'); c.drawImage(image, 0, 0); return c.getImageData(0, 0, image.width, image.height).data }
      const [p, q] = [pixels(x), pixels(y)]
      let count = 0
      for (let i = 0; i < p.length; i += 4) if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2]) count++
      return count
    }, [a.toString('base64'), b.toString('base64')])
  } finally { await page.close() }
}

test('schermate approvate: Quick Entry Spesa identica al prototipo approvato (404640f); Home ed Entrata con le stesse sezioni, contenuti D49/D50', { timeout: 300000 }, async () => {
  const reference = await screens(origins.approved)
  const unified = await screens(origins.current)
  assert.deepEqual(unified.errors, [])
  // D49 changes what Entrata proposes on the demo book, not how it looks: the approved prototype only learned from
  // movements typed in Quick Entry (prefix qe-/m-), so the demo salary never became a suggestion; the unified rule
  // learns from every income of the book. Same frame pixel for pixel; the proposal is the salary.
  assert.equal(reference.out.incomeMerchant, 'Scegli la provenienza')
  assert.equal(unified.out.incomeMerchant, 'Stipendio Studio Rossi')
  // D50: holds are shown by card, amount and expiry (the hold command carries no merchant), no longer by a merchant
  // label kept in interface preferences.
  assert.match(reference.out.tasks, /Q8 · preautorizzazione/)
  assert.match(unified.out.tasks, /Debito •• 4821 · preautorizzazione Forse già pagata · scade il \d+ \w+\.? 100,00 €/)
  assert.doesNotMatch(unified.out.tasks, /Q8|Hotel Bellavista/)
  for (const name of ['home-masthead', 'home-hero', 'home-prudent', 'home-month', 'home-nav', 'quick', 'income-mode', 'income-meta', 'income-keypad']) {
    if (shots) {
      writeFileSync(join(shots, `${name}-approved.png`), reference.out[name])
      writeFileSync(join(shots, `${name}-unified.png`), unified.out[name])
      writeFileSync(join(shots, 'income-approved.png'), reference.out.income)
      writeFileSync(join(shots, 'income-unified.png'), unified.out.income)
    }
    assert.equal(await differentPixels(reference.out[name], unified.out[name]), 0, name + ' differs from the approved screen')
  }
})
