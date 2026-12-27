// Phase 07 M6 (D150) — accessibility of the real screens in Chromium: axe-core (WCAG 2.0–2.2 A and AA), names, focus,
// dialogs, announcements, amounts, charts, contrast on the textures, text at 200 %, reduced motion.
// axe-core is a development tool (npm i --no-save axe-core@4.14.1). VoiceOver and the iPhone are NOT covered here (M7).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, before, describe, test } from 'node:test'
import { context, corpus, DB, harness, more, openApp, plant, shot } from './p07.helpers.mjs'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const limit = { timeout: 240000 }
let h
before(async () => { h = await harness() })
after(() => h?.close())

const audit = async (page, name) => {
  if (!await page.evaluate(() => Boolean(globalThis.axe))) await page.evaluate(axe)
  const found = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] }))
    .violations.map(v => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(n => n.target.flat().join(' ') + ' ' + n.html.slice(0, 120)).join(' | ')}`))
  assert.deepEqual(found, [], name)
}
const tab = id => `nav [data-tab=${id}]`, act = (action, id) => `[data-action=${action}]${id === undefined ? '' : `[data-id="${id}"]`}`
const still = page => page.waitForTimeout(260)
const press = async (page, ...selectors) => { for (const s of selectors) { await page.locator(s).first().click(s === '.scrim' ? { position: { x: 8, y: 8 } } : {}); await still(page) } }
const button = (page, name) => page.getByRole('button', { name }).first().click()
const plan = [tab('home'), tab('wealth'), act('p5-mode', 'piano')], wealth = [tab('home'), tab('wealth'), act('p5-mode', 'patrimonio')], forecast = [...plan, act('p06-open')]
// Every main screen: [name, path from anywhere].
const SCREENS = {
  uso: [['Home', [tab('home')]], ['Home con dettagli', [tab('home'), act('toggle-prudent')]], ['Movimenti', [tab('home'), act('movements')]], ['Filtri', [act('history-filters')]],
    ['Radar', ['.scrim', tab('home'), act('radar')]], ['Analisi', [tab('home'), act('analysis')]], ['Analisi: tendenze', [act('m5-go', 'trends')]],
    ['Nuova spesa', [tab('home'), act('quick')]], ['Esercente', [act('pick-merchant')]], ['Categoria', ['.scrim', act('pick-category')]], ['Conto o carta', ['.scrim', act('pick-method')]], ['Data', ['.scrim', act('pick-date')]],
    ['Nuova entrata', ['.scrim', act('mode', 'income')]]],
  conti: [['Conti', [tab('accounts')]], ['Conto', ['.phase02-host .account-row']], ['Carta', [tab('home'), tab('accounts'), '.phase02-host .signature-card']], ['Altro', [tab('more')]]],
  piano: [['Piano', plan], ...['budget', 'free', 'reserves', 'goals'].map(id => ['Piano: ' + id, [...plan, act('p04-go', id)]]), ['Patrimonio', wealth]],
  previsioni: [['Previsioni', forecast], ...['cash', 'wealth', 'debt', 'calendar', 'scenarios', 'assumptions', 'stress', 'income', 'independence'].map(id => ['Previsioni: ' + id, [...forecast, act('p06-go', id)]])]
}
const visit = async (page, path) => { if (path[0].startsWith('nav')) for (const s of ['.scrim', '.quick ' + act('close')]) if (await page.locator(s).count()) await press(page, s)
  for (const s of path) { const target = page.locator(s).first(); if (s === act('toggle-prudent') && !await target.count()) continue; await target.click(s === '.scrim' ? { position: { x: 8, y: 8 } } : {}); await still(page) } }

describe('zero violazioni axe-core su ogni schermata', { concurrency: 3 }, () => {
  for (const [group, screens] of Object.entries(SCREENS)) test('P07-A11Y1 · ' + group, limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    for (const [name, path] of screens) { await visit(page, path); await audit(page, name) }
    assert.deepEqual(page.errors, [])
    await ctx.close()
  })
  test('P07-A11Y1 · dati, conferma, recupero e avvisi', limit, async () => {
    const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
    await openApp(h, page); page.setDefaultTimeout(8000)
    await more(page, 'Sicurezza dei dati'); await still(page); await audit(page, 'Sicurezza dei dati')
    await button(page, 'Backup e ripristino'); await still(page); await button(page, 'Prepara copia'); await page.getByRole('link', { name: 'Scarica copia di prova' }).waitFor(); await audit(page, 'Copia')
    await press(page, tab('home'), act('quick'), '[data-key="7"]', act('confirm')); await page.locator(act('undo')).waitFor(); await audit(page, 'Conferma')
    await press(page, act('close')); await page.evaluate(() => wealthUpdate.outdated()); await audit(page, 'Avviso di aggiornamento')
    await press(page, act('movements'), '.history-open, [data-action=history-open]'); await audit(page, 'Movimento')
    await ctx.close()
    const broken = await context(h, { deviceScaleFactor: 1 })
    await plant(h, broken.page, 'demo-phase06', { version: 9 }); await openApp(h, broken.page); await audit(broken.page, 'Recupero')
    await broken.ctx.close()
  })
})

const focused = page => page.evaluate(() => { let el = document.activeElement; while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  return el === document.body ? 'body' : (el.dataset.action ?? el.dataset.tab ?? el.dataset.key ?? el.localName) + ' ' + (el.getAttribute('aria-label') ?? el.textContent).replace(/\s+/g, ' ').trim().slice(0, 40) })
test('P07-A11Y2 · focus: titolo della nuova schermata, ritorno al comando di partenza, mai perso dopo un ridisegno', limit, async () => {
  const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
  await openApp(h, page); page.setDefaultTimeout(8000)
  await press(page, act('movements')); assert.equal(await focused(page), 'h1 Movimenti')
  await press(page, 'main .icon-button'); assert.match(await focused(page), /^movements /)
  await press(page, act('quick')); assert.equal(await focused(page), 'h1 Nuova spesa')
  await press(page, '[data-key="7"]'); assert.equal(await focused(page), '7 7')
  await press(page, act('pick-merchant')); assert.equal(await focused(page), 'h2 Esercente')
  await page.keyboard.press('Escape'); await still(page)
  assert.equal(await page.locator('.picker').count(), 0); assert.match(await focused(page), /^pick-merchant /)
  await page.keyboard.press('Escape'); await still(page)
  assert.equal(await page.locator('.quick').count(), 0); assert.match(await focused(page), /^quick /)
  await press(page, tab('wealth')); assert.match(await focused(page), /^wealth /)
  await press(page, act('p5-mode', 'piano'), act('p04-go', 'budget')); assert.equal(await focused(page), 'h1 Budget')
  await press(page, act('p04-back')); assert.match(await focused(page), /^p04-go .*Budget/)
  await press(page, tab('accounts'), '.phase02-host .account-row'); assert.match(await focused(page), /^h1 /)
  await ctx.close()
})
test('P07-A11Y3 · finestre: nome, sfondo irraggiungibile, importo digitato e rifiuti annunciati', limit, async () => {
  const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
  await openApp(h, page); page.setDefaultTimeout(8000); await press(page, act('quick'))
  for (const key of ['del', 'del', 'del', 'del', 'del', '4', '2', ',', '5']) await page.locator(`[data-key="${key}"]`).click()
  await page.waitForFunction(() => /^42,5 euro/.test(document.querySelector('#announce').textContent))
  for (const [action, name] of [['pick-merchant', 'Esercente'], ['pick-category', 'Categoria'], ['pick-method', 'Conto o carta'], ['pick-date', 'Data']]) {
    await press(page, act(action))
    assert.equal(await page.getByRole('dialog', { name, exact: true }).count(), 1, name)
    const reached = new Set()
    for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); reached.add(await page.evaluate(() => Boolean(document.activeElement.closest('.picker')) || document.activeElement === document.body)) }
    assert.deepEqual([...reached], [true], name + ': il focus resta nella finestra')
    await press(page, '.scrim')
  }
  await ctx.close()
})
test('P07-A11Y4 · barra di sole icone: nome, stato e area di tocco di ogni comando', limit, async () => {
  const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
  await openApp(h, page); page.setDefaultTimeout(8000)
  const nav = page.getByRole('navigation')
  for (const name of ['Home', 'Conti', 'Nuovo movimento', /^(Piano|Patrimonio)$/, 'Altro']) assert.equal(await nav.getByRole('button', { name, exact: true }).count(), 1, String(name))
  assert.equal(await nav.locator('[aria-current=page]').count(), 1)
  for (const box of await nav.locator('button').evaluateAll(list => list.map(b => b.getBoundingClientRect().toJSON()))) assert.ok(box.width >= 44 && box.height >= 44)
  await ctx.close()
})
test('P07-A11Y5 · importi, segni e grafici: segno meno vero, valuta, alternativa testuale con i valori', limit, async () => {
  const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
  await openApp(h, page); page.setDefaultTimeout(8000)
  const amounts = [], charts = []
  for (const [name, path] of [...SCREENS.uso.slice(0, 3), ['Radar', [tab('home'), act('radar')]], ['Analisi', [tab('home'), act('analysis')]], ...SCREENS.piano, ...SCREENS.previsioni.slice(0, 4)]) {
    await visit(page, path)
    amounts.push(...await page.locator('main .money').evaluateAll(list => list.map(e => e.textContent.replace(/\s/g, ' ').trim())))
    charts.push(...(await page.locator('main figure:not([aria-hidden]), main [role=img], main svg:not([aria-hidden=true])').evaluateAll(list => list.map(e => [e.getAttribute('role'), e.getAttribute('aria-label')]))).map(c => [name, ...c]))
  }
  assert.ok(amounts.length > 60 && charts.length >= 6, amounts.length + ' importi, ' + charts.length + ' grafici')
  // U+2212 is read «meno»; a hyphen is skipped. The euro sign belongs to the same text.
  for (const text of amounts) assert.match(text, /^([+−]?[\d.]+,\d\d €|N\/D)$/, text)
  for (const [name, role, label] of charts) { assert.equal(role, 'img', name); assert.match(label ?? '', /\d.*€|tabella|nessun dato|per cento/, name + ': ' + label) }
  await ctx.close()
})

// WCAG contrast of a text colour on what is really behind it: the page is photographed without its texts.
async function onPixels(page, selector) {
  const texts = await page.locator(selector).evaluateAll(list => list.flatMap(el => { const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []
    while (walker.nextNode()) { const node = walker.currentNode; if (!node.textContent.trim() || node.parentElement.closest('.visually-hidden')) continue; const range = document.createRange(); range.selectNodeContents(node); const r = range.getBoundingClientRect()
      if (r.width && r.top >= 0 && r.bottom <= innerHeight) out.push({ text: node.textContent.trim(), color: getComputedStyle(node.parentElement).color, r: [r.left, r.top, r.width, r.height].map(Math.round) }) } return out }))
  const roots = `for (const root of [document, ...[...document.querySelectorAll('*')].map(e => e.shadowRoot).filter(Boolean)])`
  await page.evaluate(`${roots} { const s = document.createElement('style'); s.dataset.bare = ''; s.textContent = '*, *::before, *::after { color: transparent !important }'; (root.head ?? root).append(s) }`)
  const image = (await page.screenshot({ scale: 'css' })).toString('base64')
  await page.evaluate(`${roots} root.querySelector('style[data-bare]')?.remove()`)
  const reader = await h.browser.newPage()
  const result = await reader.evaluate(async ({ image, texts }) => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + image)).blob()), canvas = new OffscreenCanvas(bitmap.width, bitmap.height), g = canvas.getContext('2d')
    g.drawImage(bitmap, 0, 0)
    const lum = rgb => { const [r, gr, b] = rgb.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * gr + .0722 * b }
    return texts.map(({ text, color, r }) => { const own = lum(color.match(/[\d.]+/g).slice(0, 3).map(Number)), data = g.getImageData(...r).data, ratios = []
      for (let i = 0; i < data.length; i += 4) { const back = lum([data[i], data[i + 1], data[i + 2]]); ratios.push((Math.max(own, back) + .05) / (Math.min(own, back) + .05)) }
      ratios.sort((a, b) => a - b); return { text, ratio: +ratios[Math.floor(ratios.length * .01)].toFixed(2) } })
  }, { image, texts })
  await reader.close()
  return result
}
test('P07-A11Y6 · contrasto misurato sui pixel: testi ≥ 4,5:1 (tre testi delle carte solo con «Aumenta contrasto»); colori ≥ 4,5:1; identità invariata', limit, async () => {
  const measured = async page => {
    await openApp(h, page); page.setDefaultTimeout(8000)
    const seen = [...await onPixels(page, '.masthead, .hero, .dominant')]
    await press(page, tab('accounts')); await page.locator('.phase02-host .signature-card').first().scrollIntoViewIfNeeded(); await still(page)
    seen.push(...await onPixels(page, '.phase02-host .signature-card'), ...await onPixels(page, '.phase02-host .signature-hero'))
    await press(page, tab('home'), act('quick')); seen.push(...await onPixels(page, '.sheet-head, .merchant, .entry, .primary'))
    assert.ok(seen.length > 20, String(seen.length))
    console.log('contrasto minimo:', JSON.stringify([...seen].sort((a, b) => a.ratio - b.ratio).slice(0, 4)))
    return seen.filter(x => x.ratio < 4.5).map(x => x.text).sort()
  }
  const strong = await context(h, { deviceScaleFactor: 1, contrast: 'more' })
  assert.deepEqual(await measured(strong.page), [])
  await strong.ctx.close()
  const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
  // Open decision of the PO: the approved card texture, unchanged, leaves these three below the threshold.
  assert.deepEqual(await measured(page), ['164,39 €', 'CREDIT', 'DEBIT'])
  const ratio = await page.evaluate(() => { const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b }
    const css = getComputedStyle(document.documentElement), of = name => lum(css.getPropertyValue(name).trim().toUpperCase()), back = of('--obsidian')
    return Object.fromEntries(['--gold', '--sage', '--ivory', '--muted', '--faint', '--warn', '--money'].map(n => [n, (of(n) + .05) / (back + .05)])) })
  for (const [name, value] of Object.entries(ratio)) assert.ok(value >= 4.5, name + ' ' + value)
  // The identity approved by the PO is untouched.
  assert.deepEqual(await page.evaluate(() => ['--obsidian', '--gold', '--ivory', '--sage', '--money', '--muted'].map(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toUpperCase())), ['#080A0D', '#C4A875', '#E8DFCD', '#91B5A0', '#F5F5F5', '#A7A49F'])
  await ctx.close()
})
test('P07-A11Y7 · testo al 200%: nulla esce dallo schermo o viene tagliato; alla misura normale l’aspetto non cambia', limit, async () => {
  const { ctx, page } = await context(h, { deviceScaleFactor: 1 })
  await openApp(h, page); page.setDefaultTimeout(8000)
  assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.body).fontSize, document.documentElement.classList.contains('large')]), ['15px', false])
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' }); await page.waitForFunction(() => document.documentElement.classList.contains('large'))
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontSize), '30px')
  const lost = []
  for (const [name, path] of Object.values(SCREENS).flat()) {
    await visit(page, path)
    lost.push(...(await page.evaluate(() => { const out = [], walk = root => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot)
      const box = el.getBoundingClientRect(); if (!box.width || el.closest('.visually-hidden, .sr-only, svg, [aria-hidden=true], [inert]') || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
      const range = document.createRange(); range.selectNodeContents(el); const t = range.getBoundingClientRect(), css = getComputedStyle(el)
      if (t.right > innerWidth + 1 || t.left < -1 || (el.scrollWidth > el.clientWidth + 1 && css.overflowX !== 'visible' && css.display !== 'inline')) out.push(el.className + ' ' + el.textContent.trim().slice(0, 30)) } }
      walk(document)
      // Texts on top of each other: the box of the words, not of their elements.
      const roots = [document, ...[...document.querySelectorAll('*')].map(e => e.shadowRoot).filter(Boolean)], words = []
      for (const root of roots) for (const el of root.querySelectorAll('main *, .phase02-body *')) { if (el.closest('.visually-hidden, .sr-only, svg, [aria-hidden=true], [inert], nav, .picker')) continue
        for (const node of el.childNodes) { if (node.nodeType !== 3 || !node.textContent.trim()) continue; const range = document.createRange(); range.selectNodeContents(node); for (const r of range.getClientRects()) if (r.width) words.push([node, r]) } }
      for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) { const [n, p] = words[i], [m, q] = words[j]
        if (n !== m && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > Math.min(p.height, q.height) * .4) out.push('sovrapposti: ' + n.textContent.trim().slice(0, 25) + ' / ' + m.textContent.trim().slice(0, 25)) }
      return out })).map(text => name + ' › ' + text))
    if (name === 'Nuova spesa') { await page.locator(act('confirm')).scrollIntoViewIfNeeded(); const box = await page.locator(act('confirm')).boundingBox(); if (box.y + box.height > 845) lost.push('Registra non raggiungibile') }
    if (['Home', 'Piano', 'Conti'].includes(name)) await shot(page, 'p07-200-' + name.toLowerCase())
  }
  assert.deepEqual(lost, [])
  await ctx.close()
})
test('P07-A11Y8 · movimento ridotto: nessuna animazione né transizione, Shadow DOM compreso', limit, async () => {
  const { ctx, page } = await context(h, { deviceScaleFactor: 1, reducedMotion: 'reduce' })
  await openApp(h, page); page.setDefaultTimeout(8000)
  for (const path of [[tab('home'), act('quick'), act('pick-merchant')], ['.scrim', act('close'), tab('accounts')], [tab('wealth')]]) {
    await visit(page, path)
    assert.deepEqual(await page.evaluate(() => { const out = [], walk = root => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot); const s = getComputedStyle(el)
      if (s.animationName !== 'none' || s.transitionDuration.split(',').some(d => parseFloat(d) > 0)) out.push(el.localName + '.' + el.className) } }; walk(document); return [...new Set(out)] }), [])
  }
  await ctx.close()
})
