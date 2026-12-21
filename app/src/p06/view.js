import * as E from '../p03/editorial.js'
import { HORIZONS } from '../../../engine/phase06/project.js'
import { rows as assumptions } from './demo.js'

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
const horizon = st => E.segmented('p06-horizon', HORIZONS.map(i => [String(i), i + 'M']), id => Number(id) === st.months, 'Orizzonte di previsione')
const field = (label, name, value, extra = 'inputmode="decimal"') => E.field(label, 'p06-' + name, value, extra)
const form = (...content) => `<div class="p06-form">${content.join('')}</div>`
const error = st => st.error ? E.formError(st.error) : ''
const deficit = result => result.first
  ? E.note('Prima carenza · ' + E.day(result.first.date) + '. L’evoluzione successiva è condizionata alla copertura del deficit.')
  : E.note(result.partial ? 'Informazioni insufficienti per escludere un deficit.' : 'Nessun deficit previsto.')
const minimum = result => result.partial ? null : result.minimum?.free ?? null
const entries = result => result.days.flatMap(d => d.entries)

const views = {
  forecast: (st, b) => horizon(st) + hero('Liquidità prevista a ' + period(b), b.closing.cash, 'Partenza ' + m(b.opening.cash)) +
    chart(st, b, 'cash', 'Liquidità mensile stimata') + deficit(b) +
    E.section('A fine orizzonte', E.rows([E.row({ label: 'Liquidità', trailing: m(b.closing.cash), action: 'p06-go', id: 'cash' }),
      E.row({ label: 'Patrimonio netto', trailing: m(b.closing.pn), action: 'p06-go', id: 'wealth' }),
      E.row({ label: 'Debiti', trailing: m(b.closing.debt), action: 'p06-go', id: 'debt' })])) +
    E.section('Esplora', E.rows(['calendar', 'scenarios', 'stress', 'goal', 'income', 'independence'].map(id => link(id)))) + go('assumptions', 'Modifica ipotesi'),
  cash: (st, b) => horizon(st) + hero('Saldo atteso', b.closing.cash, 'Partenza ' + m(b.opening.cash)) +
    chart(st, b, 'cash', 'Liquidità mensile stimata') + E.pair([{ label: 'Minimo prudenziale', value: m(minimum(b)) },
      { label: 'Prima carenza', value: b.first ? E.day(b.first.date) : b.partial ? 'N/D' : 'Nessuna' }]) +
    E.section('Flussi nell’orizzonte', data(...assumptions.map(([type, label]) => [label, entries(b).filter(e => e.type === type).reduce((sum, e) => sum + e.cash, 0n)]),
      ['Variazione di cassa', delta(b.closing.cash, b.opening.cash)])) + E.rows([link('calendar')]),
  wealth: (st, b) => horizon(st) + hero('Patrimonio netto stimato', b.closing.pn, 'Partenza ' + m(b.opening.pn)) +
    chart(st, b, 'pn', 'Patrimonio futuro ai saldi di fine mese') +
    E.section('Composizione a ' + period(b), data(['Liquidità', b.closing.cash], ['Investimenti', b.closing.assets - 10000000n],
      ['Immobili', 10000000n], ['Passività', -b.closing.debt])) + E.section('Variazione patrimoniale', data(
      ['Redditi', entries(b).filter(e => e.type === 'income').reduce((n, e) => n + e.bridge, 0n)],
      ['Consumi', entries(b).filter(e => e.type === 'expense').reduce((n, e) => n + e.bridge, 0n)],
      ['Interessi e costi', entries(b).filter(e => e.type === 'installment').reduce((n, e) => n + e.bridge, 0n)],
      ['Totale riconciliato', b.closing.bridge])),
  debt: (st, b) => {
    const installments = entries(b).filter(e => e.type === 'installment')
    const next = installments[0]
    return horizon(st) + hero('Capitale residuo a ' + period(b), b.closing.debt, 'Partenza ' + m(b.opening.debt)) +
      chart(st, b, 'debt', 'Debito residuo futuro') + (next ? E.section('Prossima rata · ' + E.day(next.date), data(
        ['Totale rata', -next.cash], ['Quota capitale', next.principal], ['Interessi', next.interest], ['Costi', next.cost])) : '') +
      E.section('Nell’orizzonte', data(['Capitale rimborsato', installments.reduce((n, e) => n + e.principal, 0n)],
        ['Interessi stimati', installments.reduce((n, e) => n + e.interest, 0n)])) + E.note('Ripartizione didattica delle rate, dichiarata nella specifica Phase 06.')
  },
  assumptions: st => E.section('Scenario Base', data(...assumptions.map(([, label, , minor]) => [label, minor]),
    ['Riserva da preservare', 300000n])) +
    E.note('Fonte: dataset sintetico approvato. Riferimento 31 dicembre 2026. Valori nominali costanti e nessun rendimento presunto.') +
    form(field('Reddito mensile in euro', 'base-income', st.fields.baseIncome), field('Spese variabili mensili in euro', 'base-expense', st.fields.baseExpense),
      field('Investimento mensile in euro', 'base-investment', st.fields.baseInvestment)) + error(st) +
    E.primary('p06-base', 'Aggiorna scenario Base'),
  calendar: (st, b) => {
    const months = b.points.slice(1).map(p => p.date.slice(0, 7))
    const index = Math.min(st.calendar, months.length - 1), month = months[index]
    const end = b.points[index + 1], start = b.points[index]
    return `<div class="p06-pager">${E.secondary('p06-month', 'Precedente', '-1')}<span>${E.monthLabel(month)}</span>${E.secondary('p06-month', 'Successivo', '1')}</div>` +
      hero('Saldo atteso a fine periodo', end.cash, 'Partenza ' + m(start.cash)) +
      E.section(E.monthLabel(month), E.rows(entries(b).filter(e => e.date.startsWith(month)).map(e => E.row({
        label: E.day(e.date) + ' · ' + e.label, detail: e.type === 'installment' ? 'Rata sintetica ripartita' : 'Ipotesi sintetica',
        trailing: m(e.cash),
      })))) + data(['Variazione di liquidità', delta(end.cash, start.cash)], ['Variazione di patrimonio', delta(end.pn, start.pn)])
  },
  scenarios: (st, b, s, custom) => horizon(st) + hero('Differenza stress rispetto al Base', delta(s.closing.cash, b.closing.cash)) +
    chart(st, s, 'cash', 'Traiettoria dello scenario stress') +
    E.section('Confronto · ' + period(b), `<table class="p06-table"><thead><tr><th scope="col">Valore</th>
      ${[b, s, custom].filter(Boolean).map(r => '<th scope="col">' + E.escape(r.name) + '</th>').join('')}</tr></thead><tbody>
      ${[['Liquidità', 'cash'], ['Patrimonio netto', 'pn'], ['Debiti', 'debt']].map(([label, key]) => `<tr><th scope="row">${label}</th>
      ${[b, s, custom].filter(Boolean).map(r => '<td>' + m(r.closing[key]) + '</td>').join('')}</tr>`).join('')}</tbody></table>`) +
    go('edit', custom ? 'Modifica scenario' : 'Nuovo scenario'),
  edit: (st, b, s, custom) => E.section('Interventi datati', form(
    field('Variazione mensile del reddito in euro', 'income', st.fields.income), field('Variazione mensile delle spese in euro', 'expense', st.fields.expense),
    field('Variazione mensile degli investimenti in euro', 'investment', st.fields.investment),
    field('Dal', 'from', st.fields.from, 'type="date"'), field('Al', 'to', st.fields.to, 'type="date"'), field('Fine variazione reddito (facoltativa)', 'incomeEnd', st.fields.incomeEnd, 'type="date"'),
    field('Acquisto una tantum in euro', 'purchase', st.fields.purchase), field('Data acquisto', 'purchaseDate', st.fields.purchaseDate, 'type="date"'),
    field('Rimborso extra capitale in euro', 'debt', st.fields.debt), field('Data rimborso', 'debtDate', st.fields.debtDate, 'type="date"'))) +
    (custom ? E.pair([{ label: 'Liquidità simulata', value: m(custom.closing.cash) }, { label: 'Patrimonio simulato', value: m(custom.closing.pn) }]) : '') +
    E.note('Nell’esempio il rimborso extra riduce il capitale alla data indicata. Il calendario delle rate didattiche resta esplicito.') +
    error(st) + E.primary('p06-recalculate', 'Ricalcola scenario') + E.secondary('p06-reset', 'Elimina variante'),
  stress: (st, b, s) => hero('Liquidità minima prevista', minimum(s), s.minimum ? E.day(s.minimum.date) : '') +
    chart(st, s, 'cash', 'Liquidità nello scenario stress') + deficit(s) +
    E.section('Effetti delle variazioni', data(['Liquidità finale', s.closing.cash], ['Differenza dal Base', delta(s.closing.cash, b.closing.cash)],
      ['Deficit massimo', s.maximumDeficit])) + go('edit', 'Modifica ipotesi di stress'),
  goal: (st, b, s, custom, goal) => {
    const reached = goal.days.find(p => p.reserved >= 600000n)
    return hero('Obiettivo futuro', 600000n, 'Riserva dedicata') + chart(st, goal, 'reserved', 'Accantonamento futuro') +
      E.section('Piano ipotetico', data(['Accantonato all’apertura', 300000n], ['Contributo mensile', st.contribution], ['Gap finale', goal.closing.reserved < 600000n ? 600000n - goal.closing.reserved : 0n],
        ['Cassa libera a fine periodo', goal.closing.free])) +
      E.note(!goal.covered ? 'Alcuni contributi non sono sostenibili con la liquidità ipotizzata.' : reached ? 'Data prevista · ' + E.day(reached.date) : 'Obiettivo oltre l’orizzonte.') +
      form(field('Contributo mensile in euro', 'contribution', st.fields.contribution)) + error(st) + E.primary('p06-goal', 'Modifica contributo')
  },
  income: (st, b, s, custom, goal, n) => {
    const complete = n.points.slice(1).filter(p => !n.first || p.date < n.first.date).length
    return E.hero({ label: 'Mesi completi prima del deficit', value: n.partial ? 'N/D' : n.first ? complete + ' mesi' : 'Oltre ' + st.months + ' mesi',
      context: n.first ? 'Prima carenza · ' + E.day(n.first.date) : '' }) +
      chart(st, n, 'free', 'Cassa libera senza reddito') + deficit(n) +
      E.section('Ipotesi di stress', data(['Entrate', 0n], ['Spese e rate mensili', 200000n], ['Riserva protetta', n.opening.reserved])) +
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
    body: `<p class="p06-notice">Proiezione · dati sintetici · base al 31 dicembre 2026</p>` + views[st.view](st, ...results) })
}

export const css = `
.p06 .ed-hero { text-align:center; }
.p06 .p06-notice { color:var(--muted); font-size:.75rem; text-align:center; margin:0 0 1rem; }
.p06 .ed-seg button,.p06 .ed-row,.p06 .secondary { min-height:44px; }
.p06 .p06-form { display:grid; gap:.75rem; }
.p06 .p06-pager { display:flex; justify-content:space-between; align-items:center; gap:.4rem; }
.p06 .p06-table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; font-size:.82rem; }
.p06 .p06-table th,.p06 .p06-table td { padding:.65rem .25rem; border-bottom:1px solid var(--hairline); text-align:end; }
.p06 .p06-table th:first-child { text-align:start; }
.p06.private input[data-field^="p06-"] { -webkit-text-security:disc; }
`
