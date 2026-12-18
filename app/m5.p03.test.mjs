// Phase 03 · M5 Spending Intelligence and P03-T1–T4 in the Phase 03 QA build (Chromium, iPhone viewport): totals
// equivalent across Home, Movimenti, Analisi and CSV; drill-down; review; structure; catalog of categories (create,
// subcategory, archive, restore), merchants and rules; multiple operations with preview and one atomic plan.
// Synthetic demo data only. Chromium is not Safari/iPhone: physical certification NOT RUN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { clearOfNavigation, harness, homeFigures, open, settle, shot, tap, text } from './p03-helpers.mjs'

let h
before(async () => { h = await harness('m5-p03-') })
after(async () => { await h?.close() })
const euro = s => { const m = s.match(/(−|-|\+)?(\d[\d.]*),(\d{2})/); return BigInt((m[1] === '−' || m[1] === '-' ? '-' : '') + m[2].replace(/\./g, '') + m[3]) }

test('M5: stessi totali in Home, Movimenti, Analisi e CSV; dettaglio dei movimenti; viste e periodi', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await homeFigures(page)
  const home = await text(page, '.flows')
  const homeAll = await text(page)
  const homeOut = euro(home.split('Uscite')[1])
  await tap(page, '[data-action=movements]')
  const mov = await text(page, '.history-month')
  const movOut = euro(mov.split('Uscite')[1]), movNet = euro(mov.split('Flusso netto')[1])
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=history-export]')])
  const csv = Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8').replace('﻿', '').trim().split('\r\n')
  const col = csv[0].split(';').indexOf('Effetto economico')
  const csvNet = csv.slice(1).reduce((t, line) => { const v = line.split(';')[col].replace(/"/g, ''); return v ? t + euro(v) : t }, 0n)
  await homeFigures(page)
  await tap(page, '[data-action=analysis]')
  const an = await text(page)
  // D76: no coverage declared and differences to classify → observed totals, clearly named; saving and comparison N/D.
  const anOut = euro(an.split('Spese osservate · periodo in corso')[1])
  assert.equal(anOut, homeOut); assert.equal(anOut, movOut)
  assert.equal(csvNet, movNet, 'CSV effects add up to the same net flow')
  assert.match(an, /Risparmio\s*N\/D\s*N\/D: differenze da classificare/)
  assert.match(an, /Nessun confronto: copertura del periodo non confermata/)
  assert.equal(an.match(/Incompleto/g).length, 1, "incompleteness stated once")
  assert.match(an, /L’assenza di movimenti non prova l’assenza di spese/)
  // Incomplete figures: the same statement (data.monthStatus) in Home, Movimenti and Analisi.
  const flags = [/Incompleto/.test(homeAll), /Incompleto/.test(mov), /Incompleto/.test(an)]
  const gap = t => t.match(/Incompleto · ([\d.]+,\d{2})/)?.[1] ?? null
  assert.ok(gap(homeAll) === gap(mov) && gap(mov) === gap(an), 'same amount to classify: ' + [gap(homeAll), gap(mov), gap(an)])
  assert.ok(flags.every(f => f === flags[0]), JSON.stringify(flags))
  assert.ok(await clearOfNavigation(page))
  await shot(page, 'p03-analysis')
  // Drill-down: the movements behind a category, same total.
  const bar = page.locator('.ed-bar').first()
  const barTotal = euro(await bar.innerText())
  await bar.click(); await settle(page)
  const drill = await text(page)
  assert.equal(euro(drill.split('Dicembre 2026')[1]), barTotal)
  await shot(page, 'p03-analysis-drill')
  // Classify one movement only (M5 § 2.7): the category suggestion stays for the others.
  await tap(page, '.ed-row[data-action=m5-classify]')
  await tap(page, '[data-action=m5-need][data-id=discretionary]')
  await tap(page, '[data-action=m5-classify-save]')
  assert.match(await text(page), /discrezionale/)
  await tap(page, '[data-action=m34-back-m5]')
  // Periods: quarter, year, custom range; partial flagged.
  await tap(page, '[data-action=m5-kind][data-id=quarter]')
  assert.match(await text(page), /Q4 2026 Spese osservate · periodo in corso/)
  await tap(page, '[data-action=m5-kind][data-id=year]')
  assert.match(await text(page), /2026 Spese osservate · periodo in corso/)
  await tap(page, '[data-action=m5-kind][data-id=custom]')
  await page.fill('[data-field=m5-from]', '01/11/2026'); await page.fill('[data-field=m5-to]', '30/11/2026'); await tap(page, '[data-action=m5-custom]')
  assert.match(await text(page), /1 nov 2026 – 30 nov 2026 Spese osservate [\d.]+,\d{2} € .*Copertura non confermata .*Risparmio N\/D/)
  // D76: the person declares once since when every movement is recorded; November (no differences) becomes confirmed,
  // December stays incomplete (differences to classify). A wrong declaration is refused with a reason.
  await tap(page, '[data-action=m5-coverage]')
  await shot(page, 'p03-coverage')
  await page.fill('[data-field=cov-since]', '01/01/2030'); await tap(page, '[data-action=m5-coverage-save]')
  assert.match(await text(page), /La data non può essere futura/)
  await page.fill('[data-field=cov-since]', '01/11/2026'); await tap(page, '[data-action=m5-coverage-save]')
  const nov = await text(page)
  assert.match(nov, /Copertura registrata/)
  assert.match(nov, /1 nov 2026 – 30 nov 2026 Spese effettive [\d.]+,\d{2} € .*Copertura confermata .*Entrate effettive 2\.450,00 € Risparmio \+1\.273,52 € Tasso 52,0 %/)
  await tap(page, '[data-action=m5-kind][data-id=month]')
  assert.match(await text(page), /Spese osservate · periodo in corso .*Incompleto .*Risparmio N\/D N\/D: differenze da classificare/)
  for (const [id, re] of [['trends', /Media mensile delle spese N\/D Servono almeno 3 mesi/], ['anomalies', /Segnalazioni statistiche calcolate sul dispositivo, non frodi accertate/],
    ['merchants', /Esselunga \d+ acquisti · media/], ['patterns', /Servono almeno 30 acquisti in 8 settimane \(ora \d+ in 5 settimane con copertura confermata\)/], ['structure', /Fisse e variabili .* Essenziali e discrezionali/],
    ['lifestyle', /Servono 12 mesi completi/], ['opportunities', /Ipotesi, non risparmi garantiti/], ['projection', /Spese previste nel 2026 N\/D .* Consuntivo/],
    ['review', /Revisione mensile Dicembre 2026 Mese in corso .*Risparmio N\/D .*Incompleto .* La revisione non chiude il periodo contabile/]]) {
    await tap(page, `[data-action=m5-go][data-id=${id}]`)
    assert.match(await text(page), re, id)
    assert.ok(await clearOfNavigation(page), id + ' under the navigation')
    await shot(page, 'p03-analysis-' + id)
    await tap(page, '[data-action=m34-back-m5]')
  }
  await tap(page, '[data-action=m5-go][data-id=review]')
  await tap(page, '[data-action=m5-review-shift][data-id="-1"]')
  assert.match(await text(page), /Novembre 2026 Mese concluso Il periodo contabile resta aperto .*Risparmio \+1\.273,52 € .*Copertura confermata/)
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P03-T1/T2/T3: categorie (nuova, sottocategoria, archivio e ripristino), esercenti con alias, regole', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await tap(page, 'nav [data-tab=more]')
  await tap(page, '[data-action=catalog][data-id=categories]')
  await shot(page, 'p03-categories')
  await tap(page, '[data-action=cat-new]')
  await page.fill('[data-field=cat-label]', 'Panetteria')
  await tap(page, '[data-action=cat-icon][data-id=groceries]')
  await tap(page, '[data-action=cat-parent]', { hasText: 'Spesa' })
  await shot(page, 'p03-category-form')
  await tap(page, '[data-action=cat-save]')
  assert.match(await text(page), /Spesa 1 sottocategorie Panetteria Sottocategoria/)
  // New ordinary movements can use it at once (the categories every form offers come from the same book index).
  const offered = async () => { await tap(page, '[data-action=catalog-back]'); await tap(page, '[data-action=radar]'); await tap(page, '[data-action=m34-go][data-id=recurrences]')
    await tap(page, '[data-action=m34-new]'); const t = await text(page); await page.goto(h.origin); await page.waitForSelector('.home-links')
    await tap(page, 'nav [data-tab=more]'); await tap(page, '[data-action=catalog][data-id=categories]'); return t }
  assert.match(await offered(), /Panetteria/)
  await tap(page, '.ed-row', { hasText: 'Panetteria' })
  await page.fill('[data-field=cat-label]', 'Forno e pane'); await tap(page, '[data-action=cat-save]')
  assert.match(await text(page), /Forno e pane Sottocategoria/)
  // D74: the custom subcategory gets an explained suggestion from its parent, never a confirmed choice.
  await tap(page, '[data-action=catalog-back]'); await tap(page, '[data-action=analysis]'); await tap(page, '[data-action=m5-go][data-id=structure]')
  assert.match(await text(page), /Forno e pane Suggerita Variabile · Essenziale · Suggerita dalla categoria «Spesa»/)
  await tap(page, '.ed-row', { hasText: 'Forno e pane' })
  assert.match(await text(page), /Suggerita dalla categoria «Spesa»\. Salvala o cambiala per renderla tua/)
  await shot(page, 'p03-structure-custom')
  await page.goto(h.origin); await page.waitForSelector('.home-links')
  await tap(page, 'nav [data-tab=more]'); await tap(page, '[data-action=catalog][data-id=categories]')
  await tap(page, '.ed-row', { hasText: 'Spesa' })
  await tap(page, '[data-action=cat-archive][data-id=archive]')
  assert.match(await text(page), /Archivia prima le sue sottocategorie/)
  await tap(page, '[data-action=m34-back-cat]')
  await tap(page, '.ed-row', { hasText: 'Forno e pane' }); await tap(page, '[data-action=cat-archive][data-id=archive]')
  assert.match(await text(page), /Categoria archiviata.* Archiviate 1 Forno e pane Archiviata/)
  await shot(page, 'p03-categories-archived')
  assert.doesNotMatch(await offered(), /Forno e pane/, 'an archived category is not offered for new movements')
  await tap(page, '.ed-row', { hasText: 'Forno e pane' }); await tap(page, '[data-action=cat-archive][data-id=restore]')
  assert.match(await text(page), /Categoria ripristinata/)
  // Merchants: alias confirmed by the person; movements recognised; never an automatic merge.
  await tap(page, '[data-action=catalog-back]'); await tap(page, 'nav [data-tab=more]')
  await tap(page, '[data-action=catalog][data-id=merchants]')
  await tap(page, '[data-action=mer-new]')
  await page.fill('[data-field=mer-name]', 'Esselunga'); await page.fill('[data-field=mer-aliases]', 'Esselunga')
  await tap(page, '[data-action=mer-cat]', { hasText: 'Spesa' }); await tap(page, '[data-action=mer-save]')
  await tap(page, '.ed-row', { hasText: 'Esselunga' })
  assert.match(await text(page), /Movimenti associati .* \d+ movimenti · totale/)
  await shot(page, 'p03-merchant')
  await tap(page, '[data-action=m34-back-cat]')
  await tap(page, '[data-action=mer-new]')
  await page.fill('[data-field=mer-name]', 'Altro Esselunga'); await page.fill('[data-field=mer-aliases]', 'Esselunga'); await tap(page, '[data-action=mer-save]')
  assert.match(await text(page), /Un alias appartiene già a un altro esercente: nessuna fusione automatica/)
  await tap(page, '[data-action=m34-back-cat]')
  // Rules: create, correct, deactivate, reactivate.
  await tap(page, '[data-action=mer-tab][data-id=rules]'); await tap(page, '[data-action=rule-new]')
  await page.fill('[data-field=rule-pattern]', 'Bar Centrale'); await tap(page, '[data-action=rule-cat]', { hasText: 'Bar e caffè' }); await tap(page, '[data-action=rule-save]')
  assert.match(await text(page), /BAR CENTRALE Attiva Uscite → Bar e caffè/)
  await tap(page, '.ed-row', { hasText: 'BAR CENTRALE' }); await tap(page, '[data-action=rule-retire]')
  assert.match(await text(page), /BAR CENTRALE Disattivata/)
  await tap(page, '.ed-row', { hasText: 'BAR CENTRALE' }); await tap(page, '[data-action=rule-cat]', { hasText: 'Ristoranti' }); await tap(page, '[data-action=rule-save]')
  assert.match(await text(page), /BAR CENTRALE Attiva Uscite → Ristoranti/)
  await shot(page, 'p03-rules')
  assert.deepEqual(errors, [])
  await ctx.close()
})

test('P03-T4: operazioni multiple — anteprima, una sola operazione atomica, esclusioni motivate, totali invariati', { timeout: 400000 }, async () => {
  const { ctx, page, errors } = await open(h)
  await tap(page, '[data-action=movements]')
  const totals = await text(page, '.history-month')
  await tap(page, '[data-action=history-select]')
  for (let i = 0; i < 4; i++) { await page.locator('.history-row').nth(i).click(); await page.waitForTimeout(120) }
  await tap(page, '[data-action=history-bulk]')
  await tap(page, '[data-action=history-bulk-cat]', { hasText: 'Ristoranti' })
  assert.ok(await page.locator('[data-action=history-bulk-apply]').isDisabled(), 'preview first')
  await tap(page, '[data-action=history-bulk-preview]')
  const preview = await text(page, '.history-bulk')
  assert.match(preview, /→ Ristoranti · Correzione tracciata \(D70\)/)
  await shot(page, 'p03-bulk-preview')
  const count = Number(preview.match(/Applica a (\d+)/)[1])
  await tap(page, '[data-action=history-bulk-apply]')
  assert.match(await text(page), count === 1 ? /Modifica applicata a 1 movimento/ : new RegExp(`Modifica applicata a ${count} movimenti in un’unica operazione`))
  // A D70 correction adds its reversal and the corrected movement (the count grows): the month's money does not change.
  const money = t => t.replace(/\d+ movimenti.*$/, '')
  assert.equal(money(await text(page, '.history-month')), money(totals), 'amounts and dates never change')
  // D73: more than 16 commands is refused as a whole before any write — never a silent partial change.
  await tap(page, '[data-action=history-select]')
  const rows = page.locator('.history-row')
  const all = Math.min(await rows.count(), 40)
  for (let i = 0; i < all; i++) { await rows.nth(i).click(); await page.waitForTimeout(60) }
  await tap(page, '[data-action=history-bulk]'); await tap(page, '[data-action=history-bulk-op][data-id=tag-add]')
  await page.fill('[data-field=history-bulk-tag]', 'limite'); await tap(page, '[data-action=history-bulk-preview]')
  assert.match(await text(page, '.history-bulk'), /Al massimo 16 movimenti per operazione: riduci la selezione/)
  assert.ok(await page.locator('[data-action=history-bulk-apply]').isDisabled())
  await tap(page, '[data-action=history-bulk-close]'); await tap(page, '[data-action=history-select]')
  await page.fill('[data-field=history-query]', 'limite'); await page.waitForTimeout(600)
  assert.match(await text(page), /Nessun movimento|0 risultati/, 'nothing was tagged')
  await page.fill('[data-field=history-query]', ''); await settle(page)
  // Tags: add to two movements in one plan.
  await tap(page, '[data-action=history-select]')
  for (let i = 0; i < 2; i++) { await page.locator('.history-row').nth(i).click(); await page.waitForTimeout(120) }
  await tap(page, '[data-action=history-bulk]'); await tap(page, '[data-action=history-bulk-op][data-id=tag-add]')
  await page.fill('[data-field=history-bulk-tag]', 'vacanza'); await tap(page, '[data-action=history-bulk-preview]')
  assert.match(await text(page, '.history-bulk'), /\+ vacanza · Tag/)
  await tap(page, '[data-action=history-bulk-apply]')
  await page.fill('[data-field=history-query]', ''); await settle(page)
  assert.deepEqual(errors, [])
  await ctx.close()
})
