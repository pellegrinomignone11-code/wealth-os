import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

process.env.PLAYWRIGHT_BROWSERS_PATH ||= '/opt/pw-browsers'

const root = fileURLToPath(new URL('..', import.meta.url))
const temporaryShots = !process.env.WEALTH_OS_SCREENSHOTS
const shotDir = process.env.WEALTH_OS_SCREENSHOTS || mkdtempSync(join(tmpdir(), 'wealth-browser-shots-'))
const port = Number(process.env.WEALTH_OS_BROWSER_PORT || 8099)
const origin = `http://127.0.0.1:${port}`

const legacy = {
  income: 3200,
  cash: 8400.5,
  invest: 15000,
  house: 180000,
  mortgage: 120000,
  loan: 4000,
  lease: 9000,
  mortgageRate: 3.1,
  loanRate: 6.4,
  leaseRate: 5,
  mortgagePay: 650,
  loanPay: 180,
  leasePay: 210,
  insurance: 40,
  subscriptions: 25,
  living: 700,
  extra: 80,
  repay: 50,
  carSave: 100,
  carFund: 1200,
  carGoal: 8000,
  emergency: 2000,
  emergencyGoal: 10000,
  pac: 200,
  rent: 900,
  tax: 21,
  vacancy: 1,
  propertyCost: 1500,
  newHousing: 400,
  light: false,
  transactions: [
    { id: 's1', date: '2026-12-02', type: 'Spesa', cat: 'Alimentazione', amount: 12.5, note: 'fixture' },
    { id: 's2', date: '2026-12-03', type: 'Entrata', cat: 'Stipendio', amount: 100, note: '' }
  ],
  history: [
    { date: '2026-06-01', net: 70000 },
    { date: '2026-09-01', net: 76000 }
  ]
}

function listen() {
  const child = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: 'ignore'
  })
  return child
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(origin + '/')
      if (response.ok) return
    } catch { /* retry */ }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('server')
}

async function shot(page, name) {
  mkdirSync(shotDir, { recursive: true })
  const file = join(shotDir, name)
  await page.screenshot({ path: file, fullPage: true })
}

test('chromium: schermate, migrazione, backup, reset, purge, offline', async () => {
  const child = listen()
  const errors = []
  const external = []
  let browser
  try {
    await waitForServer()
    browser = await chromium.launch({ headless: true })
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      timezoneId: 'Europe/Rome',
      locale: 'it-IT',
      deviceScaleFactor: 2,
      acceptDownloads: true
    })
    await mobile.addInitScript((raw) => {
      sessionStorage.setItem('signature-intro', '1')
      if (!sessionStorage.getItem('test-seed')) {
        localStorage.setItem('wealth-os', raw)
        sessionStorage.setItem('test-seed', '1')
      }
    }, JSON.stringify(legacy))
    const page = await mobile.newPage()
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+01:00'))
    page.on('pageerror', error => errors.push(String(error)))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('request', request => {
      const host = new URL(request.url()).hostname
      if (host !== '127.0.0.1' && host !== 'localhost') external.push(request.url())
    })
    page.on('dialog', dialog => dialog.accept())

    await page.goto(origin + '/', { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'Wealth OS' }).waitFor()
    assert.match(await page.locator('body').innerText(), /79\.400,50 €/)
    assert.match(await page.locator('body').innerText(), /Escluso leasing/)
    const stored = await page.evaluate(() => ({
      legacy: localStorage.getItem('wealth-os'),
      v1: localStorage.getItem('wealth-os-v1')
    }))
    assert.equal(stored.legacy, JSON.stringify(legacy))
    assert.equal(stored.v1, null)
    await shot(page, '01-dashboard-mobile.png')

    const tabs = [
      ['Patrimonio', '02-patrimonio.png'],
      ['Movimenti', '03-movimenti.png'],
      ['Budget', '04-budget.png'],
      ['Altro', '05-altro.png']
    ]
    for (const [label, file] of tabs) {
      await page.getByRole('button', { name: label, exact: true }).click()
      await page.getByRole('heading', { name: label, exact: true }).waitFor()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
      assert.equal(overflow, false, label)
      await shot(page, file)
      if (label === 'Movimenti') assert.match(await page.locator('#views').innerText(), /12,50 €/)
      if (label === 'Budget') assert.match(await page.locator('#views').innerText(), /PAC/)
    }
    for (const [name, file] of [['Debiti', '06-debiti.png'], ['Immobile', '07-immobile.png'], ['Obiettivi', '08-obiettivi.png'], ['Simulazioni', '09-simulazioni.png'], ['Backup', '10-backup.png']]) {
      await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
      await page.getByRole('heading', { name, exact: true }).waitFor()
      await shot(page, file)
      if (name === 'Debiti') {
        const text = await page.locator('#views').innerText()
        assert.match(text, /tasso costante/i)
        assert.match(text, /variabile/i)
      }
      if (name === 'Backup') {
        const text = await page.locator('#views').innerText()
        assert.match(text, /non attiva/i)
        assert.match(text, /non è una protezione/i)
      }
      if (name !== 'Backup') await page.getByRole('button', { name: 'Altro', exact: true }).click()
    }

    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'Wealth OS' }).waitFor()
    assert.match(await page.locator('body').innerText(), /79\.400,50 €/)

    await page.getByRole('button', { name: 'Altro', exact: true }).click()
    await page.getByRole('button', { name: /Backup/ }).first().click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Esporta backup JSON' }).click()
    ])
    const exported = JSON.parse(readFileSync(await download.path(), 'utf8'))
    assert.equal(exported.schemaVersion, 1)
    assert.equal(exported.cash, 840050)
    assert.equal(typeof exported.meta.lastExportAt, 'string')
    exported.cash = 111100
    const backupFile = join(shotDir, 'synthetic-backup.json')
    const badFile = join(shotDir, 'bad-backup.json')
    mkdirSync(shotDir, { recursive: true })
    writeFileSync(badFile, '{')
    await page.locator('input[type="file"]').setInputFiles(badFile)
    await page.getByText('Backup non valido').waitFor()
    assert.equal(await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('wealth-os-v4.2-session')).state).cash), 840050)
    writeFileSync(backupFile, JSON.stringify(exported))
    await page.locator('input[type="file"]').setInputFiles(backupFile)
    await page.getByRole('heading', { name: 'Anteprima ripristino' }).waitFor()
    await shot(page, '13-anteprima-ripristino.png')
    await page.getByRole('button', { name: 'Conferma sostituzione' }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.getByRole('heading', { name: 'Copie di sicurezza' }).waitFor()
    await shot(page, '14-copie-di-sicurezza.png')
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await page.getByText('72.111 €').first().waitFor()

    await page.reload({ waitUntil: 'networkidle' })
    assert.match(await page.locator('body').innerText(), /72\.111 €/)

    await page.getByRole('button', { name: 'Altro', exact: true }).click()
    await page.getByRole('button', { name: /Simulazioni/ }).click()
    const appearance = await page.locator('input[type="range"]').first().evaluate(node => getComputedStyle(node).appearance)
    assert.equal(appearance, 'none')
    await page.locator('input[type="range"]').first().evaluate(node => {
      node.value = '2500000'
      node.dispatchEvent(new Event('input', { bubbles: true }))
    })
    assert.match(await page.locator('#result').innerText(), /€/)

    await page.getByRole('button', { name: 'Cambia tema' }).click()
    await page.waitForFunction(() => document.body.classList.contains('light'))
    await shot(page, '11-tema-chiaro.png')
    await page.getByRole('button', { name: 'Cambia tema' }).click()

    await page.getByRole('button', { name: 'Altro', exact: true }).click()
    await page.getByRole('button', { name: /Backup/ }).first().click()
    await page.getByRole('button', { name: 'Azzera dati, con possibilità di annullo' }).click()
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await page.getByText('0 €').first().waitFor()
    await page.getByRole('button', { name: 'Altro', exact: true }).click()
    await page.getByRole('button', { name: /^Backup/ }).first().click()
    await page.getByRole('button', { name: 'Annulla azzeramento' }).click()
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await page.getByText('72.111 €').first().waitFor()

    await page.getByRole('button', { name: 'Altro', exact: true }).click()
    await page.getByRole('button', { name: /Backup/ }).first().click()
    await page.getByRole('button', { name: 'Cancellazione definitiva' }).click()
    await page.getByRole('dialog').locator('input').fill('ELIMINA')
    await page.getByRole('button', { name: 'Cancella definitivamente' }).click()
    await page.getByRole('heading', { name: 'Wealth OS' }).waitFor()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    const residue = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('wealth-os')))
    assert.deepEqual(residue, ['wealth-os-v4.2-session'])
    const tombstone = await page.evaluate(() => JSON.parse(localStorage.getItem('wealth-os-v4.2-session')))
    assert.equal(tombstone.state, null)
    assert.deepEqual(tombstone.safety, [])

    const desktop = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      timezoneId: 'Europe/Rome',
      locale: 'it-IT'
    })
    await desktop.addInitScript(() => sessionStorage.setItem('signature-intro', '1'))
    const wide = await desktop.newPage()
    wide.on('pageerror', error => errors.push('desktop ' + error))
    await wide.goto(origin + '/', { waitUntil: 'networkidle' })
    await wide.getByRole('heading', { name: 'Wealth OS' }).waitFor()
    await shot(wide, '12-dashboard-desktop.png')
    await desktop.close()

    await page.goto(origin + '/', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await mobile.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Wealth OS' }).waitFor({ timeout: 8000 })
    await mobile.setOffline(false)

    const cachePage = await browser.newContext()
    await cachePage.addInitScript(() => sessionStorage.setItem('signature-intro', '1'))
    let releaseSw
    const released = new Promise(resolve => { releaseSw = resolve })
    let sawSw
    const swHit = new Promise(resolve => { sawSw = resolve })
    await cachePage.route('**/sw.js', async route => {
      sawSw()
      await released
      await route.continue()
    })
    const checker = await cachePage.newPage()
    checker.on('pageerror', error => errors.push('cache ' + error))
    await checker.goto(origin + '/', { waitUntil: 'domcontentloaded' })
    await swHit
    await checker.evaluate(async () => {
      const old = await caches.open('wealth-v4-signature-preview022')
      await old.put(new Request(location.origin + '/'), new Response('old'))
      const previous = await caches.open('wealth-os-v4.0.0')
      await previous.put(new Request(location.origin + '/'), new Response('previous'))
      const sibling = await caches.open('wealth-os-v3.9.9')
      await sibling.put(new Request(location.origin + '/another-installation/'), new Response('sibling'))
      const other = await caches.open('notes-app')
      await other.put(new Request(location.origin + '/keep'), new Response('keep'))
    })
    releaseSw()
    let keys = []
    for (let i = 0; i < 40; i++) {
      keys = await checker.evaluate(() => caches.keys())
      if (keys.some(key => key.startsWith('wealth42:')) && keys.includes('notes-app') && !keys.includes('wealth-v4-signature-preview022') && !keys.includes('wealth-os-v4.0.0')) break
      await new Promise(resolve => setTimeout(resolve, 150))
    }
    assert.ok(keys.includes('notes-app'), keys.join(','))
    assert.ok(keys.includes('wealth-os-v3.9.9'), keys.join(','))
    assert.equal(keys.includes('wealth-v4-signature-preview022'), false, keys.join(','))
    assert.equal(keys.includes('wealth-os-v4.0.0'), false, keys.join(','))
    assert.ok(keys.some(key => key.startsWith('wealth42:')), keys.join(','))
    await cachePage.close()

    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
    rmSync(backupFile, { force: true })
    rmSync(badFile, { force: true })
    await mobile.close()
  } finally {
    if (browser) await browser.close()
    child.kill('SIGTERM')
    if (temporaryShots) rmSync(shotDir, { recursive: true, force: true })
  }
})
