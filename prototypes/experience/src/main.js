// Wealth OS — Experience prototype (Mandate 001, Workstreams G, H, I). Synthetic data, isolated from any real book.
// The ledger is the real V5 engine (in memory); the page keeps a backup of the demo book in this browser only.
import { createEngine } from '../../../engine/application/engine.js'
import { memoryStore } from '../../../engine/persistence/memory.js'
import { duplicateRisk, expectedRecurring, frequentCategories, repeatLast, suggest } from '../../../engine/experimental/quick-entry.js'
import { QUALITY, metric, monthFigures } from '../../../engine/experimental/metric-quality.js'
import { classifyUnexplained, monthMetrics, SUSPENSE } from '../../../engine/experimental/reconciliation2.js'
import { liquidityBreakdown, probableDuplicates } from '../../../engine/experimental/card-matching.js'
import { CATEGORIES, METHODS, movementOf, seedBook } from './seed.js'

const KEY = 'wealth-os-experience-v1'
const $ = selector => document.querySelector(selector)
const app = $('#app')
const zone = 'Europe/Rome'
const parts = () => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date()).map(p => [p.type, p.value]))
function now() {
  const p = parts()
  const date = `${p.year}-${p.month}-${p.day}`
  return { date, hour: Number(p.hour), weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: new Date().toISOString() }
}
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
function money(minor, { sign = false } = {}) {
  const value = BigInt(minor)
  const abs = value < 0n ? -value : value
  const units = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const cents = (abs % 100n).toString().padStart(2, '0')
  const prefix = value < 0n ? '−' : sign && value > 0n ? '+' : ''
  return `<span class="num">${prefix}${units}<small>,${cents} €</small></span>`
}
const plain = minor => { const v = Number(BigInt(minor)) / 100; return v.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €' }
const longDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const badge = quality => `<span class="badge q-${quality}" title="${escape(QUALITY[quality].meaning)}">${QUALITY[quality].label}</span>`
const ICON = {
  home: '<path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z"/>',
  accounts: '<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M3.5 10h17"/>',
  wealth: '<path d="M4 19V9m5.3 10V5m5.4 14v-7M20 19v-4"/>',
  more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="M14.5 6 8.5 12l6 6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', repeat: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15m0 5v-5h5"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.3"/>', calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'
}
const icon = (name, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`

let engine, state = { tab: 'home', index: [], holds: {}, timings: [], dismissed: [], privacy: false, sheet: null }
const holdLabel = id => state.holds[id]?.label ?? 'Preautorizzazione'
// The engine does not store when a hold was created yet; the prototype keeps it beside the book.
const withDates = view => ({ ...view, holds: view.holds.map(h => ({ ...h, createdOn: state.holds[h.id]?.createdOn })) })

function persist() {
  return engine.exportBackup().then(backup => {
    try { localStorage.setItem(KEY, JSON.stringify({ version: 1, backup, index: state.index, holds: state.holds, timings: state.timings, dismissed: state.dismissed })) } catch { /* private mode */ }
  })
}
async function boot() {
  app.innerHTML = `<div class="boot"><p class="mark">Wealth OS</p><p id="boot">Preparo il libro dimostrativo…</p></div>`
  engine = createEngine(memoryStore(), { accountsEnabled: true })
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { saved = null }
  if (saved?.version === 1) {
    try {
      const p = await engine.previewRestore(saved.backup)
      const staged = await engine.stageRestore({ raw: saved.backup, bookId: 'demo-restored', expected: p.expected, confirmation: p.confirmation })
      await engine.activate('demo-restored', p.expected, staged.checksum)
      Object.assign(state, { index: saved.index, holds: saved.holds ?? {}, timings: saved.timings ?? [], dismissed: saved.dismissed ?? [] })
    } catch { saved = null; engine = createEngine(memoryStore(), { accountsEnabled: true }) }
  }
  if (!saved) {
    const seeded = await seedBook(engine, now().date, n => { const el = $('#boot'); if (el) el.textContent = `Registro i movimenti dimostrativi… ${n}` })
    Object.assign(state, { index: seeded.index, holds: seeded.holds })
    await persist()
  }
  render()
}

// ---------- Data for the Home: every figure carries its quality (D25) ----------
async function homeData() {
  const t = now()
  const [{ totals }, view] = await Promise.all([engine.query(), engine.accountsView()])
  const recentCard = state.index.filter(i => !i.reversed && !i.linkedHold && METHODS[i.method].cardId && i.date >= shiftDate(t.date, -10))
    .map(i => ({ id: i.id, cardId: METHODS[i.method].cardId, minor: i.minor, date: i.date, holdId: null }))
  const duplicates = probableDuplicates(withDates(view), recentCard, t.at).filter(d => !state.dismissed.includes(d.holdId))
  const prudent = liquidityBreakdown(view, [])
  const estimated = liquidityBreakdown(view, duplicates)
  const month = await monthMetrics(engine, t.date.slice(0, 7))
  const figures = monthFigures({ income: month.income, expenses: month.expenses, unexplained: month.unexplained, fullMonths: 2 })
  const suspenseEvents = new Set((await engine.accountHistory(SUSPENSE.id)).map(e => e.id))
  const reversed = new Set(view.reconciliations.filter(r => r.decision === 'reversed').map(r => r.originalId))
  const differences = view.reconciliations.filter(r => r.decision === 'adjusted' && suspenseEvents.has(r.eventId) && !reversed.has(r.id))
  const accountsById = Object.fromEntries(view.cash.map(a => [a.id, a]))
  return {
    t, view, duplicates, differences, accountsById,
    netWorth: metric({ id: 'net-worth', label: 'Patrimonio netto', value: totals.netWorth, quality: 'verified', sources: ['Libro contabile'] }),
    cash: metric({ id: 'cash', label: 'Liquidità contabile', value: totals.cash, quality: 'verified', sources: ['Conti e contanti'] }),
    debts: metric({ id: 'debts', label: 'Debiti', value: totals.liabilities, quality: 'verified', sources: ['Carte di credito'] }),
    prudent: metric({ id: 'prudent', label: 'Disponibilità prudenziale', value: prudent.availableOwn, quality: 'verified',
      sources: ['Saldi dei conti disponibili', 'Preautorizzazioni aperte'] }),
    estimated: duplicates.length ? metric({ id: 'estimated', label: 'Dopo gli abbinamenti suggeriti', value: estimated.availableOwn,
      quality: 'estimate', sources: ['Abbinamenti non ancora confermati'] }) : null,
    committed: prudent.committed, overdraft: prudent.overdraftUsable, cardCredit: prudent.cardCreditAvailable, figures, month,
    upcoming: expectedRecurring(state.index.filter(i => !i.reversed), t, 21)
  }
}
const shiftDate = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

// ---------- Views ----------
function nav() {
  const item = (tab, name, label) => `<button class="tab ${state.tab === tab ? 'on' : ''}" data-tab="${tab}" aria-label="${label}">${icon(name)}<span>${label}</span></button>`
  return `<nav class="bar">${item('home', 'home', 'Home')}${item('accounts', 'accounts', 'Conti')}
    <button class="plus" data-action="quick" aria-label="Nuovo movimento">${icon('plus', 26)}</button>
    ${item('wealth', 'wealth', 'Patrimonio')}${item('more', 'more', 'Altro')}</nav>`
}
async function render() {
  if (state.sheet) { app.innerHTML = await sheetView(); return }
  const view = state.tab === 'home' ? await homeView() : state.tab === 'accounts' ? await accountsView() :
    state.tab === 'wealth' ? await wealthView() : moreView()
  app.innerHTML = state.sheet ? await sheetView()
    : `<main class="${state.privacy ? 'private' : ''}">${view}<p class="demo-note">Prototipo con dati sintetici · nessun dato reale</p></main>${nav()}`
}

async function homeView() {
  const d = await homeData()
  const f = d.figures
  const flow = m => `<div class="flow"><p class="label">${m.label} ${badge(m.quality)}</p><p class="mid">${money(m.value)}</p>
    ${m.gap ? `<p class="gap">${plain(m.gap)} da classificare</p>` : ''}</div>`
  const na = m => `<div class="na"><p class="label">${m.label} ${badge(m.quality)}</p><p class="why">${escape(m.limitation)}</p></div>`
  const attention = [
    ...d.differences.map(r => `<button class="task" data-action="difference" data-id="${escape(r.id)}">${icon('alert', 20)}
      <span><b>Differenza di ${plain(r.evidence.delta.replace('-', ''))}</b> sul ${escape(d.accountsById[r.accountId]?.label ?? r.accountId)}
      <em>Estratto del ${shortDate(r.date)} · da classificare</em></span><i>›</i></button>`),
    ...d.duplicates.map(dup => { const h = d.view.holds.find(x => x.id === dup.holdId)
      const paid = state.index.find(i => i.id === dup.movementId)
      return `<button class="task" data-action="hold" data-id="${escape(dup.holdId)}">${icon('alert', 20)}
      <span><b>Preautorizzazione ${escape(holdLabel(dup.holdId))} ${plain(h.remaining)}</b>
      <em>Forse già pagata: ${escape(paid?.merchant ?? '')} ${paid ? plain(paid.minor) : ''} il ${paid ? shortDate(paid.date) : ''}</em></span><i>›</i></button>` }),
    ...d.view.holds.filter(h => ['open', 'partial'].includes(h.effectiveState) && !d.duplicates.some(x => x.holdId === h.id)).map(h => {
      const days = Math.max(0, Math.ceil((Date.parse(h.expiresAt) - Date.now()) / 86400000))
      return `<div class="task quiet">${icon('calendar', 20)}<span><b>${escape(holdLabel(h.id))} ${plain(h.remaining)} impegnati</b>
      <em>Scade tra ${days} ${days === 1 ? 'giorno' : 'giorni'} · già esclusi dalla disponibilità</em></span></div>` })
  ]
  const recent = state.index.filter(i => !i.reversed).sort((a, b) => (a.date + a.at) < (b.date + b.at) ? -1 : 1).slice(-6).reverse()
  return `<header class="top"><p class="date">${escape(longDate(d.t.date))}</p>
      <button class="ghost" data-action="privacy" aria-label="${state.privacy ? 'Mostra gli importi' : 'Nascondi gli importi'}">${icon('eye', 20)}</button></header>
    <section class="hero">
      <p class="label">${d.netWorth.label} ${badge('verified')}</p>
      <p class="big">${money(d.netWorth.value)}</p>
      <div class="split"><p><span class="label">Liquidità</span>${money(d.cash.value)}</p><p><span class="label">Debiti</span>${money(d.debts.value)}</p></div>
    </section>
    <section class="panel">
      <h2>Quanto puoi usare</h2>
      <p class="label">${d.prudent.label} ${badge('verified')}</p>
      <p class="mid gold">${money(d.prudent.value)}</p>
      <p class="hint">Saldo dei conti disponibili meno ${plain(d.committed)} di preautorizzazioni aperte. Il conto deposito vincolato è escluso.</p>
      ${d.estimated ? `<div class="alt"><p class="label">${d.estimated.label} ${badge('estimate')}</p><p class="small-num">${money(d.estimated.value)}</p>
        <p class="hint">Se confermi ${d.duplicates.length === 1 ? 'l’abbinamento suggerito' : 'gli abbinamenti suggeriti'} qui sotto.</p></div>` : ''}
      <div class="credit"><p><span class="label">Fido utilizzabile</span>${money(d.overdraft)}</p><p><span class="label">Credito carte</span>${money(d.cardCredit)}</p></div>
      <p class="hint">Fido e credito sono debiti possibili, non denaro tuo: non entrano nel patrimonio.</p>
    </section>
    <section class="panel">
      <h2>${escape(new Date(d.t.date + 'T12:00:00Z').toLocaleDateString('it-IT', { month: 'long', timeZone: 'UTC' }).replace(/^./, c => c.toUpperCase()))}</h2>
      <div class="flows">${flow(f.income)}${flow(f.expenses)}</div>
      <div class="nas">${f.savingsRate.value === null ? na(f.savingsRate) : `<div class="flow"><p class="label">${f.savingsRate.label} ${badge(f.savingsRate.quality)}</p><p class="mid">${f.savingsRate.value.replace('.', ',')}%</p></div>`}${na(f.freedomClock)}</div>
    </section>
    ${attention.length ? `<section class="panel"><h2>Da verificare <span class="count">${attention.length}</span></h2>${attention.join('')}</section>` : ''}
    <section class="panel"><h2>Prossimi giorni</h2>
      ${d.upcoming.length ? d.upcoming.map(u => `<div class="row"><span class="when">${shortDate(u.date)}</span><span class="what">${escape(u.merchant)}<em>${escape(u.reason)}</em></span><span class="amt">${money('-' + u.minor)}</span></div>`).join('')
        : '<p class="hint">Nessuna spesa ricorrente prevista nei prossimi 21 giorni.</p>'}
      <p class="hint">${badge('estimate')} previsto dallo storico: ricorrenze riconosciute, non ancora confermate.</p>
    </section>
    <section class="panel"><h2>Ultimi movimenti</h2>${recent.map(rowOf).join('')}</section>`
}
const rowOf = i => `<div class="row"><span class="when">${shortDate(i.date)}</span><span class="what">${escape(i.merchant)}<em>${escape(CATEGORIES[i.categoryId] ?? '')} · ${escape(METHODS[i.method].label)}</em></span><span class="amt">${money('-' + i.minor)}</span></div>`

async function accountsView() {
  const view = await engine.accountsView()
  return `<header class="top"><h1>Conti</h1></header>
    <p class="hint pad">La schermata Conti approvata resta il riferimento e non è modificata da questo prototipo. Qui solo una vista di consultazione.</p>
    <section class="panel">${view.cash.map(a => `<div class="row"><span class="what">${escape(a.label)}<em>${escape(a.profile?.type ?? '')}${a.committed !== '0' ? ' · impegnati ' + plain(a.committed) : ''}</em></span><span class="amt">${money(a.booked)}</span></div>`).join('')}</section>
    <section class="panel"><h2>Carte</h2>${view.contracts.map(c => `<div class="row"><span class="what">${escape(c.label)}<em>${c.estimatedLimit !== null ? 'credito disponibile ' + plain(c.estimatedLimit) : 'addebito sul conto'}</em></span><span class="amt">${c.due ? money('-' + c.due) : ''}</span></div>`).join('')}</section>`
}

async function wealthView() {
  const { totals } = await engine.query()
  return `<header class="top"><h1>Patrimonio</h1></header>
    <section class="hero"><p class="label">Patrimonio netto ${badge('verified')}</p><p class="big">${money(totals.netWorth)}</p>
      <div class="split"><p><span class="label">Attività</span>${money(totals.assets)}</p><p><span class="label">Passività</span>${money(totals.liabilities)}</p></div></section>
    <section class="panel"><h2>Investimenti, immobili, mutui</h2><div class="na"><p class="label">Composizione ${badge('unavailable')}</p><p class="why">Arriva con la Phase 05: oggi il patrimonio comprende solo conti, contanti e carte.</p></div></section>`
}

function moreView() {
  const median = state.timings.length ? [...state.timings].sort((a, b) => a - b)[Math.floor(state.timings.length / 2)] : null
  return `<header class="top"><h1>Altro</h1></header>
    <section class="panel"><h2>Quick Entry</h2>
      <div class="split"><p><span class="label">Registrazioni misurate</span><span class="num">${state.timings.length}</span></p>
      <p><span class="label">Tempo mediano</span><span class="num">${median === null ? 'N/D' : (median / 1000).toFixed(1).replace('.', ',') + '<small> s</small>'}</span></p></div>
      <p class="hint">Dall’apertura del tastierino alla conferma. Obiettivo indicativo: 3 secondi per una spesa abituale.</p></section>
    <section class="panel"><h2>Come leggere i numeri</h2>${Object.entries(QUALITY).map(([q, v]) => `<div class="legend">${badge(q)}<span>${escape(v.meaning)}</span></div>`).join('')}</section>
    <section class="panel"><h2>Dati dimostrativi</h2><p class="hint">Tutto è sintetico e resta solo in questo browser. Il libro usa il vero motore contabile V5.</p>
      <button class="wide secondary" data-action="reset">Ricrea i dati dimostrativi</button></section>`
}

// ---------- Sheets ----------
async function sheetView() {
  const s = state.sheet
  if (s.kind === 'quick') return quickSheet(s)
  if (s.kind === 'done') return doneSheet(s)
  if (s.kind === 'difference') return differenceSheet(s)
  if (s.kind === 'hold') return holdSheet(s)
  return ''
}
function openQuick() {
  const t = now()
  state.sheet = { kind: 'quick', id: 'qe-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), opened: performance.now(),
    digits: '', merchant: '', categoryId: null, method: 'debit', warning: null, busy: false, suggestions: suggest(state.index.filter(i => !i.reversed), t), t }
  render()
}
const draftMinor = s => s.digits ? String(Number(s.digits)) : '0'
function quickSheet(s) {
  const minor = draftMinor(s)
  const history = state.index.filter(i => !i.reversed)
  const cats = frequentCategories(history, s.t)
  const allCats = [...cats, ...Object.keys(CATEGORIES).filter(c => !cats.includes(c))]
  const last = repeatLast(history)
  const ready = minor !== '0' && s.categoryId && s.merchant.trim()
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del']
  return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Nuova spesa">
    <header class="sheet-top"><button class="ghost" data-action="close" aria-label="Chiudi">${icon('close')}</button><p>Nuova spesa</p>
      ${last ? `<button class="chip small" data-action="repeat">${icon('repeat', 16)} Ripeti ultima</button>` : '<span></span>'}</header>
    <p class="amount ${minor === '0' ? 'empty' : ''}" aria-live="polite">${money(minor)}</p>
    <input class="merchant" data-field="merchant" value="${escape(s.merchant)}" placeholder="Esercente" autocomplete="off" aria-label="Esercente">
    <div class="sugs">${s.suggestions.map((g, i) => `<button class="sug ${s.merchant === g.merchant ? 'on' : ''}" data-action="suggestion" data-i="${i}">
      <b>${escape(g.merchant)}</b><span>${plain(g.prefill.minor)} · ${escape(METHODS[g.prefill.method].label)}</span><em>${escape(g.reasons[0])}${g.reasons[1]?.startsWith('di solito') ? ' · ' + escape(g.reasons[1]) : ''}</em></button>`).join('')}</div>
    <div class="chips" role="radiogroup" aria-label="Pagamento">${Object.entries(METHODS).map(([id, m]) => `<button class="chip ${s.method === id ? 'on' : ''}" role="radio" aria-checked="${s.method === id}" data-action="method" data-id="${id}">${m.label}${m.detail ? ` <small>${m.detail}</small>` : ''}</button>`).join('')}</div>
    <div class="chips" role="radiogroup" aria-label="Categoria">${allCats.map(id => `<button class="chip ${s.categoryId === id ? 'on' : ''}" role="radio" aria-checked="${s.categoryId === id}" data-action="category" data-id="${id}">${CATEGORIES[id]}</button>`).join('')}</div>
    ${s.warning ? `<p class="warn">${icon('alert', 18)} Hai registrato la stessa spesa ${s.warning.seconds} secondi fa. Tocca di nuovo per registrarla comunque.</p>` : ''}
    <div class="keys">${keys.map(k => `<button class="key" data-key="${k}" aria-label="${k === 'del' ? 'Cancella' : k}">${k === 'del' ? '⌫' : k}</button>`).join('')}</div>
    <button class="wide primary" data-action="confirm" ${ready && !s.busy ? '' : 'disabled'}>${ready ? `Registra ${plain(minor)}` : 'Importo, esercente e categoria'}</button>
  </div>`
}
function doneSheet(s) {
  return `<div class="sheet done" role="dialog" aria-modal="true" aria-label="Spesa registrata">
    <div class="ok">${icon('check', 34)}</div><p class="done-title">Registrata</p>
    <p class="big">${money(s.item.minor)}</p><p class="done-sub">${escape(s.item.merchant)} · ${escape(CATEGORIES[s.item.categoryId])} · ${escape(METHODS[s.item.method].label)}</p>
    <p class="hint center">in ${(s.ms / 1000).toFixed(1).replace('.', ',')} secondi · nel libro contabile come movimento definitivo</p>
    <div class="pair"><button class="wide secondary" data-action="undo">Annulla</button><button class="wide primary" data-action="close">Fatto</button></div></div>`
}
function differenceSheet(s) {
  const r = s.row
  const delta = BigInt(r.evidence.delta)
  return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Differenza da classificare">
    <header class="sheet-top"><button class="ghost" data-action="close" aria-label="Chiudi">${icon('close')}</button><p>Verifica saldo</p><span></span></header>
    <p class="big center">${money((delta < 0n ? -delta : delta).toString())}</p>
    <p class="done-sub">In banca risultano ${delta < 0n ? 'meno' : 'più'} soldi che nel libro, all’estratto del ${shortDate(r.date)}. Il saldo è già allineato; resta da capire perché.</p>
    ${delta < 0n ? `<p class="label pad">Era una spesa dimenticata? Scegli la categoria</p>
      <div class="chips">${Object.entries(CATEGORIES).map(([id, label]) => `<button class="chip ${s.categoryId === id ? 'on' : ''}" data-action="category" data-id="${id}">${label}</button>`).join('')}</div>
      <button class="wide primary" data-action="classify" data-choice="missing-expense" ${s.categoryId && !s.busy ? '' : 'disabled'}>Registra come spesa di ${escape(s.categoryId ? CATEGORIES[s.categoryId] : '…')}</button>` : ''}
    <button class="wide secondary" data-action="classify" data-choice="opening" ${s.busy ? 'disabled' : ''}>Il saldo iniziale era sbagliato</button>
    <button class="wide ghost-btn" data-action="close">Non lo so ancora</button>
    <p class="hint center">La rettifica già registrata viene stornata e sostituita: la liquidità non cambia di nuovo e lo storico resta completo.</p>
  </div>`
}
function holdSheet(s) {
  return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Preautorizzazione">
    <header class="sheet-top"><button class="ghost" data-action="close" aria-label="Chiudi">${icon('close')}</button><p>Preautorizzazione</p><span></span></header>
    <p class="big center">${money(s.hold.remaining)}</p>
    <p class="done-sub">${escape(holdLabel(s.hold.id))} · carta di debito. Hai già registrato ${escape(s.paid?.merchant ?? '')} ${s.paid ? plain(s.paid.minor) : ''} il ${s.paid ? shortDate(s.paid.date) : ''}: probabilmente è la stessa operazione.</p>
    <p class="hint pad">Liberare l’importo non registra una nuova spesa: toglie solo la somma impegnata. Nulla viene liberato senza la tua conferma.</p>
    <button class="wide primary" data-action="release" ${s.busy ? 'disabled' : ''}>Sì, è la stessa: libera ${plain(s.hold.remaining)}</button>
    <button class="wide secondary" data-action="keep-hold">No, sono operazioni diverse</button>
  </div>`
}

// ---------- Actions ----------
async function confirmQuick() {
  const s = state.sheet
  if (s.busy) return
  const t = now()
  const minor = draftMinor(s)
  const draft = { merchant: s.merchant.trim(), minor, method: s.method }
  const risk = duplicateRisk(state.index.filter(i => !i.reversed), draft, t)
  if (risk && !s.warning) { s.warning = { ...risk, at: performance.now() }; return render() }
  if (s.warning && performance.now() - s.warning.at < 600) return // a double tap is not a second decision
  s.busy = true; render()
  const ms = Math.round(performance.now() - s.opened)
  // One id per sheet: if the tap arrives twice, the engine returns the stored result instead of a second movement.
  await engine.dispatch({ id: s.id, action: 'money.record', movement: movementOf(s.method, { type: 'expense', date: t.date,
    categoryId: s.categoryId, minor, reason: draft.merchant }) }, await engine.context())
  const item = { id: s.id, merchant: draft.merchant, categoryId: s.categoryId, method: s.method, minor, date: t.date, hour: t.hour, weekday: t.weekday, at: t.at }
  if (!state.index.some(i => i.id === s.id)) state.index.push(item)
  state.timings.push(ms)
  state.sheet = { kind: 'done', item, ms }
  await persist(); render()
}
async function undo() {
  const { item } = state.sheet
  await engine.dispatch({ id: 'undo-' + item.id, action: 'money.reverse', originalId: item.id, date: item.date,
    reason: 'Annullata subito dopo l’inserimento' }, await engine.context())
  item.reversed = true
  const stored = state.index.find(i => i.id === item.id); if (stored) stored.reversed = true
  state.timings.pop()
  state.sheet = null; await persist(); render()
}

app.addEventListener('click', async event => {
  const el = event.target.closest('[data-action],[data-tab],[data-key]')
  if (!el) return
  const s = state.sheet
  try {
    if (el.dataset.tab) { state.tab = el.dataset.tab; state.sheet = null; return render() }
    if (el.dataset.key && s?.kind === 'quick') {
      const k = el.dataset.key
      s.digits = k === 'del' ? s.digits.slice(0, -1) : (s.digits + k).replace(/^0+/, '').slice(0, 8)
      s.warning = null; return render()
    }
    const action = el.dataset.action
    if (action === 'quick') return openQuick()
    if (action === 'close' || action === 'keep-hold') {
      if (action === 'keep-hold') { state.dismissed.push(s.hold.id); await persist() }
      state.sheet = null; return render()
    }
    if (action === 'privacy') { state.privacy = !state.privacy; return render() }
    if (action === 'suggestion') {
      const g = s.suggestions[Number(el.dataset.i)]
      Object.assign(s, { merchant: g.merchant, digits: g.prefill.minor, categoryId: g.prefill.categoryId, method: g.prefill.method, warning: null })
      return render()
    }
    if (action === 'repeat') { const l = repeatLast(state.index.filter(i => !i.reversed)); Object.assign(s, { merchant: l.merchant, digits: l.minor, categoryId: l.categoryId, method: l.method, warning: null }); return render() }
    if (action === 'method') { s.method = el.dataset.id; s.warning = null; return render() }
    if (action === 'category') { s.categoryId = el.dataset.id; return render() }
    if (action === 'confirm') return confirmQuick()
    if (action === 'undo') return undo()
    if (action === 'reset') { try { localStorage.removeItem(KEY) } catch {} ; state = { ...state, tab: 'home', index: [], holds: {}, timings: [], dismissed: [], sheet: null }; return boot() }
    if (action === 'difference') {
      const view = await engine.accountsView()
      state.sheet = { kind: 'difference', row: view.reconciliations.find(r => r.id === el.dataset.id), categoryId: null }; return render()
    }
    if (action === 'classify') {
      s.busy = true; render()
      await classifyUnexplained(engine, { key: 'classify-' + s.row.id, reconciliationId: s.row.id, observation: s.row.observation,
        choice: el.dataset.choice, date: s.row.date, categoryId: s.categoryId })
      if (el.dataset.choice === 'missing-expense') {
        const t = now()
        state.index.push({ id: 'classify-' + s.row.id + ':movement', merchant: 'Spesa rilevata in verifica', categoryId: s.categoryId, method: 'bank',
          minor: s.row.evidence.delta.replace('-', ''), date: s.row.date, hour: t.hour, weekday: t.weekday, at: t.at })
      }
      state.sheet = null; await persist(); return render()
    }
    if (action === 'hold') {
      const view = await engine.accountsView()
      const t = now()
      const recentCard = state.index.filter(i => !i.reversed && !i.linkedHold && METHODS[i.method].cardId).map(i => ({ id: i.id, cardId: METHODS[i.method].cardId, minor: i.minor, date: i.date, holdId: null }))
      const dup = probableDuplicates(withDates(view), recentCard, t.at).find(d => d.holdId === el.dataset.id)
      state.sheet = { kind: 'hold', hold: view.holds.find(h => h.id === el.dataset.id), paid: state.index.find(i => i.id === dup?.movementId) }; return render()
    }
    if (action === 'release') {
      s.busy = true; render()
      await engine.dispatch({ id: 'release-' + s.hold.id, action: 'hold.release', holdId: s.hold.id }, await engine.context())
      // The confirmed pairing is remembered, so the same purchase is never proposed again for another hold.
      const paid = s.paid && state.index.find(i => i.id === s.paid.id); if (paid) paid.linkedHold = s.hold.id
      state.sheet = null; await persist(); return render()
    }
  } catch (error) {
    if (state.sheet) state.sheet.busy = false
    alertBox(error.code ?? error.message)
  }
})
app.addEventListener('input', event => {
  if (event.target.dataset.field !== 'merchant' || state.sheet?.kind !== 'quick') return
  const s = state.sheet
  s.merchant = event.target.value
  const minor = draftMinor(s), ready = minor !== '0' && s.categoryId && s.merchant.trim()
  const button = $('[data-action=confirm]')
  button.disabled = !ready
  button.textContent = ready ? `Registra ${plain(minor)}` : 'Importo, esercente e categoria'
})
function alertBox(code) {
  const box = document.createElement('p'); box.className = 'toast'; box.textContent = 'Operazione non completata: ' + code
  document.body.append(box); setTimeout(() => box.remove(), 4000)
}
boot()
