import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium, devices } from 'playwright'
import { serveAccountsZip } from './static-server.mjs'

test('Signature: layout approvato su dati sintetici registrati, font locale e viste contestuali', { timeout: 90000 }, async () => {
  const site = await serveAccountsZip(process.env.WEALTH_ACCOUNTS_ZIP)
  let browser
  try {
    browser = await chromium.launch()
    const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, defaultBrowserType: 'chromium' })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(site.url)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await page.evaluate(async () => {
      const qa = await import('../engine/accounts/fixtures.js')
      const { createEngine } = await import('../engine/application/engine.js')
      const { openAccountsIndexedDB } = await import('../engine/persistence/indexed-db.js')
      const port = await openAccountsIndexedDB({ name: 'wealth-os-v5-accounts-qa' })
      const engine = createEngine(port, { accountsEnabled: true, clock: qa.clock })
      await qa.seed(engine)
      await qa.send(engine, qa.command('edit-bank', 'account.edit', { accountId: 'bank', displayName: 'Conto principale' }))
      await qa.send(engine, qa.movement('funds-bank', 'income', { accountId: 'bank', minor: '1390000', categoryId: 'income' }))
      const deposit = qa.openAccount('risparmi', 'deposit', '800000')
      deposit.account.label = 'Risparmi'
      const second = qa.openAccount('second', 'current', '250000')
      second.account.label = 'Conto secondario'
      const cash = qa.openAccount('cash', 'cash', '50000')
      cash.account.label = 'Contanti'
      for (const command of [deposit, second, cash]) await qa.send(engine, command)
      for (const id of ['saving','prepaid']) await qa.send(engine, qa.command('archive-' + id, 'account.state', { accountId:id, state:'archived' }))
      for (const [type, name, digits] of [['debit','Carta di debito','4821'],['credit','Carta di credito','7290']]) {
        await qa.send(engine, qa.command('open-' + type, 'card.open', {
          contract: { id: type, type, label: name, funding: 'bank', limitMinor: type === 'credit' ? '200000' : null,
            liability: type === 'credit' ? { id: 'credit-debt', openingDate: qa.date } : null },
          instrument: { ...qa.instrument(type + '-card', type, 'physical'), label: name, lastFour: digits },
          openingMinor: '0', equityId: 'equity'
        }))
      }
      await qa.send(engine, qa.movement('demo-spesa', 'expense', { cardId: 'credit-card', categoryId: 'expense', minor: '35000' }))
      port.close()
    })
    await page.reload()
    await page.getByText('25.000,00 €', { exact: true }).waitFor()
    await page.evaluate(() => document.fonts.ready)
    const capture = async name => {
      const folder = process.env.WEALTH_ACCOUNTS_SCREENSHOTS
      if (!folder) return
      await mkdir(folder, { recursive: true })
      await page.screenshot({ path: join(folder, name + '.png'), fullPage: name !== '00-Confronto-Conti',
        ...(name === '00-Confronto-Conti' ? {} : { style: '.signature-nav{position:absolute} body{position:relative}' }) })
    }
    const click = name => page.getByRole('button', { name, exact: true }).click()
    const nav = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
    assert.equal(await page.locator('.brand path').getAttribute('d'), 'M8 16 L28 73 L50 31 L72 73 L92 16')
    assert.deepEqual(await page.locator('nav button').allTextContents(), ['Home','Conti','Nuovo','Patrimonio','Altro'])
    assert.equal(await page.locator('.signature-hero .amount').evaluate(e => getComputedStyle(e).fontWeight), '200')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    assert.equal(await page.locator('.account-value').first().evaluate(e => getComputedStyle(e).fontWeight), '300')
    assert.match(await page.locator('.signature-hero').evaluate(e => getComputedStyle(e, '::before').backgroundImage), /signature-gold-wave\.webp/)
    assert.equal(await page.locator('.signature-card .card-digits').first().evaluate(e => getComputedStyle(e).fontWeight), '300')
    assert.match(await page.locator('.signature-card[data-type=debit]').first().evaluate(e => getComputedStyle(e).backgroundImage), /signature-titanium-blue\.webp/)
    assert.match(await page.locator('.signature-card[data-type=credit]').first().evaluate(e => getComputedStyle(e).backgroundImage), /signature-champagne-bronze\.webp/)
    const neutral = 'rgb(245, 245, 245)'
    for (const selector of ['.signature-hero .amount', '.account-value', '.signature-card[data-type=credit] .money-value']) {
      assert.equal(await page.locator(selector).first().evaluate(e => getComputedStyle(e).color), neutral)
    }
    assert.equal(await page.locator('.signature-hero').evaluate(e =>
      parseFloat(getComputedStyle(e, '::before').width) < e.clientWidth &&
      getComputedStyle(e, '::before').maskImage !== 'none'), true)
    const information = page.getByRole('button', { name: 'Dettagli della liquidità' })
    const geometry = await information.evaluate(trigger => {
      const label = trigger.previousElementSibling
      const glyph = trigger.querySelector('svg')
      const a = label.getBoundingClientRect()
      const b = glyph.getBoundingClientRect()
      const hit = trigger.getBoundingClientRect()
      return { distance: b.left - a.right, center: (b.top + b.bottom - a.top - a.bottom) / 2,
        size: [b.width, b.height], target: [hit.width, hit.height],
        sameColor: getComputedStyle(label).color === getComputedStyle(glyph).color }
    })
    assert.deepEqual(geometry, { distance: 6, center: 0, size: [14, 14], target: [44, 44], sameColor: true })
    await information.press('Enter')
    assert.equal(await information.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.locator('#liquidity-information').isVisible(), true)
    await information.press('Space')
    assert.equal(await information.getAttribute('aria-expanded'), 'false')
    await information.tap({ position: { x: 40, y: 40 } })
    assert.equal(await information.getAttribute('aria-expanded'), 'true')
    await information.tap({ position: { x: 40, y: 40 } })
    assert.equal(await page.locator('#liquidity-information').isVisible(), false)
    await capture('00-Confronto-Conti')
    await nav('Nuovo')
    assert.deepEqual(await page.locator('input[name=amount]').evaluate(e => {
      const style = getComputedStyle(e)
      return [style.color, style.fontWeight]
    }), [neutral, '300'])
    await capture('24-Importo-nuovo-movimento')
    await nav('Home')
    await page.getByText('Questa sezione sarà disponibile in una fase successiva.').waitFor()
    await capture('12-Home-futura')
    await nav('Patrimonio')
    await capture('13-Patrimonio-futuro')
    await nav('Altro')
    await capture('14-Impostazioni')
    await click('Strumenti QA')
    await page.getByText(/Commit [a-f0-9]{40}/).waitFor()
    await capture('15-Strumenti-QA')
    await nav('Conti')
    await click('Conto principale € 14.000,00')
    await click('Costi e condizioni')
    await capture('16-Costi-e-condizioni')
    await nav('Conti')
    await click('Aggiungi conto')
    await capture('17-Nuovo-conto')
    await nav('Conti')
    await click('Carta di credito · •••• 7290 Da pagare € 350,00')
    assert.equal(await page.locator('.balance-amount').evaluate(e => getComputedStyle(e).color), neutral)
    assert.equal(await page.locator('.money-value').evaluate(e => getComputedStyle(e).color), neutral)
    await capture('18-Carta-di-credito-confronto')
    await click('Gestisci carta')
    await capture('19-Gestisci-carta')
    await click('Sostituisci carta')
    await capture('20-Sostituisci-carta')
    await nav('Conti')
    await click('Carta di credito · •••• 7290 Da pagare € 350,00')
    await click('Pagamenti in sospeso')
    await capture('21-Pagamenti-in-sospeso')
    await nav('Conti')
    await click('Carta di credito · •••• 7290 Da pagare € 350,00')
    await click('Storico')
    await page.locator('summary').filter({ hasText: 'Pagamento con carta di credito' }).click()
    await click('Registra rimborso')
    await capture('22-Rimborso')
    await page.getByLabel('Importo ricevuto').fill('25')
    await click('Controlla rimborso')
    await capture('23-Anteprima-conferma')
    assert.deepEqual(errors, [])
  } finally { await browser?.close(); await site.close() }
})
