// M3 · screens of the annual plan and of the wish list, drawn with the existing components of Piano (no new style).
import { money, plain } from '../ui/components.js'
import * as E from '../p03/editorial.js'

const m = v => v === null || v === undefined ? '<span class="money nd">N/D</span>' : money(v)
const short = d => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`
const page = (st, o) => E.page({ cls: 'planning plan3', back: 'p04-back', notice: st.notice ?? '', ...o })
const para = t => `<p class="body-muted">${E.plainText(t)}</p>`
const PRIORITY = { alta: 'Priorità alta', media: 'Priorità media', bassa: 'Priorità bassa' }
const kvs = list => `<div class="ed-rows pl-comp plain">${list.filter(Boolean).map(([k, v]) => E.kv(k, v)).join('')}</div>`

export const planLinks = st => [
  E.row({ icon: 'calendar', label: 'Anno', detail: 'Mesi più onerosi, scadenze e accantonamenti', action: 'p04-go', id: 'year' }),
  E.row({ icon: 'sparkle', label: 'Desideri', detail: st.wishes ? `${st.wishes} in lista` : 'Nessun desiderio', action: 'p04-go', id: 'wishes' })]

export function yearView(st, d) {
  const y = d.year, c = y.comparison
  const bpText = (bp, up) => bp === null ? 'N/D' : `${E.percent(bp)} ${up}`
  return page(st, { title: 'Anno', body: `
    ${E.segmented('plan-year', d.years.map(x => [x, x]), id => id === y.year, 'Anno')}
    ${E.hero({ label: `Risparmio ${y.year}${y.complete ? '' : ' finora'}`, value: money(y.total.saving, { sign: true }), context: `${plain(y.total.income)} entrate · ${plain(y.total.expenses)} uscite` })}
    ${y.partial ? E.note('Alcuni mesi non hanno la copertura confermata: le cifre sono quelle registrate.') : ''}
    ${E.section('Uscite per mese', E.columns(y.months.map(x => ({ label: E.monthShort(x.month), minor: x.expenses, partial: x.partial || !x.complete })), { label: 'Uscite per mese' }))}
    ${E.section('Mesi più onerosi', y.heaviest ? E.rows(y.heaviest.map(x => E.row({ label: E.monthLabel(x.month), trailing: money(x.expenses) }))) : E.note('N/D: servono almeno 3 mesi completi e confermati.'))}
    ${E.section(`Confronto con il ${c?.year ?? Number(y.year) - 1}`, c ? kvs([['Uscite', `${plain(c.expenses.now)} contro ${plain(c.expenses.then)} · ${bpText(c.expenses.bp, '')}`], ['Entrate', `${plain(c.income.now)} contro ${plain(c.income.then)} · ${bpText(c.income.bp, '')}`]])
      + E.note(`Solo i mesi confermati in entrambi gli anni: ${c.months.map(x => E.monthShort('2000-' + x)).join(', ')}.`) : E.note('N/D: nessun mese confermato in entrambi gli anni.'))}
    ${E.section('Stagionalità', d.seasonal === null ? E.note('N/D: servono due anni completi e confermati.') : d.seasonal.length ? E.rows(d.seasonal.map(x => E.row({ label: E.monthLabel('2000-' + x.month).replace(' 2000', ''), detail: `${E.percent(x.bp)} sulla media mensile`, trailing: money(x.average) }))) : para('Nessun mese supera la media in modo costante.'))}
    ${E.section('Scadenze dei prossimi 12 mesi', d.dues.some(x => x.minor > 0n) ? E.columns(d.dues.map(x => ({ label: E.monthShort(x.month), minor: x.minor, partial: true })), { label: 'Scadenze previste per mese' })
      + kvs([['Totale previsto', money(d.dues.reduce((t, x) => t + x.minor, 0n))], ['Mese più carico', E.monthLabel(d.dues.reduce((a, b) => b.minor > a.minor ? b : a).month)]]) + E.note('Stima: ricorrenze del Financial Radar e rate dei finanziamenti; spese quotidiane e carte escluse.') : E.note('Nessuna scadenza registrata nel Radar.'))}
    ${E.section('Spese rare da preparare', d.provisions.length ? E.rows(d.provisions.map(p => E.row({ icon: 'calendar', label: p.label, detail: `${plain(p.amount)} il ${short(p.date)}${p.saved > 0n ? ` · ${plain(p.saved)} pronti` : ''}`, trailing: `${money(p.monthly)}<span class="caption">al mese</span>`,
        action: p.reserveId ? 'p04-reserve' : 'plan-provision', id: p.reserveId ?? p.id }))) + E.note('Quanto accantonare ogni mese per averle pronte. Toccando prepari una riserva: la conferma resta a te.') : E.note('Nessuna spesa trimestrale, semestrale o annuale nel Radar.'))}
    ${E.section('Come dividere il risparmio', allocation(d.plan))}
    ${E.secondary('plan-trip', 'Pianifica una vacanza')}` })
}
const allocation = p => !p.available ? E.note('N/D: servono almeno 3 mesi completi e confermati.')
  : p.capacity <= 0n ? E.note(`Nei mesi confermati le uscite superano le entrate di ${plain(-p.capacity)} al mese: nessuna proposta.`, 'alert')
  : para(`Hai risparmiato in media ${plain(p.capacity)} al mese.`) + (p.lines.length ? E.rows(p.lines.map(l => E.row({ icon: l.kind === 'due' ? 'calendar' : 'trend', label: l.label, detail: l.short > 0n ? `Servirebbero ${plain(l.wanted)}` : l.date ? `Entro il ${short(l.date)}` : 'Senza data', statusText: l.short > 0n ? 'In ritardo' : '', trailing: money(l.minor),
    action: l.reserveId && l.minor > 0n ? 'plan-allocate' : l.kind === 'due' ? 'plan-provision' : '', id: l.reserveId ? `${l.reserveId}|${l.minor}` : l.id }))) + kvs([['Resta libero', money(p.left)]]) : para('Nessun obiettivo o spesa da preparare.'))
    + E.note('Proposta: prima le scadenze, poi gli obiettivi con data, poi gli altri per priorità. Nulla si sposta senza la tua conferma.')

export function wishesView(st, list, totals) {
  return page(st, { title: 'Desideri', aside: E.headAction('plan-wish-new', 'Nuovo'), body: `
    ${E.hero({ label: 'Mancano ai desideri', value: money(totals.missing), context: `${list.length} in lista · ${plain(totals.saved)} già accantonati` })}
    ${list.length ? E.rows(list.map(w => E.row({ icon: 'sparkle', label: w.def.label, detail: `${PRIORITY[w.priority]} · ${timing(w.timing)}`, trailing: `${money(w.target)}${w.accumulated > 0n ? `<span class="caption">${plain(w.accumulated)} pronti</span>` : ''}`, action: 'plan-wish', id: w.id })))
      : E.empty('Aggiungi un bene, un’esperienza o un acquisto che desideri.', 'sparkle')}
    ${E.note('Un desiderio è un obiettivo con priorità: compare anche in Obiettivi, contato una volta sola.')}` })
}
const timing = t => t.state === 'ready' ? 'Somma pronta' : t.state === 'later' ? `Possibile da ${E.monthLabel(t.month).toLowerCase()}` : t.state === 'never' ? 'Non raggiungibile con il ritmo attuale' : 'Data N/D'

export function wishView(st, w) {
  const B = w.sim?.before.sts, A = w.sim?.after.sts, known = A && A.status !== 'unknown'
  return page(st, { title: w.def.label, aside: E.headAction('plan-wish-edit', 'Modifica', w.id), body: `
    ${E.hero({ label: PRIORITY[w.priority], value: money(w.target), context: `${plain(w.accumulated)} già accantonati · mancano ${plain(w.missing)}` })}
    ${kvs([['Data desiderata', w.def.date ? E.day(w.def.date) : 'Non indicata'], ['Risparmio necessario', w.needed === null ? 'N/D senza data' : `${money(w.needed)} al mese`], ['Prima data sostenibile', timing(w.timing).replace('Possibile da ', '').replace('Data N/D', 'N/D: servono 3 mesi completi')]])}
    ${w.timing.free !== undefined ? E.note(`Stima: risparmio medio di ${plain(w.capacity.monthly)} al mese, meno ${plain(w.othersNeeded)} per gli altri obiettivi con data.`) : ''}
    ${E.section('Se lo comprassi oggi', known ? kvs([['Disponibilità libera', `${plain(B.free)} → ${plain(A.free)}`], ['Al giorno', `${plain(B.daily)} → ${plain(A.daily)}`]]) + (A.deficit ? E.note(`Porterebbe a un deficit di ${plain(A.deficit.amount)} il ${short(A.deficit.date)}.`, 'alert') : E.note('Nessun deficit previsto fino a fine mese.')) : E.note('N/D: liquidità non nota.'))}
    ${E.section('Effetto sugli altri obiettivi', w.others === 0 ? para('Nessun altro obiettivo con una data.') : !w.capacity.available ? E.note('N/D: servono 3 mesi completi.') : w.short > 0n ? E.note(`Per rispettare tutte le date mancherebbero ${plain(w.short)} al mese.`, 'alert') : para('Il risparmio medio basta per tutte le date scelte.'))}
    ${E.primary('p04-move', 'Accantona', { id: 'allocate', glyphName: 'coins' })}
    ${E.secondary('plan-pay', 'Subito, 3 rate o finanziamento?', String(w.target))}
    ${E.secondary('plan-postpone', 'Rinvia di 3 mesi', w.id)}
    ${E.secondary('p04-close', 'Togli dalla lista')}` })
}
export const wishForm = (st, p) => page(st, { title: p.key ? 'Modifica desiderio' : 'Nuovo desiderio', body: `
  ${E.field('Nome', 'plan-label', p.label, 'maxlength="40"')}${E.field('Prezzo €', 'plan-price', p.priceText, 'inputmode="decimal"')}
  ${E.field('Data desiderata (facoltativa, gg/mm/aaaa)', 'plan-date', p.dateText, 'inputmode="numeric"')}
  <p class="label ed-gap">Priorità</p>${E.chips('plan-priority', [['alta', 'Alta'], ['media', 'Media'], ['bassa', 'Bassa']], id => id === p.priority)}
  ${E.formError(p.error)}${E.primary('plan-wish-save', 'Salva', { disabled: p.busy })}` })
export const tripForm = (st, p) => page(st, { title: 'Vacanza', body: `
  ${E.field('Nome', 'plan-label', p.label, 'maxlength="40"')}${E.field('Partenza (gg/mm/aaaa)', 'plan-date', p.dateText, 'inputmode="numeric"')}
  ${[['travel', 'Viaggio €'], ['stay', 'Alloggio €'], ['daily', 'Spese sul posto €'], ['other', 'Altro €']].map(([k, l]) => E.field(l, 'plan-trip-' + k, p.parts[k], 'inputmode="decimal"')).join('')}
  <div data-slot="trip">${tripTotal(p)}</div>
  ${E.formError(p.error)}${E.primary('plan-trip-save', 'Crea l’obiettivo', { disabled: p.busy })}` })
export const tripTotal = p => p.total === null ? E.note('Scrivi almeno un importo.') : kvs([['Totale', money(p.total)], ['Da accantonare', p.monthly === null ? 'indica la data' : `${money(p.monthly)} al mese`]])

export function payForm(st, p) {
  return page(st, { title: 'Come pagarlo', body: `
    ${E.field('Prezzo €', 'plan-price', p.priceText, 'inputmode="decimal"')}
    ${E.section('In 3 rate', E.field('Commissione totale €', 'plan-three', p.threeText, 'inputmode="decimal"'))}
    ${E.section('Finanziamento', `${E.field('Anticipo €', 'plan-down', p.downText, 'inputmode="decimal"')}${E.field('TAN %', 'plan-rate', p.rateText, 'inputmode="decimal"')}${E.field('Numero di rate mensili', 'plan-months', p.monthsText, 'inputmode="numeric"')}
      ${E.field('Spese iniziali €', 'plan-setup', p.setupText, 'inputmode="decimal"')}${E.field('Spese per ogni rata €', 'plan-monthly', p.monthlyText, 'inputmode="decimal"')}`)}
    ${E.note('Usa le condizioni dell’offerta che hai ricevuto. Lascia vuoto il TAN per escludere il finanziamento. Solo una prova: il libro non cambia.')}
    ${E.formError(p.error)}${E.primary('plan-pay-run', 'Confronta', { glyphName: 'scale' })}` })
}
export function payResult(st, p) {
  const min = p.options.reduce((a, o) => o.total < a ? o.total : a, p.options[0].total)
  return page(st, { title: 'Confronto', body: `
    ${E.hero({ label: 'Prezzo', value: money(p.price), context: 'Simulazione: nessun movimento registrato', estimate: true })}
    ${p.options.map(o => E.section(o.label, kvs([['Costo complessivo', `${money(o.total)}${o.total > min ? ` · +${plain(o.total - min)}` : ''}`], ['Interessi', money(o.interest)], ['Commissioni e spese', money(o.fees)], ['Oggi', money(o.today)],
      o.monthly > 0n && ['Rata', `${money(o.monthly)} al mese`], o.count > 1 && ['Ultima rata', E.day(o.last)], ['Liquidità minima in 90 giorni', m(o.minimum)]]) +
      (o.deficit ? E.note(`Deficit previsto ${o.deficit.current ? 'già oggi' : 'il ' + short(o.deficit.date)}: ${plain(o.deficit.amount)}.`, 'alert') : o.available ? '' : E.note('Liquidità non nota: nessuna previsione.')))).join('')}
    ${E.note('Il confronto parte dalle condizioni che hai scritto e dagli impegni del Radar. Il TAEG del contratto resta il riferimento per il costo del credito.')}
    ${E.secondary('p04-back', 'Modifica le condizioni')}` })
}
export const PLAN_CSS = `.plan3 .body-muted { text-align: left; }
.plan3 .secondary { margin-top: var(--s3); }
`
