// M2 · Wealth Intelligence 1.0 — screens, drawn only with the existing editorial components (no new style).
import { money, plain } from '../ui/components.js'
import * as E from '../p03/editorial.js'
import { LABEL, LIMITS } from './rules.js'

const ICON = { liquidity: 'alert', dues: 'calendar', budget: 'wealth', increases: 'trend', anomalies: 'alert', duplicates: 'layers', missing: 'info', review: 'doc', growing: 'trend',
  small: 'coins', goals: 'clock', autonomy: 'shield', fees: 'bank', valuations: 'scale', drift: 'scale', concentration: 'layers', debt: 'percent', merchants: 'store' }
const GROUP = { act: 'Da fare', check: 'Da verificare', know: 'Da sapere' }
const euro = minor => plain(minor)
const page = (st, o) => E.page({ cls: 'insights', notice: st.notice ?? '', ...o })
const rowOf = s => E.row({ icon: ICON[s.rule], label: s.title, detail: s.detail, statusText: s.estimate ? 'Stimato' : '', action: 'wi-open', id: s.key })

export function listView(st) {
  const n = st.signals.length, off = st.status.filter(x => x.state === 'off').length, nd = st.status.filter(x => x.state === 'nd').length
  const groups = ['act', 'check', 'know'].map(l => [l, st.signals.filter(s => s.level === l)]).filter(([, list]) => list.length)
  const sub = st.subscriptions
  return page(st, { title: 'Wealth Intelligence', back: 'wi-back', aside: E.headAction('wi-go', 'Verifiche', 'checks'), body: `
    ${E.hero({ label: 'Segnalazioni', value: String(n), context: `${18 - off - nd} verifiche attive su 18${nd ? ` · ${nd} senza dati sufficienti` : ''}${off ? ` · ${off} disattivate` : ''}` })}
    ${n ? groups.map(([l, list]) => E.section(GROUP[l], E.rows(list.slice(0, st.all?.[l] ? 200 : 6).map(rowOf)) + (list.length > 6 && !st.all?.[l] ? E.secondary('wi-all', `Mostra tutte (${list.length})`, l) : ''), { count: list.length })).join('')
      : E.empty('Nessuna segnalazione dai dati registrati.', 'check')}
    ${sub && sub.monthly > 0n ? E.section('I tuoi abbonamenti', `<p class="body-muted">Negli ultimi tre mesi completi hai speso in media ${euro(sub.monthly)} al mese.</p>`) : ''}
    ${st.opportunities.length ? E.section('Dove potresti risparmiare', E.rows(st.opportunities.slice(0, 5).map(o => E.row({ icon: 'sparkle', label: o.type === 'small' ? st.merchant(o.label) : o.type === 'subscription' ? o.label : st.category(o.label), detail: o.reason, statusText: 'Stimato', trailing: money(o.annual), action: 'wi-opportunities' }))) + E.note('Risparmio annuo ipotetico: ogni riga dichiara la sua ipotesi. Non è una promessa.')) : ''}
    ${st.hidden.length ? E.secondary('wi-go', `Segnalazioni ignorate (${st.hidden.length})`, 'hidden') : ''}
    ${E.note('Regole fisse calcolate su questo dispositivo dai dati del libro. Nessun punteggio, nessun consiglio di investimento.')}` })
}

export function signalView(st, s, reductionBp, reduce, movements) {
  const r = s.reduce ? reduce(s.reduce, reductionBp) : null
  return page(st, { title: LABEL[s.rule], back: 'wi-back', body: `
    <section class="ed-hero"><p class="label">${E.day(st.today)}${s.estimate ? ' <span class="ed-tag">Stima</span>' : ''}</p><h2 class="ed-context">${E.plainText(s.title)}</h2><p class="ed-context">${E.plainText(s.detail)}</p></section>
    ${s.facts.length ? E.section('I dati usati', s.facts.map(([k, v]) => E.kv(k, E.plainText(v))).join('')) : ''}
    ${E.section('Come nasce', `<p class="body-muted">${E.plainText(s.why ?? '')}</p>${s.hypothesis ? E.note(s.hypothesis) : ''}`)}
    ${r ? E.section('E se spendessi meno?', `${E.chips('wi-reduction', LIMITS.reductions.map(x => [String(x), `−${x / 100}%`]), id => Number(id) === reductionBp)}
      <p class="body-muted">Riducendo questa spesa del ${reductionBp / 100}% risparmieresti circa ${euro(r.monthly)} al mese, ${euro(r.annual)} all’anno.</p>${E.note(`Ipotesi: riduzione costante sulla media di ${euro(s.reduce)} al mese.`)}`) : ''}
    ${movements.length ? E.section('Movimenti', E.rows(movements.slice(0, 20).map(m => E.row({ label: m.reason || 'Movimento', detail: E.day(m.date), trailing: money(m.effect), action: 'history-open', id: m.id }))), { count: movements.length }) : ''}
    ${s.go ? E.primary('wi-do', 'Apri', { glyphName: null }) : ''}
    ${st.hiddenKeys.has(s.key) ? E.secondary('wi-restore', 'Mostra di nuovo') : E.secondary('wi-ignore', 'Ignora questa segnalazione')}
    ${E.secondary('wi-rule', `Disattiva «${LABEL[s.rule]}»`, s.rule)}` })
}
export const hiddenView = st => page(st, { title: 'Segnalazioni ignorate', back: 'wi-back', body: st.hidden.length ? E.rows(st.hidden.map(rowOf)) + E.note('Compaiono qui finché la situazione resta la stessa.') : E.empty('Nessuna segnalazione ignorata.') })
export const checksView = st => page(st, { title: 'Verifiche', back: 'wi-back', body: `${E.note('Tocca una verifica per disattivarla o riattivarla. Nessun dato del libro cambia.')}
  ${E.rows(st.status.map(x => E.row({ icon: ICON[x.id], label: x.label, selected: x.state !== 'off', detail: x.state === 'off' ? 'Disattivata' : x.nd ? 'N/D · ' + x.nd : x.count ? `${x.count} ${x.count === 1 ? 'segnalazione' : 'segnalazioni'}` : 'Nulla da segnalare', action: 'wi-rule', id: x.id })))}` })
export const homeRow = n => ({ icon: 'percent', label: 'Wealth Intelligence', detail: n === null ? 'Segnalazioni spiegate, dai tuoi dati' : n === 0 ? 'Nessuna segnalazione' : `${n} ${n === 1 ? 'segnalazione' : 'segnalazioni'}`, action: 'insights' })
// Spacing only: the components and their style are the approved ones.
export const WI_CSS = `.insights .body-muted { text-align: left; }
.insights .ed-hero h2 { font-size: var(--t-value); font-weight: 300; line-height: 1.25; color: var(--ivory); }
.insights .secondary { margin-top: var(--s3); }
.insights .ed-chips + .body-muted { margin-top: var(--s3); }
`
