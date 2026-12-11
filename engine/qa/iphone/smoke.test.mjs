import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const HOME = '/wealth-os/phase01/'
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' }

async function withPackage(run) {
  const stage = await mkdtemp(join(tmpdir(), 'wealth-iphone-harness-'))
  let server, browser
  try {
    const zip = join(stage, 'package.zip')
    execFileSync('python3', ['engine/qa/iphone/build.py', zip])
    execFileSync('unzip', ['-q', zip, '-d', stage])
    const options = { worker: null, broken: null, requests: [] }
    server = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost')
      options.requests.push(url.pathname)
      const redirect = {
        [HOME + 'index.html']: HOME, [HOME.slice(0, -1)]: HOME,
        '/wealth-os/qa-recovery.html': '/wealth-os/qa-recovery'
      }[url.pathname]
      if (redirect) {
        res.writeHead(308, { location: redirect })
        res.end()
        return
      }
      const pathname = url.pathname.endsWith('/') ? url.pathname + 'index.html' :
        url.pathname === '/wealth-os/qa-recovery' ? url.pathname + '.html' : url.pathname
      try {
        res.setHeader('content-type', MIME[extname(pathname)] ?? 'application/octet-stream')
        res.setHeader('cache-control', 'no-store')
        const bytes = pathname === HOME + 'sw.js' && options.worker ? options.worker : await readFile(join(stage, pathname))
        res.end(pathname === options.broken ? Buffer.concat([bytes, Buffer.from('INVALID')]) : bytes)
      } catch {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const origin = 'http://127.0.0.1:' + server.address().port
    browser = await chromium.launch()
    await run({ browser, origin, stage, options })
  } finally {
    await browser?.close()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(stage, { recursive: true, force: true })
  }
}

test('ZIP statico su Chromium: casi nativi, Files, schede concorrenti e offline', { timeout: 90000 }, async () => {
  await withPackage(async ({ browser, origin, stage, options }) => {
    const url = origin + HOME
    const ctx = await browser.newContext()
    const a = await ctx.newPage()
    const check = async (id, status, page = a) => {
      const target = page.locator('#' + id + ' strong')
      await target.filter({ hasText: new RegExp('^' + status + '$') }).waitFor({ timeout: 10000 }).catch(async error => {
        throw new Error(id + ' ' + await page.locator('#' + id + ' output').innerText(), { cause: error })
      })
      await page.locator('#' + id + ' progress').waitFor({ state: 'hidden' })
    }
    const click = (id, label = 'Avvia test', page = a) => page.locator('#' + id).getByRole('button', { name: label, exact: true }).click()
    await a.goto(url)
    assert.equal(await a.locator('article').count(), 18)
    await a.waitForFunction(() => navigator.serviceWorker.controller)
    for (const id of ['QA01', 'QA02', 'QA03', 'QA04', 'QA09', 'QA10', 'QA11', 'QA13', 'QA15', 'QA16']) {
      await click(id)
      await check(id, 'PASS')
    }
    await click('QA18', 'Prova rollback con guasto simulato')
    await check('QA18', 'PASS')
    await click('QA06')
    await check('QA06', 'BLOCKED')
    await click('QA12', 'Genera backup')
    const attachment = a.locator('#QA12 a[download]')
    const [download] = await Promise.all([a.waitForEvent('download'), attachment.click()])
    const backup = join(stage, 'synthetic.json')
    await download.saveAs(backup)
    await a.locator('#QA12 input').setInputFiles(backup)
    a.once('dialog', dialog => dialog.accept())
    await click('QA12', 'Anteprima e ripristina')
    await check('QA12', 'PASS')
    await click('QA08', 'Prepara A')
    await a.locator('#QA08 output').getByText(/Lascia aperta/).waitFor()
    const b = await ctx.newPage()
    await b.goto(url)
    await click('QA08', 'Scrivi in B', b)
    await b.locator('#QA08 output').getByText(/Scrittura B confermata/).waitFor()
    await click('QA08', 'Verifica A')
    await check('QA08', 'PASS')
    await b.close()
    await click('QA05')
    await a.locator('#QA05 output').getByText(/Chiudi questa/).waitFor()
    await click('QA14')
    await a.locator('#QA14 output').getByText(/Chiudi la/).waitFor()
    await click('QA07')
    await a.locator('#QA07 output').getByText(/Disattiva Wi-Fi/).waitFor()
    await ctx.setOffline(true)
    await a.reload()
    for (const id of ['QA05', 'QA14', 'QA07']) {
      await click(id)
      await check(id, 'PASS')
    }
    await a.getByRole('button', { name: 'Esporta report JSON' }).click()
    const [report] = await Promise.all([a.waitForEvent('download'), a.getByRole('link', { name: /Scarica Wealth-OS/ }).click()])
    const reportPath = join(stage, 'qa.json')
    await report.saveAs(reportPath)
    assert.equal(Object.keys(JSON.parse(await readFile(reportPath)).cases).length, 18)
    a.once('dialog', dialog => dialog.accept())
    await a.getByRole('button', { name: 'Azzera dati sintetici QA' }).click()
    await a.getByText('0/18 avviati', { exact: false }).waitFor()
    assert.equal(options.requests.includes(HOME + 'index.html'), false, 'Il precache non deve richiedere index.html')
    const alias = await a.goto(url + 'index.html')
    assert.equal(alias.status(), 200)
    assert.equal(alias.fromServiceWorker(), true)
    assert.equal(await a.locator('article').count(), 18)
  })
})

test('Cloudflare 308: RC1 conserva redirected=true, RC2 recupera dal worker precedente', { timeout: 60000 }, async () => {
  await withPackage(async ({ browser, origin, stage, options }) => {
    const html = await readFile(join(stage, HOME, 'index.html'))
    const fingerprint = createHash('sha256').update(html).digest('hex')
    const legacy = execFileSync('git', ['show', '2b5e2069823a99d6e245e0ba57c6298759bec756:engine/qa/iphone/worker.js'])
    options.worker = Buffer.concat([Buffer.from(
      'const CACHE = "wealth-v5-core-qa-rc1-regression"\n' +
      'const FILES = ' + JSON.stringify({ [HOME + 'index.html']: fingerprint }) + '\n'
    ), legacy])

    const context = await browser.newContext()
    const page = await context.newPage()
    const url = origin + HOME
    const redirect = await context.request.get(url + 'index.html', { maxRedirects: 0 })
    assert.equal(redirect.status(), 308)
    assert.equal(redirect.headers().location, HOME)
    await page.goto(url)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    const rc1 = await page.evaluate(async () => {
      const response = await (await caches.open('wealth-v5-core-qa-rc1-regression')).match('./index.html')
      localStorage.setItem('wealth-v5-core-qa:recovery-check', 'synthetic')
      return { redirected: response.redirected, url: response.url }
    })
    assert.deepEqual(rc1, { redirected: true, url })
    // Safari refuses this cached response. Chromium may accept it; inspect the response flag above.
    options.worker = null
    await page.goto(origin + '/wealth-os/qa-recovery.html')
    assert.equal(new URL(page.url()).pathname, '/wealth-os/qa-recovery')
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null)
    await page.getByRole('button', { name: 'Aggiorna il worker QA' }).click()
    // Known flaky (FLAKY-001): on failure, record what the page and the worker were doing.
    try { await page.getByText('Worker RC2 attivo.', { exact: false }).waitFor() } catch (error) {
      const state = await page.evaluate(async () => ({
        status: document.querySelector('#status')?.textContent,
        registrations: (await navigator.serviceWorker.getRegistrations()).map(r => ({ scope: r.scope,
          active: r.active?.state, waiting: r.waiting?.state, installing: r.installing?.state }))
      })).catch(failure => ({ evaluate: String(failure) }))
      error.message += '\nFLAKY-001 diagnostics: ' + JSON.stringify({ ...state, lastRequests: options.requests.slice(-15) })
      throw error
    }
    await page.getByRole('link', { name: 'Apri V5 CORE QA' }).click()
    await page.waitForURL(url)
    assert.equal(await page.locator('article').count(), 18)
    const rc2 = await page.evaluate(async () => {
      const names = await caches.keys()
      const qa = names.filter(name => name.startsWith('wealth-v5-core-qa-'))
      const response = await (await caches.open(qa[0])).match('./')
      return { qa, redirected: response.redirected, url: response.url,
        sentinel: localStorage.getItem('wealth-v5-core-qa:recovery-check') }
    })
    assert.equal(rc2.qa.length, 1)
    assert.notEqual(rc2.qa[0], 'wealth-v5-core-qa-rc1-regression')
    assert.equal(rc2.redirected, false)
    assert.equal(rc2.url, url)
    assert.equal(rc2.sentinel, 'synthetic')
    await context.setOffline(true)
    const response = await page.reload()
    assert.equal(response.status(), 200)
    assert.equal(response.fromServiceWorker(), true)
    assert.equal(await page.locator('article').count(), 18)
  })
})

test('Un asset alterato impedisce attivazione e pubblicazione della cache RC2', { timeout: 30000 }, async () => {
  await withPackage(async ({ browser, origin, options }) => {
    options.broken = HOME + 'qa.css'
    const page = await browser.newPage()
    await page.goto(origin + '/wealth-os/qa-recovery')
    const result = await page.evaluate(async home => {
      const registration = await navigator.serviceWorker.register(home + 'sw.js')
      const worker = registration.installing
      if (worker && worker.state !== 'redundant') await new Promise(resolve => {
        worker.addEventListener('statechange', () => {
          if (['redundant', 'activated', 'installed'].includes(worker.state)) resolve()
        })
      })
      return { state: worker?.state, active: registration.active !== null,
        cache: (await caches.keys()).some(name => name.startsWith('wealth-v5-core-qa-')) }
    }, HOME)
    assert.deepEqual(result, { state: 'redundant', active: false, cache: false })
  })
})
