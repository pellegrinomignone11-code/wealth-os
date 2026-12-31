// M4–M5 · screens, drawn only with the existing editorial components (no new style).
import { money, plain } from '../ui/components.js'
import * as E from '../p03/editorial.js'
import { COSTS, OPERATIONS, TYPES } from './rules.js'
import { grouped, masked } from './iban.js'

const page = (st, o) => E.page({ cls: 'tools', back: 'tl-back', notice: st.notice ?? '', ...o })
const kvs = list => `<div class="ed-rows plain">${list.filter(Boolean).map(([k, v]) => E.kv(k, v)).join('')}</div>`
const para = text => `<p class="body-muted">${E.plainText(text)}</p>`
const pct = bp => bp === null || bp === undefined ? 'N/D' : E.percent(Math.abs(bp) < 5 ? 0 : bp, false)
const inDays = n => n === 0 ? 'oggi' : n === 1 ? 'domani' : n < 0 ? `scaduta da ${-n} ${n === -1 ? 'giorno' : 'giorni'}` : `tra ${n} giorni`
const f = (label, name, p, extra = '') => E.field(label, 'tl-' + name, p.form[name], extra)
const DEC = 'inputmode="decimal"', DATE = 'inputmode="numeric"'
const save = (p, action, label = 'Salva') => E.formError(p.error) + E.primary(action, label, { disabled: p.busy })

export const menuRows = [
  { icon: 'calendar', label: 'Scadenze personali', detail: 'Bollo, revisione, garanzie, rinnovi', action: 'tl-open', id: 'deadlines' },
  { icon: 'percent', label: 'Costi di conti e carte', detail: 'Condizioni, confronto, giacenze', action: 'tl-open', id: 'costs' },
  { icon: 'subscriptions', label: 'Abbonamenti', detail: 'Quanto risparmieresti eliminandoli', action: 'tl-open', id: 'subs' },
  { icon: 'home', label: 'Immobili', detail: 'Rendimento, costi e liquidità', action: 'tl-open', id: 'properties' },
  { icon: 'bank', label: 'Rubrica IBAN', detail: 'Cifrata con la tua passphrase', action: 'tl-open', id: 'iban' },
  { icon: 'info', label: 'Report', detail: 'Mese o anno, in PDF e CSV', action: 'tl-open', id: 'report' }]

// ---------- Deadlines ----------
const EVERY = [['', 'Mai'], ['1', 'Ogni mese'], ['3', '3 mesi'], ['6', '6 mesi'], ['12', 'Ogni anno'], ['24', '2 anni']]
const NOTICE = [['0', 'Il giorno'], ['7', '7 giorni'], ['15', '15'], ['30', '30'], ['60', '60']]
export function deadlinesView(st, list) {
  const groups = [['Da fare', ['late', 'soon']], ['Più avanti', ['later']], ['Concluse', ['done']]].map(([t, s]) => [t, list.filter(d => s.includes(d.state))]).filter(([, l]) => l.length), near = list.filter(d => ['late', 'soon'].includes(d.state)).length
  return page(st, { title: 'Scadenze personali', aside: E.headAction('tl-deadline-new', 'Nuova'), body: `
    ${E.hero({ label: 'Richiedono attenzione', value: String(near), context: `${list.filter(d => d.state !== 'done').length} scadenze attive` })}
    ${groups.length ? groups.map(([t, l]) => E.section(t, E.rows(l.map(d => E.row({ icon: 'calendar', label: d.label, detail: `${TYPES[d.type]}${d.date ? ` · ${E.day(d.date)}, ${inDays(d.days)}` : d.state === 'done' ? '' : ' · senza data, vedi il Radar'}`, trailing: d.amount !== null ? money(d.amount) : '', action: 'tl-deadline', id: d.id }))), { count: l.length })).join('') : E.empty('Aggiungi le date che non vuoi dimenticare.', 'calendar')}
    ${E.note('Le date le scrivi tu: l’app non conosce le scadenze di legge. Quelle con un importo entrano nel Financial Radar e sono contate una volta sola.')}` })
}
export const deadlineView = (st, d) => page(st, { title: d.label, aside: E.headAction('tl-deadline-edit', 'Modifica', d.id), body: `
  ${E.hero({ label: TYPES[d.type], value: d.date ? E.day(d.date) : d.state === 'done' ? 'Conclusa' : 'Senza data', context: d.state === 'done' ? '' : d.date ? inDays(d.days) : 'sospesa o gestita nel Financial Radar' })}
  ${kvs([d.amount !== null && ['Importo', money(d.amount) + (d.estimated ? ' · stima' : '')], ['Promemoria', d.notice === 0 ? 'il giorno stesso' : `${d.notice} giorni prima`], d.every && ['Si ripete', `ogni ${d.every === 1 ? 'mese' : d.every + ' mesi'}`], d.doneOn && ['Fatta il', E.day(d.doneOn)]])}
  ${d.note ? E.section('Nota', para(d.note)) : ''}
  ${d.recurrenceId ? E.primary('tl-radar', 'Apri nel Financial Radar', { id: d.recurrenceId, glyphName: null }) : d.state !== 'done' ? E.primary('tl-deadline-done', 'Segna come fatta', { id: d.id }) : ''}
  ${d.date && d.state !== 'done' ? E.secondary('tl-calendar', 'Aggiungi al calendario del telefono', d.id) : ''}
  ${E.secondary('tl-deadline-delete', st.sure ? 'Tocca di nuovo per eliminare' : 'Elimina', d.id)}
  ${E.note(d.recurrenceId ? 'Eliminandola resta la ricorrenza nel Radar: lì puoi terminarla.' : 'Il promemoria compare quando apri l’app. Per un avviso ad app chiusa aggiungila al calendario.')}` })
export const deadlineForm = (st, p) => page(st, { title: p.id ? 'Modifica scadenza' : 'Nuova scadenza', body: `
  ${E.chips('tl-type', Object.entries(TYPES), id => id === p.type)}
  ${f('Nome', 'label', p, 'maxlength="60"')}
  ${p.linked ? E.note('Data, importo e frequenza sono nel Financial Radar.') : `${f('Data (gg/mm/aaaa)', 'date', p, DATE)}${p.id ? '' : f('Importo € (facoltativo)', 'amount', p, DEC)}<p class="label ed-gap">Si ripete</p>${E.chips('tl-every', EVERY, id => id === p.every)}`}
  <p class="label ed-gap">Avvisami prima</p>${E.chips('tl-notice', NOTICE, id => id === p.notice)}
  ${f('Nota (facoltativa)', 'note', p, 'maxlength="300"')}${save(p, 'tl-deadline-save')}` })

// ---------- Accounts and cards ----------
export function costsView(st, list) {
  const fees = list.filter(o => o.terms.annualFee !== null), total = fees.reduce((t, o) => t + BigInt(o.terms.annualFee), 0n), expiring = list.flatMap(o => [['promoUntil', 'tasso promozionale'], ['cashbackUntil', 'cashback']].filter(([k]) => o.terms[k]).map(([k, t]) => ({ o, date: o.terms[k], t }))).sort((a, b) => a.date < b.date ? -1 : 1)
  return page(st, { title: 'Costi di conti e carte', body: `
    ${E.hero({ label: 'Canoni annuali registrati', value: fees.length ? money(total) : 'N/D', context: `${fees.length} di ${list.length} tra conti e carte` })}
    ${E.primary('tl-go', 'Quale conviene usare?', { id: 'compare', glyphName: 'scale' })}
    ${E.section('Condizioni', E.rows(list.map(o => E.row({ icon: o.card ? 'accounts' : 'bank', label: o.label, detail: o.own ? summary(o.terms) : 'Da compilare', trailing: o.terms.annualFee !== null ? `${money(o.terms.annualFee)}<span class="caption">l’anno</span>` : '', action: 'tl-terms', id: o.id }))))}
    ${expiring.length ? E.section('Condizioni a termine', E.rows(expiring.map(x => E.row({ icon: 'clock', label: `${x.o.label}: ${x.t}`, detail: x.date < st.today ? `scaduto il ${E.day(x.date)}` : `fino al ${E.day(x.date)}`, action: 'tl-terms', id: x.o.id })))) : ''}
    ${E.section('Giacenze remunerate', yields(st, list.filter(o => !o.card)))}
    ${E.note('Contano solo le condizioni che scrivi tu dal contratto. L’app non conosce offerte né tassi di mercato.')}` })
}
const summary = t => [t.cashbackBps ? `cashback ${pct(t.cashbackBps)}` : '', t.fxBps !== null ? `valuta ${pct(t.fxBps)}` : '', t.promoBps !== null ? `promo ${pct(t.promoBps)}` : t.creditBps !== null ? `tasso ${pct(t.creditBps)}` : ''].filter(Boolean).join(' · ') || 'Condizioni registrate'
function yields(st, list) {
  const known = list.filter(o => o.yield)
  return (known.length ? known.map(o => `<p class="label ed-gap">${E.plainText(o.label)}</p>${kvs([[`Stima all’anno al ${pct(o.yield.bps)} lordo`, money(o.yield.yearly)], ['Stima al mese', money(o.yield.monthly)], o.yield.until && [`Dopo il ${E.day(o.yield.until)}`, o.yield.after === null ? 'N/D' : `${money(o.yield.after)} l’anno`], ['Ricevuti in 12 mesi', o.received === null ? 'N/D' : money(o.received)]])}`).join('') : E.note('N/D: nessun conto ha un tasso registrato.'))
    + (known.length ? E.note(st.interestCategory ? 'La stima usa il saldo di oggi, al lordo delle imposte. «Ricevuti» somma i movimenti nella categoria di entrata Interessi; senza movimenti e senza copertura confermata dei 12 mesi è N/D.' : 'La stima usa il saldo di oggi, al lordo delle imposte. Per vedere gli interessi ricevuti registrali in una categoria di entrata chiamata «Interessi».') : '')
}
export function compareView(st, p) {
  const r = p.result
  return page(st, { title: 'Quale conviene usare?', body: `
    ${E.chips('tl-operation', Object.entries(OPERATIONS), id => id === p.operation)}${f('Importo €', 'amount', p, DEC)}${E.formError(p.error)}${E.primary('tl-compare-run', 'Confronta', { glyphName: 'scale' })}
    ${r ? `${r.known.length ? E.section('Dal meno costoso', E.rows(r.known.map(o => E.row({ icon: o.card ? 'accounts' : 'bank', label: o.label, statusText: o.id === r.best ? 'Più conveniente' : '', detail: `costi ${plain(o.result.cost)}${o.result.cashback > 0n ? ` · cashback ${plain(o.result.cashback)}` : ''}`, trailing: o.result.net < 0n ? `${money(-o.result.net)}<span class="caption">guadagni</span>` : money(o.result.net), action: 'tl-terms', id: o.id })))) : E.note('N/D: nessun conto o carta ha le condizioni necessarie.')}
      ${r.unknown.length ? E.section('Non confrontabili', E.rows(r.unknown.map(o => E.row({ label: o.label, detail: 'manca: ' + o.result.nd.join(', '), action: 'tl-terms', id: o.id })))) : ''}
      ${E.note('Stima per una sola operazione. Il canone annuale non cambia con l’uso, quindi non entra nel confronto. Il tetto mensile del cashback considera le spese già registrate questo mese.')}` : ''}` })
}
export const termsForm = (st, p) => page(st, { title: p.label, body: `
  ${E.note('Lascia vuoto ciò che non sai: il confronto dirà N/D. Scrivi 0 quando il costo è zero.')}
  ${E.section('Canone', f('Canone annuale €', 'annualFee', p, DEC))}
  ${E.section('Pagamenti', f('Commissione fissa €', 'paymentFee', p, DEC) + f('Commissione %', 'paymentBps', p, DEC))}
  ${E.section('Estero e valuta', f('Commissione fissa €', 'foreignFee', p, DEC) + f('Commissione %', 'foreignBps', p, DEC) + f('Conversione valuta %', 'fxBps', p, DEC))}
  ${E.section('Prelievi', f('Commissione fissa €', 'withdrawalFee', p, DEC) + f('Commissione %', 'withdrawalBps', p, DEC))}
  ${E.section('Cashback', f('Cashback %', 'cashbackBps', p, DEC) + f('Massimo al mese €', 'cashbackCap', p, DEC) + f('Spesa minima per operazione €', 'cashbackMinimum', p, DEC) + f('Valido fino al (gg/mm/aaaa)', 'cashbackUntil', p, DATE))}
  ${p.card ? '' : E.section('Remunerazione', f('Tasso base lordo %', 'creditBps', p, DEC) + f('Tasso promozionale %', 'promoBps', p, DEC) + f('Promozione fino al (gg/mm/aaaa)', 'promoUntil', p, DATE))}
  ${E.section('Fonte', f('Da dove arrivano (facoltativo)', 'source', p, 'maxlength="120"') + f('Verificate il (gg/mm/aaaa)', 'verifiedOn', p, DATE))}${save(p, 'tl-terms-save')}` })

// ---------- Subscriptions ----------
export function subsView(st, list, chosen, saved) {
  const all = list.reduce((t, s) => ({ monthly: t.monthly + s.monthly, annual: t.annual + s.annual }), { monthly: 0n, annual: 0n }), soon = list.filter(s => s.next && s.days <= 30).sort((a, b) => a.next < b.next ? -1 : 1), changes = list.flatMap(s => s.changes.map(c => ({ ...c, label: s.label }))).sort((a, b) => a.date < b.date ? 1 : -1)
  return page(st, { title: 'Abbonamenti', body: `
    ${E.pair([{ label: 'Costo annuale', value: money(all.annual) }, { label: 'Costo mensile', value: money(all.monthly) }])}
    ${E.section('Se ne eliminassi alcuni', list.length ? E.rows(list.map(s => E.row({ label: s.label, selected: chosen.has(s.id), detail: `${plain(s.monthly)} al mese${s.unused ? ' · segnato come inutilizzato' : ''}`, trailing: `${money(s.annual)}<span class="caption">l’anno</span>`, action: 'tl-sub-choose', id: s.id }))) : E.empty('Nessun abbonamento attivo nel Radar.', 'subscriptions'))}
    ${saved.count ? kvs([['Risparmio al mese', money(saved.monthly)], ['Risparmio all’anno', money(saved.annual)]]) + E.note(`Simulazione su ${saved.count} ${saved.count === 1 ? 'abbonamento' : 'abbonamenti'}: nulla viene disdetto. Per terminarne uno aprilo nel Radar dopo la disdetta.`) : list.length ? para('Tocca gli abbonamenti per vedere quanto risparmieresti.') : ''}
    ${list.length ? E.section('Li usi ancora?', E.rows(list.map(s => E.row({ icon: 'subscriptions', label: s.label, detail: s.unused ? 'Non lo uso' : 'Nessuna indicazione', action: 'tl-sub-unused', id: s.id }))) + E.note('Lo decidi tu: un pagamento ricorrente non dice se il servizio è usato.')) : ''}
    ${soon.length ? E.section('Rinnovi nei prossimi 30 giorni', E.rows(soon.map(s => E.row({ icon: 'calendar', label: s.label, detail: E.day(s.next), trailing: money(s.amount) })))) : ''}
    ${E.section('Variazioni di prezzo', changes.length ? E.rows(changes.map(c => E.row({ label: c.label, detail: `${E.day(c.date)} · da ${plain(c.from)} a ${plain(c.to)}`, trailing: money(c.to - c.from, { sign: true }) }))) : E.note('Nessuna variazione nei pagamenti confermati.'))}
    ${E.secondary('tl-radar-suggest', 'Cerca abbonamenti nei movimenti')}` })
}

// ---------- Property ----------
export const propertiesView = (st, list) => page(st, { title: 'Immobili', body: list.length ? E.rows(list.map(a => E.row({ icon: 'home', label: a.label, detail: a.yield.any ? `rendimento netto ${pct(a.yield.netBp)}` : 'Nessun canone o costo collegato', trailing: money(a.carrying), action: 'tl-property', id: a.id })))
  : E.empty('Aggiungi un immobile da Patrimonio, sezione Beni.', 'home') + E.primary('tl-assets', 'Apri i Beni', { glyphName: null }) })
export function propertyView(st, a) {
  const y = a.yield, share = a.share === null ? '' : pct(Number(a.share / 10000n))
  const values = a.values
  return page(st, { title: a.label, body: `
    ${E.hero({ label: 'Equity', value: a.equity === null ? 'N/D' : money(a.equity), context: `Valore ${plain(a.carrying)}${share ? ` · quota ${share}` : ''}` })}
    ${kvs([['Valore di acquisto', a.results.cost === null ? 'N/D' : money(a.results.cost)], ['Valore attuale', `${money(a.carrying)}<span class="caption"> ${a.quality.since ? E.day(a.quality.since) : ''}</span>`], a.results.cost !== null && ['Variazione', money(a.carrying - a.results.cost, { sign: true })], a.ties.length && ['Mutuo residuo', a.ties.some(t => t.exposure === null) ? 'N/D' : money(a.ties.reduce((t, x) => t + x.exposure, 0n))]])}
    ${y.any ? `${E.section('Rendimento, ultimi 12 mesi', kvs([['Canoni ricevuti', money(y.rents)], ...Object.entries(COSTS).filter(([k]) => k !== 'tax' && y.by[k]).map(([k, l]) => [l, money(-y.by[k])]), ['Netto dei costi registrati', money(y.net, { sign: true })], ['Redditività lorda', pct(y.grossBp)], ['Redditività netta', pct(y.netBp)], y.grossOnCostBp !== null && ['Lorda sul prezzo di acquisto', pct(y.grossOnCostBp)]]))}
      ${E.section('Imposte registrate', kvs([['Imposte', money(-y.taxes)], ['Netto dopo le imposte registrate', money(y.afterTax, { sign: true })]]))}
      ${E.section('Liquidità', y.cash === null ? E.note('N/D: la quota del mutuo su questo immobile non è indicata.') : kvs([a.loans.length && ['Interessi e spese pagati', y.unsplitCount && !y.split ? 'N/D' : money(-y.interest)], a.loans.length && ['Capitale rimborsato', y.unsplitCount && !y.split ? 'N/D' : money(-y.principal)], y.unsplitCount && ['Rate da ripartire', money(-y.unsplit)], y.refunded > 0n && ['Rimborsi sulle rate', money(y.refunded, { sign: true })], ['Rimasto in tasca', money(y.cash, { sign: true })]]) + E.note('Il capitale rimborsato riduce il debito: esce dal conto, ma non è un costo.') + (y.unsplitCount ? E.note(`${y.unsplitCount === 1 ? 'Una rata è' : y.unsplitCount + ' rate sono'} in verifica: l’uscita è contata per intero, la parte di capitale e quella di interessi restano N/D.`, 'alert') : ''))}
      ${y.twice ? E.note('Un movimento collegato è anche una rata del mutuo: è contato una volta sola, fra le rate.') : ''}
      ${y.partial ? E.note('I movimenti collegati coprono meno di 12 mesi: i rendimenti non sono annualizzati.') : ''}`
      : E.note('N/D: collega i canoni e i costi già registrati per vedere il rendimento.')}
    ${E.primary('tl-link', 'Collega un movimento', { id: a.id, glyphName: 'plus' })}
    ${a.links.length ? E.section('Movimenti collegati', E.rows(a.links.slice(0, 40).map(l => E.row({ label: l.label, detail: `${E.day(l.date)} · ${l.role === 'income' ? 'Canone' : COSTS[l.type]}`, trailing: money(l.role === 'income' ? l.minor : -l.minor, { sign: true }), action: 'tl-linked', id: l.id }))), { count: a.links.length }) : ''}
    ${values.length > 1 ? E.section('Evoluzione del valore', E.rows(values.slice(-8).reverse().map(o => E.row({ label: E.day(o.date), trailing: money(o.value) })))) : ''}
    ${E.note('Ogni movimento resta dov’è nel libro e viene contato una volta sola. Il valore è quello della tua quota; canoni e costi sono come li hai registrati. Il calcolo non sostituisce quello fiscale.')}` })
}
const ROLES = [['income', 'Canone'], ...Object.entries(COSTS)]
export const linkView = (st, p, list) => page(st, { title: 'Collega un movimento', body: `
  <p class="label ed-gap">Che cos’è?</p>${E.chips('tl-role', ROLES, id => id === p.role)}${f('Cerca', 'query', p)}${E.formError(p.error)}
  <div data-slot="links">${linkRows(list)}</div>` })
export const linkRows = list => list.length ? E.rows(list.map(m => E.row({ label: m.reason || 'Movimento', detail: E.day(m.date), trailing: money(m.effect), action: 'tl-link-save', id: m.id }))) : E.note('Nessun movimento da collegare.')
export const linkedView = (st, l, p) => page(st, { title: 'Movimento collegato', body: `${E.hero({ label: E.day(l.date), value: money(l.role === 'income' ? l.minor : -l.minor, { sign: true }), context: E.plainText(l.label) })}
  ${l.role === 'cost' ? `<p class="label ed-gap">Tipo di costo</p>${E.chips('tl-cost-type', Object.entries(COSTS), id => id === l.type)}` : ''}${E.formError(p.error)}${E.secondary('tl-unlink', 'Scollega dall’immobile', l.id)}${E.note('Scollegare non cancella il movimento.')}` })

// ---------- IBAN ----------
const PASS = 'type="password" autocomplete="off"'
export const ibanSetup = (st, p) => page(st, { title: 'Rubrica IBAN', body: `${para('Scegli una passphrase: cifra la rubrica su questo dispositivo e nelle copie di backup.')}
  ${f('Passphrase (almeno 12 caratteri)', 'pass', p, PASS)}${f('Ripetila', 'again', p, PASS)}${E.formError(p.error)}${E.primary('tl-iban-create', p.busy ? 'Creo la rubrica…' : 'Crea la rubrica', { disabled: p.busy, glyphName: 'shield' })}
  ${E.note('Se la dimentichi nessuno può recuperare gli IBAN: né tu né l’app.', 'alert')}` })
export const ibanLocked = (st, p, damaged = false) => page(st, { title: 'Rubrica IBAN', body: `${E.empty('La rubrica è chiusa.', 'shield')}${damaged ? E.note('La chiave salvata non ha la forma prevista: questa rubrica non si può aprire. Resta nel libro finché non la elimini; movimenti e saldi non sono toccati.', 'alert') : ''}${f('Passphrase', 'pass', p, PASS)}${E.formError(p.error)}${E.primary('tl-iban-open', p.busy ? 'Apro…' : 'Apri', { disabled: p.busy })}
  ${E.secondary('tl-iban-erase', st.sure ? 'Tocca di nuovo: gli IBAN andranno persi' : 'Ho dimenticato la passphrase')}` })
export const ibanList = (st, list) => page(st, { title: 'Rubrica IBAN', aside: E.headAction('tl-iban-new', 'Nuovo'), body: `
  ${[['own', 'I miei'], ['other', 'Beneficiari']].map(([k, t]) => { const l = list.filter(x => x.kind === k); return l.length ? E.section(t, E.rows(l.map(x => E.row({ icon: 'bank', label: x.name, detail: x.unreadable ? 'Dati alterati: non si può aprire' : masked(x.iban), action: 'tl-iban-entry', id: x.id })))) : '' }).join('') || E.empty('Nessun IBAN salvato.', 'bank')}
  ${E.secondary('tl-iban-lock', 'Chiudi la rubrica')}${E.note('Si chiude da sola dopo 3 minuti o quando lasci l’app. Serve solo a conservare e copiare: da qui non parte nessun pagamento.')}` })
// A row that does not open is shown and never removed by itself (R5): the person decides.
export const ibanEntry = (st, x) => x.unreadable ? page(st, { title: x.name, body: `${E.note('Questa voce è conservata nel libro ma non si può aprire: i dati cifrati sono alterati o non hanno la forma prevista. Le altre voci e i movimenti non sono toccati.', 'alert')}
  ${E.secondary('tl-iban-delete', st.sure ? 'Tocca di nuovo per eliminare' : 'Elimina', x.id)}` }) : page(st, { title: x.name, aside: E.headAction('tl-iban-edit', 'Modifica', x.id), body: `
  <section class="ed-hero"><p class="label">${x.kind === 'own' ? 'IBAN personale' : 'Beneficiario'}</p><p class="ed-context tl-iban" data-iban>${grouped(x.iban)}</p></section>
  ${E.primary('tl-iban-copy', st.copied ? 'Copiato' : 'Copia IBAN', { id: x.id, glyphName: st.copied ? 'check' : 'layers' })}${x.description ? E.section('Descrizione', para(x.description)) : ''}${x.note ? E.section('Note', para(x.note)) : ''}
  ${E.secondary('tl-iban-delete', st.sure ? 'Tocca di nuovo per eliminare' : 'Elimina', x.id)}${E.note('La verifica è solo formale: non conferma che il conto esista né a chi appartiene. Dopo l’eliminazione, nello storico del libro resta soltanto la versione cifrata.')}` })
export const ibanForm = (st, p) => page(st, { title: p.id ? 'Modifica IBAN' : 'Nuovo IBAN', body: `${E.segmented('tl-iban-kind', [['own', 'Mio'], ['other', 'Beneficiario']], id => id === p.kind, 'Di chi è')}
  ${f('Nome', 'name', p, 'maxlength="60"')}${f('IBAN', 'iban', p, 'autocapitalize="characters" spellcheck="false" maxlength="42"')}${f('Descrizione (facoltativa)', 'description', p, 'maxlength="80"')}${f('Note (facoltative)', 'note', p, 'maxlength="300"')}${save(p, 'tl-iban-save')}` })

// ---------- Report ----------
export function reportView(st, p, periods, r) {
  return page(st, { title: 'Report', body: `
    ${E.segmented('tl-report-kind', [['month', 'Mese'], ['year', 'Anno']], id => id === p.kind, 'Periodo')}
    ${E.chips('tl-report-period', periods.map(x => [x, p.kind === 'year' ? x : E.monthLabel(x)]), id => id === p.value)}
    ${E.hero({ label: 'Saldo del periodo', value: money(r.saving, { sign: true }), context: r.partial.length ? 'Dati parziali' : 'Dati completi e confermati' })}
    ${r.partial.map(x => E.note(x, 'alert')).join('')}
    ${r.sections.map(s => E.section(s.title, s.rows.every(x => x.length === 1) ? s.rows.map(x => para(x[0])).join('') : kvs(s.rows.map(([a, b, c]) => [a, `${E.plainText(b)}${c ? `<span class="caption tl-side">${E.plainText(s.head ? s.head[2].toLowerCase() + ' ' + c : c)}</span>` : ''}`])))).join('')}
    ${E.primary('tl-report-pdf', 'Scarica il PDF', { glyphName: 'down' })}${E.secondary('tl-report-csv', 'Scarica il CSV')}
    ${E.note('Il file si crea su questo dispositivo e non è cifrato: decidi tu dove salvarlo.')}` })
}
export const TOOLS_CSS = `.tools .body-muted { text-align: left; }
.tools .secondary { margin-top: var(--s3); }
.tools .ed-hero + .ed-rows { margin-top: var(--s4); }
.tools .tl-iban { font-size: var(--t-value); color: var(--ivory); overflow-wrap: anywhere; user-select: all; -webkit-user-select: all; }
.tools .tl-side { display: block; text-align: right; }
.tools .ed-kv-value { text-align: right; }
`
