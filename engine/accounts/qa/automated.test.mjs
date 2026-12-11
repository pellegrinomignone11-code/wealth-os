import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { serveAccountsZip } from './static-server.mjs'

const button = (page,name) => page.getByRole('button',{name,exact:true})
async function certification(page) {
  await button(page,'Altro').click()
  await button(page,'Strumenti QA').click()
  await button(page,'Certificazione iPhone').click()
  await page.getByRole('heading',{ name:'Automated Hardware Test Runner' }).waitFor()
}
async function report(page) {
  const download = page.waitForEvent('download')
  await button(page,'Esporta report').click()
  return JSON.parse(await readFile(await (await download).path(),'utf8'))
}

test('D18 auto on actual ZIP: full, offline, fault detection, active book unchanged, standalone namespace', { timeout:90000 }, async () => {
  const site = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
  let browser
  try {
    browser = await chromium.launch()
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror',err => errors.push(err.message))
    await page.goto(site.url)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await button(page,'Altro').click()
    await button(page,'Strumenti QA').click()
    await button(page,'Carica dati di prova').click()
    await page.getByText('Dati di prova pronti.').waitFor()
    await certification(page)
    await page.getByLabel('Profilo di collaudo').selectOption('full')
    await button(page,'Avvia collaudo automatico').click()
    await page.getByText(/Isolamento PASS · Completati 12\/12/).waitFor()
    const full = await report(page)
    if (process.env.WEALTH_HARDWARE_JSON) await writeFile(process.env.WEALTH_HARDWARE_JSON,JSON.stringify(full,null,2))
    assert.deepEqual(full.run.tests.filter(t => t.status === 'FAIL' || t.status === 'BLOCKED'),[])
    assert.equal(full.run.tests.filter(t => t.status === 'PASS').length,12)
    assert.equal(full.isolation.scope,'active-book')
    assert.deepEqual(Object.values(full.isolation.checks),[true,true,true,true,true])
    assert.equal(full.environment.runtime,'Chromium')
    assert.equal(full.manual.every(t => t.status === 'NOT RUN'),true)
    assert.equal(full.residual.length,9)
    assert.equal(full.previousCandidateAttestation.commit,'25214598d0ce183204e7f1df20b30fc23d5f68cb')
    await button(page,'Prepara prova guidata').click()
    await page.getByText('Dati sintetici pronti.',{ exact:false }).waitFor()
    await ctx.setOffline(true)
    assert.equal((await page.reload()).fromServiceWorker(),true)
    await certification(page)
    await button(page,'Verifica dopo riapertura o in modalità aereo').click()
    await page.getByText('Persistenza e scrittura sintetica verificate.',{ exact:false }).waitFor()
    const guided = await report(page)
    assert.equal(guided.guided.browserReportedOffline,true)
    assert.equal(guided.guided.physicalActions,'operator attestation required')
    assert.equal(await page.evaluate(async () => (await indexedDB.databases()).some(db => db.name.startsWith('wealth-os-qa-runner-v1-'))),false)
    await ctx.setOffline(false)

    // Fail an actual integrity assertion in a disposable browser origin.
    await page.evaluate(async cacheName => {
      const cache = await caches.open(cacheName)
      await cache.put('./icon-192.png',new Response('controlled integrity fault'))
    }, full.build.serviceWorker)
    await page.getByLabel('Profilo di collaudo').selectOption('quick')
    await button(page,'Avvia collaudo automatico').click()
    await page.getByText(/Isolamento PASS · Completati 7\/7/).waitFor()
    const fault = await report(page)
    assert.equal(fault.run.tests.find(row => row.id === 'A-J01').status,'FAIL')
    assert.equal(fault.run.tests.find(row => row.id === 'D16').status,'PASS')
    const standalone = await ctx.newPage()
    await standalone.addInitScript(() => Object.defineProperty(navigator,'standalone',{value:true}))
    await standalone.goto(site.url)
    await standalone.waitForFunction(() => navigator.serviceWorker.controller)
    await certification(standalone)
    const separate = await report(standalone)
    assert.equal(separate.environment.mode,'standalone')
    assert.equal(separate.run,null)
    site.upgrade()
    await page.evaluate(async () => {
      const current = navigator.serviceWorker.controller
      const changed = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange',resolve,{ once:true }))
      await (await navigator.serviceWorker.ready).update()
      if (navigator.serviceWorker.controller === current) await changed
    })
    await page.reload()
    await certification(page)
    const updated = await report(page)
    assert.notEqual(updated.build.buildId,full.build.buildId)
    assert.equal(updated.run,null)
    assert.deepEqual(errors,[])
  } finally { await browser?.close(); await site.close() }
})

test('D18 auto: stress and 1,000-event benchmark, refusal under an origin lock', { timeout:90000 }, async () => {
  const site = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
  let browser
  try {
    browser = await chromium.launch()
    const page = await browser.newPage()
    await page.goto(site.url)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await certification(page)
    const held = await page.evaluate(async () => {
      if (!navigator.locks) return false
      return new Promise(resolve => {
        void navigator.locks.request('wealth-os-automated-qa-exclusive-v1',() => new Promise(release => {
          window.releaseQALock = release
          resolve(true)
        }))
      })
    })
    assert.equal(held,true)
    await button(page,'Avvia collaudo automatico').click()
    await page.getByText('Collaudo già in corso in un’altra vista.').waitFor()
    await page.evaluate(() => window.releaseQALock())
    page.on('dialog',d => d.accept())
    await page.getByLabel('Profilo di collaudo').selectOption('stress')
    await page.getByLabel('Benchmark opzionale').selectOption('1000')
    await button(page,'Avvia collaudo automatico').click()
    await page.getByText(/Isolamento PASS · Completati 14\/14/).waitFor()
    const stress = await report(page)
    assert.deepEqual(stress.run.tests.filter(t => t.status !== 'PASS').map(t => [t.id,t.status,t.error]),[])
    assert.equal(stress.run.tests.find(row => row.id === 'K01').result.repetitions,1)
    if (process.env.WEALTH_HARDWARE_STRESS_JSON) await writeFile(process.env.WEALTH_HARDWARE_STRESS_JSON,JSON.stringify(stress,null,2))
  } finally { await browser?.close(); await site.close() }
})

test('D18 auto: safe stop and resume in the browser, evidence from unfinished test stays incomplete', { timeout:60000 }, async () => {
  const site = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
  let browser
  try {
    browser = await chromium.launch()
    const page = await browser.newPage()
    await page.goto(site.url)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await certification(page)
    await page.evaluate(() => {
      const open = caches.open.bind(caches)
      caches.open = async (...args) => {
        await new Promise(resolve => { window.releaseAssetProbe = resolve })
        caches.open = open
        return open(...args)
      }
    })
    await button(page,'Avvia collaudo automatico').click()
    await page.waitForFunction(() => Boolean(window.releaseAssetProbe))
    await button(page,'Interrompi in sicurezza').click()
    await page.evaluate(() => window.releaseAssetProbe())
    await page.getByText(/Isolamento PASS · Completati 0\/7/).waitFor()
    const partial = await report(page)
    assert.equal(partial.run.tests.find(row => row.id === 'A-J01').status,'BLOCKED')
    assert.equal(partial.run.tests.find(row => row.id === 'A02').status,'NOT RUN')
    await page.reload()
    await certification(page)
    await button(page,'Riprendi collaudo automatico').click()
    await page.getByText(/Isolamento PASS · Completati 7\/7/).waitFor()
    const complete = await report(page)
    const recovered = complete.run.tests.find(row => row.id === 'A-J01')
    assert.equal(recovered.status,'PASS')
    assert.equal(recovered.attempts.length,2)
  } finally { await browser?.close(); await site.close() }
})
