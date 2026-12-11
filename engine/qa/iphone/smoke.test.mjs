import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('ZIP statico su Chromium: casi nativi, Files, schede concorrenti e offline', { timeout: 90000 }, async () => {
  const stage = await mkdtemp(join(tmpdir(), 'wealth-iphone-harness-'))
  let server, browser
  try {
    const zip = join(stage, 'package.zip')
    execFileSync('python3', ['engine/qa/iphone/build.py', zip])
    execFileSync('unzip', ['-q', zip, '-d', stage])
    const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
      '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' }
    server = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost')
      const pathname = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
      try {
        res.setHeader('content-type', mime[extname(pathname)] ?? 'application/octet-stream')
        res.end(await readFile(join(stage, pathname)))
      } catch {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const url = 'http://127.0.0.1:' + server.address().port + '/wealth-os/phase01/'
    browser = await chromium.launch()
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
  } finally {
    await browser?.close()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(stage, { recursive: true, force: true })
  }
})
