import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { serveAccountsZip } from './static-server.mjs'

test('D18: attestazione persistente, export, offline e isolamento tra build', { timeout: 60000 }, async () => {
  const site = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
  let browser
  try {
    browser = await chromium.launch()
    const context = await browser.newContext()
    const page = await context.newPage()
    const open = async () => {
      await page.getByRole('button', { name:'Altro', exact:true }).click()
      await page.getByRole('button', { name:'Strumenti QA', exact:true }).click()
      await page.getByRole('button', { name:'Certificazione iPhone', exact:true }).click()
      await page.getByText('Build verificata.', { exact:true }).waitFor()
    }
    await page.goto(site.url)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await open()
    await page.getByText('NOT RUN 15', { exact:false }).waitFor()
    await page.getByText('Installazione e aggiornamento', { exact:true }).click()
    await page.getByLabel('Esito attestato').first().selectOption('PASS')
    await page.getByText('PASS 1', { exact:false }).waitFor()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name:'Scarica report JSON' }).click()
    assert.equal((await download).suggestedFilename(), 'Wealth-OS-Hardware-Certification.json')
    await context.setOffline(true)
    await page.reload()
    await open()
    await page.getByText('PASS 1', { exact:false }).waitFor()
    await context.setOffline(false)
    site.upgrade()
    await page.evaluate(async () => {
      const current = navigator.serviceWorker.controller
      const changed = new Promise(resolve => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once:true })
      })
      await (await navigator.serviceWorker.ready).update()
      if (navigator.serviceWorker.controller === current) await changed
    })
    await page.reload()
    await open()
    await page.getByText('NOT RUN 15', { exact:false }).waitFor()
  } finally { await browser?.close(); await site.close() }
})
