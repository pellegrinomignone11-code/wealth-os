// Phase 04 · Pianificazione — the eleven screens (Signature Editorial, P04-PLANNING.md § 5). Presentation only:
// every figure arrives computed by engine/phase04/planning.js. One dominant figure per screen; details in second reading.
import * as E from '../p03/editorial.js'
import { chartText, listRow } from '../ui/components.js'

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
const PACE_ND = { coverage: 'giorni del mese non ancora dichiarati completi' }
const GOAL_STATE = { reached: 'Raggiunto', late: 'In ritardo', ontrack: 'In linea', stalled: 'Fermo', young: 'Ritmo non ancora calcolabile', open: 'Senza traguardo', nd: 'N/D' }
const KIND_LABEL = { emergency: 'Fondo di emergenza', reserve: 'Riserva', goal: 'Obiettivo' }

// ---------- Visual components of the approved boards (Signature: Obsidian, Champagne, thin white figures) ----------
const centre = ({ label = '', value, context = '' }) => `<section class="ed-hero pl-centre">${label ? `<p class="label">${escape(label)}</p>` : ''}<p class="ed-figure">${value}</p>${context ? `<p class="ed-context">${context}</p>` : ''}</section>`
const fmtAxis = v => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 }).format(v) + ' €'
// Piano: what stays free at the end of each day spending the daily estimate (engine: sts.path). Pure presentation.
function pathChart(s) {
  const pts = s.path ?? []
  if (pts.length < 2) return ''
  const vals = pts.map(p => Number(p.minor) / 100), W = 320, Hh = 150, top = 10, bot = 22, left = 0
  let hi = Math.max(...vals, 0), lo = Math.min(...vals, 0)
  const step = (() => { const r = (hi - lo) / 4 || 1, mag = 10 ** Math.floor(Math.log10(r)); return [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= r) })()
  hi = Math.ceil(hi / step) * step; lo = Math.floor(lo / step) * step
  const x = i => left + i / (pts.length - 1) * (W - left - 4), y = v => top + (1 - (v - lo) / ((hi - lo) || 1)) * (Hh - top - bot)
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  const ticks = []; for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v)
  return `<div class="pl-chart" role="img" aria-label="${escape(chartText(`Disponibilità libera giorno per giorno spendendo ${plain(s.daily)} al giorno`, pts.map((p, i) => ({ label: i ? shortDate(p.date) : 'oggi', minor: p.minor }))))}">
    <div class="pl-chart-y" aria-hidden="true">${ticks.slice().reverse().map(v => `<span style="top:${(y(v) / Hh * 100).toFixed(2)}%">${fmtAxis(v)}</span>`).join('')}</div>
    <svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="pl-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C4A875" stop-opacity=".30"/><stop offset="1" stop-color="#C4A875" stop-opacity="0"/></linearGradient></defs>
      ${ticks.map(v => `<line x1="0" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="${v === 0 ? 'zero' : ''}"/>`).join('')}
      <path d="${line}L${x(pts.length - 1).toFixed(1)} ${y(lo).toFixed(1)}L${x(0)} ${y(lo).toFixed(1)}Z" fill="url(#pl-fill)"/>
      <path d="${line}" fill="none" stroke="#C4A875" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>
    <span class="pl-chart-end" style="top:${(y(vals.at(-1)) / Hh * 100).toFixed(2)}%" aria-hidden="true"></span>
    <p class="ed-axis"><span>Oggi</span><span>${escape(shortDate(pts.at(-1).date))}</span></p></div>`
}
// Composition of the eligible liquidity: free · cards · commitments · reserves (proportional, ivory → gold → grey).
function stackBar(parts) {
  const pos = parts.filter(p => p.minor > 0n), total = pos.reduce((t, p) => t + p.minor, 0n)
  if (total <= 0n) return ''
  return `<div class="pl-stack" role="img" aria-label="${escape(pos.map(p => `${p.label} ${plain(p.minor)}`).join(', '))}">${pos.map(p => `<i class="${p.tone}" style="flex:${Number(p.minor * 1000n / total) || 1}"></i>`).join('')}</div>`
}
// Emergency fund: ring of months covered over the target months.
function ring(coveredTenths, targetMonths) {
  const share = coveredTenths === null || !targetMonths ? 0 : Math.min(1, coveredTenths / (targetMonths * 10))
  const r = 92, c = 2 * Math.PI * r
  const ticks = Array.from({ length: 8 }, (_, k) => { const a = k * Math.PI / 4, i = 104, o = k % 2 ? 110 : 114
    return `<line x1="${(120 + i * Math.sin(a)).toFixed(1)}" y1="${(120 - i * Math.cos(a)).toFixed(1)}" x2="${(120 + o * Math.sin(a)).toFixed(1)}" y2="${(120 - o * Math.cos(a)).toFixed(1)}"/>` }).join('')
  return `<div class="pl-ring" role="img" aria-label="${coveredTenths === null ? 'Copertura N/D' : `${months(coveredTenths)} mesi coperti su ${targetMonths}`}">
    <svg viewBox="0 0 240 240" aria-hidden="true"><g class="t">${ticks}</g><circle cx="120" cy="120" r="${r}" class="track"/>
      <circle cx="120" cy="120" r="${r}" class="arc" stroke-dasharray="${(share * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 120 120)"/></svg>
    <p><span class="ed-figure">${coveredTenths === null ? '<span class="money nd">N/D</span>' : `${coveredTenths % 10 ? months(coveredTenths) : coveredTenths / 10} ${coveredTenths === 10 ? 'mese' : 'mesi'}`}</span><span class="label">su ${targetMonths} mesi</span></p></div>`
}
// Goal cover: an original, discreet golden horizon drawn in SVG (no photograph, no third-party image), varied per goal.
function cover(id) {
  let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const rnd = () => (h = (h * 1103515245 + 12345) >>> 0) / 4294967296
  const sx = 200 + Math.floor(rnd() * 100), ridge = (base, amp, n) => { let d = `M0 ${base}`; for (let i = 1; i <= n; i++) d += `L${(i * 480 / n).toFixed(0)} ${(base - rnd() * amp).toFixed(0)}`; return d + `L480 200L0 200Z` }
  const peak = 120 + Math.floor(rnd() * 240)
  return `<div class="pl-cover" aria-hidden="true"><svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice">
    <defs><radialGradient id="pl-sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#E6CFA0"/><stop offset="1" stop-color="#C4A875"/></radialGradient>
      <linearGradient id="pl-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14120E"/><stop offset="1" stop-color="#080A0D"/></linearGradient>
      <linearGradient id="pl-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C4A875" stop-opacity=".22"/><stop offset="1" stop-color="#C4A875" stop-opacity="0"/></linearGradient></defs>
    <rect width="480" height="200" fill="url(#pl-sky)"/>
    <circle cx="${sx}" cy="70" r="40" fill="url(#pl-sun)" opacity=".92"/>
    <path d="M${peak - 150} 140L${peak} 62L${peak + 150} 140Z" fill="#1A1712"/><path d="M${peak - 26} 76L${peak} 62L${peak + 26} 76L${peak + 10} 82L${peak - 6} 78L${peak - 16} 84Z" fill="#C4A875" opacity=".55"/>
    <path d="${ridge(150, 30, 9)}" fill="#0F0E0B"/><path d="${ridge(160, 14, 14)}" fill="#0B0B0A"/>
    <rect y="160" width="480" height="40" fill="#0A0A0A"/><rect y="160" width="480" height="40" fill="url(#pl-water)"/><line x1="0" x2="480" y1="160.5" y2="160.5" stroke="#C4A875" stroke-opacity=".35"/>
    ${Array.from({ length: 7 }, (_, k) => `<line x1="${sx - 34 + k * 4}" x2="${sx + 34 - k * 4}" y1="${166 + k * 4}" y2="${166 + k * 4}" stroke="#C4A875" stroke-opacity="${(0.5 - k * 0.06).toFixed(2)}" stroke-width="1.2"/>`).join('')}
  </svg></div>`
}
const monthNav = (st, month) => {
  const i = st.monthChoices.indexOf(month), prev = st.monthChoices[i - 1], next = st.monthChoices[i + 1]
  const btn = (m2, dir) => m2 ? `<button class="icon-button" data-action="p04-month" data-id="${m2}" aria-label="${dir === 'p' ? 'Mese precedente' : 'Mese successivo'}: ${monthName(m2)}">${E.icon('chevron', 20, dir === 'p' ? 'flip' : '')}</button>` : '<span class="icon-button" aria-hidden="true"></span>'
  return `<nav class="pl-month" aria-label="Mese">${btn(prev, 'p')}<h2>${escape(monthName(month).replace(/^./, c => c.toUpperCase()))}${month.slice(0, 4) !== st.today.slice(0, 4) ? ' ' + month.slice(0, 4) : ''}</h2>${btn(next, 'n')}</nav>`
}
const verdict = (ok, text) => `<p class="pl-verdict ${ok ? 'ok' : 'alert'}">${E.icon(ok ? 'check' : 'alert', 20, 'quiet')}<span>${escape(text)}</span></p>`
const quiet = list => `<div class="pl-quiet">${list.filter(Boolean).join('')}</div>`
const qbtn = (action, label, id = '') => `<button class="text-button" data-action="${action}" ${id ? `data-id="${escape(id)}"` : ''}>${escape(label)}</button>`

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
  const hero = s.status === 'unknown' ? centre({ label: 'Disponibili al giorno', value: m(null), context: 'Liquidità ammissibile non disponibile: nessuna stima' })
    : centre({ label: 'Disponibili al giorno', value: money(s.daily), context: `${plain(s.free)} liberi · ${s.days} ${s.days === 1 ? 'giorno' : 'giorni'}${s.reliability === 'estimated' ? ' · ' + E.status('Stimata') : ''}` })
  return E.page({ cls: 'planning', title: 'Piano', back: 'p04-home', notice: st.notice ?? '', body: `
    ${horizonSeg(st)}${hero}${s.status !== 'unknown' ? pathChart(s) + deficitNote(s) : ''}
    ${E.rows([
      ...(typeof __PHASE06__ !== 'undefined' && __PHASE06__ ? [E.row({ icon: 'trend', label: 'Previsioni', action: 'p06-open' })] : []),
      E.row({ icon: 'layers', label: 'Disponibilità libera', trailing: s.status === 'unknown' ? m(null) : money(s.free), action: 'p04-go', id: 'free' }),
      E.row({ icon: 'percent', label: 'Budget residuo', statusText: b?.total !== null && b?.state && b.state !== 'ok' ? BUDGET_STATE[b.state] : '',
        detail: b?.total !== null && b ? '' : 'Non impostato', trailing: b?.total !== null && b ? money(b.rest) : '', action: 'p04-go', id: 'budget' }),
      E.row({ icon: 'shield', label: 'Riserve', detail: st.snap.autonomy?.status === 'nd' ? '' : '', trailing: money(st.reservesNonGoal), action: 'p04-go', id: 'reserves' }),
      E.row({ icon: 'trend', label: 'Obiettivi', statusText: late ? 'In ritardo' : '', detail: goals.length ? '' : 'Nessun obiettivo', trailing: money(st.goalsTotal), action: 'p04-go', id: 'goals' }),
      E.row({ icon: 'clock', label: 'Autonomia', trailing: a && a.status !== 'nd' ? `<span class="money">${months(a.emergency)} mesi</span>` : m(null), action: 'p04-go', id: 'autonomy' }), ...(st.links ?? [])])}
    ${E.primary('p04-go', 'Posso permettermelo?', { glyphName: 'scale', id: 'afford' })}` })
}

// ---------- Disponibilità libera ----------
export function freeView(st) {
  const s = st.snap.sts
  if (s.status === 'unknown') return E.page({ cls: 'planning', title: 'Disponibilità libera', back: 'p04-back', notice: st.notice ?? '', body: `${horizonSeg(st)}
    ${E.hero({ label: 'Disponibilità libera', value: m(null), context: 'Nessuna stima' })}
    ${E.note('La liquidità ammissibile non è nota: indica in Conti e Carte quali conti sono accessibili. Fidi, credito delle carte e investimenti non contano mai.')}` })
  const items = s.items.slice().sort((x, y) => x.on < y.on ? -1 : x.on > y.on ? 1 : 0)
  const endLabel = `Fino al ${E.day(s.end).replace(/ \d{4}$/, '').replace(/ (\w+)$/, (_, mo) => ' ' + MONTHS.find(x => x.startsWith(mo)))}`
  return E.page({ cls: 'planning', title: 'Disponibilità libera', back: 'p04-back', notice: st.notice ?? '', body: `${horizonSeg(st)}
    ${centre({ value: money(s.free), context: `${escape(endLabel)} · ${s.days} ${s.days === 1 ? 'giorno' : 'giorni'} · ${plain(s.daily)} al giorno${s.reliability === 'estimated' ? ' · ' + E.status('Stimata') : ''}` })}
    ${stackBar([{ label: 'Libera', minor: s.free, tone: 'f' }, { label: 'Carte', minor: s.cards, tone: 'c' }, { label: 'Impegni', minor: s.commitments, tone: 'i' }, { label: 'Riserve', minor: s.reserved, tone: 'r' }])}
    <div class="ed-rows pl-comp">
      ${E.kv('Liquidità netta', money(s.liquidity), 'bank')}
      ${E.kv('Carte da addebitare', money(-s.cards), 'accounts')}
      ${E.kv('Impegni', money(-s.commitments), 'calendar')}
      ${E.kv('Riserve da preservare', money(-s.reserved), 'shield')}</div>
    ${s.coveredByItems > 0n ? E.note(`${plain(s.coveredByItems)} di riserve coprono già ${[...new Set(s.reserves.filter(r => r.dueInHorizon && r.counted < r.accumulated).map(r => st.reserveDueLabel(r.id)).filter(Boolean))].join(', ') || 'scadenze tra gli impegni'}: non si contano due volte; l’eccedenza resta accantonata.`) : ''}
    ${s.deficit ? deficitNote(s) : verdict(true, 'Nessun deficit previsto')}
    ${reliabilityNote(s)}
    ${E.note('Liquidità netta: saldi dei conti accessibili meno movimenti in sospeso e scoperti; fidi, credito delle carte e investimenti non contano. La stima giornaliera è la cifra più alta che si può spendere ogni giorno senza scendere sotto zero' + (s.tightest ? `; il giorno più stretto è il ${shortDate(s.tightest)}` : '') + '. Il budget non si sottrae e le entrate attese non sono contate.')}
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
  const nav = monthNav(st, month)
  if (!b || (b.total === null && !b.rows.length)) return E.page({ cls: 'planning', title: 'Budget', back: 'p04-back', notice: st.notice ?? '', body: `${nav}
    ${centre({ value: m(null), context: month < cur ? 'Nessun piano per questo mese' : 'Budget non ancora impostato' })}
    ${month >= cur ? `${E.note(st.suggestTotal?.available ? `Proposta: ${plain(st.suggestTotal.minor)}, mediana delle spese di ${st.suggestTotal.values.map(v => monthName(v.month)).join(', ')} (mesi confermati).` : `Nessuna proposta: servono ${st.suggestTotal?.required ?? 3} mesi completi confermati.`, 'sparkle')}
      ${E.primary('p04-budget-edit', 'Imposta il budget', { glyphName: 'bar' })}${st.previous ? E.secondary('p04-budget-copy', `Usa il piano di ${monthName(st.previous.key)}`) : ''}` : ''}` })
  const total = b.total
  // D101: N/D only for a stated reason (days not declared), never because the month is running; differences → «Incompleto».
  const gap = b.incomplete > 0n ? ` · ${E.status('Incompleto')} ${plain(b.incomplete)} di differenze da classificare` : ''
  const pace = b.pace ? `${E.status(PACE[b.pace.state])} al giorno ${b.elapsed} di ${b.days}${gap}` : month === cur && b.paceReason ? `Ritmo N/D: ${PACE_ND[b.paceReason]}` : ''
  const pj = b.projection
  const projection = month !== cur ? '' : pj?.available
    ? E.note(`Stima di fine mese: ${plain(pj.minor)}${pj.versus === null ? '' : pj.versus > 0n ? `, ${plain(pj.versus)} oltre il budget` : `, ${plain(-pj.versus)} entro il budget`}. Speso ${plain(pj.spent)}${pj.coming > 0n ? ` + scadenze ancora da pagare ${plain(pj.coming)}` : ''} + spese variabili allo stesso ritmo dei ${pj.elapsed} giorni trascorsi (${plain(pj.extension)}). È una stima, non un dato del libro${b.incomplete > 0n ? `; incompleta: ${plain(b.incomplete)} di differenze ancora da classificare non sono incluse` : ''}.${st.pb.installmentsDue ? ' Le rate dei finanziamenti ancora da pagare questo mese non sono incluse.' : ''}`, 'calendar')
    : pj?.reason === 'days' ? `<p class="caption">Stima di fine mese dal ${pj.required}° giorno del mese.</p>` : ''
  const rowsHtml = b.rows.filter(r => r.topLevel).flatMap(r => [r, ...b.rows.filter(c => !c.topLevel && st.parentOf(c.target) === r.target)]).map(r => `
    <button class="ed-row pl-cat ${r.topLevel ? '' : 'sub'}" data-action="p04-line" data-id="${escape(r.target)}" aria-label="${escape(`${st.label(r.target)} ${r.state !== 'ok' ? BUDGET_STATE[r.state] + ' ' : ''}${plain(r.spent)} ${pct(r.shareBp).replace(' ', '')}, spesi su ${plain(r.limit)}`)}">${E.icon(st.iconOf(r.target), 24)}
      <span class="pl-cat-main"><span class="pl-cat-name">${escape(st.label(r.target))}${r.state !== 'ok' ? ' ' + E.status(BUDGET_STATE[r.state]) : ''}</span>${bar(r.shareBp, r.state === 'ok' ? '' : 'warn')}</span>
      <span class="pl-cat-fig">${money(r.spent)}<span class="caption">${pct(r.shareBp).replace(' ', '')}</span></span></button>`).join('')
  return E.page({ cls: 'planning', title: 'Budget', back: 'p04-back', notice: st.notice ?? '', aside: month >= cur && !st.closed ? E.headAction('p04-budget-edit', 'Modifica') : '', body: `${nav}
    ${total === null ? centre({ value: money(b.spent), context: 'Speso · nessun limite complessivo' })
      : centre({ value: money(b.rest < 0n ? -b.rest : b.rest), context: b.rest < 0n ? 'Oltre il budget' : month < cur ? 'Non speso' : 'Ancora da spendere' })}
    ${total !== null ? `${bar(b.shareBp, b.state === 'ok' ? 'big' : 'big warn')}<p class="pl-under"><span>${plain(b.spent)} spesi su ${plain(total)}</span><span>${pct(b.shareBp).replace(' ', '')}</span></p>` : ''}
    ${pace ? `<p class="caption pl-pace">${pace}</p>` : ''}
    ${projection}
    ${b.fromReserves > 0n ? E.note(`${plain(b.fromReserves)} delle spese del mese sono coperti da riserve: contano per intero nel budget (D-03) e non riducono la disponibilità libera.`, 'coins') : ''}
    ${E.section('Categorie', b.rows.length ? `<div class="ed-rows">${rowsHtml}</div>` : E.empty('Solo il limite complessivo', 'bar'),
      { aside: total !== null && b.unassigned !== 0n ? `<span class="caption">Non assegnato ${plain(b.unassigned)}</span>` : '' })}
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
  const more = quiet([entry.accumulated > 0n ? qbtn('p04-move', 'Libera', 'release') : '', entry.accumulated > 0n && st.snap.goals.length > 1 ? qbtn('p04-move', 'Trasferisci', 'transfer') : '',
    qbtn('p04-close', def.kind === 'goal' ? 'Chiudi l’obiettivo' : 'Chiudi la riserva')])
  const actions = `${E.primary('p04-move', 'Accantona', { id: 'allocate', glyphName: 'coins' })}${more}`
  const uses = entry.uses.filter(u => u.effective > 0n || u.status !== 'valid')
  const usesHtml = uses.length ? E.section('Spese pagate con questa riserva', E.rows(uses.map(u => E.row({ icon: 'coins', label: st.movementLabel(u.eventId),
    statusText: u.status === 'void' ? 'Annullata' : u.status === 'relink' ? 'Da ricollegare' : u.status === 'reduced' ? 'Ridotta da rimborso' : u.status === 'short' ? 'Non più coperta' : '',
    detail: `${shortDate(u.date)}${u.status === 'relink' ? ' · il movimento è stato corretto: collega la nuova versione' : ''}`, trailing: money(u.effective), action: 'p04-movement', id: u.eventId })))) : ''
  if (def.kind === 'emergency') {
    const a = st.snap.autonomy
    return E.page({ cls: 'planning', title: head, back: 'p04-back', aside: E.headAction('p04-edit', 'Modifica', g.id), notice: st.notice ?? '', body: `
      ${ring(g.coveredTenths ?? null, def.months)}
      <div class="ed-rows pl-comp plain">${E.kv('Accantonato', money(g.accumulated))}${E.kv('Spese essenziali', a?.E !== undefined && a?.E !== null ? `${money(a.E)} al mese` : m(null))}
        ${E.kv('Obiettivo', m(g.target))}${E.kv('Mancano', m(g.missing))}
        ${E.kv('Ritmo effettivo', g.rhythm === null || g.rhythm === undefined ? 'non ancora calcolabile' : `${plain(g.rhythm)} al mese`)}${E.kv('Data stimata', g.estimate ? monthTitle(g.estimate) : 'non stimabile')}</div>
      ${E.segmented('p04-em-months', [['3', '3 mesi'], ['6', '6 mesi'], ['12', '12 mesi'], ['custom', 'Altro']], id => id === (['3', '6', '12'].includes(String(def.months)) ? String(def.months) : 'custom'), 'Traguardo')}
      ${a?.status === 'nd' ? E.note('La spesa essenziale media non è disponibile: ' + AUTONOMY_ND[a.reason] + '.') : ''}
      ${actions}${usesHtml}` })
  }
  const left = def.date ? (g.monthsLeft ?? null) : null
  return E.page({ cls: 'planning goal', title: head, back: 'p04-back', aside: E.headAction('p04-edit', 'Modifica', g.id), notice: st.notice ?? '', body: `
    ${def.kind === 'goal' ? cover(g.id) : ''}
    <section class="ed-hero pl-goal"><p class="ed-figure">${money(g.accumulated)}</p><p class="ed-context">${g.target === null ? `${KIND_LABEL[def.kind]} senza traguardo${def.recurrenceId ? ' · destinata a ' + escape(st.recurrenceLabel(def.recurrenceId)) : ''}`
      : `su ${plain(g.target)}${GOAL_STATE[g.status] && !['ontrack', 'reached'].includes(g.status) ? ' · ' + E.status(GOAL_STATE[g.status]) : g.status === 'reached' ? ' · ' + E.status('Raggiunto') : ''}`}</p></section>
    ${g.target !== null ? `<div class="pl-progress">${bar(g.shareBp, 'big')}<span>${pct(g.shareBp).replace(' ', '')}</span></div>` : ''}
    ${g.target !== null ? `<div class="ed-rows pl-comp plain">${E.kv('Mancano', money(g.missing))}
      ${def.date ? E.kv('Tempo rimasto', `${left} ${left === 1 ? 'mese' : 'mesi'}`) : ''}
      ${def.kind === 'goal' && g.needed !== null ? E.kv('Da accantonare', `${money(g.needed)} al mese`) : ''}
      ${E.kv('Ritmo effettivo', g.rhythm === null ? 'servono 3 mesi di storia' : `${plain(g.rhythm)} al mese`)}
      ${E.kv('Data stimata', g.estimate ? monthTitle(g.estimate) : 'non stimabile')}${def.date && g.delay ? E.kv('Ritardo', `${g.delay} ${g.delay === 1 ? 'mese' : 'mesi'}`) : ''}</div>` : ''}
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
    ${(() => { const left = p.net - p.linked.reduce((t, u) => t + u.minor, 0n)
      return p.linked.length ? `<p class="caption">D99: le riserve insieme coprono al massimo il netto della spesa · ancora da coprire ${plain(left > 0n ? left : 0n)}</p>` : '' })()}
    ${E.field('Importo coperto €', 'p04-use-amount', p.text, 'inputmode="decimal"')}
    ${E.note('La spesa conta per intero nel budget e nelle analisi (D-03); la parte coperta riduce la riserva, non la disponibilità libera.', 'coins')}
    ${p.linked.length ? E.section('Già collegata', E.rows(p.linked.map(u => E.row({ icon: 'coins', label: u.label, detail: u.effective < u.minor ? `Collegati ${plain(u.minor)}, coperti ora ${plain(u.effective)}${u.status === 'short' ? ' (riserva insufficiente)' : ' (netto ridotto)'} · tocca per scollegare` : 'Tocca per scollegare', trailing: money(u.effective), action: 'p04-unlink', id: u.reserveId })))) : ''}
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
      ${a.V30 > 0n ? E.kv('Impegni già coperti da riserve', money(a.V30), 'coins') : ''}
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
  const unknown = A.sts.status === 'unknown'
  const goal = r.reserveId ? { before: B.goals.find(g => g.id === r.reserveId), after: A.goals.find(g => g.id === r.reserveId) } : null
  const line = p.categoryId ? { before: B.budget?.rows.find(x => x.target === p.categoryId || st.parentOf(p.categoryId) === x.target), after: A.budget?.rows.find(x => x.target === p.categoryId || st.parentOf(p.categoryId) === x.target) } : null
  const bd = B.sts.daily ?? 0n, ad = A.sts.daily ?? 0n, scale = bd > ad ? bd : ad
  const share = v => scale > 0n ? Number(v * 10000n / scale) : 0
  const cmp = unknown ? '' : `<div class="pl-cmp"><p><span>Prima</span>${money(bd)}</p>${bar(share(bd), 'mid')}<p><span>Dopo</span>${money(ad)}</p>${bar(share(ad), 'mid')}</div>`
  const budgetRow = B.budget?.total !== null && B.budget ? E.row({ icon: 'percent', label: 'Budget residuo', trailing: money(A.budget.rest), action: 'p04-go', id: 'budget' }) : ''
  return E.page({ cls: 'planning', title: 'Simulazione', back: 'p04-back', notice: st.notice ?? '', body: `
    <p class="pl-buy"><svg class="glyph accent" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/></svg><span>Acquisto di ${escape(plain(r.amount ?? p.minor))}</span></p>
    ${centre({ value: unknown ? m(null) : money(ad), context: 'Al giorno dopo l’acquisto' })}
    ${cmp}
    ${E.rows([E.row({ icon: 'layers', label: 'Disponibilità libera', trailing: unknown ? m(null) : money(A.sts.free), action: 'p04-go', id: 'free' }), budgetRow].filter(Boolean))}
    ${unknown ? E.note('Liquidità ammissibile N/D: nessuna valutazione.') : A.sts.deficit ? deficitNote(A.sts) : verdict(true, 'Nessun deficit previsto')}
    ${r.used > 0n ? E.note(`Coperti dalla riserva: ${plain(r.used)}. Impatto aggiuntivo sulla disponibilità libera: ${plain(B.sts.free - A.sts.free)}${B.sts.free - A.sts.free > r.extra ? ' (la riserva copriva anche una scadenza che resta da pagare)' : ''}.`, 'coins') : ''}
    ${goal?.after && goal.before.estimate !== goal.after.estimate ? E.note(`${goal.before.def.label}: data stimata da ${goal.before.estimate ? monthTitle(goal.before.estimate) : 'non stimabile'} a ${goal.after.estimate ? monthTitle(goal.after.estimate) : 'non stimabile'}.`, 'trend') : ''}
    ${p.categoryId && !line?.before && B.budget?.total !== null && B.budget ? E.note(`${st.label(p.categoryId)} non ha un limite proprio: la spesa incide sul budget complessivo.`) : ''}
    ${E.section('Prima e dopo', `<div class="pl-ba" role="table" aria-label="Prima e dopo"><p class="h">${untilLine(A.sts)}</p><p class="h">Prima</p><p class="h">Dopo</p><p class="h"></p>
      ${row('Disponibilità libera', B.sts.free ?? null, A.sts.free ?? null)}
      ${row('Stima giornaliera', B.sts.daily ?? null, A.sts.daily ?? null)}
      ${B.budget?.total !== null && B.budget ? row('Budget complessivo', B.budget.rest, A.budget.rest) : ''}
      ${line?.before ? row('Budget ' + st.label(line.before.target), line.before.rest, line.after.rest) : ''}
      ${B.autonomy?.status !== 'nd' && B.autonomy ? row('Autonomia libera (mesi)', B.autonomy.free, A.autonomy.free, 'months') + row('In emergenza (mesi)', B.autonomy.emergency, A.autonomy.emergency, 'months') : ''}
      ${goal?.before ? row(goal.before.def.label, goal.before.accumulated, goal.after.accumulated) : ''}</div>`)}
    <p class="pl-nothing">Nessun movimento registrato.</p>
    ${st.compare ? E.secondary('plan-pay', 'Confronta: subito, 3 rate, finanziamento', String(r.amount ?? p.minor)) : ''}
    ${E.primary('p04-afford-again', 'Modifica simulazione', { glyphName: 'scale' })}` })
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
.planning .pl-centre { text-align: center; }
.planning .pl-centre .ed-figure { font-size: clamp(44px, 13vw, 56px); font-weight: 200; letter-spacing: -0.01em; }
.planning .pl-centre .ed-context { justify-content: center; }
.pl-chart { position: relative; margin: var(--s5) 0 var(--s2); padding-left: 52px; }
.pl-chart svg { width: 100%; height: 150px; display: block; overflow: visible; }
.pl-chart line { stroke: var(--line); stroke-dasharray: 2 4; vector-effect: non-scaling-stroke; }
.pl-chart line.zero { stroke: var(--divider); stroke-dasharray: none; }
.pl-chart-y { position: absolute; left: 0; top: 0; width: 50px; height: 150px; }
.pl-chart-y span { position: absolute; right: 6px; transform: translateY(-50%); font-size: 10px; color: var(--faint); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pl-chart-end { position: absolute; right: -4px; width: 8px; height: 8px; margin-top: -4px; border: 1.4px solid var(--gold); border-radius: 50%; background: var(--obsidian); }
.pl-chart .ed-axis { margin-top: 4px; }
.pl-stack { display: flex; gap: 2px; height: 10px; margin: var(--s5) 0 var(--s2); border-radius: 6px; overflow: hidden; }
.pl-stack i { display: block; min-width: 3px; }
.pl-stack .f { background: #E6D3AE; } .pl-stack .c { background: #A88F66; } .pl-stack .i { background: #6E604B; } .pl-stack .r { background: #3A352E; }
.pl-ring { position: relative; width: min(64vw, 248px); margin: var(--s4) auto var(--s2); }
.pl-ring svg { width: 100%; display: block; }
.pl-ring .t line { stroke: var(--muted); stroke-width: 1.2; }
.pl-ring .track { fill: none; stroke: #FFFFFF26; stroke-width: 1.2; }
.pl-ring .arc { fill: none; stroke: var(--gold); stroke-width: 4; stroke-linecap: round; }
.pl-ring > p { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; gap: 4px; }
.pl-ring .ed-figure { font-size: clamp(36px, 11vw, 48px); font-weight: 200; color: var(--money); }
.pl-cover { margin: var(--s2) calc(-1 * var(--gutter)) 0; height: 172px; overflow: hidden; }
.pl-cover svg { width: 100%; height: 100%; display: block; }
.pl-goal { margin-top: var(--s4); }
.pl-goal .ed-figure { font-size: clamp(40px, 12vw, 52px); font-weight: 200; }
.pl-progress { display: flex; align-items: center; gap: var(--s4); margin-top: var(--s3); }
.pl-progress .pl-bar { flex: 1; margin-top: 0; }
.pl-progress span { color: var(--ivory); font-size: var(--t-label); font-variant-numeric: tabular-nums; }
.pl-bar.big, .pl-bar.mid { height: 14px; border-radius: 7px; background: #FFFFFF14; }
.pl-bar.mid { height: 10px; border-radius: 5px; margin-top: 4px; }
.pl-bar.big > i, .pl-bar.mid > i { border-radius: 7px; }
.pl-under { display: flex; justify-content: space-between; margin-top: var(--s3); color: var(--ivory); font-size: var(--t-label); font-variant-numeric: tabular-nums; }
.pl-pace { margin-top: var(--s2); }
.pl-month { display: flex; align-items: center; justify-content: center; gap: var(--s5); margin-top: var(--s2); }
.pl-month h2 { font-size: var(--t-heading); font-weight: 400; color: var(--ivory); min-width: 120px; text-align: center; }
.pl-cat { display: grid; grid-template-columns: 32px 1fr auto; gap: var(--s4); align-items: center; width: 100%; padding: var(--s3) 0; }
.pl-cat.sub { padding-left: var(--s5); grid-template-columns: 28px 1fr auto; }
.pl-cat-main { display: grid; gap: 8px; min-width: 0; }
.pl-cat-name { color: var(--ivory); font-size: var(--t-body); display: flex; gap: 8px; align-items: center; }
.pl-cat .pl-bar { height: 6px; border-radius: 3px; margin-top: 0; background: #FFFFFF14; }
.pl-cat .pl-bar > i { border-radius: 3px; }
.pl-cat-fig { display: grid; justify-items: end; gap: 6px; }
.pl-cat-fig .caption { color: var(--ivory); }
.pl-comp.plain .ed-kv:last-child { border-top: 0; padding-top: 0; }
.pl-quiet { display: flex; justify-content: center; gap: var(--s5); margin-top: var(--s3); }
.pl-quiet .text-button { color: var(--muted); min-height: var(--target); }
.pl-verdict { display: flex; gap: var(--s3); align-items: center; margin-top: var(--s4); padding: var(--s3) 0; border-top: 1px solid var(--line); font-size: var(--t-body); }
.pl-verdict.ok { color: var(--sage); } .pl-verdict.alert { color: var(--warn); }
.pl-verdict .glyph { stroke: currentColor; }
.pl-buy { display: flex; gap: var(--s3); align-items: center; justify-content: center; margin-top: var(--s4); color: var(--ivory); font-size: var(--t-heading); }
.pl-cmp { margin-top: var(--s4); display: grid; gap: 6px; }
.pl-cmp p { display: flex; justify-content: space-between; margin-top: var(--s2); color: var(--ivory); font-size: var(--t-body); }
.pl-cmp p .money { font-size: var(--t-body); }
.pl-nothing { text-align: center; color: var(--muted); font-size: var(--t-body); margin: var(--s5) 0 var(--s2); }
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
