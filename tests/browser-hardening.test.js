import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createDefaultState } from '../js/schema/fields.js'

process.env.PLAYWRIGHT_BROWSERS_PATH ||= '/opt/pw-browsers'
const root = fileURLToPath(new URL('../', import.meta.url))
const baseline = 'fbe754e97e9593d208b240df3f7708a117753c43'
const stamp = new Date('2026-12-10T12:00:00+01:00')
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }

async function staticFiles(directory, prefix = '') {
  const files = new Map()
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = prefix + entry.name
    if (entry.isDirectory()) {
      for (const [path, content] of await staticFiles(join(directory, entry.name), name + '/')) files.set(path, content)
    } else if (types[extname(name)]) files.set(name, await readFile(join(directory, entry.name)))
  }
  return files
}

async function serve(initial) {
  let files = initial
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname
    if (path === '/qa-observer') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>QA</title>')
      return
    }
    const name = path === '/wealth-os/' ? 'index.html' : path.slice('/wealth-os/'.length)
    const content = path.startsWith('/wealth-os/') && files.get(name)
    if (!content) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': types[extname(name)], 'Cache-Control': 'no-cache' })
    response.end(content)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/wealth-os/',
    serve(next) { files = next },
    close() { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)) }
  }
}

async function currentFiles() {
  const files = new Map()
  for (const dir of ['js', 'css']) {
    for (const [name, content] of await staticFiles(join(root, dir), dir + '/')) files.set(name, content)
  }
  for (const name of ['index.html', 'sw.js', 'icon.png', 'manifest.json', 'manifest.webmanifest']) {
    files.set(name, await readFile(join(root, name)))
  }
  return files
}

async function mobile(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Europe/Rome',
    reducedMotion: 'reduce',
    locale: 'it-IT'
  })
  await context.addInitScript(() => sessionStorage.setItem('signature-intro', '1'))
  return context
}

async function open(context, url) {
  const page = await context.newPage()
  await page.clock.setFixedTime(stamp)
  await page.goto(url)
  await page.getByRole('heading', { name: 'Wealth OS' }).waitFor()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  return page
}

async function go(page, name) {
  if (!['Home', 'Movimenti', 'Patrimonio', 'Budget'].includes(name)) await page.getByRole('button', { name: 'Altro', exact: true }).click()
  await page.getByRole('button', { name: new RegExp('^' + name) }).first().click()
}

async function shot(page, name) {
  if (!process.env.WEALTH_OS_SCREENSHOTS) return
  await page.screenshot({ path: join(process.env.WEALTH_OS_SCREENSHOTS, name), fullPage: true })
}

async function saveCash(page, euros) {
  await go(page, 'Patrimonio')
  await page.getByRole('button', { name: 'Modifica', exact: true }).first().click()
  await page.getByLabel('Liquidità totale (include fondi)').fill(euros)
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
}

test('schede reali: conflitto, purge e prevenzione della ricomparsa', async () => {
  const site = await serve(await currentFiles())
  const browser = await chromium.launch()
  try {
    const context = await mobile(browser)
    const first = await open(context, site.url)
    const second = await open(context, site.url)
    await saveCash(first, '123.45')
    await first.getByRole('dialog').waitFor({ state: 'hidden' })
    await second.getByRole('button', { name: 'Rileggi dati locali' }).waitFor()
    await saveCash(second, '500')
    await second.getByRole('alert').filter({ hasText: /altra scheda/ }).waitFor()
    assert.equal(await second.getByLabel('Liquidità totale (include fondi)').inputValue(), '500')
    await shot(second, '15-conflitto-scrittura.png')
    await second.getByRole('button', { name: 'Chiudi', exact: true }).click()
    await second.getByRole('button', { name: 'Rileggi dati locali' }).click()
    await second.getByRole('button', { name: 'Home', exact: true }).click()
    await second.getByText('123,45 €', { exact: true }).first().waitFor()
    await go(first, 'Backup')
    await first.getByRole('button', { name: 'Cancellazione definitiva' }).click()
    await first.getByLabel('Conferma', { exact: true }).fill('ELIMINA')
    await first.getByRole('button', { name: 'Cancella definitivamente' }).click()
    await second.getByRole('button', { name: 'Rileggi dati locali' }).waitFor()
    assert.equal(await second.getByText('123,45 €', { exact: true }).count(), 0)
    await saveCash(second, '700')
    await second.getByRole('alert').filter({ hasText: /altra scheda/ }).waitFor()
    await second.reload()
    await second.getByText('0 €', { exact: true }).first().waitFor()
  } finally { await browser.close(); await site.close() }
})

test('oscuramento, correzione esplicita, mese obbligatorio e categoria legacy', async () => {
  const site = await serve(await currentFiles())
  const browser = await chromium.launch()
  try {
    const context = await mobile(browser)
    const state = {
      ...createDefaultState(), cash: 987654, categoryLimits: { Artigiani: 2000 },
      history: [{ date: '2026-12-01', netCents: 543210 }, { date: '2026-12-02', netCents: 987654 }],
      transactions: [{ id: 'legacy-id', date: '2026-02-31', type: 'Spesa', cat: 'Artigiani', amountCents: 100, note: '' }]
    }
    await context.addInitScript(raw => {
      if (!sessionStorage.getItem('test-seed')) {
        localStorage.setItem('wealth-os-v1', raw)
        sessionStorage.setItem('test-seed', '1')
      }
    }, JSON.stringify(state))
    const page = await open(context, site.url)
    await page.getByText(/transactions\[0\].data di calendario/).waitFor()
    await page.getByRole('button', { name: 'Correggi una copia' }).click()
    await shot(page, '16-correzione-copia.png')
    state.transactions[0].date = '2026-02-28'
    await page.getByLabel('JSON da correggere').fill(JSON.stringify(state))
    await page.getByRole('button', { name: 'Verifica e mostra anteprima' }).click()
    await page.getByRole('button', { name: 'Conferma sostituzione' }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await go(page, 'Budget')
    await page.getByRole('button', { name: 'Limiti', exact: true }).click()
    assert.equal(await page.getByLabel('Artigiani', { exact: true }).inputValue(), '20.00')
    await page.getByRole('dialog').getByRole('button', { name: 'Salva' }).click()
    await go(page, 'Rendiconto')
    await page.locator('input[type="month"]').fill('')
    await page.getByText('Seleziona un mese valido.').waitFor()
    assert.equal(await page.locator('input[type="month"]').inputValue(), '2026-12')
    await go(page, 'Backup')
    await page.getByRole('button', { name: /Oscura importi/ }).click()
    await go(page, 'Home')
    await page.getByRole('button', { name: 'MAX', exact: true }).click()
    for (const locator of ['.dashhero .metric', '.dashhero .chart', '.donut', '.clock .dial']) {
      assert.equal(await page.locator(locator).first().evaluate(node => getComputedStyle(node).visibility), 'hidden', locator)
    }
    assert.equal(await page.getByText('9.876,54 €', { exact: true }).first().isVisible(), false)
    await shot(page, '17-oscuramento.png')
  } finally { await browser.close(); await site.close() }
})

test('storage leggibile in sola lettura e storage volatile hanno feedback distinti', async () => {
  const site = await serve(await currentFiles())
  const browser = await chromium.launch()
  try {
    const readContext = await mobile(browser)
    await readContext.addInitScript(raw => {
      if (!sessionStorage.getItem('test-seed')) {
        localStorage.setItem('wealth-os-v1', raw)
        sessionStorage.setItem('test-seed', '1')
      }
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function(key, value) {
        if (this === localStorage) throw new DOMException('Quota di test', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    }, JSON.stringify({ ...createDefaultState(), cash: 24000 }))
    const page = await open(readContext, site.url)
    await page.getByText(/sola lettura.*spazio/).waitFor()
    await page.getByText('240 €', { exact: true }).first().waitFor()
    await saveCash(page, '400')
    await page.getByRole('alert').filter({ hasText: /sola lettura/ }).waitFor()
    assert.equal(await page.getByLabel('Liquidità totale (include fondi)').inputValue(), '400')
    await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
    await shot(page, '19-sola-lettura.png')

    const volatileContext = await mobile(browser)
    await volatileContext.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Storage di test disabilitato', 'SecurityError') }
      })
    })
    const volatile = await open(volatileContext, site.url)
    await volatile.getByText(/Modalità volatile/).waitFor()
    await saveCash(volatile, '17')
    await volatile.getByRole('dialog').waitFor({ state: 'hidden' })
    await volatile.getByText(/Modalità volatile/).waitFor()
    await volatile.reload()
    await volatile.getByText('0 €', { exact: true }).first().waitFor()
  } finally { await browser.close(); await site.close() }
})

test('release reali sul sottopercorso: V4.1 → V4.2 → revisione successiva, bozze e offline', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wealth-release-'))
  let site
  let browser
  try {
    const prior = join(directory, 'prior')
    const next = join(directory, 'next')
    await mkdir(prior)
    await mkdir(next)
    const archive = execFileSync('git', ['archive', baseline], { cwd: root })
    execFileSync('tar', ['-xf', '-', '-C', prior], { input: archive })
    site = await serve(await staticFiles(prior))
    browser = await chromium.launch()
    const context = await mobile(browser)
    let page = await open(context, site.url)
    await saveCash(page, '315')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await context.setOffline(true)
    await page.reload()
    await page.getByText(/SIGNATURE EDITION · V4\.1/).waitFor()
    await context.setOffline(false)

    site.serve(await currentFiles())
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update() })
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting)
    const observer = await context.newPage()
    await observer.goto(new URL('/qa-observer', site.url).href)
    await page.close()
    await observer.waitForFunction(async scope => {
      const registration = await navigator.serviceWorker.getRegistration(scope)
      return registration?.active?.state === 'activated' && !registration.waiting && !registration.installing
    }, site.url)
    await observer.close()
    page = await open(context, site.url)
    await page.getByText(/SIGNATURE EDITION · V4\.2/).waitFor()
    await page.getByText('315 €', { exact: true }).first().waitFor()

    for (const name of ['js', 'css', 'scripts', 'package.json', 'sw.js', 'index.html', 'icon.png', 'manifest.json', 'manifest.webmanifest']) {
      await cp(join(root, name), join(next, name), { recursive: true })
    }
    const index = await readFile(join(next, 'index.html'), 'utf8')
    await writeFile(join(next, 'index.html'), index.replace('<title>Wealth OS</title>', '<title>Wealth OS · QA</title>'))
    const bad = await staticFiles(next)
    // Corrupt an actual asset while advertising a valid next release worker.
    execFileSync(process.execPath, ['scripts/release.mjs'], { cwd: next })
    const revised = await staticFiles(next)
    bad.set('sw.js', revised.get('sw.js'))
    bad.set('index.html', Buffer.from(index.replace('<title>Wealth OS</title>', '<title>Asset incoerente</title>')))
    site.serve(bad)
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration()
      const previous = registration.active.scriptURL
      try { await registration.update() } catch { /* install can fail here */ }
      if (!registration.installing) return
      await new Promise(resolve => {
        const worker = registration.installing
        const check = () => { if (['redundant', 'installed'].includes(worker.state)) resolve() }
        worker.addEventListener('statechange', check)
        check()
      })
      if (registration.active.scriptURL !== previous) throw new Error('Il worker corrente è cambiato')
    })
    assert.equal(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting)), false)

    site.serve(revised)
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update() })
    await page.getByRole('button', { name: 'Aggiorna', exact: true }).waitFor()
    await shot(page, '18-aggiornamento-disponibile.png')
    await go(page, 'Movimenti')
    await page.getByLabel('Nota facoltativa').fill('Bozza sintetica')
    await page.getByRole('button', { name: 'Aggiorna', exact: true }).click()
    await page.getByText(/Salva o chiudi i campi/).waitFor()
    assert.equal(await page.getByLabel('Nota facoltativa').inputValue(), 'Bozza sintetica')
    assert.equal(await page.title(), 'Wealth OS')
    await go(page, 'Home')
    const another = await open(context, site.url)
    await page.getByRole('button', { name: 'Aggiorna', exact: true }).click()
    await page.getByText(/Chiudi le altre schede/).waitFor()
    await another.close()
    await page.getByRole('button', { name: 'Aggiorna', exact: true }).click()
    await page.waitForFunction(() => document.title === 'Wealth OS · QA')
    await context.setOffline(true)
    await page.reload()
    assert.equal(await page.title(), 'Wealth OS · QA')
    await page.getByText('315 €', { exact: true }).first().waitFor()
  } finally {
    await browser?.close()
    await site?.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('Web Locks nativi: reload con save pendente dopo purge e rollback JSON tramite UI', async () => {
  const site = await serve(await currentFiles())
  const browser = await chromium.launch()
  let prior
  let archiveDir
  try {
    const context = await mobile(browser)
    const a = await open(context, site.url)
    const b = await open(context, site.url)
    await a.evaluate(async () => {
      const { openSession } = await import('./js/persist/session.js')
      window.gateA = openSession(() => localStorage, navigator.locks)
      await window.gateA.save({ ...window.gateA.state, cash: 11100 })
      navigator.locks.request('wealth-os-financial-state', () => new Promise(resolve => { window.release = resolve }))
    })
    await a.waitForFunction(() => window.release)
    await a.evaluate(() => { window.queuedPurge = window.gateA.purge() })
    await b.evaluate(async () => {
      const { openSession } = await import('./js/persist/session.js')
      const gatedLocks = {
        request(name, callback) {
          return navigator.locks.request(name, async () => {
            await new Promise(resolve => { window.releaseB = resolve })
            return callback()
          })
        }
      }
      window.gateB = openSession(() => localStorage, gatedLocks)
      window.queuedSave = window.gateB.save({ ...window.gateB.state, invest: 2200 })
    })
    await a.evaluate(() => window.release())
    assert.equal((await a.evaluate(() => window.queuedPurge)).ok, true)
    const tombstone = await a.evaluate(() => localStorage.getItem('wealth-os-v4.2-session'))
    await b.waitForFunction(() => window.releaseB)
    assert.equal((await b.evaluate(() => window.gateB.reload())).ok, true)
    assert.equal(await b.evaluate(() => window.gateB.state.cash), 0)
    const pending = await b.evaluate(() => { window.releaseB(); return window.queuedSave })
    assert.equal(pending.reason, 'stale')
    assert.equal(await b.evaluate(() => localStorage.getItem('wealth-os-v4.2-session')), tombstone)

    await b.reload()
    await saveCash(b, '73')
    await b.getByRole('dialog').waitFor({ state: 'hidden' })
    await go(b, 'Backup')
    const downloaded = b.waitForEvent('download')
    await b.getByRole('button', { name: 'Esporta backup JSON' }).click()
    const file = await downloaded
    const raw = await readFile(await file.path())
    archiveDir = await mkdtemp(join(tmpdir(), 'wealth-rollback-'))
    execFileSync('tar', ['-xf', '-', '-C', archiveDir], { input: execFileSync('git', ['archive', baseline], { cwd: root }) })
    prior = await serve(await staticFiles(archiveDir))
    const old = await open(context, prior.url)
    old.on('dialog', dialog => dialog.accept())
    await go(old, 'Backup')
    await old.locator('input[type="file"]').setInputFiles({ name: 'rollback.json', mimeType: 'application/json', buffer: raw })
    await old.waitForFunction(() => JSON.parse(localStorage.getItem('wealth-os-v1'))?.cash === 7300)
    assert.equal(await old.evaluate(() => JSON.parse(localStorage.getItem('wealth-os-v1')).invest), 0)
  } finally {
    await browser.close()
    await site.close()
    await prior?.close()
    if (archiveDir) await rm(archiveDir, { recursive: true, force: true })
  }
})

test('interferenza V4.1 e purge incompleto: avviso dopo reload e pulizia esplicita', async () => {
  const site = await serve(await currentFiles())
  const browser = await chromium.launch()
  try {
    const context = await mobile(browser)
    const legacy = await context.newPage()
    await legacy.goto(new URL('/qa-observer', site.url).href)
    await legacy.evaluate(raw => localStorage.setItem('wealth-os-v1', raw), JSON.stringify({ ...createDefaultState(), cash: 40000 }))
    const page = await open(context, site.url)
    await saveCash(page, '520')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await legacy.evaluate(raw => localStorage.setItem('wealth-os-v1', raw), JSON.stringify({ ...createDefaultState(), cash: 64000 }))
    await page.getByText('Le chiavi V4.1 sono cambiate dopo la migrazione.', { exact: false }).waitFor()
    await page.getByRole('button', { name: 'Verifica copie V4.1' }).click()
    await page.getByRole('dialog').getByText('wealth-os-v1', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
    await go(page, 'Backup')
    await page.evaluate(() => {
      const removeItem = Storage.prototype.removeItem
      Storage.prototype.removeItem = function(key) {
        if (key === 'wealth-os-v1') throw new Error('simulated interruption')
        return removeItem.call(this, key)
      }
    })
    await page.getByRole('button', { name: 'Cancellazione definitiva' }).click()
    await page.getByLabel('Conferma', { exact: true }).fill('ELIMINA')
    await page.getByRole('button', { name: 'Cancella definitivamente' }).click()
    await page.getByRole('dialog').getByRole('alert').filter({ hasText: /Cancellazione incompleta/ }).waitFor()
    await page.reload()
    await page.getByText('Sono presenti copie V4.1 residue', { exact: false }).waitFor()
    await page.getByText('0 €', { exact: true }).first().waitFor()
    await saveCash(page, '17.5')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Verifica copie V4.1' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('dialog').getByRole('button', { name: 'Scarica', exact: true }).click()
    assert.equal(JSON.parse(await readFile(await (await download).path(), 'utf8')).cash, 64000)
    await page.getByRole('button', { name: 'Completa pulizia V4.1' }).click()
    await page.getByLabel('Conferma', { exact: true }).fill('ELIMINA')
    await page.getByRole('button', { name: 'Elimina copie V4.1' }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Verifica copie V4.1' }).waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => localStorage.getItem('wealth-os-v1')), null)
    assert.equal(await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('wealth-os-v4.2-session')).state).cash), 1750)
  } finally {
    await browser.close()
    await site.close()
  }
})
