import * as E from '../p03/editorial.js'
import { HORIZONS } from '../../../engine/phase06/project.js'
import { addMonthsToDate } from '../../../engine/phase04/dates.js'
import { sameScope } from '../../../engine/phase06/scenarios.js'

const titles = { forecast: 'Previsioni', cash: 'Liquidità', wealth: 'Patrimonio futuro', debt: 'Debiti futuri', assumptions: 'Ipotesi',
  calendar: 'Calendario', scenarios: 'Scenari', edit: 'Modifica scenario', stress: 'Stress test', goal: 'Obiettivo futuro',
  income: 'Senza reddito', independence: 'Indipendenza finanziaria' }
const m = x => E.nd(x)
const delta = (a, b) => a === null || b === null ? null : a - b
const hero = (label, amount, context = '') => E.hero({ label, value: m(amount), context })
const data = (...pairs) => E.rows(pairs.map(([label, amount]) => E.kv(label, m(amount))))
const link = (id, label = titles[id]) => E.row({ label, action: 'p06-go', id })
const go = (id, label) => E.primary('p06-go', label, { id })
const period = result => E.monthLabel(result.end.slice(0, 7))
const chart = (st, result, key, label) => st.privacy ? E.note('Grafico nascosto dalla modalità privacy.') :
  E.lineChart(result.points.map((p, i) => ({ label: i ? E.monthShort(p.date) : 'Partenza', minor: p[key], estimated: i > 0 })), { height: 144, label })
function comparisonChart(st, results) {
  if (st.privacy) return E.note('Grafico nascosto dalla modalità privacy.')
  const series = results.filter(Boolean)
  const values = series.flatMap(r => r.points.map(p => p.cash)).filter(v => v !== null)
  if (values.length < 2) return ''
  const low = values.reduce((a,b) => a < b ? a : b)
  const high = values.reduce((a,b) => a > b ? a : b)
  const span = high - low || 1n
  const lines = series.map((r, i) => {
    let path = '', next = 'M'
    r.points.forEach((p, index) => {
      if (p.cash === null) { next = 'M'; return }
      const x = 320 * index / (r.points.length - 1)
      const y = 116 - Number((p.cash - low) * 10400n / span) / 100
      path += next + x.toFixed(1) + ' ' + y.toFixed(1); next = 'L'
    })
    return `<path d="${path}" fill="none" stroke="${['#c4a875','#e8dfcd','#91b5a0'][i]}" stroke-width="1.5" stroke-dasharray="${['none','4 3','1 4'][i]}" vector-effect="non-scaling-stroke"/>`
  })
  return `<div class="ed-chart" role="img" aria-label="Confronto della liquidità sulla stessa scala, valori nella tabella"><svg viewBox="0 0 320 128" aria-hidden="true">${lines.join('')}</svg>
    <p class="ed-axis"><span>Partenza</span><span>${period(series[0])}</span></p>
    <p class="caption">${series.map((r,i) => E.escape(r.name) + [' · linea continua',' · tratteggio',' · puntini'][i]).join(' · ')}</p></div>`
}
const horizon = st => E.segmented('p06-horizon', HORIZONS.map(i => [String(i), i + 'M']), id => Number(id) === st.months, 'Orizzonte di previsione')
const field = (label, name, value, extra = 'inputmode="decimal"') => E.field(label, 'p06-' + name, value, extra)
const form = (...content) => `<div class="p06-form">${content.join('')}</div>`
const error = st => st.error ? E.formError(st.error) : ''
function deficit(result) {
  const account = result.firstAccountDeficit
  if (account && (!result.first || account.date < result.first.date)) {
    return E.note('Primo conto in deficit · ' + E.day(account.date) + '. Nessun giroconto o credito automatico.')
  }
  if (result.first) return E.note('Prima carenza · ' + E.day(result.first.date) + '. L’evoluzione successiva è condizionata alla copertura del deficit.')
  return E.note(result.partial ? 'Informazioni insufficienti per escludere un deficit.' : 'Nessun deficit previsto.')
}
const minimum = result => result.partial ? null : result.minimum?.free ?? null
const entries = result => result.days.flatMap(d => d.entries)
const sum = list => list.some(x => x === null) ? null : list.reduce((t, v) => t + v, 0n)
const select = (label, key, items, selected) => `<label class="ed-field"><span class="label">${E.escape(label)}</span><select data-field="p06-${key}">${items.map(([id,text]) => `<option value="${E.escape(id)}" ${id === selected ? 'selected' : ''}>${E.escape(text)}</option>`).join('')}</select></label>`
const saves = st => E.rows(st.input.saved.map(r => {
  const valid = sameScope(st.input.opening, { ...r.value.basis, revision: r.value.basis.revision + 1 })
  return E.row({ label: r.value.name, detail: valid ? 'Ipotesi registrate nel libro' : 'Da aggiornare · ' + E.day(r.value.basis.date),
    action: valid ? 'p06-load' : '', id: r.key })
}))
const missing = result => result.missing.length ? E.section('Dati da confermare', E.rows(result.missing.map(label => E.row({ label })))) : ''
const amountOf = (result, key, kind) => sum(entries(result).filter(e => e.type === kind).map(e => e[key]))


const views = {
  forecast: (st, b) => horizon(st) + hero('Liquidità prevista a ' + period(b), b.closing.cash, 'Partenza ' + m(b.opening.cash)) +
    chart(st, b, 'cash', 'Liquidità mensile stimata') + deficit(b) +
    E.section('A fine orizzonte', E.rows([E.row({ label: 'Liquidità', trailing: m(b.closing.cash), action: 'p06-go', id: 'cash' }),
      E.row({ label: 'Patrimonio netto', trailing: m(b.closing.pn), action: 'p06-go', id: 'wealth' }),
      E.row({ label: 'Debiti', trailing: m(b.closing.debt), action: 'p06-go', id: 'debt' })])) +
    missing(b) + E.section('Esplora', E.rows(['calendar', 'scenarios', 'stress', 'goal', 'income', 'independence'].map(id => link(id)))) + go('assumptions', 'Modifica ipotesi'),
  cash: (st, b) => horizon(st) + hero('Saldo atteso', b.closing.cash, 'Partenza ' + m(b.opening.cash)) +
    chart(st, b, 'cash', 'Liquidità mensile stimata') + E.pair([{ label: 'Minimo prudenziale', value: m(minimum(b)) },
      { label: 'Prima carenza', value: b.first ? E.day(b.first.date) : b.partial ? 'N/D' : 'Nessuna' }]) +
    E.section('Flussi nell’orizzonte', data(...[['income','Entrate'],['expense','Spese'],['installment','Rate e rimborsi'],['settlement','Carte'],['investment','Investimenti']].map(([type, label]) => [label, amountOf(b, 'cash', type)]),
      ['Variazione di cassa accessibile', delta(b.closing.cash, b.opening.cash)], ['Riserve a fine periodo', b.closing.reserved])) +
    E.section('Saldi per conto a fine orizzonte', data(...st.input.accounts.map(a => [a.label, b.closing.accounts[a.id]]))) + E.rows([link('calendar')]),
  wealth: (st, b) => horizon(st) + hero('Patrimonio netto stimato', b.closing.pn, 'Partenza ' + m(b.opening.pn)) +
    chart(st, b, 'pn', 'Patrimonio futuro ai saldi di fine mese') +
    E.section('Composizione a ' + period(b), data(['Liquidità accessibile', b.closing.cash], ['Altra cassa', delta(b.closing.allCash, b.closing.cash)],
      ['Attività non monetarie e crediti', b.closing.assets], ['Passività', b.closing.totalDebt])) +
    E.section('Variazione patrimoniale', data(['Redditi', amountOf(b, 'bridge','income')], ['Consumi', amountOf(b,'bridge','expense')],
      ['Acquisti con carta di credito', amountOf(b,'bridge','credit')],
      ['Interessi e costi delle rate', amountOf(b,'bridge','installment')],
      ['Costi di investimento', amountOf(b,'bridge','investment')],
      ['Costi di erogazione', amountOf(b,'bridge','disbursement')],
      ['Rivalutazioni', amountOf(b,'bridge','valuation')], ['Totale riconciliato', b.closing.bridge])),
  debt: (st, b) => {
    const installments = entries(b).filter(e => e.type === 'installment')
    const next = installments[0]
    return horizon(st) + hero('Capitale residuo a ' + period(b), b.closing.debt, 'Partenza ' + m(b.opening.debt)) +
      chart(st, b, 'debt', 'Debito residuo futuro') + (next ? E.section('Prossima rata · ' + E.day(next.date), data(
        ['Totale rata', next.cash === null ? null : -next.cash], ['Quota capitale', next.principal], ['Interessi', next.interest], ['Costi', next.cost])) : '') +
      E.section('Nell’orizzonte', data(['Capitale rimborsato', sum(installments.map(e => e.principal))],
        ['Interessi stimati', sum(installments.map(e => e.interest))])) + E.note('Calendario C4 e quote dal piano contrattuale, con N/D quando la ripartizione non è verificabile.')
  },
  assumptions: st => E.section('Scenario Base', form(
    select('Conto per ipotesi e impegni senza conto', 'funding', [['','Da confermare'], ...st.input.accounts.filter(a=>a.accessible).map(a=>[a.id,a.label])], st.fields.funding),
    select('Valori degli investimenti e dei beni', 'flat', [['no','Ipotesi da confermare'],['yes','Valori nominali invariati']], st.fields.flat),
    field('Reddito aggiuntivo mensile in euro', 'base-income', st.fields['base-income']),
    field('Spese variabili aggiuntive in euro', 'base-expense', st.fields['base-expense']),
    field('Investimenti aggiuntivi mensili in euro', 'base-investment', st.fields['base-investment']))) +
    E.note('Gli importi aggiuntivi si applicano dal mese successivo e devono escludere gli impegni già registrati. Lascia vuoto per non aggiungere una voce.') +
    error(st) + E.primary('p06-base', 'Conferma ipotesi del Base'),
  calendar: (st, b) => {
    const months = b.points.slice(1).map(p => p.date.slice(0, 7))
    const index = Math.min(st.calendar, months.length - 1), month = months[index]
    const end = b.points[index + 1], start = b.points[index]
    return `<div class="p06-pager">${E.secondary('p06-month', 'Precedente', '-1')}<span>${E.monthLabel(month)}</span>${E.secondary('p06-month', 'Successivo', '1')}</div>` +
      hero('Saldo atteso a fine periodo', end.cash, 'Partenza ' + m(start.cash)) +
      E.section(E.monthLabel(month), E.rows(entries(b).filter(e => e.date.startsWith(month)).map(e => E.row({
        label: E.day(e.date) + ' · ' + e.label, detail: e.openingDue ? 'Impegno maturato · ' + E.day(e.contractualDate) : e.type === 'installment' ? 'Rata contrattuale' : 'Voce della proiezione',
        trailing: m(e.cash),
      })))) + data(['Variazione di liquidità', delta(end.cash, start.cash)], ['Variazione di patrimonio', delta(end.pn, start.pn)])
  },
  scenarios: (st, b, s, custom) => horizon(st) + hero('Differenza rispetto al Base', s || custom ? delta((s ?? custom).closing.cash, b.closing.cash) : null) +
    comparisonChart(st, [b, s, custom]) +
    E.section('Confronto · ' + period(b), `<table class="p06-table"><thead><tr><th scope="col">Valore</th>
      ${[b, s, custom].filter(Boolean).map(r => '<th scope="col">' + E.escape(r.name) + '</th>').join('')}</tr></thead><tbody>
      ${[['Liquidità', 'cash'], ['Patrimonio netto', 'pn'], ['Debiti', 'debt']].map(([label, key]) => `<tr><th scope="row">${label}</th>
      ${[b, s, custom].filter(Boolean).map(r => '<td>' + m(r.closing[key]) + '</td>').join('')}</tr>`).join('')}</tbody></table>`) +
    error(st) + (st.notice ? E.note(st.notice) : '') + (custom ? E.secondary('p06-save', 'Salva ipotesi', 'custom') : '') + saves(st) + go('edit', custom ? 'Modifica scenario' : 'Nuovo scenario'),
  edit: (st, b, s, custom) => E.section('Interventi datati', form(
    field('Variazione per entrata in euro', 'income', st.fields.income), field('Variazione per spesa in euro', 'expense', st.fields.expense),
    select('Spese da modificare', 'essentialOnly', [['no','Tutte le spese'],['yes','Solo spese essenziali confermate']], st.fields.essentialOnly),
    field('Variazione per investimento in euro', 'investment', st.fields.investment),
    field('Dal', 'from', st.fields.from, 'type="date"'), field('Al', 'to', st.fields.to, 'type="date"'), field('Fine variazione reddito (facoltativa)', 'incomeEnd', st.fields.incomeEnd, 'type="date"'),
    field('Acquisto una tantum in euro', 'purchase', st.fields.purchase), field('Data acquisto', 'purchaseDate', st.fields.purchaseDate, 'type="date"'),
    select('Finanziamento da simulare', 'financing', [['','Nessuno'],...Array.from(st.input.loans, ([id,f])=>[id,f.label])],st.fields.financing),
    field('Variazione tasso in punti percentuali', 'rateShock', st.fields.rateShock),
    field('Costo di rimborso in euro', 'debtCost', st.fields.debtCost),
    field('Rimborso extra capitale in euro', 'debt', st.fields.debt), field('Data rimborso o variazione tasso', 'debtDate', st.fields.debtDate, 'type="date"'))) +
    (custom ? E.pair([{ label: 'Liquidità simulata', value: m(custom.closing.cash) }, { label: 'Patrimonio simulato', value: m(custom.closing.pn) }]) : '') +
    E.note('Variazioni dei tassi entro cap e floor registrati. Gli acquisti senza contropartita dichiarata sono trattati come consumo.') +
    error(st) + E.primary('p06-recalculate', 'Ricalcola scenario') + E.secondary('p06-reset', 'Elimina variante'),
  stress: (st, b, s) => (s ? hero('Liquidità minima prevista', minimum(s), s.minimum ? E.day(s.minimum.date) : '') +
    chart(st, s, 'free', 'Cassa libera nello scenario stress') + deficit(s) +
    E.section('Effetti delle variazioni', data(['Liquidità finale', s.closing.cash], ['Differenza dal Base', delta(s.closing.cash, b.closing.cash)],
      ['Deficit massimo', s.maximumDeficit])) + missing(s) + E.secondary('p06-save', 'Salva ipotesi di stress', 'stress') :
    hero('Liquidità minima prevista', null) + E.note('Definisci le variazioni di stress.')) + error(st) + go('edit', 'Modifica ipotesi di stress'),
  goal: (st, b, s, custom, goal) => {
    const goals = st.input.reserveRows.filter(r => r.def.kind === 'goal')
    const row = goals.find(r => r.id === st.goalId)
    if (!row) return E.note('Nessun obiettivo attivo nel libro.')
    const target = BigInt(row.def.target), initial = row.accumulated
    const points = goal?.points.map(p => ({ ...p, goal: initial + st.contribution * BigInt(goal.days.filter(d => d.date <= p.date && d.entries.some(e => e.source === 'goal')).length) }))
    const end = points?.at(-1)?.goal ?? initial
    const contributions = goal?.days.filter(d => d.entries.some(e => e.source === 'goal')) ?? []
    const reached = contributions.find((d,i)=>initial + st.contribution * BigInt(i+1) >= target)
    return hero(row.def.label, target, row.def.date ? E.day(row.def.date) : '') +
      (points ? chart(st, { points }, 'goal', 'Accantonamento futuro ipotetico') : '') +
      E.section('Piano ipotetico', data(['Accantonato all’apertura', initial], ['Contributo mensile', st.contribution],
        ['Gap finale', end < target ? target - end : 0n], ['Cassa libera a fine periodo', goal?.closing.free ?? null])) +
      (goal ? E.note(!goal.covered ? 'Alcuni contributi non sono sostenibili con la liquidità ipotizzata.' : reached ? 'Data prevista · ' + E.day(reached.date) :
        initial >= target ? 'Obiettivo già raggiunto.' : 'Obiettivo oltre l’orizzonte.') : '') +
      form(select('Obiettivo del libro', 'goalId', goals.map(r=>[r.id,r.def.label]), st.goalId),field('Contributo mensile in euro', 'contribution', st.fields.contribution)) +
      error(st) + E.primary('p06-goal', 'Modifica contributo')
  },
  income: (st, b, s, custom, goal, n) => {
    const critical = [n.first?.date, n.firstAccountDeficit?.date].filter(Boolean).sort()[0]
    const complete = Array.from({ length: st.months }, (_, i) => addMonthsToDate(n.date, i + 1)).filter(date => !critical || date < critical).length
    return E.hero({ label: 'Mesi completi prima del deficit', value: n.partial ? 'N/D' : critical ? complete + ' mesi' : 'Oltre ' + st.months + ' mesi',
      context: n.partial ? 'Proiezione parziale · autonomia non determinabile' : critical ? 'Prima carenza · ' + E.day(critical) : '' }) +
      chart(st, n, 'free', 'Cassa libera senza reddito') +
      (n.partial ? E.note('Con entrate future pari a zero, i dati mancanti possono cambiare la data della prima carenza.') + missing(n) : deficit(n)) +
      E.section('Ipotesi di stress', data(['Entrate future', 0n], ['Riserva protetta', n.opening.reserved])) +
      E.secondary('p06-toggle-investment', st.keepInvestment ? 'Sospendi gli investimenti volontari' : 'Mantieni gli investimenti volontari')
  },
  independence: st => hero('Capitale obiettivo informativo', st.capital?.capital ?? null) +
    E.section('Ipotesi personali', form(field('Spese annue ipotizzate in euro', 'annual', st.fields.annual),
      field('Tasso di prelievo ipotetico (%)', 'rate', st.fields.rate),
      field('Capitale investibile selezionato in euro', 'investable', st.fields.investable))) +
    data(['Distanza dall’obiettivo', st.capital?.gap ?? null]) +
    E.note('Calcolo informativo. Indica spese e costi annui nel perimetro scelto e un tasso di prelievo personale. Nessun tasso suggerito.') +
    error(st) + E.primary('p06-capital', 'Calcola'),
}

export function draw(st, results) {
  return E.page({ cls: `wealth5 p06 ${st.privacy ? 'private' : ''}`, back: 'p06-back', title: titles[st.view],
    body: `<p class="p06-notice">${results[0].partial ? 'Proiezione parziale' : 'Proiezione'} · libro QA al ${E.day(st.input.opening.date)}</p>` + views[st.view](st, ...results) })
}

export const unavailable = message => E.page({ cls: 'p06', title: 'Previsioni', back: 'p06-back',
  body: E.note(message || 'Il libro è cambiato. Aggiorna lo snapshot per continuare.') + E.primary('p06-refresh','Aggiorna snapshot') })

export const css = `
.p06 .ed-hero { text-align:center; }
.p06 .p06-notice { color:var(--muted); font-size:.75rem; text-align:center; margin:0 0 1rem; }
.p06 .ed-seg button,.p06 .ed-row,.p06 .secondary { min-height:44px; }
.p06 .ed-field select { min-height:44px;background:var(--surface);color:inherit;border:1px solid var(--hairline);border-radius:8px; }
.p06 .p06-form { display:grid; gap:.75rem; }
.p06 .p06-pager { display:flex; justify-content:space-between; align-items:center; gap:.4rem; }
.p06 .p06-table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; font-size:.82rem; }
.p06 .p06-table th,.p06 .p06-table td { padding:.65rem .25rem; border-bottom:1px solid var(--hairline); text-align:end; }
.p06 .p06-table th:first-child { text-align:start; }
.p06.private input[data-field^="p06-"] { -webkit-text-security:disc; }
.p06.private input::placeholder { -webkit-text-security:none; }
`
