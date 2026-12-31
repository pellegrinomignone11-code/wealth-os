// Phase 03 · M3 Financial Radar and M4 Smart Import — Signature Editorial screens (Design System § 13). Every screen is
// a page above the navigation (never under it), with one primary action at most and secondary information one tap away.
import { escape, ICON, money, plain } from '../ui/components.js'
import { glyph } from '../ui/glyphs.js'
import * as E from '../p03/editorial.js'

const { day } = E
export { day }
export const KIND_LABEL = { income: 'Entrata', salary: 'Stipendio', pension: 'Pensione', mortgage: 'Mutuo', loan: 'Prestito', leasing: 'Leasing',
  insurance: 'Assicurazione', subscription: 'Abbonamento', bill: 'Bolletta', expense: 'Uscita', other: 'Altra scadenza', card: 'Carta' }
export const FREQ_LABEL = { weekly: 'Settimanale', monthly: 'Mensile', quarterly: 'Trimestrale', semiannual: 'Semestrale', annual: 'Annuale', 'custom-days': 'Ogni N giorni', 'custom-months': 'Ogni N mesi' }
export const STATUS = { confirmed: 'Registrato', linked: 'Associato', skipped: 'Saltato', due: 'Previsto', today: 'Oggi', overdue: 'Scaduto, da confermare', verify: 'Da verificare', partial: 'Pagato in parte' }
const INCOME = new Set(['income', 'salary', 'pension'])
const KIND_ICON = { subscription: 'subscriptions', salary: 'salary', pension: 'salary', income: 'salary', mortgage: 'bank', loan: 'bank', leasing: 'transport',
  insurance: 'shield', bill: 'doc', expense: 'calendar', other: 'calendar', card: 'accounts' }
const STATE_LABEL = { active: 'Attivo', suspended: 'Sospeso', ended: 'Terminato' }
// «Pagato più del dovuto»: nothing owed and the payments cover more than the obligation — the surplus is shown, no
// operation is proposed on it.
const OVERPAID = 'Pagato più del dovuto'
const over = i => (i.surplus ?? 0n) > 0n && i.amount === 0n
const signed = i => money(i.sign * i.amount, { sign: true, cls: i.sign > 0n ? 'positive' : '' })
// Structural Hardening: a due still owed is always openable (a residue is regularized there); matured dues beyond the
// listing limit come as one row of their plan, counted in the forecast.
// FC-05 (D85): the aggregated row opens the list of the dues it summarizes, each one openable.
const itemRow = i => i.aggregated ? E.row({ icon: KIND_ICON[i.kind] ?? 'calendar', label: i.label, statusText: STATUS.overdue,
  detail: `${i.aggregated.count} scadenze maturate dal ${day(i.aggregated.from)} al ${day(i.aggregated.to)}, da confermare · apri l’elenco`, trailing: signed(i), action: 'm34-open', id: 'aggregate|' + i.recurrenceId })
  : E.row({ icon: KIND_ICON[i.kind] ?? 'calendar', label: i.label, statusText: over(i) ? OVERPAID : STATUS[i.status] ?? i.status,
  detail: `${day(i.date)}${i.paidOn && i.paidOn !== i.date ? ` · pagato il ${day(i.paidOn)}` : ''}${over(i) ? ` · eccedenza ${plain(i.surplus)}` : i.status === 'partial' || i.status === 'verify' ? ` · restano ${plain(i.amount)}` : ''}${i.reason ? ' · ' + i.reason : ''}${i.estimated ? ' · importo stimato' : i.confirmed ? ' · importo confermato' : ''}`, trailing: signed(i),
  action: 'm34-open', id: 'occurrence|' + i.recurrenceId + '|' + i.due })

// ---------- Home: one row inside the Phase 03 links (Home sections unchanged, D63) ----------
export function radarRow(summary) {
  const f = summary?.forecast
  const detail = !f?.available ? 'Scadenze, ricorrenze e liquidità prevista · N/D'
    : f.deficit?.current ? `Deficit già presente: ${plain(f.deficit.amount)}${f.recovery ? ` · recupero il ${day(f.recovery.date)}` : ''}`
    : f.deficit ? `Deficit previsto il ${day(f.deficit.date)}: ${plain(f.deficit.amount)}`
    : `Saldo previsto a ${summary.days} giorni: ${plain(f.balance)}${f.nextIncome ? ` · entrata il ${day(f.nextIncome.date)}` : ''}`
  return `<button class="row" data-action="radar">${glyph('clock', ICON, 'accent')}<span class="row-text"><span>Financial Radar</span><span class="caption">${escape(detail)}</span></span><span class="row-trailing"></span>${glyph('chevron', ICON, 'quiet')}</button>`
}

// D78: what the forecast shows, never more reassuring than the data.
const liquidityLine = (f, days) => f.status === 'current' ? `deficit già presente${f.recovery ? `, recupero previsto il ${day(f.recovery.date)}` : ''}`
  : f.status === 'future' ? `deficit previsto il ${day(f.deficit.date)}` : `nessun deficit rilevato nei prossimi ${days} giorni`

// ---------- Radar overview ----------
export function radarView(st) {
  const { summary: s, subs, reminders, plans } = st
  const f = s.forecast
  const pending = s.items.filter(i => !i.confirmed && i.status !== 'skipped')
  // A step line: the balance stays flat until a due changes it (estimated, dotted); today is the only known point.
  const steps = [{ label: 'Oggi', minor: f.effective, estimated: true }]
  if (f.available) { let last = f.effective; for (const d of f.days) { steps.push({ label: day(d.date), minor: last, estimated: true }, { label: day(d.date), minor: d.balance, estimated: true }); last = d.balance }
    steps.push({ label: `+${s.days} giorni`, minor: last, estimated: true }) }
  const chart = f.available ? E.lineChart(steps, { label: 'Saldo previsto nei prossimi giorni' }) : ''
  const delta = f.available ? f.balance - f.effective : null
  const active = subs.filter(x => x.state === 'active')
  return E.page({ cls: 'radar', title: 'Financial Radar', back: 'radar-back', notice: st.notice, body: `
    ${E.segmented('radar-horizon', [['7', '7 giorni'], ['30', '30 giorni'], ['90', '90 giorni']], id => Number(id) === s.days, 'Orizzonte')}
    ${E.hero({ label: 'Saldo previsto', value: f.available ? money(f.balance) : '<span class="money nd">N/D</span>', estimate: f.available && f.estimated,
      context: f.available ? `${money(delta, { sign: true })} rispetto a oggi · ${liquidityLine(f, s.days)}` : 'Disponibilità effettiva sconosciuta: previsione N/D' })}
    ${chart}
    ${E.pair([{ icon: 'shield', label: 'Disponibilità effettiva', value: f.available ? money(f.effective) : 'N/D' },
      { icon: 'calendar', label: 'Fino all’entrata', value: f.available && f.untilIncome !== null ? money(f.untilIncome) : 'N/D',
        note: f.nextIncome ? `${f.nextIncome.label}, ${day(f.nextIncome.date)}` : 'Nessuna entrata prevista' }])}
    ${f.deficit?.current ? E.note(`Deficit già presente oggi: ${plain(f.deficit.amount)}. ${f.recovery ? `Recupero previsto il ${day(f.recovery.date)}.` : 'Nessun recupero previsto nell’orizzonte.'}`, 'alert')
      : f.deficit ? E.note(`Deficit previsto il ${day(f.deficit.date)}: ${plain(f.deficit.amount)}. Cause principali: ${f.deficit.causes.map(c => c.label).join(', ')}.${f.recovery ? ` Recupero previsto il ${day(f.recovery.date)}.` : ''}`, 'alert') : ''}
    ${E.section('Prossime scadenze', pending.length ? E.rows(pending.slice(0, 3).map(itemRow)) : '<p class="caption">Nessuna scadenza nel periodo.</p>', { count: pending.length || null })}
    ${E.rows([
      E.row({ icon: 'calendar', label: 'Calendario', detail: 'Scadenze e ricorrenze, giorno per giorno', action: 'm34-go', id: 'calendar' }),
      E.row({ icon: 'subscriptions', label: 'Abbonamenti', detail: active.length ? `${active.length} attivi · ${plain(active.reduce((a, x) => a + x.annual, 0n))} all’anno` : 'Nessun abbonamento', action: 'm34-go', id: 'subscriptions' }),
      E.row({ icon: 'repeat', label: 'Ricorrenze', detail: `${plans.recurrences.filter(r => r.kind !== 'subscription').length} tra entrate, rate e bollette`, action: 'm34-go', id: 'recurrences' }),
      E.row({ icon: 'sparkle', label: 'Suggerimenti', detail: 'Periodicità riconosciute nella cronologia', action: 'm34-go', id: 'suggestions' }),
      E.row({ icon: 'bell', label: 'Promemoria', detail: reminders.length ? `${reminders.length} da guardare` : 'Nessun promemoria', action: 'm34-go', id: 'reminders' })])}
    <p class="caption ed-foot">Valori previsti: non sono movimenti registrati e non cambiano patrimonio né liquidità.</p>` })
}

// ---------- Calendar ----------
export function calendarView(st, c) {
  const items = st.summary.items
  const marks = new Set(items.map(i => i.date))
  const list = c.chosen ? items.filter(i => i.date === c.chosen) : items.filter(i => i.date.startsWith(c.month))
  const groups = []
  for (const i of list) { const g = groups.at(-1); if (g?.date === i.date) g.items.push(i); else groups.push({ date: i.date, items: [i] }) }
  return E.page({ cls: 'radar', title: 'Calendario', back: 'm34-back', body: `
    <div class="ed-month"><button class="icon-button" data-action="radar-month" data-id="-1" aria-label="Mese precedente">${glyph('chevron', ICON, 'flip')}</button>
      <h2>${E.monthLabel(c.month)}</h2><button class="icon-button" data-action="radar-month" data-id="1" aria-label="Mese successivo">${glyph('chevron', ICON)}</button></div>
    ${E.calendarGrid(c.month, { today: st.today, marks, chosen: c.chosen, action: 'radar-day' })}
    ${E.section(c.chosen ? day(c.chosen) : 'Scadenze del mese', groups.length ? groups.map(g => `<p class="label ed-date">${day(g.date)}</p>${E.rows(g.items.map(itemRow))}`).join('')
      : `<p class="caption">${c.chosen ? 'Nessuna scadenza in questo giorno.' : 'Nessuna scadenza in questo mese, entro l’orizzonte di 90 giorni.'}</p>`, { count: list.length || null })}
    ${E.section('Stati', E.legend([['Registrato', 'Pagamento confermato e registrato'], ['Associato', 'Collegato a un movimento esistente'], ['Previsto', 'Scadenza futura, da confermare'],
      ['Pagato in parte', 'Pagamento parziale: il resto è ancora dovuto'], ['Da verificare', 'Importo, data o associazione da controllare'], ['Scaduto, da confermare', 'Data passata, mai considerata pagata'], ['Saltato', 'Escluso dalla previsione']]))}` })
}

// FC-05 (D85): the dues summarized by an aggregated row, oldest first, one page at a time. Every one stays a due of its
// own (openable, payable, skippable); the total is the exact one counted in the forecast.
export function aggregateView(a) {
  const first = a.offset + 1, last = a.offset + a.items.length
  const nav = [a.offset > 0 ? E.secondary('radar-agg-page', 'Scadenze precedenti', '-1') : '', last < a.total.count ? E.secondary('radar-agg-page', 'Scadenze successive', '1') : ''].join('')
  return E.page({ cls: 'radar', title: a.label, back: 'm34-back', body: `
    ${E.hero({ label: `${a.total.count} scadenze maturate da confermare`, value: money(a.total.amount), context: `dal ${day(a.total.from)} al ${day(a.total.to)}` })}
    ${E.note(a.retired ? 'Piano eliminato: queste scadenze sono maturate prima dell’eliminazione e restano dovute finché non le registri, associ o salti.'
      : 'Le scadenze più vecchie sono riunite in una riga del calendario per leggibilità: ognuna resta una scadenza a sé, da aprire e decidere.')}
    ${E.section(`Scadenze ${first}–${last} di ${a.total.count}`, a.items.length ? E.rows(a.items.map(itemRow)) : '<p class="caption">Nessuna scadenza in questa pagina.</p>')}
    ${nav}` })
}

// D77: an amount different from what is due needs an explicit choice; «partial» leaves the rest open.
export const differenceChoice = (o, amount) => amount === null || amount === undefined || amount === o.item.amount ? ''
  : `<p class="label ed-gap">Importo diverso dal previsto (${plain(o.item.amount)})</p>${E.segmented('radar-difference', [['final', 'Importo reale della scadenza'], ...(amount < o.item.amount ? [['partial', 'Pagamento parziale']] : [])], id => o.difference === id, 'Differenza')}`

// ---------- Due (occurrence) detail · Smart Confirmation ----------
export function occurrenceView(o, names) {
  const i = o.item, r = o.recurrence
  const done = i.confirmed
  const future = i.due > o.today
  let actions = ''
  if (!done) {
    if (o.mode === 'link') actions = E.section('Associa a un movimento', o.candidates.length ? E.rows(o.candidates.map(c => E.row({ label: c.reason || 'Movimento',
      detail: day(c.date), trailing: money(c.amount), selected: o.link === c.id, action: 'radar-link-pick', id: c.id }))) + differenceChoice(o, o.candidates.find(c => c.id === o.link)?.amount ?? null) + E.formError(o.error) + E.primary('radar-link', 'Associa', { disabled: !o.link || o.busy, glyphName: null })
      : '<p class="caption">Nessun movimento compatibile (stesso conto o carta, stessa direzione, importo simile o inferiore, entro 7 giorni).</p>') + E.secondary('radar-mode', 'Annulla', 'view')
    else if (o.mode === 'postpone') actions = E.section('Rinvia', E.field('Nuova data (gg/mm/aaaa)', 'radar-postpone-date', o.postponeText, 'inputmode="numeric"') +
      E.formError(o.error) + E.primary('radar-postpone', 'Rinvia', { disabled: o.busy, glyphName: null })) + E.secondary('radar-mode', 'Annulla', 'view')
    else actions = `${E.tiles([{ action: 'radar-mode', id: 'link', icon: 'link', label: 'Associa' }, { action: 'radar-mode', id: 'postpone', icon: 'calendar', label: 'Rinvia' },
        { action: 'radar-skip', icon: 'close', label: 'Salta' }])}
      ${E.field('Importo pagato €', 'radar-amount', o.text, 'inputmode="decimal"')}
      <div data-slot="radar-difference" style="display:contents">${differenceChoice(o, o.minor)}</div>
      ${E.field('Data effettiva del pagamento (gg/mm/aaaa)', 'radar-date', o.dateText, 'inputmode="numeric"')}
      ${future ? `<button class="ed-row" data-action="radar-happened" aria-pressed="${o.happened}"><span class="ed-check ${o.happened ? 'on' : ''}" aria-hidden="true">${o.happened ? glyph('check', 16) : ''}</span>
        <span class="ed-row-text"><span>Il pagamento è già avvenuto</span><span class="caption">La scadenza è futura: si registra solo un pagamento reale, alla sua data</span></span><span></span><span></span></button>` : ''}
      ${E.formError(o.error)}
      ${E.primary('radar-confirm', 'Registra pagamento', { disabled: o.busy || !o.valid })}
      ${E.note('Registra un movimento effettivo con l’importo e la data indicati. Una scadenza futura non pagata resta una previsione.')}
      ${o.canSettle ? E.secondary('radar-settle', `Chiudi con l’importo coperto (${plain(i.paid)})`) + E.note('Chiude la scadenza all’importo che i pagamenti coprono oggi, per esempio dopo un rimborso che riduce il dovuto. Nessun movimento viene registrato.') : ''}`
  }
  return E.page({ cls: 'radar', title: 'Dettaglio scadenza', back: 'm34-back', body: `
    <section class="ed-hero"><p class="label">${escape(i.label)}</p>
      <p class="ed-figure">${money(i.amount)}</p><p class="ed-context">${escape(KIND_LABEL[i.kind] ?? '')} · ${E.status(over(i) ? OVERPAID : STATUS[i.status] ?? i.status)}${i.estimated ? ' · importo stimato' : ''}</p></section>
    <div class="ed-rows">${E.kv('Scadenza prevista', escape(day(i.date)), 'calendar')}${i.date !== i.due ? E.kv('Scadenza originale', escape(day(i.due)), 'clock') : ''}
      ${i.paidOn ? E.kv('Pagato il (data del movimento)', escape(day(i.paidOn)), 'check') : ''}${i.status === 'partial' || i.status === 'verify' || i.difference && i.difference !== 'none' ? E.kv('Importo previsto / coperto', `${plain(i.expected)} / ${plain(i.paid)}`, 'coins') : ''}
      ${E.kv('Ricorrenza', escape(FREQ_LABEL[r.schedule.frequency]), 'repeat')}${E.kv('Categoria', escape(r.categoryId ? names.category(r.categoryId) : '—'), 'layers')}
      ${E.kv('Conto / Carta', escape(names.method(i.accountId || i.cardId ? i : r)), 'accounts')}</div>
    ${i.payments.length > 1 ? `<div class="ed-rows">${i.payments.map((p, n) => E.kv(`Pagamento ${n + 1} (ordine di registrazione)`, escape(`${p.date ? day(p.date) : '—'} · ${plain(p.worth)}`), 'coins')).join('')}</div>` : ''}
    ${r.retired ? E.note('Piano eliminato: questa scadenza è maturata prima dell’eliminazione e resta dovuta finché non la registri, associ o salti.', 'info') : ''}
    ${over(i) ? E.note(`Pagato più del dovuto: i pagamenti coprono ${plain(i.paid)} su ${plain(i.expected)} previsti, ${plain(i.surplus)} in più. Nulla resta da pagare; l’eccedenza non viene usata per altre scadenze.`, 'info')
      : i.reason ? E.note(`Da verificare: ${i.reason}. Conta solo ciò che i pagamenti coprono oggi; restano ${plain(i.amount)} da regolarizzare.`, 'alert') : ''}
    ${i.status === 'partial' ? E.note(`Pagamento parziale: restano ${plain(i.amount)} da pagare. Registra o associa il resto.`, 'alert') : ''}
    ${o.notice ? E.note(o.notice, 'alert') : ''}
    ${done ? E.note(`${STATUS[i.status]}: questa scadenza non può essere decisa due volte.`, 'check') : over(i) ? '' : actions}` })
}

// ---------- Subscriptions and recurrences ----------
export function subscriptionsView(st, tab) {
  const list = st.subs.filter(x => x.state === tab)
  const active = st.subs.filter(x => x.state === 'active')
  const annual = active.reduce((a, x) => a + x.annual, 0n), monthly = active.reduce((a, x) => a + x.monthly, 0n)
  const increases = active.filter(x => x.increases.length)
  const count = s => st.subs.filter(x => x.state === s).length
  return E.page({ cls: 'radar', title: 'Abbonamenti', back: 'm34-back', aside: E.headAction('m34-new', 'Nuovo', 'subscription'), body: `
    ${E.pair([{ label: 'Costo annuale', value: money(annual) }, { label: 'Costo mensile', value: money(monthly) }])}
    ${increases.length ? E.note(`Aumenti osservati: ${increases.map(x => `${x.label} da ${plain(x.increases.at(-1).from)} a ${plain(x.increases.at(-1).to)}`).join('; ')}.`, 'trend')
      : E.note('Variazioni osservate: nessun aumento rilevato negli importi confermati.', 'trend')}
    ${E.segmented('radar-subtab', [['active', `Attivi (${count('active')})`], ['suspended', `Sospesi (${count('suspended')})`], ['ended', `Terminati (${count('ended')})`]], id => id === tab, 'Stato')}
    ${E.section('I tuoi abbonamenti', list.length ? E.rows(list.map(x => E.row({ icon: 'subscriptions', label: x.label,
      detail: `${plain(x.monthly)} al mese${x.next ? ' · prossimo pagamento ' + day(x.next) : ''}${x.estimated ? ' · stimato' : ''}`,
      statusText: STATE_LABEL[x.state], action: 'm34-open', id: 'recurrence|' + x.id })))
      : '<p class="caption">Nessun abbonamento in questo stato. L’assenza di pagamenti non viene mai interpretata come disdetta.</p>', { count: list.length || null })}` })
}
export function recurrencesView(st) {
  const groups = new Map()
  for (const r of st.plans.recurrences.filter(r => r.kind !== 'subscription')) groups.set(r.kind, [...(groups.get(r.kind) ?? []), r])
  return E.page({ cls: 'radar', title: 'Ricorrenze', back: 'm34-back', aside: E.headAction('m34-new', 'Nuova', 'expense'), body: groups.size
    ? [...groups].map(([kind, list]) => E.section(KIND_LABEL[kind], E.rows(list.map(r => E.row({ icon: KIND_ICON[r.kind] ?? 'repeat', label: r.label,
      detail: `${FREQ_LABEL[r.schedule.frequency]}${r.schedule.interval > 1 ? ' ×' + r.schedule.interval : ''}${r.estimate ? ' · stimato' : ''}`,
      statusText: STATE_LABEL[r.state], trailing: money(INCOME.has(r.kind) ? BigInt(r.minor) : -BigInt(r.minor), { sign: true }),
      action: 'm34-open', id: 'recurrence|' + r.id }))), { count: list.length })).join('')
    : E.empty('Nessuna ricorrenza. Aggiungi stipendi, rate, assicurazioni o bollette per vederle nel Radar.', 'repeat') })
}
export function recurrenceDetail(st, r, names) {
  const sub = st.subs.find(x => x.id === r.id)
  const history = Object.entries(st.plans.decisions[r.id] ?? {}).filter(([, d]) => d?.minor && ['confirmed', 'linked', 'partial'].includes(d.state)).sort(([a], [b]) => a < b ? 1 : -1)
  return E.page({ cls: 'radar', title: r.kind === 'subscription' ? 'Abbonamento' : 'Ricorrenza', back: 'm34-back', aside: E.headAction('m34-edit', 'Modifica', r.id), body: `
    ${E.hero({ label: r.label, value: money(BigInt(r.minor)), estimate: r.estimate, context: `${KIND_LABEL[r.kind]} · ${FREQ_LABEL[r.schedule.frequency]} · ${E.status(STATE_LABEL[r.state])}` })}
    ${sub ? E.pair([{ label: 'Costo mensile', value: money(sub.monthly) }, { label: 'Costo annuale', value: money(sub.annual) }]) : ''}
    <div class="ed-rows">${sub?.next ? E.kv('Prossimo pagamento', escape(day(sub.next)), 'calendar') : ''}${E.kv('Prima scadenza', escape(day(r.schedule.anchor)), 'clock')}
      ${E.kv('Categoria', escape(r.categoryId ? names.category(r.categoryId) : '—'), 'layers')}${E.kv('Conto / Carta', escape(names.method(r)), 'accounts')}
      ${r.until ? E.kv('Fine', escape(day(r.until)), 'close') : ''}${r.endedOn ? E.kv('Terminata il', escape(day(r.endedOn)), 'close') : ''}</div>
    ${E.section('Storico importi', history.length ? E.rows(history.slice(0, 12).map(([due, d]) => { const paid = d.integrity?.paidOn ?? d.paidOn ?? null
      return E.row({ icon: d.integrity?.ok === false ? 'alert' : 'check', label: paid ? `Pagato il ${day(paid)}` : day(due),
        detail: `Scadenza ${day(due)}${d.difference === 'final' ? ` · importo reale, previsto ${plain(BigInt(d.expected))}` : ''}${d.integrity?.reason ? ' · ' + d.integrity.reason : ''}`,
        statusText: d.integrity?.ok === false ? 'Da verificare' : d.state === 'partial' ? 'Pagato in parte' : d.state === 'linked' ? 'Associato' : 'Registrato', trailing: money(BigInt(d.minor)) }) }))
      : '<p class="caption">Nessun pagamento confermato.</p>')}
    ${sub?.increases.length ? E.note(`Aumento osservato il ${day(sub.increases.at(-1).date)}: da ${plain(sub.increases.at(-1).from)} a ${plain(sub.increases.at(-1).to)}.`, 'trend') : ''}
    ${r.state !== 'ended' ? E.tiles([r.state === 'active' ? { action: 'radar-state', id: 'suspended', icon: 'pause', label: 'Sospendi' } : { action: 'radar-state', id: 'active', icon: 'repeat', label: 'Riprendi' },
      { action: 'radar-state', id: 'ended', icon: 'close', label: 'Termina oggi' }]) : ''}
    ${E.formError(st.error)}
    ${E.note('Modifiche, sospensione e termine valgono per il futuro: i movimenti già registrati non cambiano.')}` })
}
export function recurrenceForm(s, names) {
  const v = s.value
  return E.page({ cls: 'radar', title: s.key ? 'Modifica ricorrenza' : 'Nuova ricorrenza', back: 'm34-back', body: `
    ${E.field('Nome', 'radar-label', v.label, 'maxlength="80"')}
    <p class="label ed-gap">Tipo</p>${E.chips('radar-pick', Object.entries(KIND_LABEL).filter(([k]) => k !== 'card'), id => v.kind === id, 'kind')}
    ${E.field('Importo €', 'radar-amount', s.text, 'inputmode="decimal"')}
    ${E.segmented('radar-pick-estimate', [['fixed', 'Importo fisso'], ['estimate', 'Importo stimato']], id => (id === 'estimate') === v.estimate)}
    <p class="label ed-gap">Frequenza</p>${E.chips('radar-pick', Object.entries(FREQ_LABEL), id => v.schedule.frequency === id, 'frequency')}
    ${v.schedule.frequency.startsWith('custom') ? E.field('Ogni', 'radar-interval', String(v.schedule.interval), 'inputmode="numeric"') : ''}
    ${E.field('Prima scadenza (gg/mm/aaaa)', 'radar-anchor', s.anchorText, 'inputmode="numeric"')}
    <p class="label ed-gap">Conto o carta</p>${E.chips('radar-pick', s.methods, id => (v.accountId ?? v.cardId) === id, 'method')}
    <p class="label ed-gap">Categoria</p>${E.chips('radar-pick', s.categories.map(id => [id, names.category(id)]), id => v.categoryId === id, 'category')}
    ${E.field('Fine (facoltativa, gg/mm/aaaa)', 'radar-until', s.untilText, 'inputmode="numeric"')}
    ${E.formError(s.error)}
    ${E.primary('radar-save', 'Salva', { disabled: s.busy || !s.valid })}` })
}

// ---------- Suggestions and reminders ----------
export function suggestionsView(st) {
  const list = st.suggestions
  return E.page({ cls: 'radar', title: 'Suggerimenti', back: 'm34-back', notice: st.notice, body: list === null
    ? `${E.empty('Analisi della cronologia sul dispositivo: movimenti coerenti per esercente, importo e periodicità. Nulla viene registrato senza conferma.', 'sparkle')}${E.primary('radar-analyze', 'Analizza la cronologia', { glyphName: null })}`
    : list.length ? `<section class="ed-hero ed-center">${E.icon('sparkle', 32)}<p class="ed-lead">Abbiamo trovato ${list.length === 1 ? 'una possibile ricorrenza' : `${list.length} possibili ricorrenze`}</p>
        <p class="caption">Regola: almeno 3 movimenti con lo stesso esercente, intervalli regolari e importi entro il 10 %.</p></section>
      ${E.rows(list.map((x, i) => E.row({ icon: x.kind === 'income' ? 'salary' : 'repeat', label: x.label, detail: `${plain(x.minor)} · ${x.reason}`, action: 'm34-open', id: 'suggestion|' + i })))}
      ${E.secondary('radar-dismiss-all', 'Ignora tutte')}`
    : E.empty('Nessuna periodicità riconoscibile non ancora registrata.', 'sparkle') })
}
export function suggestionView(x) {
  return E.page({ cls: 'radar', title: 'Suggerimento', back: 'm34-back', body: `
    ${E.hero({ label: x.label, value: money(x.minor), context: escape(x.reason) })}
    <div class="ed-rows">${E.kv('Frequenza', escape(FREQ_LABEL[x.schedule.frequency]), 'repeat')}${E.kv('Prossima scadenza attesa', escape(day(x.next ?? x.schedule.anchor)), 'calendar')}
      ${E.kv('Importo', escape(x.estimate ? 'variabile, stimato' : 'fisso'), 'coins')}</div>
    ${E.primary('radar-accept', 'Crea ricorrenza', { glyphName: null })}${E.secondary('radar-dismiss', 'Ignora')}
    ${E.note('Il suggerimento non registra nulla: crea una ricorrenza modificabile. «Ignora» non lo ripropone più.')}` })
}
export function remindersView(st) {
  return E.page({ cls: 'radar', title: 'Promemoria', back: 'm34-back', body: `
    ${st.reminders.length ? E.rows(st.reminders.map(r => E.row({ icon: r.icon, label: r.label, detail: r.detail, action: r.action, id: r.id })))
      : E.empty('Nessun promemoria: nessuna scadenza scaduta o imminente.', 'bell')}
    ${E.note('Promemoria interni, visibili all’apertura dell’app. Nessuna notifica in background garantita su iPhone; nessun servizio esterno.', 'bell')}` })
}

// ---------- Smart Import ----------
const ST = { new: 'Nuovo', duplicate: 'Duplicato certo', 'possible-duplicate': 'Possibile duplicato', manual: 'Già registrato', recurrence: 'Ricorrenza prevista', transfer: 'Giroconto', error: 'Errore' }
const DEC = { create: 'Crea', link: 'Associa', skip: 'Salta' }
export function importFileView(st) {
  return E.page({ cls: 'import', title: 'Importa movimenti', back: 'import-back', notice: st.notice, body: `
    <section class="ed-empty ed-upload">${E.icon('upload', 32)}<p class="ed-lead">Seleziona un file CSV</p><p class="caption">Il file viene letto sul dispositivo e non viene conservato.</p>
      <label class="primary ed-file">${E.icon('folder', ICON, '')}<span>Scegli file</span><input type="file" accept=".csv,text/csv,text/plain" data-field="import-file" aria-label="Scegli file CSV"></label></section>
    <div class="ed-checks">${['CSV italiani e internazionali', 'Riconoscimento automatico delle colonne', 'Anteprima e verifica dei dati, senza scritture', 'Importazione atomica, fino a 1.000 righe']
      .map(t => `<p>${glyph('check', ICON, 'accent')}<span>${t}</span></p>`).join('')}</div>
    ${E.rows([E.row({ icon: 'clock', label: 'Storico importazioni', detail: `${st.imports.length} ${st.imports.length === 1 ? 'importazione' : 'importazioni'}`, action: 'm34-go', id: 'imports' })])}
    <p class="caption ed-foot">Nessun PDF, OCR o collegamento bancario.</p>` })
}
export function importTargetView(st) {
  return E.page({ cls: 'import', title: 'Conto o carta', back: 'import-back', body: `
    ${E.hero({ label: st.label || 'File', value: `${st.file.table.length - 1}<span class="ed-unit"> righe</span>`, context: `${escape(st.file.encoding)} · separatore «${st.file.separator === '\t' ? 'tab' : escape(st.file.separator)}»` })}
    ${E.section('Dove sono stati registrati', E.rows(st.targets.map(([id, label, kind]) => E.row({ icon: kind, label, selected: st.targetId === id, action: 'import-target', id }))))}
    ${E.primary('import-next', 'Continua', { disabled: !st.targetId, glyphName: null })}` })
}
export function importMapView(st) {
  const f = st.file
  const cols = [['', 'Nessuna'], ...f.header.map((h, i) => [String(i), h || 'Colonna ' + (i + 1)])]
  return E.page({ cls: 'import', title: 'Formato e colonne', back: 'import-back', body: `
    ${st.profile ? E.note(`Profilo riconosciuto: ${st.profile.value.name}. Puoi correggere ogni scelta.`, 'check') : ''}
    ${[['date', 'Data'], ['amount', 'Importo con segno'], ['debit', 'Uscite (dare)'], ['credit', 'Entrate (avere)'], ['description', 'Descrizione'], ['merchant', 'Esercente'], ['externalId', 'Identificativo']]
      .map(([k, label]) => `<p class="label ed-gap">${label}</p>${E.chips('import-map', cols, id => (f.mapping[k] === undefined ? '' : String(f.mapping[k])) === id, k)}`).join('')}
    <p class="label ed-gap">Separatore decimale</p>${E.segmented('import-decimal', [['comma', '1.234,56'], ['dot', '1,234.56']], id => f.decimal === id)}
    <p class="label ed-gap">Formato data</p>${E.chips('import-dateformat', (f.dateCandidates.length ? f.dateCandidates : ['DD/MM/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD.MM.YYYY']).map(x => [x, x]), id => f.dateFormat === id)}
    ${!f.dateFormat ? E.note('Formato data ambiguo: sceglilo, non viene dedotto in silenzio.', 'alert') : ''}${!f.decimal ? E.note('Separatore decimale non deducibile: sceglilo.', 'alert') : ''}
    ${E.formError(st.error)}
    ${E.primary('import-analyze', 'Anteprima', { disabled: !st.mapReady || st.busy, glyphName: null })}` })
}
export function importPreviewView(st, names) {
  const s = st.summary
  const shown = st.rows.map((r, i) => [r, i]).filter(([r]) => st.filter === 'all' || (st.filter === 'review' ? r.decision === 'review' || (r.decision === 'create' && !r.categoryId && r.status !== 'transfer') : r.status === st.filter))
  const filters = [['all', `Tutte (${s.rows})`], ['review', `Da verificare (${s.review})`], ['new', 'Nuove'], ['possible-duplicate', 'Possibili duplicati'], ['duplicate', 'Duplicati'],
    ['manual', 'Già registrate'], ['transfer', 'Giroconti'], ['recurrence', 'Ricorrenze'], ['error', 'Errori']]
    .filter(([f]) => f === 'all' || f === st.filter || (f === 'review' ? s.review > 0 : st.rows.some(r => r.status === f)))
  return E.page({ cls: 'import', title: 'Anteprima importazione', back: 'import-back', notice: st.notice, body: `
    ${E.pair([{ label: 'Entrate', value: money(s.income) }, { label: 'Uscite', value: money(s.expenses) }, { label: 'Effetto previsto', value: money(s.income - s.expenses, { sign: true }) }])}
    ${E.counters([{ icon: 'check', value: s.created, label: 'Nuovi' }, { icon: 'link', value: s.linked, label: 'Associati' }, { icon: 'layers', value: s.duplicates + s.possible, label: 'Duplicati' },
      { icon: 'alert', value: s.errors, label: 'Errori', tone: s.errors ? 'accent' : 'quiet' }])}
    <p class="caption ed-foot">${s.rows} righe · ${s.created} da creare · ${s.linked} da associare · ${s.transfers} giroconti · ${s.duplicates} duplicati · ${s.possible} possibili duplicati · ${s.errors} errori · ${s.review} da verificare. Anteprima: nulla è ancora registrato.</p>
    ${E.chips('import-filter', filters, id => st.filter === id)}
    <p class="label ed-gap">Categoria per ${st.selected.size ? `le ${st.selected.size} righe selezionate` : 'tutte le righe senza categoria'}</p>
    ${E.chips('import-bulk', st.categories.map(id => [id, names.category(id)]), () => false)}
    <div class="ed-rows ed-preview">${shown.slice(0, st.limit).map(([r, i]) => `<div class="ed-prow">
      ${E.row({ selected: st.selected.has(i), label: r.merchant || r.description || '—', statusText: ST[r.status],
        detail: [r.date ? day(r.date) : '—', ...r.reasons, r.status === 'transfer' && r.transferTo && r.decision === 'create' ? `Registrato come giroconto: «${r.candidates.find(c => c.id === r.transferFrom)?.label ?? ''}» viene stornato e sostituito, nessun doppio conteggio` : '', r.categoryId ? names.category(r.categoryId) + (r.categoryReason ? ` (${r.categoryReason})` : '') : r.status === 'transfer' ? '' : 'categoria da scegliere'].filter(Boolean).join(' · '),
        trailing: r.minor === null ? '—' : money(r.minor, { sign: true, cls: r.minor > 0n ? 'positive' : '' }), action: 'import-row', id: String(i) })}
      ${r.expectedAmount !== undefined ? E.chips('import-decide', [[i + ':occ-final', 'Chiude la scadenza (importo reale)'], ...((r.minor < 0n ? -r.minor : r.minor) < r.expectedAmount ? [[i + ':occ-partial', 'Pagamento parziale']] : []), [i + ':occ-none', 'Senza scadenza']], id => id === i + ':occ-' + r.occurrenceChoice) : ''}
      ${r.status === 'error' || r.status === 'duplicate' ? '' : E.chips('import-decide', Object.entries(DEC).filter(([d]) => d !== 'link' || r.candidates.some(c => c.type === 'movement')).map(([d, l]) => [i + ':' + d, l]), id => id === i + ':' + r.decision)}
      ${r.candidates.length > 1 || (r.status === 'transfer' && r.decision === 'create') ? E.chips('import-candidate', r.candidates.map(c => [i + ':' + c.id, `${day(c.date)} · ${c.label}`]), id => id === i + ':' + (r.status === 'transfer' ? r.transferFrom : r.linkTo)) : ''}
      </div>`).join('')}</div>
    ${shown.length > st.limit ? E.secondary('import-more', 'Mostra altre') : ''}
    ${E.field('Nome dell’importazione', 'import-label', st.label, 'maxlength="80"')}
    ${E.formError(st.error)}
    ${E.primary('import-confirm', `Importa ${s.created + s.linked} righe`, { disabled: st.busy || s.created + s.linked === 0, id: st.commandId })}
    <p class="caption ed-foot">Un’unica operazione: tutte le righe o nessuna. Al massimo 1.000 righe per importazione.</p>` })
}
export function importResultView(st) {
  const r = st.result
  return E.page({ cls: 'import', title: 'Importazione completata', back: 'import-done', body: `
    ${E.hero({ label: st.label || 'Importazione', value: `${r.created}<span class="ed-unit"> creati</span>`, context: `${r.linked} associati · ${r.created} creati · un’unica operazione registrata` })}
    ${E.note('Puoi annullarla dallo Storico importazioni: i movimenti vengono stornati, nulla viene cancellato.', 'check')}
    ${E.primary('import-done', 'Fine', { glyphName: null })}` })
}
const importCounters = r => E.counters([{ icon: 'check', value: r.value.counts.created, label: 'Creati' }, { icon: 'link', value: r.value.counts.linked, label: 'Associati' },
  { icon: 'layers', value: r.value.counts.duplicates, label: 'Duplicati' }, { icon: 'alert', value: r.value.counts.errors, label: 'Errori', tone: r.value.counts.errors ? 'accent' : 'quiet' }])
export function importsView(st, names) {
  return E.page({ cls: 'import', title: 'Storico importazioni', back: 'm34-back', notice: st.notice, body: st.imports.length
    ? st.imports.map(r => `<section class="ed-card">${E.row({ icon: 'upload', label: r.value.label, statusText: r.state === 'active' ? 'Attiva' : 'Annullata',
        detail: `${day(r.value.date)} · ${names.target(r.value.target)} · ${r.value.counts.rows} righe`, action: 'm34-open', id: 'import|' + r.key })}${importCounters(r)}</section>`).join('')
    : E.empty('Nessuna importazione.', 'upload') })
}
export function importDetail(st, r, names) {
  return E.page({ cls: 'import', title: 'Importazione', back: 'm34-back', notice: st.notice, body: `
    ${E.hero({ label: r.value.label, value: `${r.value.counts.rows}<span class="ed-unit"> righe</span>`, context: `${day(r.value.date)} · ${escape(names.target(r.value.target))} · ${E.status(r.state === 'active' ? 'Attiva' : 'Annullata')}` })}
    ${importCounters(r)}
    <div class="ed-rows">${E.kv('Righe saltate', String(r.value.counts.skipped ?? 0))}${E.kv('Movimenti creati', String(r.value.created.length))}${E.kv('Associazioni', String(r.value.linked.length))}</div>
    ${r.state === 'active' ? `${E.secondary('import-undo', 'Annulla importazione', r.key)}${E.note('L’annullamento storna i movimenti creati con una registrazione di oggi, rilascia associazioni e origini e riapre le scadenze. Bloccato da periodi chiusi, riconciliazioni o rimborsi.')}`
      : E.note('Importazione annullata: i movimenti creati sono stati stornati; lo stesso file si può importare di nuovo.', 'check')}` })
}

export const M34_CSS = `
.ed-foot { margin-top: var(--s4); }
.ed-gap { margin-top: var(--s5); }
.ed-date { margin-top: var(--s4); }
.ed-center { display: grid; justify-items: center; gap: var(--s2); text-align: center; }
.ed-lead { font-size: 22px; font-weight: 300; color: var(--ivory); text-align: center; }
.ed-unit { font-size: 17px; color: var(--muted); }
.ed-upload { gap: var(--s3); }
.ed-file { position: relative; max-width: 260px; margin-top: var(--s3); }
.ed-file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.ed-checks { display: grid; gap: var(--s3); margin: var(--s5) 0; }
.ed-checks p { display: grid; grid-template-columns: var(--icon) 1fr; gap: var(--s3); color: var(--ivory); font-size: var(--t-label); }
.ed-card { margin-top: var(--s4); padding: 0 var(--s4); border: 1px solid var(--line); border-radius: var(--radius); }
.ed-card .ed-row { border-bottom: 0; }
.ed-card .ed-counters { margin-top: 0; border-bottom: 0; }
.ed-prow .ed-chips { margin: 0 0 var(--s3); }
.ed-prow .ed-row { border-bottom: 0; }
.ed-prow { border-bottom: 1px solid var(--line); }
`
