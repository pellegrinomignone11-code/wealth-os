// Phase 03 · M5 Spending Intelligence and P03-T1/T2/T3 — Signature Editorial screens. Figures come from the shared
// rules (insights.js); every aggregate opens the movements behind it; estimates and hypotheses are labelled; no data
// is N/D, never zero; no score of financial health.
import { escape, ICON, money, plain } from '../ui/components.js'
import { glyph } from '../ui/glyphs.js'
import * as E from '../p03/editorial.js'
import { CATEGORY_GLYPH } from '../ui/glyphs.js'
import { COVERAGE_LABEL } from '../p03/coverage.js'

const { day, percent, monthLabel, monthShort } = E
const sign = minor => money(minor, { sign: true })
const PERIOD_KIND = [['month', 'Mese'], ['quarter', 'Trimestre'], ['year', 'Anno'], ['custom', 'Intervallo']]
const NATURE = { fixed: 'Fissa', variable: 'Variabile' }, NEED = { essential: 'Essenziale', discretionary: 'Discrezionale' }
export const periodLabel = p => p.kind === 'month' ? monthLabel(p.value) : p.kind === 'quarter' ? `${p.value.slice(5)} ${p.value.slice(0, 4)}` : p.kind === 'year' ? p.value : `${day(p.from)} – ${day(p.to)}`
// A partial period is compared with the whole previous one: the percentage always says so, with the days elapsed.
export const partialNote = p => `periodo in corso, ${p.elapsed} ${p.elapsed === 1 ? 'giorno' : 'giorni'} su ${p.length}: confronto con l’intero periodo precedente`
const changeLine = (o, field) => !o.change ? (o.coverage.complete ? `Nessun confronto: periodo precedente ${o.previousCoverage.status === 'none' ? 'senza dati' : o.previousCoverage.status === 'incomplete' ? 'incompleto' : 'non coperto'}` : 'Nessun confronto: copertura del periodo non confermata')
  : `${sign(o.change[field])} (${percent(o.change[field + 'Bp'])}) rispetto a ${periodLabel(o.previous)}${o.partial ? ' · ' + partialNote(o.period) : ''}`
// The same statement as Home and Movimenti when differences remain to be classified (metric-quality).
// D76: the coverage of a figure, said with its reason; observed totals stay visible, completeness-dependent ones N/D.
export const coverageLine = c => c.status === 'incomplete' ? '' : `<p class="ed-coverage ${c.status}" role="note">${E.status(COVERAGE_LABEL[c.status])}${c.reason !== COVERAGE_LABEL[c.status] ? `<span class="caption">${escape(c.reason)}</span>` : ''}</p>`
const savingValue = o => o.saving === null ? '<span class="money nd">N/D</span>' : sign(o.saving)
const savingNote = o => o.saving === null ? (o.coverage.status === 'incomplete' ? 'N/D: differenze da classificare' : `N/D: ${COVERAGE_LABEL[o.coverage.status].toLowerCase()}`)
  : o.rateBp === null ? 'Tasso N/D: nessuna entrata' : `Tasso ${percent(o.rateBp, false)}${o.partial ? ' · periodo in corso' : ''}`
export const qualityFlag = q => q?.quality === 'incomplete' ? `<p class="flag history-quality">Incompleto · ${plain(q.gap)} di differenze da classificare${q.months.length > 1 ? ` in ${q.months.length} mesi` : ''}</p>` : ''

// ---------- Home link (inside .home-links, Home identity unchanged) ----------
export const analysisRow = detail => `<button class="row" data-action="analysis">${glyph('wealth', ICON, 'accent')}<span class="row-text"><span>Analisi</span><span class="caption">${escape(detail)}</span></span><span class="row-trailing"></span>${glyph('chevron', ICON, 'quiet')}</button>`

// ---------- Overview ----------
export function overviewView(st, n) {
  const o = st.overview
  const series = st.series.map(s => ({ label: monthShort(s.month), minor: s.expenses, partial: s.partial, on: o.period.kind === 'month' && s.month === o.period.value }))
  const custom = st.spec.kind === 'custom'
  return E.page({ cls: 'analysis', title: 'Analisi', back: 'm5-home', notice: st.notice, body: `
    ${E.segmented('m5-kind', PERIOD_KIND, id => id === st.spec.kind, 'Periodo')}
    ${custom ? `<div class="ed-split">${E.field('Dal (gg/mm/aaaa)', 'm5-from', st.fromText, 'inputmode="numeric"')}${E.field('Al (gg/mm/aaaa)', 'm5-to', st.toText, 'inputmode="numeric"')}</div>${E.formError(st.error)}${E.secondary('m5-custom', 'Applica')}<p class="ed-context ed-gap">${escape(periodLabel(o.period))}</p>`
      : `<div class="ed-month"><button class="icon-button" data-action="m5-shift" data-id="-1" aria-label="Periodo precedente">${glyph('chevron', ICON, 'flip')}</button>
      <h2>${escape(periodLabel(o.period))}</h2><button class="icon-button" data-action="m5-shift" data-id="1" aria-label="Periodo successivo">${glyph('chevron', ICON)}</button></div>`}
    ${E.hero({ label: `${o.coverage.complete ? 'Spese effettive' : 'Spese osservate'}${o.partial ? ' · periodo in corso' : ''}`, value: money(o.expenses), context: changeLine(o, 'expenses') })}
    ${coverageLine(o.coverage)}
    ${qualityFlag(st.quality)}
    ${E.pair([{ label: o.coverage.complete ? 'Entrate effettive' : 'Entrate osservate', value: money(o.income) }, { label: 'Risparmio', value: savingValue(o), note: savingNote(o) }])}
    ${st.declared ? '' : `${E.note('L’assenza di movimenti non prova l’assenza di spese. Dichiara da quando registri tutti i movimenti: risparmio, confronti, tendenze e proiezioni useranno solo i periodi confermati.', 'info')}${E.secondary('m5-coverage', 'Dichiara la copertura')}`}
    ${E.section('Ultimi 12 mesi', E.columns(series, { label: 'Spese per mese' }) + '<p class="caption ed-foot">Mesi senza dati: trattino, mai zero. Tratteggiati: mese in corso o copertura non confermata (cifre osservate).</p>')}
    ${E.section('Per categoria', o.top.length ? E.bars([...o.byGroup].filter(([, v]) => v !== 0n).sort((a, b) => (b[1] > a[1] ? 1 : -1)).map(([id, minor]) => ({ id, label: n.category(id), minor,
      shareBp: o.expenses > 0n ? Number(minor * 10000n / o.expenses) : 0, detail: o.expenses > 0n ? `${percent(Number(minor * 10000n / o.expenses), false)} delle spese` : '' })), 'm5-drill')
      : '<p class="caption">Nessuna spesa nel periodo.</p>')}
    ${E.rows([
      E.row({ icon: 'calendar', label: 'Revisione mensile', detail: 'Riepilogo del mese, variazioni, elementi da verificare', action: 'm5-go', id: 'review' }),
      E.row({ icon: 'trend', label: 'Andamenti', detail: st.trends.average !== null ? `Media mensile ${plain(st.trends.average)} su ${st.trends.averageMonths} mesi` : 'Storico insufficiente per la media', action: 'm5-go', id: 'trends' }),
      E.row({ icon: 'alert', label: 'Anomalie', detail: st.anomalies.length ? `${st.anomalies.length} da guardare` : 'Nessuna segnalazione', action: 'm5-go', id: 'anomalies' }),
      E.row({ icon: 'store', label: 'Esercenti', detail: 'Spesa, frequenza e andamento per esercente', action: 'm5-go', id: 'merchants' }),
      E.row({ icon: 'clock', label: 'Abitudini', detail: 'Giorni, frequenza, piccole spese ripetute', action: 'm5-go', id: 'patterns' }),
      E.row({ icon: 'layers', label: 'Struttura delle spese', detail: 'Fisse e variabili, essenziali e discrezionali', action: 'm5-go', id: 'structure' }),
      E.row({ icon: 'scale', label: 'Stile di vita', detail: 'Entrate, spese e risparmio nel tempo', action: 'm5-go', id: 'lifestyle' }),
      E.row({ icon: 'coins', label: 'Opportunità di risparmio', detail: st.opportunities.length ? `${st.opportunities.length} ipotesi da valutare` : 'Nessuna ipotesi supportata dai dati', action: 'm5-go', id: 'opportunities' }),
      E.row({ icon: 'percent', label: 'Proiezione annuale', detail: 'Consuntivo, previsione e scenario', action: 'm5-go', id: 'projection' }),
      E.row({ icon: 'shield', label: 'Copertura dei dati', detail: st.declared ? 'Periodi in cui registri tutti i movimenti' : 'Non dichiarata', action: 'm5-coverage' })])}
    <p class="caption ed-foot">Analisi locali e ripetibili, sui movimenti registrati. Trasferimenti, saldi carta e rettifiche storiche esclusi dai consumi.</p>` })
}
// Drill-down: the movements behind a figure, with the same total.
export function drillView(p, n) {
  return E.page({ cls: 'analysis', title: p.title, back: 'm34-back-m5', body: `
    ${E.hero({ label: p.subtitle, value: money(p.total), context: `${p.movements.length} ${p.movements.length === 1 ? 'movimento' : 'movimenti'} · stesso totale dell’analisi` })}
    ${E.rows(p.movements.map(m => E.row({ icon: CATEGORY_GLYPH[m.categoryId] ?? 'shopping', label: m.reason || '—', detail: `${day(m.date)} · ${n.category(m.categoryId)}${m.structure ? ' · ' + m.structure : ''}`,
      trailing: money(-m.minor, { sign: true }), action: m.classifiable ? 'm5-classify' : '', id: m.id })))}
    ${p.movements.some(m => m.classifiable) ? E.note('Tocca una spesa per classificarla come fissa o variabile, essenziale o discrezionale: vale solo per quel movimento.') : ''}` })
}

// ---------- Trends ----------
export function trendsView(st, n) {
  const t = st.trends
  return E.page({ cls: 'analysis', title: 'Andamenti', back: 'm34-back-m5', body: `
    ${E.hero({ label: 'Media mensile delle spese', value: t.average === null ? '<span class="money nd">N/D</span>' : money(t.average),
      context: t.average === null ? `Servono almeno 3 mesi completi con dati (ora ${t.averageMonths}).` : `Ultimi ${t.averageMonths} mesi completi`})}
    ${E.columns(t.series.map(s => ({ label: monthShort(s.month), minor: s.expenses, partial: s.partial })), { label: 'Spese per mese' })}
    ${E.section('Confronto omogeneo', t.homogeneous ? `<div class="ed-rows">${E.kv(monthLabel(t.homogeneous.month), money(t.homogeneous.now))}${E.kv('Stesso mese, anno precedente', money(t.homogeneous.lastYear))}
      ${E.kv('Variazione', `${sign(t.homogeneous.delta)} · ${percent(t.homogeneous.bp)}`)}</div>` : '<p class="caption">Nessun mese completo dell’anno precedente da confrontare.</p>')}
    ${E.section('Categorie in movimento', t.moving.length ? E.rows(t.moving.map(m => E.row({ icon: m.direction === 'up' ? 'trend' : 'down', label: n.category(m.id),
      detail: `Media degli ultimi 3 mesi ${plain(m.recent)} contro ${plain(m.before)} dei 3 precedenti`, statusText: m.direction === 'up' ? 'In crescita' : 'In calo', trailing: `${percent(m.bp)}` })))
      : '<p class="caption">Nessuna variazione oltre il 20 % e 10,00 € al mese, o storico inferiore a 6 mesi completi.</p>')}
    ${E.section('Possibile tendenza stagionale', t.seasonal ? (t.seasonal.length ? E.rows(t.seasonal.map(s => E.row({ icon: 'calendar', label: monthLabel('2000-' + s.month).replace(' 2000', ''),
      detail: `Media su 2 anni ${plain(s.average)} · possibile tendenza, non una certezza statistica`, trailing: percent(s.bp) }))) + E.note('Due anni di dati indicano una possibile tendenza stagionale: non bastano per una conclusione statistica.')
      : '<p class="caption">Nessun mese stagionalmente più costoso.</p>')
      : '<p class="caption">Servono due anni completi di dati.</p>')}` })
}

// ---------- Anomalies ----------
const ANOMALY = { high: 'Spesa insolitamente elevata', increase: 'Incremento ricorrente', category: 'Variazione della categoria', unusual: 'Pagamento insolito' }
export function anomaliesView(st, n, base) {
  return E.page({ cls: 'analysis', title: 'Anomalie', back: 'm34-back-m5', notice: st.notice, body: `
    ${st.anomalies.length ? E.rows(st.anomalies.map((a, i) => E.row({ icon: 'alert', label: ANOMALY[a.type], detail: `${day(a.date)} · ${a.merchant ? base.merchant(a.merchant) : n.category(a.groupId)}`,
      trailing: money(a.observed), action: 'm5-open', id: 'anomaly|' + i }))) : E.empty('Nessuna segnalazione negli ultimi 90 giorni.', 'check')}
    ${E.note('Segnalazioni statistiche calcolate sul dispositivo, non frodi accertate. Ognuna mostra valore osservato, riferimento e motivo.')}` })
}
export function anomalyView(a, n, base) {
  return E.page({ cls: 'analysis', title: ANOMALY[a.type], back: 'm34-back-m5', body: `
    ${E.hero({ label: a.merchant ? base.merchant(a.merchant) : n.category(a.groupId), value: money(a.observed), context: `Valore osservato · ${day(a.date)}` })}
    <div class="ed-rows">${E.kv('Riferimento storico', money(a.reference))}${a.bp !== undefined ? E.kv('Variazione', percent(a.bp)) : ''}${E.kv('Categoria', escape(n.category(a.groupId)))}</div>
    ${E.note(a.reason)}
    ${E.section('Movimenti da verificare', E.rows(a.movements.map(m => E.row({ icon: 'doc', label: m.reason || '—', detail: day(m.date), trailing: money(m.effect, { sign: true }) }))))}
    ${E.secondary('m5-dismiss', 'Ignora la segnalazione')}
    ${E.note('Ignorata, la segnalazione non viene più proposta. Non è un giudizio sul movimento.')}` })
}

// ---------- Merchants ----------
export function merchantsView(st, base) {
  const list = st.merchants
  return E.page({ cls: 'analysis', title: 'Esercenti', back: 'm34-back-m5', aside: E.headAction('catalog', 'Gestisci', 'merchants'), body: `
    ${list.length ? E.rows(list.slice(0, st.limit).map((m, i) => E.row({ icon: 'store', label: base.merchant(m.key), detail: `${m.count} acquisti · media ${m.average === null ? 'N/D' : plain(m.average)}${m.last ? ' · ultimo ' + day(m.last) : ''}`,
      trailing: money(m.total), action: 'm5-open', id: 'merchant|' + i }))) : E.empty('Nessun esercente nelle spese registrate.', 'store')}
    ${list.length > st.limit ? E.secondary('m5-more', 'Mostra altri') : ''}
    ${E.note('Esercenti normalizzati e alias confermati: nomi simili restano distinti finché non li unisci con un alias.')}` })
}
export function merchantView(m, n, base) {
  return E.page({ cls: 'analysis', title: base.merchant(m.key), back: 'm34-back-m5', body: `
    ${E.hero({ label: 'Spesa totale', value: money(m.total), context: `${m.count} acquisti${m.last ? ' · ultimo ' + day(m.last) : ''}` })}
    ${E.pair([{ label: 'Importo medio', value: m.average === null ? 'N/D' : money(m.average) }, { label: 'Frequenza', value: m.frequencyDays === null ? 'N/D' : `ogni ${m.frequencyDays} gg` }])}
    ${m.months.length >= 2 ? E.section('Andamento', E.columns(m.months.slice(-12).map(([month, minor]) => ({ label: monthShort(month), minor })), { label: 'Spesa per mese' })) : ''}
    ${E.section('Categorie', E.rows(m.categories.map(c => E.row({ icon: CATEGORY_GLYPH[c.id] ?? 'shopping', label: n.category(c.id), trailing: money(c.minor) }))))}
    ${E.secondary('m5-drill-merchant', 'Vedi i movimenti', m.key)}` })
}

// ---------- Patterns ----------
export function patternsView(st, n, base) {
  const p = st.patterns
  if (!p.sufficient) return E.page({ cls: 'analysis', title: 'Abitudini', back: 'm34-back-m5', body: E.empty(`Servono almeno 30 acquisti in 8 settimane (ora ${p.purchases} in ${p.weeks} settimane con copertura confermata). Nessuna statistica senza dati sufficienti.`, 'clock') })
  const maxDay = p.weekdays.reduce((m, d) => d.minor > m ? d.minor : m, 0n) || 1n
  return E.page({ cls: 'analysis', title: 'Abitudini', back: 'm34-back-m5', body: `
    ${E.hero({ label: 'Acquisti a settimana', value: String(p.perWeek).replace('.', ','), context: `${p.purchases} acquisti in ${p.weeks} settimane` })}
    ${E.pair([{ label: 'Al giorno, feriali', value: money(p.weekdayPerDay) }, { label: 'Al giorno, fine settimana', value: money(p.weekendPerDay), note: p.weekendBp === null ? '' : `${percent(p.weekendBp)} rispetto ai feriali` }])}
    ${E.section('Per giorno della settimana', E.bars([1, 2, 3, 4, 5, 6, 0].map(i => p.weekdays[i]).map(d => ({ id: d.day, label: d.day, minor: d.minor, shareBp: Number(d.minor * 10000n / maxDay), detail: `${d.count} acquisti` }))))}
    ${E.section('Piccole spese ripetute', p.small.length ? E.rows(p.small.map(s => E.row({ icon: 'coins', label: base.merchant(s.merchant), detail: `${s.perMonth} al mese fino a 10,00 € · ultimi 3 mesi`, trailing: `${money(s.monthly)}<span class="caption">/mese</span>` })))
      : '<p class="caption">Nessuna piccola spesa ripetuta almeno 4 volte al mese.</p>')}
    ${E.section('Periodi del mese', E.bars(p.thirds.map(t => ({ id: t.label, label: `Giorni ${t.label}`, minor: t.minor, shareBp: t.shareBp, detail: `${percent(t.shareBp, false)} della spesa` }))))}
    ${p.recurringGroups.length ? E.section('Categorie ricorrenti', `<p class="caption">Presenti in ciascuno degli ultimi 3 mesi: ${escape(p.recurringGroups.map(n.category).join(', '))}.</p>`) : ''}` })
}

// ---------- Structure ----------
export function structureView(st, n) {
  const s = st.structure
  const total = s.nature.fixed + s.nature.variable + s.nature.unclassified || 1n
  const bar = (label, minor) => ({ id: label, label, minor, shareBp: Number(minor * 10000n / total), detail: `${percent(Number(minor * 10000n / total), false)}` })
  return E.page({ cls: 'analysis', title: 'Struttura delle spese', back: 'm34-back-m5', body: `
    <p class="ed-context">${escape(periodLabel(st.overview.period))} · classificazioni analitiche, distinte dalle categorie contabili</p>
    ${E.section('Fisse e variabili', E.bars([bar('Fisse', s.nature.fixed), bar('Variabili', s.nature.variable), bar('Non classificate', s.nature.unclassified)]))}
    ${E.section('Essenziali e discrezionali', E.bars([bar('Essenziali', s.need.essential), bar('Discrezionali', s.need.discretionary), bar('Non classificate', s.need.unclassified)]))}
    ${E.section('Per categoria', E.rows(st.structureRows.map(r => E.row({ icon: CATEGORY_GLYPH[r.id] ?? 'shopping', label: n.category(r.id),
      detail: `${r.nature ? NATURE[r.nature] : 'Non classificata'} · ${r.need ? NEED[r.need] : 'non classificata'} · ${r.reason}`, statusText: r.origin === 'suggested' ? 'Suggerita' : '', action: 'm5-open', id: 'structure|' + r.id }))))}
    ${E.note('Le classificazioni suggerite sono modificabili. Una scelta sulla categoria vale per tutte le sue spese, tranne quelle classificate una per una dal dettaglio dei movimenti.')}` })
}
export function classifyView(p, title, detail) {
  return E.page({ cls: 'analysis', title, back: 'm34-back-m5', body: `
    <p class="ed-context">${escape(detail)}</p>
    <p class="label ed-gap">Natura</p>${E.segmented('m5-nature', [['fixed', 'Fissa'], ['variable', 'Variabile'], ['', 'Non classificata']], id => (p.nature ?? '') === id)}
    <p class="label ed-gap">Necessità</p>${E.segmented('m5-need', [['essential', 'Essenziale'], ['discretionary', 'Discrezionale'], ['', 'Non classificata']], id => (p.need ?? '') === id)}
    ${p.origin === 'suggested' ? E.note(`${p.reason}. Salvala o cambiala per renderla tua: finché non la confermi non entra nelle analisi delle spese discrezionali.`) : p.reason ? E.note(p.reason, 'check') : ''}
    ${E.formError(p.error)}
    ${E.primary('m5-classify-save', 'Salva', { disabled: p.busy })}` })
}

// ---------- Lifestyle ----------
const LIFE = { structural: 'Cambiamento strutturale', recurring: 'Variazione ricorrente', occasional: 'Aumento occasionale' }
export function lifestyleView(st, n) {
  const l = st.lifestyle
  if (!l.sufficient) return E.page({ cls: 'analysis', title: 'Stile di vita', back: 'm34-back-m5', body: E.empty(`Servono 12 mesi completi con dati per confrontare due semestri (ora ${l.months}).`, 'scale') })
  const row = (label, x) => E.kv(label, x === null ? 'N/D' : `${money(x.recent)} <span class="caption">da ${plain(x.before)} · ${percent(x.bp)}</span>`)
  return E.page({ cls: 'analysis', title: 'Stile di vita', back: 'm34-back-m5', body: `
    <p class="ed-context">Media mensile degli ultimi 6 mesi completi contro i 6 precedenti.</p>
    <div class="ed-rows ed-gap">${row('Entrate', l.income)}${row('Spese', l.expenses)}${row('Spese discrezionali', l.discretionary)}
      ${E.kv('Tasso di risparmio', `${percent(l.rateBp.recent, false)} <span class="caption">da ${percent(l.rateBp.before, false)}</span>`)}</div>
    ${l.discretionary === null ? E.note('Spese discrezionali N/D: classifica le categorie in Struttura delle spese (i suggerimenti non bastano).') : ''}
    ${E.section('Categorie in aumento', l.categories.length ? E.rows(l.categories.map(c => E.row({ icon: CATEGORY_GLYPH[c.id] ?? 'shopping', label: n.category(c.id),
      detail: `${plain(c.recent)} al mese da ${plain(c.before)} · sopra la media in ${c.monthsAbove} mesi su 6`, statusText: LIFE[c.kind], trailing: sign(c.delta) })))
      : '<p class="caption">Nessun aumento persistente.</p>')}
    ${E.note('Trasferimenti, saldi carta, rettifiche tecniche e operazioni patrimoniali sono esclusi. L’analisi descrive le variazioni, non ne attribuisce le cause.')}` })
}

// ---------- Opportunities ----------
export function opportunitiesView(st, n, base) {
  return E.page({ cls: 'analysis', title: 'Opportunità di risparmio', back: 'm34-back-m5', notice: st.notice, body: `
    ${st.opportunities.length ? E.rows(st.opportunities.map((o, i) => E.row({ icon: 'coins', label: oppLabel(o, n, base), detail: o.reason, trailing: `${money(o.monthly)}<span class="caption">/mese</span>`, action: 'm5-open', id: 'opportunity|' + i })))
      : E.empty('Nessuna opportunità supportata dai dati osservati.', 'coins')}
    ${E.note('Ipotesi, non risparmi garantiti. Le simulazioni non cambiano il libro contabile, le ricorrenze né la disponibilità effettiva.')}` })
}
export const oppLabel = (o, n, base) => o.type === 'growing' || o.type === 'discretionary' ? n.category(o.label) : o.type === 'small' ? base.merchant(o.label) : o.label
export function opportunityView(p, n, base, simulate) {
  const o = p.item
  const sim = o.base !== undefined ? simulate(o.base, p.reductionBp) : { monthly: o.monthly, annual: o.annual }
  return E.page({ cls: 'analysis', title: 'Opportunità', back: 'm34-back-m5', body: `
    ${E.hero({ label: oppLabel(o, n, base), value: money(sim.monthly), context: `potenziale al mese · ${plain(sim.annual)} all’anno`, estimate: true })}
    <div class="ed-rows">${E.kv('Evidenza', escape(o.evidence))}${E.kv('Motivazione', escape(o.reason))}</div>
    ${o.base !== undefined ? `<p class="label ed-gap">Ipotesi di riduzione</p>${E.segmented('m5-reduction', [['1000', '10 %'], ['2000', '20 %'], ['3000', '30 %'], ['5000', '50 %']], id => Number(id) === p.reductionBp)}` : ''}
    ${E.note(o.base !== undefined ? `Ipotesi: riduzione del ${p.reductionBp / 100} % (base mensile ${plain(o.base)}). Simulazione: nulla viene registrato.` : o.assumption)}
    ${E.secondary('m5-dismiss', 'Ignora')}` })
}

// ---------- Projection ----------
export function projectionView(st) {
  const y = st.projection
  return E.page({ cls: 'analysis', title: 'Proiezione annuale', back: 'm34-back-m5', body: `
    ${E.hero({ label: `Spese previste nel ${y.year}`, value: y.sufficient ? money(y.forecast) : '<span class="money nd">N/D</span>', estimate: y.sufficient,
      context: y.sufficient ? 'Arrotondata a 10,00 €: non è una cifra certa' : y.reason === 'coverage' ? 'Copertura dei dati dall’1 gennaio non confermata: nessuna proiezione.' : `Servono almeno 3 mesi completi confermati (ora ${y.months}).` })}
    ${E.pair([{ label: y.actualComplete ? 'Consuntivo' : 'Spese osservate', value: money(y.actual), note: y.actualComplete ? 'Spese registrate fino a oggi' : 'Copertura non confermata' }, { label: 'Ricorrenze confermate', value: money(y.recurrent), note: 'Scadenze rimanenti dell’anno' }])}
    ${y.sufficient ? `<div class="ed-rows ed-gap">${E.kv('Spesa variabile media', `${money(y.variableMonthly)} <span class="caption">al mese</span>`)}${E.kv('Mesi rimanenti', String(y.remainingMonths).replace('.', ','))}</div>
      <p class="label ed-gap">Scenario ipotetico sulla spesa variabile</p>${E.segmented('m5-scenario', [['0', 'Nessuno'], ['500', '−5 %'], ['1000', '−10 %'], ['2000', '−20 %']], id => Number(id) === st.scenarioBp)}
      ${st.scenarioBp ? E.kv('Scenario', `${money(y.scenario)} <span class="ed-tag">Ipotesi</span>`) : ''}` : ''}
    ${E.note('La spesa variabile media esclude i pagamenti già coperti da ricorrenze: nessun doppio conteggio. Consuntivo, previsione e scenario restano distinti.')}` })
}

// ---------- Monthly review ----------
const REVIEW_STATUS = { current: 'Mese in corso', concluded: 'Mese concluso', closed: 'Periodo chiuso' }
// Finding 4 (Final Differential, D76): an empty list is a conclusion only when the month was evaluated on complete data.
// Otherwise the section says N/D with its reason — never «Nessuna» or «Nulla da verificare» — and the open
// reconciliation difference is itself an item to verify.
const notEvaluated = o => `<p class="caption">N/D · ${o.coverage.status === 'incomplete' ? 'differenze da classificare nel mese' : 'copertura del mese non confermata'}: nessuna conclusione.</p>`
export function reviewView(st, n, base) {
  const r = st.review, o = r.overview
  const evaluated = o.coverage.complete
  const open = st.quality?.quality === 'incomplete' ? [E.row({ icon: 'alert', label: 'Differenze di riconciliazione', detail: 'Da classificare: il mese è incompleto', statusText: 'Da classificare', trailing: money(st.quality.gap) })] : []
  const toVerify = [...open, ...r.toVerify.map(i => E.row({ icon: 'calendar', label: i.label, detail: `Scadenza del ${day(i.date)} non confermata`, statusText: 'Scaduto, da confermare', trailing: money(i.amount) }))]
  return E.page({ cls: 'analysis', title: 'Revisione mensile', back: 'm34-back-m5', body: `
    <div class="ed-month"><button class="icon-button" data-action="m5-review-shift" data-id="-1" aria-label="Mese precedente">${glyph('chevron', ICON, 'flip')}</button>
      <h2>${escape(monthLabel(r.month))}</h2><button class="icon-button" data-action="m5-review-shift" data-id="1" aria-label="Mese successivo">${glyph('chevron', ICON)}</button></div>
    <p class="ed-context">${E.status(REVIEW_STATUS[r.status])} ${r.status === 'closed' ? 'Cifre del rendiconto certificato, riproducibili' : r.status === 'current' ? 'Valori parziali, il mese non è finito' : 'Il periodo contabile resta aperto'}</p>
    ${E.hero({ label: 'Risparmio', value: savingValue(o), context: savingNote(o) })}
    ${coverageLine(o.coverage)}
    ${qualityFlag(st.quality)}
    ${E.pair([{ label: o.coverage.complete ? 'Entrate' : 'Entrate osservate', value: money(o.income) }, { label: o.coverage.complete ? 'Spese' : 'Spese osservate', value: money(o.expenses), note: o.change ? `${percent(o.change.expensesBp)} sul mese precedente${o.partial ? ` (mese in corso, ${o.period.elapsed} giorni su ${o.period.length})` : ''}` : evaluated ? 'Nessun confronto' : 'Confronto N/D' }])}
    ${E.section('Principali categorie', o.top.length ? E.bars(o.top.map(t => ({ id: t.id, label: n.category(t.id), minor: t.minor, shareBp: t.shareBp ?? 0, detail: percent(t.shareBp, false) })), 'm5-drill') : `<p class="caption">${evaluated ? 'Nessuna spesa.' : 'Nessuna spesa osservata.'}</p>`)}
    ${E.section('Variazioni significative', r.variations.length ? E.rows(r.variations.map(v => E.row({ icon: v.delta > 0n ? 'trend' : 'down', label: n.category(v.id), detail: `${plain(v.before)} → ${plain(v.now)}`, trailing: sign(v.delta) })))
      : o.previousTotals && evaluated ? '<p class="caption">Nessuna variazione di almeno 50,00 € per categoria.</p>' : notEvaluated(o))}
    ${E.section('Abbonamenti', `<p class="caption">${r.subscriptions.count} attivi · ${plain(r.subscriptions.monthly)} al mese${r.subscriptions.increases.length ? ` · aumenti nel mese: ${escape(r.subscriptions.increases.map(s => s.label).join(', '))}` : ' · nessun aumento nel mese'}</p>`)}
    ${E.section('Anomalie', r.anomalies.length ? E.rows(r.anomalies.map(a => E.row({ icon: 'alert', label: ANOMALY[a.type], detail: `${day(a.date)} · ${a.merchant ? base.merchant(a.merchant) : n.category(a.groupId)}`, trailing: money(a.observed) }))) : evaluated ? '<p class="caption">Nessuna.</p>' : notEvaluated(o), { count: r.anomalies.length || null })}
    ${E.section('Opportunità', r.opportunities.length ? E.rows(r.opportunities.map(x => E.row({ icon: 'coins', label: oppLabel(x, n, base), detail: x.reason, trailing: `${money(x.monthly)}<span class="caption">/mese</span>` }))) : evaluated ? '<p class="caption">Nessuna.</p>' : notEvaluated(o))}
    ${E.section('Da verificare', toVerify.length ? E.rows(toVerify) : '<p class="caption">Nulla da verificare.</p>', { count: toVerify.length || null })}
    ${E.note('La revisione non chiude il periodo contabile e non registra nulla.')}` })
}

// ---------- D76 · coverage declaration ----------
export function coverageView(p) {
  return E.page({ cls: 'analysis', title: 'Copertura dei dati', back: 'm34-back-m5', body: `
    ${E.note('Dichiara da quando registri tutti i movimenti, in Wealth OS o con le importazioni. Una sola volta: l’uso quotidiano non chiede conferme. I periodi chiusi valgono già come confermati.', 'shield')}
    ${E.field('Registro tutti i movimenti dal (gg/mm/aaaa)', 'cov-since', p.sinceText, 'inputmode="numeric"')}
    ${E.field('Fino al (facoltativo, gg/mm/aaaa)', 'cov-until', p.untilText, 'inputmode="numeric"')}
    ${E.section('Periodi esclusi', `${p.gaps.map((g, i) => `<div class="ed-split">${E.field('Dal', 'cov-gap-from', g.fromText, `inputmode="numeric" data-id="${i}"`)}${E.field('Al', 'cov-gap-to', g.toText, `inputmode="numeric" data-id="${i}"`)}</div>
      ${E.secondary('m5-gap-remove', 'Togli questo periodo', String(i))}`).join('')}${E.secondary('m5-gap-add', 'Aggiungi un periodo non registrato')}`)}
    ${E.formError(p.error)}
    ${E.primary('m5-coverage-save', 'Salva la copertura', { disabled: p.busy })}
    ${E.note('Prima della data indicata e nei periodi esclusi le cifre restano osservate: risparmio, confronti, tendenze, stagionalità e proiezioni risultano N/D.')}` })
}

// ---------- Catalog: categories (T2/T3), merchants and rules (T1) ----------
export function categoriesView(st) {
  const list = st.catalog.filter(c => c.class === st.cls)
  const tops = list.filter(c => !c.parentId && !c.archived)
  const children = id => list.filter(c => c.parentId === id && !c.archived)
  const archived = list.filter(c => c.archived)
  const r = c => E.row({ icon: c.icon ?? CATEGORY_GLYPH[c.id] ?? 'shopping', label: c.label, detail: c.parentId ? 'Sottocategoria' : children(c.id).length ? `${children(c.id).length} sottocategorie` : '',
    action: 'cat-open', id: c.id })
  return E.page({ cls: 'catalog', title: 'Categorie', back: 'catalog-back', notice: st.notice, aside: E.headAction('cat-new', 'Nuova'), body: `
    ${E.segmented('cat-class', [['expense', 'Spese'], ['income', 'Entrate']], id => id === st.cls)}
    <div class="ed-rows ed-gap">${tops.map(c => r(c) + children(c.id).map(x => `<div class="ed-child">${r(x)}</div>`).join('')).join('')}</div>
    ${archived.length ? E.section('Archiviate', E.rows(archived.map(c => E.row({ icon: c.icon ?? CATEGORY_GLYPH[c.id] ?? 'shopping', label: c.label, statusText: 'Archiviata', action: 'cat-open', id: c.id }))), { count: archived.length }) : ''}
    ${E.note('Le categorie archiviate restano nello storico, nei rimborsi e negli storni, ma non si possono scegliere per nuove spese. Nulla viene cancellato.')}` })
}
export function categoryForm(p, st) {
  const parents = st.catalog.filter(c => c.class === p.cls && !c.parentId && c.id !== p.key && !c.archived)
  const hasChildren = p.key && st.catalog.some(c => c.parentId === p.key && !c.archived)
  return E.page({ cls: 'catalog', title: p.key ? 'Categoria' : 'Nuova categoria', back: 'm34-back-cat', body: `
    ${E.field('Nome', 'cat-label', p.label, 'maxlength="40"')}
    <p class="label ed-gap">Icona</p><div class="ed-icons">${p.icons.map(i => `<button class="ed-icon ${p.icon === i ? 'on' : ''}" data-action="cat-icon" data-id="${i}" aria-label="Icona ${i}" aria-pressed="${p.icon === i}">${glyph(i, 22)}</button>`).join('')}</div>
    ${!p.key ? `<p class="label ed-gap">Tipo</p>${E.segmented('cat-new-class', [['expense', 'Spesa'], ['income', 'Entrata']], id => id === p.cls)}` : ''}
    ${hasChildren ? E.note('Ha sottocategorie: resta al primo livello.') : `<p class="label ed-gap">Dentro a</p>${E.chips('cat-parent', [['', 'Nessuna (primo livello)'], ...parents.map(c => [c.id, c.label])], id => (p.parentId ?? '') === id)}`}
    ${p.key ? `<p class="label ed-gap">Ordine</p>${E.tiles([{ action: 'cat-move', id: '-1', icon: 'back', label: 'Prima' }, { action: 'cat-move', id: '1', icon: 'chevron', label: 'Dopo' }])}` : ''}
    ${E.formError(p.error)}
    ${E.primary('cat-save', 'Salva', { disabled: p.busy || !p.label.trim() })}
    ${p.key ? (p.archived ? E.secondary('cat-archive', 'Ripristina', 'restore') : E.secondary('cat-archive', 'Archivia', 'archive')) : ''}
    ${p.key ? E.note('L’identificativo della categoria e i movimenti già registrati non cambiano: cambiano solo nome, icona, posizione e disponibilità.') : ''}` })
}
export function merchantsCatalogView(st, n) {
  const merchants = st.records.filter(r => r.kind === 'merchant')
  const rules = st.records.filter(r => r.kind === 'rule')
  return E.page({ cls: 'catalog', title: 'Esercenti e regole', back: 'catalog-back', notice: st.notice, aside: E.headAction(st.tab === 'merchants' ? 'mer-new' : 'rule-new', 'Nuovo'), body: `
    ${E.segmented('mer-tab', [['merchants', `Esercenti (${merchants.filter(r => r.state === 'active').length})`], ['rules', `Regole (${rules.filter(r => r.state === 'active').length})`]], id => id === st.tab)}
    ${st.tab === 'merchants' ? (merchants.length ? E.rows(merchants.map(r => E.row({ icon: 'store', label: r.value.name, statusText: r.state === 'active' ? '' : 'Disattivato',
        detail: `${r.value.aliases.length} alias${r.value.categoryId ? ' · ' + n.category(r.value.categoryId) : ''}`, action: 'mer-open', id: r.key })))
      : E.empty('Nessun esercente. Creane uno per unire nomi diversi dello stesso negozio con alias confermati.', 'store'))
      : (rules.length ? E.rows(rules.map(r => E.row({ icon: 'tag', label: r.value.pattern, statusText: r.state === 'active' ? 'Attiva' : 'Disattivata',
        detail: `${r.value.direction === 'in' ? 'Entrate' : 'Uscite'} → ${n.category(r.value.categoryId)}`, action: 'rule-open', id: r.key })))
      : E.empty('Nessuna regola. Le regole nascono dalle tue correzioni nelle importazioni o da qui.', 'tag'))}
    ${E.note(st.tab === 'merchants' ? 'Nessuna fusione automatica: due nomi diventano lo stesso esercente solo con un alias che confermi tu.' : 'Una regola assegna la categoria ai movimenti importati il cui esercente inizia con il testo indicato. Le correzioni la sostituiscono, la disattivazione la conserva nello storico.')}` })
}
export function merchantForm(p, st, n) {
  return E.page({ cls: 'catalog', title: p.key ? 'Esercente' : 'Nuovo esercente', back: 'm34-back-cat', body: `
    ${E.field('Nome', 'mer-name', p.label, 'maxlength="80"')}
    ${E.field('Alias (separati da virgola: «inizia con»)', 'mer-aliases', p.aliasText, 'maxlength="400"')}
    <p class="label ed-gap">Categoria predefinita</p>${E.chips('mer-cat', [['', 'Nessuna'], ...st.categories.map(id => [id, n.category(id)])], id => (p.categoryId ?? '') === id)}
    ${E.formError(p.error)}
    ${E.primary('mer-save', 'Salva', { disabled: p.busy || !p.label.trim() })}
    ${p.key ? (p.state === 'active' ? E.secondary('mer-retire', 'Disattiva') : '') : ''}
    ${p.key ? E.section('Movimenti associati', p.movements.length ? `${E.rows(p.movements.slice(0, 10).map(m => E.row({ icon: 'doc', label: m.reason || '—', detail: day(m.date), trailing: money(m.effect, { sign: true }) })))}
      <p class="caption ed-foot">${p.movements.length} movimenti · totale ${plain(p.total)}</p>` : '<p class="caption">Nessun movimento riconosciuto dagli alias.</p>') : ''}` })
}
export function ruleForm(p, st, n) {
  return E.page({ cls: 'catalog', title: p.key ? 'Regola' : 'Nuova regola', back: 'm34-back-cat', body: `
    ${E.field('L’esercente inizia con', 'rule-pattern', p.pattern, 'maxlength="80"')}
    <p class="label ed-gap">Movimenti</p>${E.segmented('rule-dir', [['out', 'Uscite'], ['in', 'Entrate']], id => id === p.direction)}
    <p class="label ed-gap">Categoria</p>${E.chips('rule-cat', st.categories.filter(id => (p.direction === 'in') === st.income.includes(id)).map(id => [id, n.category(id)]), id => p.categoryId === id)}
    ${E.formError(p.error)}
    ${E.primary('rule-save', p.key && p.state !== 'active' ? 'Riattiva con questi dati' : 'Salva', { disabled: p.busy || !p.categoryId || p.pattern.trim().length < 2 })}
    ${p.key && p.state === 'active' ? E.secondary('rule-retire', 'Disattiva') : ''}` })
}

export const M5_CSS = `
.ed-coverage { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: center; margin-top: var(--s2); }
.ed-child .ed-row { padding-left: var(--s6); grid-template-columns: var(--icon) minmax(0, 1fr) auto var(--icon); }
.ed-icons { display: grid; grid-template-columns: repeat(6, 1fr); gap: var(--s2); margin-top: var(--s2); }
.ed-icon { display: grid; place-items: center; min-height: var(--target); border: 1px solid var(--line); border-radius: var(--radius-small); }
.ed-icon .glyph { stroke: var(--muted); }
.ed-icon.on { border-color: var(--gold-line); background: var(--gold-soft); }
.ed-icon.on .glyph { stroke: var(--gold); }
`
