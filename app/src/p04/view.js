// Phase 04 · Pianificazione — the eleven screens (Signature Editorial, P04-PLANNING.md § 5). Presentation only:
// every figure arrives computed by engine/phase04/planning.js. One dominant figure per screen; details in second reading.
import * as E from '../p03/editorial.js'
import { listRow } from '../ui/components.js'

const { money, plain, escape } = E
const m = v => v === null || v === undefined ? '<span class="money nd">N/D</span>' : money(v)
const months = tenths => `${Math.floor(tenths / 10)},${tenths % 10}`
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
export const monthName = month => MONTHS[Number(month.slice(5, 7)) - 1]
export const monthTitle = month => monthName(month).replace(/^./, c => c.toUpperCase()) + ' ' + month.slice(0, 4)
const shortDate = date => E.day(date).replace(/ \d{4}$/, '')
const bar = (bp, tone = '') => `<div class="pl-bar ${tone}" role="img" aria-label="${bp === null ? 'N/D' : Math.min(bp, 10000) / 100 + ' per cento'}"><i style="width:${bp === null ? 0 : Math.min(bp, 10000) / 100}%"></i></div>`
const pct = bp => bp === null ? 'N/D' : `${Math.floor(bp / 100)} %`
export const HORIZON_LABEL = { month: 'Fine mese', salary: 'Stipendio', days: '30 giorni' }
const RELIABILITY = { confirmed: 'Confermata', estimated: 'Stimata', unknown: 'N/D' }
const REASONS = { account: 'un conto con accessibilità non indicata non è contato', coverage: 'il mese non è confermato fino a oggi (D76)',
  estimate: 'alcuni importi sono stimati', 'card-date': 'una carta non ha la data di addebito: contata oggi' }
const BUDGET_STATE = { ok: 'In linea', near: 'Vicino al limite', over: 'Superato' }
const PACE = { inline: 'In linea', ahead: 'In anticipo', margin: 'In margine' }
const GOAL_STATE = { reached: 'Raggiunto', late: 'In ritardo', ontrack: 'In linea', stalled: 'Fermo', young: 'Ritmo non ancora calcolabile', open: 'Senza traguardo', nd: 'N/D' }
const KIND_LABEL = { emergency: 'Fondo di emergenza', reserve: 'Riserva', goal: 'Obiettivo' }

const horizonSeg = (st, action = 'p04-horizon') => E.segmented(action, st.snap.horizons.filter(h => h.end).map(h => [h.id, HORIZON_LABEL[h.id]]), id => id === st.horizon, 'Orizzonte')
const untilLine = s => `fino al ${shortDate(s.end)} · ${s.days} ${s.days === 1 ? 'giorno' : 'giorni'}`
function deficitNote(s) {
  if (!s.deficit) return ''
  return E.note(s.deficit.current ? `Deficit già presente oggi: ${plain(s.deficit.amount)}. Nessuna spesa è sostenibile finché non rientra.`
    : `Deficit previsto il ${shortDate(s.deficit.date)}: ${plain(s.deficit.amount)}. Prima di quella data la stima giornaliera è zero.`, 'alert')
}
const reliabilityNote = s => s.reliability === 'estimated' ? E.note('Stima: ' + s.reasons.map(r => REASONS[r]).join('; ') + '.') : ''

// ---------- Pianificazione ----------
export function planView(st) {
  const s = st.snap.sts, b = st.snap.budget, a = st.snap.autonomy
  const goals = st.snap.goals.filter(g => g.def.kind === 'goal'), late = goals.filter(g => g.status === 'late').length
  const hero = s.status === 'unknown' ? E.hero({ label: 'Disponibile al giorno', value: m(null), context: 'Liquidità ammissibile non disponibile: nessuna stima' })
    : E.hero({ label: 'Disponibile al giorno', value: money(s.daily), context: `${plain(s.free)} liberi ${untilLine(s)} · ${E.status(RELIABILITY[s.reliability])}` })
  return E.page({ cls: 'planning', title: 'Piano', back: 'p04-home', notice: st.notice ?? '', body: `
    ${horizonSeg(st)}${hero}${s.status !== 'unknown' ? deficitNote(s) : ''}
    ${E.rows([
      E.row({ icon: 'shield', label: 'Disponibilità libera', detail: 'Impegni, carte e riserve già tolti', trailing: s.status === 'unknown' ? m(null) : money(s.free), action: 'p04-go', id: 'free' }),
      E.row({ icon: 'bar', label: `Budget di ${monthName(st.today.slice(0, 7))}`, statusText: b?.total !== null && b?.state ? BUDGET_STATE[b.state] : '',
        detail: b?.total !== null && b ? `Residuo · ${pct(b.shareBp)} speso` : 'Non impostato', trailing: b?.total !== null && b ? money(b.rest) : '', action: 'p04-go', id: 'budget' }),
      E.row({ icon: 'coins', label: 'Riserve', detail: `${st.snap.goals.filter(g => g.def.kind !== 'goal').length} tra fondo e riserve`, trailing: money(st.reservesNonGoal), action: 'p04-go', id: 'reserves' }),
      E.row({ icon: 'trend', label: 'Obiettivi', statusText: late ? 'In ritardo' : '', detail: goals.length ? `${goals.length} ${goals.length === 1 ? 'obiettivo' : 'obiettivi'}` : 'Nessun obiettivo', trailing: money(st.goalsTotal), action: 'p04-go', id: 'goals' }),
      E.row({ icon: 'clock', label: 'Autonomia', detail: a?.status === 'ok' || a?.status === 'negative' ? 'In emergenza, da oggi' : 'N/D', trailing: a && a.status !== 'nd' ? `<span class="money">${months(a.emergency)} mesi</span>` : m(null), action: 'p04-go', id: 'autonomy' })])}
    ${E.primary('p04-go', 'Posso permettermelo?', { glyphName: 'scale', id: 'afford' })}` })
}

// ---------- Disponibilità libera ----------
export function freeView(st) {
  const s = st.snap.sts
  if (s.status === 'unknown') return E.page({ cls: 'planning', title: 'Disponibilità libera', back: 'p04-back', notice: st.notice ?? '', body: `${horizonSeg(st)}
    ${E.hero({ label: 'Disponibilità libera', value: m(null), context: 'Nessuna stima' })}
    ${E.note('La liquidità ammissibile non è nota: indica in Conti e Carte quali conti sono accessibili. Fidi, credito delle carte e investimenti non contano mai.')}` })
  const booked = st.view.cash.filter(c => c.profile?.terms?.access === 'available').reduce((t, c) => t + BigInt(c.booked), 0n)
  const items = s.items.slice().sort((x, y) => x.on < y.on ? -1 : x.on > y.on ? 1 : 0)
  return E.page({ cls: 'planning', title: 'Disponibilità libera', back: 'p04-back', notice: st.notice ?? '', body: `${horizonSeg(st)}
    ${E.hero({ label: `Libera ${untilLine(s)}`, value: money(s.free), context: `${plain(s.daily)} al giorno · ${E.status(RELIABILITY[s.reliability])}` })}
    ${deficitNote(s)}
    <div class="ed-rows pl-comp">
      ${E.kv('Saldo contabile dei conti accessibili', money(booked), 'bank')}
      ${E.kv('Liquidità prudenziale', money(s.liquidity), 'shield')}
      ${E.kv('Carte da addebitare', money(-s.cards), 'accounts')}
      ${E.kv(`Impegni fino al ${shortDate(s.end)}`, money(-s.commitments), 'calendar')}
      ${E.kv('Riserve da preservare', money(-s.reserved), 'coins')}
      ${E.kv('Disponibilità libera', money(s.free), 'check')}</div>
    ${s.coveredByItems > 0n ? E.note(`Riserve accantonate ${plain(s.reservedGross)}: ${plain(s.coveredByItems)} sono destinati a scadenze già tra gli impegni e non si contano due volte.`) : ''}
    ${reliabilityNote(s)}
    ${E.note(`La stima giornaliera è la cifra più alta che si può spendere ogni giorno senza scendere sotto zero in nessun giorno dell’orizzonte${s.tightest ? `; il giorno più stretto è il ${shortDate(s.tightest)}` : ''}. Il budget non si sottrae e le entrate attese non sono contate.`)}
    ${E.section('Impegni e carte', items.length ? E.rows(items.map(i => E.row({ icon: i.kind === 'card' ? 'accounts' : 'calendar', label: i.label ?? 'Scadenza',
      detail: i.kind === 'card' ? (i.known ? `addebito ${shortDate(i.scheduled ?? i.on)}${i.scheduled && i.scheduled > s.end ? ' · contato entro l’orizzonte' : ''}` : 'data di addebito da indicare · contata oggi') : `${shortDate(i.on)}${i.estimated ? ' · importo stimato' : ''}`,
      trailing: money(-i.amount) }))) : E.empty('Nessun impegno nell’orizzonte', 'check'), { count: items.length || null })}
    ${st.credit.length ? E.rows([E.row({ icon: 'accounts', label: 'Date delle carte di credito', detail: 'Chiusura e addebito (F-6)', action: 'p04-go', id: 'cycle' })]) : ''}` })
}
export function cycleView(st, p) {
  return E.page({ cls: 'planning', title: 'Date delle carte', back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.note('Gli acquisti fino al giorno di chiusura vengono addebitati nel giorno di addebito. Usa le date del tuo estratto conto (1–28).')}
    ${p.cards.map((c, i) => `${E.section(c.label, `<div class="pl-split">${E.field('Chiusura (giorno)', 'p04-close-' + i, c.closingText, 'inputmode="numeric"')}${E.field('Addebito (giorno)', 'p04-debit-' + i, c.debitText, 'inputmode="numeric"')}</div>`)}`).join('')}
    ${E.formError(p.error)}${E.primary('p04-cycle-save', 'Salva le date', { disabled: p.busy })}` })
}

// ---------- Budget ----------
export function budgetView(st) {
  const b = st.budget, month = st.month, cur = st.today.slice(0, 7)
  const seg = E.segmented('p04-month', st.monthChoices.map(x => [x, monthName(x).replace(/^./, c => c.toUpperCase())]), id => id === month, 'Mese')
  if (!b || (b.total === null && !b.rows.length)) return E.page({ cls: 'planning', title: 'Budget', back: 'p04-back', notice: st.notice ?? '', body: `${seg}
    ${E.hero({ label: `Budget di ${monthName(month)}`, value: m(null), context: month < cur ? 'Nessun piano per questo mese' : 'Non ancora impostato' })}
    ${month >= cur ? `${E.note(st.suggestTotal?.available ? `Proposta: ${plain(st.suggestTotal.minor)}, mediana delle spese di ${st.suggestTotal.values.map(v => monthName(v.month)).join(', ')} (mesi confermati).` : `Nessuna proposta: servono ${st.suggestTotal?.required ?? 3} mesi completi confermati.`, 'sparkle')}
      ${E.primary('p04-budget-edit', 'Imposta il budget', { glyphName: 'bar' })}${st.previous ? E.secondary('p04-budget-copy', `Usa il piano di ${monthName(st.previous.key)}`) : ''}` : ''}` })
  const total = b.total
  const ctx = total === null ? `Speso ${plain(b.spent)} · nessun limite complessivo` : `Speso ${plain(b.spent)} su ${plain(total)}${b.pace ? ` · ${E.status(PACE[b.pace.state])} al giorno ${b.elapsed} di ${b.days}` : month === cur && !st.paceAvailable ? ' · ritmo N/D (mese non confermato)' : ''}`
  const rowsHtml = b.rows.filter(r => r.topLevel).flatMap(r => [r, ...b.rows.filter(c => !c.topLevel && st.parentOf(c.target) === r.target)]).map(r => `
    <button class="ed-row pl-brow ${r.topLevel ? '' : 'sub'}" data-action="p04-line" data-id="${escape(r.target)}">${E.icon(st.iconOf(r.target))}
      <span class="ed-row-text"><span>${escape(st.label(r.target))}</span><span class="caption">${r.state !== 'ok' ? E.status(BUDGET_STATE[r.state]) : ''}${pct(r.shareBp)} · ${plain(r.rest < 0n ? -r.rest : r.rest)} ${r.rest < 0n ? 'oltre il limite' : 'residui'}${r.fromReserves > 0n ? ` · ${plain(r.fromReserves)} da riserve` : ''}</span>${bar(r.shareBp, r.state === 'ok' ? '' : 'warn')}</span>
      <span class="ed-trailing">${money(r.spent)}<span class="caption">su ${plain(r.limit)}</span></span>${E.icon('chevron', 16, 'quiet')}</button>`).join('')
  return E.page({ cls: 'planning', title: 'Budget', back: 'p04-back', notice: st.notice ?? '', aside: month >= cur && !st.closed ? E.headAction('p04-budget-edit', 'Modifica') : '', body: `${seg}
    ${E.hero({ label: total === null ? `Speso a ${monthName(month)}` : `Residuo di ${monthName(month)}`, value: total === null ? money(b.spent) : money(b.rest), context: ctx })}
    ${total !== null ? bar(b.shareBp, b.state === 'ok' ? 'big' : 'big warn') : ''}
    ${b.fromReserves > 0n ? E.note(`${plain(b.fromReserves)} delle spese del mese sono coperti da riserve: contano per intero nel budget (D-03) e non riducono la disponibilità libera.`, 'coins') : ''}
    ${E.section('Categorie', b.rows.length ? `<div class="ed-rows">${rowsHtml}</div>` : E.empty('Solo il limite complessivo', 'bar'),
      { aside: total !== null ? `<span class="caption">Non assegnato ${plain(b.unassigned)}</span>` : '' })}
    ${b.unbudgetedSpent > 0n ? `<p class="caption ed-foot">Spese in categorie senza limite: ${plain(b.unbudgetedSpent)}.</p>` : ''}
    ${st.history.length ? E.section('Pianificato e consuntivo', E.rows(st.history.map(h => E.row({ icon: 'calendar', label: monthTitle(h.month),
      statusText: h.state ? BUDGET_STATE[h.state] : '', detail: h.total === null ? 'Solo limiti per categoria' : `Pianificato ${plain(h.total)} · speso ${plain(h.spent)}${h.observed ? ' (osservato)' : ''}`,
      trailing: h.total === null ? '' : money(h.total - h.spent), action: 'p04-month', id: h.month })))) : ''}` })
}
export function budgetLineView(st, r) {
  return E.page({ cls: 'planning', title: st.label(r.target), back: 'p04-back', aside: st.month >= st.today.slice(0, 7) && !st.closed ? E.headAction('p04-budget-edit', 'Modifica') : '', body: `
    ${E.hero({ label: `Residuo di ${monthName(st.month)}`, value: money(r.rest), context: `${r.state !== 'ok' ? E.status(BUDGET_STATE[r.state]) + ' ' : ''}${pct(r.shareBp)} di ${plain(r.limit)}` })}
    ${bar(r.shareBp, r.state === 'ok' ? 'big' : 'big warn')}
    ${r.pace ? E.pair([{ label: `Atteso al giorno ${st.budget.elapsed}`, value: money(r.pace.expected), note: 'quota dei giorni trascorsi e scadenze già dovute' },
      { label: 'Ritmo', value: money(r.pace.diff < 0n ? -r.pace.diff : r.pace.diff), note: r.pace.state === 'ahead' ? 'in anticipo sul mese' : r.pace.state === 'margin' ? 'in margine sul mese' : 'in linea con il mese' }]) : ''}
    ${r.fromReserves > 0n ? E.note(`${plain(r.fromReserves)} coperti da riserve: contano nel budget e non riducono la disponibilità libera.`, 'coins') : ''}
    ${E.section('Movimenti del mese', st.lineMovements.length ? E.rows(st.lineMovements.slice(0, 12).map(x => E.row({ icon: st.iconOf(r.target), label: x.reason || 'Movimento', detail: shortDate(x.date), trailing: money(x.effect), action: 'p04-movement', id: x.id }))) : E.empty('Nessuna spesa in questa categoria', 'check'), { count: st.lineMovements.length || null })}
    ${st.lineMovements.length ? E.secondary('p04-open-movements', 'Apri in Movimenti') : ''}
    ${st.lineSuggestion?.available ? E.note(`Proposta ${plain(st.lineSuggestion.minor)}: mediana di ${st.lineSuggestion.values.map(v => `${monthName(v.month)} ${plain(v.minor)}`).join(', ')}, arrotondata per eccesso a 5 €. Limite scelto: ${plain(r.limit)}.`, 'sparkle') : ''}` })
}
export function budgetEditView(st, p) {
  return E.page({ cls: 'planning', title: `Budget di ${monthName(p.month)}`, back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.note('Le proposte sono la mediana delle spese dei mesi confermati (da 3 a 6), arrotondata per eccesso a 5 €. Nulla cambia senza Salva.', 'sparkle')}
    ${E.field('Budget complessivo del mese €', 'p04-total', p.totalText, 'inputmode="decimal"')}
    ${p.totalSuggestion?.available ? `<p class="caption">Proposta ${plain(p.totalSuggestion.minor)} · ${p.totalSuggestion.values.map(v => `${monthName(v.month)} ${plain(v.minor)}`).join(' · ')}</p>` : ''}
    ${E.section('Per categoria', `<div class="pl-lines">${p.lines.map((l, i) => `<div class="pl-line ${l.child ? 'sub' : ''}">${E.field(l.label + (l.child ? ' (dentro ' + l.parentLabel + ')' : '') + ' €', 'p04-line-' + i, l.text, 'inputmode="decimal"')}
      ${l.suggestion?.available && l.suggestion.minor > 0n ? `<button class="text-button pl-suggest" data-action="p04-suggest" data-id="${i}">Usa ${plain(l.suggestion.minor)}</button><p class="caption">mediana: ${l.suggestion.values.map(v => `${monthName(v.month).slice(0, 3)} ${plain(v.minor)}`).join(' · ')}</p>` : ''}</div>`).join('')}</div>`)}
    ${p.lines.some(l => l.suggestion?.available && l.suggestion.minor > 0n) ? E.secondary('p04-suggest-all', 'Usa tutte le proposte') : ''}
    ${E.formError(p.error)}${E.primary('p04-budget-save', 'Salva il budget', { disabled: p.busy })}` })
}

// ---------- Riserve, obiettivi, fondo di emergenza ----------
const goalRow = (g, action = 'p04-reserve') => `<button class="ed-row pl-brow" data-action="${action}" data-id="${escape(g.id)}">${E.icon(g.def.kind === 'emergency' ? 'shield' : g.def.kind === 'goal' ? 'trend' : 'coins')}
  <span class="ed-row-text"><span>${escape(g.def.label)}</span><span class="caption">${g.status === 'late' || g.status === 'reached' ? E.status(GOAL_STATE[g.status]) : ''}${g.target !== null ? `${pct(g.shareBp)}${g.def.date ? ' · entro ' + shortDate(g.def.date) : ''}` : g.def.kind === 'emergency' ? 'traguardo N/D' : 'senza traguardo'}</span>${g.target !== null ? bar(g.shareBp) : ''}</span>
  <span class="ed-trailing">${money(g.accumulated)}${g.target !== null ? `<span class="caption">su ${plain(g.target)}</span>` : ''}</span>${E.icon('chevron', 16, 'quiet')}</button>`
export function reservesView(st) {
  const list = st.snap.goals.filter(g => g.def.kind !== 'goal').sort((a, b) => a.def.kind === 'emergency' ? -1 : b.def.kind === 'emergency' ? 1 : 0)
  const s = st.snap.sts
  const uncovered = s.liquidity !== undefined && s.liquidity !== null && st.snap.reservesTotal > s.liquidity ? st.snap.reservesTotal - (s.liquidity > 0n ? s.liquidity : 0n) : 0n
  return E.page({ cls: 'planning', title: 'Riserve', back: 'p04-back', notice: st.notice ?? '', aside: E.headAction('p04-new', 'Nuova', 'reserve'), body: `
    ${E.hero({ label: 'Accantonato', value: money(st.snap.reservesTotal), context: s.status === 'unknown' ? 'Liquidità ammissibile N/D' : `Su ${plain(s.liquidity)} di liquidità prudenziale · ${uncovered > 0n ? `parte scoperta ${plain(uncovered)}` : 'nessuna parte scoperta'}` })}
    ${uncovered > 0n ? E.note(`Le spese hanno portato la liquidità sotto le riserve: ${plain(uncovered)} non sono coperti. Nessuna riserva viene ridotta da sola: liberane una o rimanda gli accantonamenti.`, 'alert') : ''}
    ${list.length ? `<div class="ed-rows">${list.map(g => goalRow(g)).join('')}</div>` : E.empty('Nessuna riserva. Inizia dal fondo di emergenza.', 'shield')}
    ${!st.snap.emergencyId ? E.secondary('p04-new', 'Crea il fondo di emergenza', 'emergency') : ''}
    ${E.note('Le riserve restano nei conti: non cambiano saldi, patrimonio, entrate o spese. Sono tolte dalla disponibilità libera.')}` })
}
export function goalsView(st) {
  const list = st.snap.goals.filter(g => g.def.kind === 'goal')
  const missing = list.reduce((t, g) => t + (g.missing ?? 0n), 0n)
  return E.page({ cls: 'planning', title: 'Obiettivi', back: 'p04-back', notice: st.notice ?? '', aside: E.headAction('p04-new', 'Nuovo', 'goal'), body: `
    ${E.hero({ label: 'Mancano agli obiettivi', value: money(missing), context: `${list.length} ${list.length === 1 ? 'obiettivo' : 'obiettivi'} · ${plain(list.reduce((t, g) => t + g.accumulated, 0n))} accumulati` })}
    ${list.length ? `<div class="ed-rows">${list.map(g => goalRow(g)).join('')}</div>` : E.empty('Nessun obiettivo ancora', 'trend')}
    ${st.saving ? `${E.note(`Risparmio di ${monthName(st.saving.month)}: ${plain(st.saving.minor)} non spesi del budget. Vuoi destinarli a un obiettivo?`, 'sparkle')}
      ${list.length ? E.chips('p04-saving-goal', list.map(g => [g.id, g.def.label]), id => id === st.savingGoal) + E.primary('p04-saving-confirm', `Accantona ${plain(st.saving.minor)}`, { disabled: !st.savingGoal }) : ''}` : ''}` })
}
export function reserveView(st, g, entry) {
  const def = g.def
  const head = def.kind === 'emergency' ? 'Fondo di emergenza' : def.label
  const actions = `${E.primary('p04-move', 'Accantona', { id: 'allocate', glyphName: 'coins' })}${entry.accumulated > 0n ? E.secondary('p04-move', 'Libera', 'release') : ''}
    ${entry.accumulated > 0n && st.snap.goals.length > 1 ? E.secondary('p04-move', 'Trasferisci', 'transfer') : ''}${E.secondary('p04-close', def.kind === 'goal' ? 'Chiudi l’obiettivo' : 'Chiudi la riserva')}`
  const uses = entry.uses.filter(u => u.effective > 0n || u.status !== 'valid')
  const usesHtml = uses.length ? E.section('Spese pagate con questa riserva', E.rows(uses.map(u => E.row({ icon: 'coins', label: st.movementLabel(u.eventId),
    statusText: u.status === 'void' ? 'Annullata' : u.status === 'relink' ? 'Da ricollegare' : u.status === 'reduced' ? 'Ridotta da rimborso' : u.status === 'short' ? 'Non più coperta' : '',
    detail: `${shortDate(u.date)}${u.status === 'relink' ? ' · il movimento è stato corretto: collega la nuova versione' : ''}`, trailing: money(u.effective), action: 'p04-movement', id: u.eventId })))) : ''
  if (def.kind === 'emergency') {
    const a = st.snap.autonomy
    return E.page({ cls: 'planning', title: head, back: 'p04-back', aside: E.headAction('p04-edit', 'Modifica', g.id), notice: st.notice ?? '', body: `
      ${E.hero({ label: 'Accumulato', value: money(g.accumulated), context: g.target === null ? 'Traguardo N/D: serve la spesa essenziale media (Autonomia)' : `${pct(g.shareBp)} di ${plain(g.target)} · traguardo ${def.months} mesi di spesa essenziale` })}
      ${g.target !== null ? bar(g.shareBp, 'big') : ''}
      ${E.segmented('p04-em-months', [['3', '3 mesi'], ['6', '6 mesi'], ['12', '12 mesi'], ['custom', 'Altro']], id => id === (['3', '6', '12'].includes(String(def.months)) ? String(def.months) : 'custom'), 'Traguardo')}
      <div class="ed-rows pl-comp">${E.kv('Spesa essenziale media', m(a?.E ?? null), 'shield')}${E.kv('Mancante', m(g.missing), 'coins')}
        ${E.kv('Ritmo effettivo', g.rhythm === null ? 'non ancora calcolabile' : `${plain(g.rhythm)} al mese`, 'trend')}${E.kv('Data stimata', g.estimate ? monthTitle(g.estimate) : 'non stimabile', 'calendar')}</div>
      ${a?.status === 'nd' ? E.note('La spesa essenziale media non è disponibile: ' + AUTONOMY_ND[a.reason] + '.') : ''}
      ${actions}${usesHtml}` })
  }
  return E.page({ cls: 'planning', title: head, back: 'p04-back', aside: E.headAction('p04-edit', 'Modifica', g.id), notice: st.notice ?? '', body: `
    ${E.hero({ label: 'Accumulato', value: money(g.accumulated), context: g.target === null ? `${KIND_LABEL[def.kind]} senza traguardo${def.recurrenceId ? ' · destinata a ' + escape(st.recurrenceLabel(def.recurrenceId)) : ''}`
      : `${pct(g.shareBp)} di ${plain(g.target)}${GOAL_STATE[g.status] && g.status !== 'ontrack' ? ' · ' + E.status(GOAL_STATE[g.status]) : ''}` })}
    ${g.target !== null ? bar(g.shareBp, 'big') : ''}
    ${def.kind === 'goal' ? E.pair([{ label: 'Necessario al mese', value: g.needed === null ? '<span class="money nd">—</span>' : money(g.needed), note: def.date ? `per il ${shortDate(def.date)} ${def.date.slice(0, 4)}` : 'senza data obiettivo' },
      { label: 'Ritmo effettivo', value: g.rhythm === null ? '<span class="money nd">N/D</span>' : money(g.rhythm), note: g.rhythm === null ? 'servono 3 mesi di storia' : 'media degli ultimi 3 mesi' }]) : ''}
    ${g.target !== null ? `<div class="ed-rows pl-comp">${E.kv('Mancante', money(g.missing), 'coins')}${E.kv('Data stimata', g.estimate ? monthTitle(g.estimate) : 'non stimabile', 'calendar')}${def.date ? E.kv('Ritardo', g.delay ? `${g.delay} ${g.delay === 1 ? 'mese' : 'mesi'}` : 'nessuno', 'clock') : ''}</div>` : ''}
    ${actions}${usesHtml}` })
}
export function reserveEditView(st, p) {
  const kind = p.kind
  return E.page({ cls: 'planning', title: p.key ? 'Modifica' : kind === 'emergency' ? 'Fondo di emergenza' : kind === 'goal' ? 'Nuovo obiettivo' : 'Nuova riserva', back: 'p04-back', notice: st.notice ?? '', body: `
    ${!p.key && kind !== 'emergency' ? E.segmented('p04-kind', [['goal', 'Obiettivo'], ['reserve', 'Riserva']], id => id === kind, 'Tipo') : ''}
    ${kind !== 'emergency' ? E.field('Nome', 'p04-label', p.label, 'maxlength="40"') : ''}
    ${kind === 'goal' ? E.field('Traguardo €', 'p04-target', p.targetText, 'inputmode="decimal"') + E.field('Data obiettivo (facoltativa, gg/mm/aaaa)', 'p04-date', p.dateText, 'inputmode="numeric"') : ''}
    ${kind === 'reserve' ? E.field('Traguardo € (facoltativo)', 'p04-target', p.targetText, 'inputmode="decimal"') : ''}
    ${kind === 'emergency' ? `${E.segmented('p04-months', [['3', '3 mesi'], ['6', '6 mesi'], ['12', '12 mesi'], ['custom', 'Altro']], id => id === p.monthsChoice, 'Traguardo')}${p.monthsChoice === 'custom' ? E.field('Mesi di spesa essenziale', 'p04-months-text', p.monthsText, 'inputmode="numeric"') : ''}` : ''}
    ${kind === 'reserve' && st.plans.length ? `<p class="label ed-gap">Destinata a una scadenza (facoltativo)</p>${E.chips('p04-due', [['', 'Nessuna'], ...st.plans.map(r => [r.id, r.label])], id => id === (p.recurrenceId ?? ''))}` : ''}
    ${kind === 'reserve' ? E.chips('p04-usable', [['yes', 'Utilizzabile in emergenza']], id => id === 'yes' && p.usable) : ''}
    ${E.formError(p.error)}${E.primary('p04-reserve-save', 'Salva', { disabled: p.busy })}` })
}
export function moveView(st, p) {
  const t = { allocate: 'Accantona', release: 'Libera', transfer: 'Trasferisci' }[p.op]
  return E.page({ cls: 'planning', title: t, back: 'p04-back', notice: st.notice ?? '', body: `
    <p class="entry">${p.minor ? money(p.minor) : '<span class="money nd">0,00 €</span>'}</p>
    ${E.field('Importo €', 'p04-amount', p.text, 'inputmode="decimal" autofocus')}
    ${p.op === 'transfer' ? `<p class="label ed-gap">Verso</p>${E.chips('p04-to', st.snap.goals.filter(g => g.id !== p.reserveId).map(g => [g.id, g.def.label]), id => id === p.to)}` : ''}
    ${p.op === 'allocate' ? E.note(st.capacity === null ? 'Liquidità ammissibile N/D: nessun accantonamento possibile.' : `Accantonabile ora: ${plain(st.capacity > 0n ? st.capacity : 0n)}. Un accantonamento non è una spesa, un’entrata né un trasferimento: il denaro resta nei conti.`)
      : E.note(`Nella riserva: ${plain(p.available)}.`)}
    ${E.formError(p.error)}${E.primary('p04-move-save', t, { disabled: p.busy || !p.minor })}` })
}
export function closeView(st, p) {
  return E.page({ cls: 'planning', title: 'Chiudi', back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.hero({ label: p.label, value: money(p.available), context: p.available > 0n ? 'Accumulato da liberare o trasferire' : 'Nulla da liberare' })}
    ${p.available > 0n ? E.chips('p04-settle', [['release', 'Libera tutto'], ...st.snap.goals.filter(g => g.id !== p.key).map(g => ['to:' + g.id, 'Trasferisci in ' + g.def.label])], id => id === p.settle) : ''}
    ${E.note('Lo storico resta consultabile; nessun movimento contabile viene creato.')}
    ${E.formError(p.error)}${E.primary('p04-close-save', 'Chiudi', { disabled: p.busy || (p.available > 0n && !p.settle) })}` })
}
export function useView(st, p) {
  return E.page({ cls: 'planning', title: 'Pagata con una riserva', back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.hero({ label: p.label, value: money(p.net), context: `${shortDate(p.date)} · importo netto della spesa` })}
    <p class="label ed-gap">Riserva</p>${E.chips('p04-use-reserve', st.snap.goals.map(g => [g.id, `${g.def.label} · ${plain(g.accumulated)}`]), id => id === p.reserveId)}
    ${E.field('Importo coperto €', 'p04-use-amount', p.text, 'inputmode="decimal"')}
    ${E.note('La spesa conta per intero nel budget e nelle analisi (D-03); la parte coperta riduce la riserva, non la disponibilità libera.', 'coins')}
    ${p.linked.length ? E.section('Già collegata', E.rows(p.linked.map(u => E.row({ icon: 'coins', label: u.label, detail: 'Tocca per scollegare', trailing: money(u.effective), action: 'p04-unlink', id: u.reserveId })))) : ''}
    ${E.formError(p.error)}${E.primary('p04-use-save', 'Collega', { disabled: p.busy || !p.reserveId || !p.minor })}` })
}

// ---------- Autonomia ----------
const AUTONOMY_ND = { liquidity: 'la liquidità ammissibile non è nota', months: 'servono almeno 3 mesi completi confermati (D76)', classification: 'più del 10 % delle spese non ha una classificazione confermata (essenziale o discrezionale)',
  zero: 'nessuna spesa essenziale confermata nei mesi considerati' }
export function autonomyView(st) {
  const a = st.snap.autonomy
  if (!a || a.status === 'nd') return E.page({ cls: 'planning', title: 'Autonomia', back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.hero({ label: 'Se da oggi non avessi più entrate', value: m(null), context: 'Autonomia N/D' })}
    ${E.note(`Non calcolabile: ${AUTONOMY_ND[a?.reason ?? 'months']}${a?.reason === 'classification' ? ` (ora ${pct(a.unclassifiedBp)})` : a?.reason === 'months' ? ` (ora ${a.months})` : ''}.`, 'alert')}
    ${a?.reason === 'classification' || a?.reason === 'zero' ? E.secondary('p04-classify', 'Classifica le categorie') : ''}` })
  const goal = st.snap.goals.find(g => g.def.kind === 'emergency')
  return E.page({ cls: 'planning', title: 'Autonomia', back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.hero({ label: 'Se da oggi non avessi più entrate', value: `<span class="money">${months(a.emergency)}<span class="cur">&nbsp;mesi</span></span>`, context: `di spese essenziali, usando anche le riserve utilizzabili in emergenza · libera, senza toccarle: ${months(a.free)} mesi` })}
    ${a.status === 'negative' ? E.note('La liquidità, tolti debiti delle carte e riserve, è già negativa: nessun mese coperto.', 'alert') : ''}
    <div class="ed-rows pl-comp">
      ${E.kv('Dopo gli impegni dei prossimi 30 giorni', `${months(a.emergencyAfter30)} mesi · libera ${months(a.freeAfter30)}`, 'calendar')}
      ${E.kv('Spesa essenziale media', money(a.E), 'shield')}
      ${E.kv('Obiettivo di autonomia', goal ? `${goal.def.months} mesi` : 'non impostato', 'check')}
      ${E.kv('Capitale necessario', m(a.capital), 'coins')}
      ${E.kv('Distanza dal traguardo', m(a.distance), 'trend')}</div>
    ${E.note(`Base: ${a.months.map(monthName).join(', ')} (mesi confermati); ${pct(a.unclassifiedBp ?? 0)} delle spese senza classificazione confermata. Le spese essenziali già tra gli impegni non sono sottratte due volte.`)}
    ${!goal ? E.secondary('p04-new', 'Imposta un obiettivo di autonomia', 'emergency') : ''}` })
}

// ---------- Posso permettermelo? ----------
export function affordView(st, p) {
  return E.page({ cls: 'planning', title: 'Posso permettermelo?', back: 'p04-back', notice: st.notice ?? '', body: `
    <p class="entry">${p.minor ? money(p.minor) : '<span class="money nd">0,00 €</span>'}</p>
    ${E.field('Importo €', 'p04-afford-amount', p.text, 'inputmode="decimal"')}
    <p class="label ed-gap">Categoria</p>${E.chips('p04-afford-cat', st.categories.map(c => [c.id, c.label]), id => id === p.categoryId)}
    <p class="label ed-gap">Con una riserva</p>${E.chips('p04-afford-res', [['', 'Nessuna'], ...st.snap.goals.filter(g => g.accumulated > 0n).map(g => [g.id, g.def.label])], id => id === (p.reserveId ?? ''))}
    ${E.note('Solo una prova: nessun movimento, nessun saldo e nessun piano cambia.')}
    ${E.formError(p.error)}${E.primary('p04-afford-run', 'Calcola', { glyphName: 'scale', disabled: !p.minor })}` })
}
export function resultView(st, r, p) {
  const B = r.before, A = r.after
  const row = (label, b, a, unit = 'money') => {
    const fmt = v => v === null || v === undefined ? 'N/D' : unit === 'months' ? months(v) : plain(v).replace(' €', '')
    const d = b === null || a === null || b === undefined || a === undefined ? '' : unit === 'months' ? `${a - b >= 0 ? '+' : '−'}${months(Math.abs(a - b))}` : (a - b === 0n ? '0,00' : `${a - b > 0n ? '+' : '−'}${plain(a - b < 0n ? b - a : a - b).replace(' €', '')}`)
    return `<p>${escape(label)}</p><p class="v">${fmt(b)}</p><p class="v">${fmt(a)}</p><p class="d">${d}</p>`
  }
  const ok = A.sts.status === 'ok'
  const verdict = A.sts.status === 'unknown' ? 'N/D' : ok ? 'Sostenibile' : 'Deficit previsto'
  const goal = r.reserveId ? { before: B.goals.find(g => g.id === r.reserveId), after: A.goals.find(g => g.id === r.reserveId) } : null
  const line = p.categoryId ? { before: B.budget?.rows.find(x => x.target === p.categoryId || st.parentOf(p.categoryId) === x.target), after: A.budget?.rows.find(x => x.target === p.categoryId || st.parentOf(p.categoryId) === x.target) } : null
  return E.page({ cls: 'planning', title: 'Risultato', back: 'p04-back', notice: st.notice ?? '', body: `
    ${E.hero({ label: 'Disponibile al giorno dopo la spesa', value: A.sts.status === 'unknown' ? m(null) : money(A.sts.daily), context: `Prima ${B.sts.status === 'unknown' ? 'N/D' : plain(B.sts.daily)} · ${E.status(verdict)} ${A.sts.deficit ? `deficit il ${shortDate(A.sts.deficit.date)}: ${plain(A.sts.deficit.amount)}` : 'nessun deficit previsto'}` })}
    <div class="pl-ba" role="table" aria-label="Prima e dopo"><p class="h">${untilLine(A.sts)}</p><p class="h">Prima</p><p class="h">Dopo</p><p class="h"></p>
      ${row('Disponibilità libera', B.sts.free ?? null, A.sts.free ?? null)}
      ${row('Stima giornaliera', B.sts.daily ?? null, A.sts.daily ?? null)}
      ${B.budget?.total !== null && B.budget ? row('Budget complessivo', B.budget.rest, A.budget.rest) : ''}
      ${line?.before ? row('Budget ' + st.label(line.before.target), line.before.rest, line.after.rest) : ''}
      ${B.autonomy?.status !== 'nd' && B.autonomy ? row('Autonomia libera (mesi)', B.autonomy.free, A.autonomy.free, 'months') + row('In emergenza (mesi)', B.autonomy.emergency, A.autonomy.emergency, 'months') : ''}
      ${goal?.before ? row(goal.before.def.label, goal.before.accumulated, goal.after.accumulated) : ''}</div>
    ${r.used > 0n ? E.note(`Coperti dalla riserva: ${plain(r.used)}. Impatto aggiuntivo sulla disponibilità libera: ${plain(B.sts.free - A.sts.free)}${B.sts.free - A.sts.free > r.extra ? ' (la riserva copriva anche una scadenza che resta da pagare)' : ''}.`, 'coins') : ''}
    ${goal?.after && goal.before.estimate !== goal.after.estimate ? E.note(`${goal.before.def.label}: data stimata da ${goal.before.estimate ? monthTitle(goal.before.estimate) : 'non stimabile'} a ${goal.after.estimate ? monthTitle(goal.after.estimate) : 'non stimabile'}.`, 'trend') : ''}
    ${p.categoryId && !line?.before && B.budget?.total !== null && B.budget ? E.note(`${st.label(p.categoryId)} non ha un limite proprio: la spesa incide sul budget complessivo.`) : ''}
    ${E.note('Simulazione in memoria: nulla è stato registrato.', 'check')}
    ${E.secondary('p04-afford-again', 'Prova un altro importo')}` })
}

// ---------- Home row and movement detail ----------
export const homeRow = s => listRow({ icon: 'coins', label: 'Disponibile oggi', action: 'p04-open',
  detail: s === null ? 'Piano · N/D' : s.status === 'unknown' ? 'Liquidità ammissibile N/D' : s.deficit ? 'Deficit previsto: ' + plain(s.deficit.amount) : `${plain(s.free)} liberi fino al ${shortDate(s.end)}`,
  trailing: s && s.status !== 'unknown' ? money(s.daily) : '' })
export function movementPlanning({ line, uses, canUse, id }) {
  const parts = []
  if (line) parts.push(`<p class="line"><span class="label">Budget ${escape(line.label)}</span><span>${pct(line.shareBp)} · ${plain(line.spent)} su ${plain(line.limit)}</span></p>`)
  for (const u of uses) parts.push(`<p class="line"><span class="label">Coperta da ${escape(u.label)}</span>${money(u.effective)}</p>`)
  if (!parts.length && !canUse) return ''
  return `<h2 class="history-section">Pianificazione</h2><div class="history-lines">${parts.join('')}</div>
    ${canUse ? `<div class="history-actions"><button class="text-button" data-action="p04-use-open" data-id="${escape(id)}">${uses.length ? 'Riserve collegate' : 'Pagata con una riserva'}</button></div>` : ''}`
}

export const P04_CSS = `
.pl-bar { height: 3px; margin-top: 6px; border-radius: 2px; background: var(--line); overflow: hidden; }
.pl-bar > i { display: block; height: 100%; background: var(--gold); }
.pl-bar.warn > i { background: var(--warn); }
.pl-bar.big { height: 4px; margin-top: var(--s4); }
.pl-brow .ed-trailing { display: grid; gap: 2px; }
.pl-brow.sub { padding-left: var(--s5); }
.pl-comp { margin-top: var(--s4); }
.pl-comp .ed-kv:last-child { border-top: 1px solid var(--line); padding-top: var(--s2); }
.pl-ba { display: grid; grid-template-columns: 1fr auto auto auto; gap: var(--s2) var(--s3); align-items: baseline; margin-top: var(--s4); }
.pl-ba p { font-size: var(--t-label); color: var(--ivory); }
.pl-ba .h { color: var(--muted); font-size: var(--t-caption); }
.pl-ba .v { text-align: right; font-weight: 300; }
.pl-ba .d { text-align: right; color: var(--warn); }
.pl-split { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s3); }
.pl-line { margin-top: var(--s2); }
.pl-line.sub { padding-left: var(--s4); }
.pl-suggest { color: var(--gold); padding: 0; min-height: var(--target); }
.planning .secondary { margin-top: var(--s3); width: 100%; }
`
