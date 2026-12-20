// Phase 05 · Patrimonio (D103: the fourth tab holds Piano and Patrimonio with a persistent selector): navigation stack,
// forms and actions. Wired by main.js in Phase 05 QA builds only (D64). Every page is bound to the book and activation it
// was read on (D87): its confirmations go only there. Previews are computed by the engine's own pure functions on the
// read model; the confirmation repeats the figures seen, and the engine checks them again in the transaction.
import * as data from '../app/data.js'
import { say } from '../m34/controller.js'
import { invalidateM5 } from '../m5/controller.js'
import { invalidatePlanning, setDueHook } from '../p04/source.js'
import { setExtraHook } from '../m34/source.js'
import { parseEuro } from '../p04/controller.js'
import * as S from './source.js'
import * as V from './view.js'

let hooks
export const p05 = { stack: [], range: '3M', notice: null }
const top = () => p05.stack.at(-1)
const push = (p, wb) => { p.bound ??= wb?.scope ?? data.shownScope(); p05.stack.push(p); scrollTo?.(0, 0) }
const FORMS = ['trade', 'price', 'income', 'asset-new', 'dispose', 'pay', 'terms', 'sim']
export const p05Idle = () => !FORMS.includes(top()?.name) && !top()?.editing
export const p05Reset = () => { p05.stack = []; p05.notice = null }
export const invalidateP05 = () => S.invalidateWealth()
const MODE_KEY = 'wealth-os-p05-mode'
export const wealthMode = () => { try { return localStorage.getItem(MODE_KEY) === 'patrimonio' ? 'patrimonio' : 'piano' } catch { return 'piano' } }
const setMode = mode => { try { localStorage.setItem(MODE_KEY, mode) } catch { /* UI preference only, never economic */ } }

// «1.234,5» → '1234.5' (canonical decimal, up to 8 decimals); null when invalid. «12» → '12'.
export function parseDecimal(text, { allowZero = false } = {}) {
  const t = String(text ?? '').trim().replace(/\s|€|%/g, '').replace(/\.(?=\d{3}(\D|$))/g, '')
  if (!/^\d{1,12}([.,]\d{1,8})?$/.test(t)) return null
  const [w, f = ''] = t.replace(',', '.').split('.')
  const whole = String(BigInt(w)), frac = f.replace(/0+$/, '')
  const out = whole + (frac ? '.' + frac : '')
  return !allowZero && out === '0' ? null : out
}
const euroOrZero = t => String(t ?? '').trim() === '' ? 0n : parseEuro(t)
const italianDate = text => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text).trim()); if (!m) return null; const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d ? d : null }
const dateText = d => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
const pctToShare = t => { const d = parseDecimal(t); if (!d) return null; const units = S.decimal(d) / 100n; return units > 0n && units <= S.ONE ? text8(units) : null }
const pctToBp = t => { const d = parseDecimal(t, { allowZero: true }); return d === null ? null : Math.round(Number(d) * 100) }
const pctToRate = t => { const d = parseDecimal(t, { allowZero: true }); if (d === null) return null; return text8(S.decimal(d) / 100n) }
const text8 = units => { const w = units / S.ONE, f = (units % S.ONE).toString().padStart(8, '0').replace(/0+$/, ''); return w + (f ? '.' + f : '') }

export function installP05(h) {
  hooks = h
  installDues()
  const style = document.createElement('style'); style.textContent = V.P05_CSS; document.head.append(style)
  h.app.addEventListener('input', event => {
    const field = event.target.dataset?.field, p = top()
    if (!field?.startsWith('p5-') || !p) return
    const key = { 'p5-label': 'label', 'p5-broker': 'broker', 'p5-ticker': 'ticker', 'p5-qty': 'qtyText', 'p5-price': 'priceText', 'p5-fx': 'fxText', 'p5-fee': 'feeText',
      'p5-tax': 'taxText', 'p5-date': 'dateText', 'p5-source': 'source', 'p5-gross': 'grossText', 'p5-whole': 'wholeText', 'p5-share': 'shareText', 'p5-reason': 'reason',
      'p5-principal': 'principalText', 'p5-interest': 'interestText', 'p5-cost': 'costText', 'p5-balance': 'balanceText', 'p5-payment': 'paymentText', 'p5-rate': 'rateText',
      'p5-cap': 'capText', 'p5-taeg': 'taegText', 'p5-buyout': 'buyoutText', 'p5-n': 'nText', 'p5-first': 'firstText', 'p5-sim-amount': 'amountText', 'p5-sim-cost': 'costText',
      'p5-sim-h': 'hText', 'p5-sim-debt': 'debtText', 'p5-sim-inv': 'invText', 'p5-sim-rate': 'rateText', 'p5-sim-fee': 'feeText', 'p5-sim-ter': 'terText' }[field]
    if (field.startsWith('p5-tgt-')) { p.lines[field.slice(7)] = event.target.value; return }
    if (!key) return
    p[key] = event.target.value
    p.preview = null // any change invalidates the preview: a new one is required before confirming
    if (p.name === 'pay') payTotals(p)
    const b = hooks.app.querySelector('.ed-primary'); if (b && ['trade', 'price', 'asset-new'].includes(p.name)) { b.querySelector('span').textContent = 'Anteprima'; b.dataset.action = { trade: 'p5-trade-preview', price: 'p5-price-preview', 'asset-new': 'p5-asset-preview' }[p.name] }
  })
}
function payTotals(p) {
  const pr = p.mode === 'verify' ? 0n : euroOrZero(p.principalText), i = p.mode === 'installment' ? euroOrZero(p.interestText) : 0n, c = euroOrZero(p.costText)
  p.principal = pr ?? 0n
  p.total = p.mode === 'verify' || pr === null || i === null || c === null ? null : pr + i + c
}

// D114: the open installments (residual of each due) for the Piano and the Radar, from the same read model.
function installDues() {
  const open = async (today, to) => {
    const wb = await S.wealthCore()
    return wb.model.financings.flatMap(f => f.open.filter(d => d.date <= to && d.expected !== null).map(d => ({ f, d, amount: d.expected - d.paid }))).filter(x => x.amount > 0n)
  }
  setDueHook(async (today, to) => (await open(today, to)).map(({ f, d, amount }) => ({ key: `p5:${f.id}|${d.key}`, recurrenceId: null, due: d.key, date: d.date < today ? today : d.date,
    amount, estimated: d.estimated, kind: 'due', label: (f.nature === 'leasing' ? 'Canone · ' : 'Rata · ') + f.label, categoryId: null, essential: true, cardId: null, status: d.date < today ? 'overdue' : 'due' })))
  setExtraHook(async today => (await open(today, addDaysIso(today, 44))).map(({ f, d, amount }) => ({ recurrenceId: 'p5:' + f.id, label: (f.nature === 'leasing' ? 'Canone · ' : 'Rata · ') + f.label,
    date: d.date, due: d.key, status: d.date < today ? 'overdue' : 'due', confirmed: false, estimated: d.estimated, amount, sign: -1n, kind: 'other', accountId: null })))
}
const addDaysIso = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)

async function state() {
  const wb = await S.wealthBase()
  const st = { ...wb, privacy: hooks.ui.privacy, notice: p05.notice, range: p05.range, brokerCash: new Set(wb.rows.profiles.filter(x => x.type === 'brokerCash').map(x => x.id)) }
  return st
}
export async function drawWealth() {
  const st = await state()
  const p = top()
  if (!p) return V.overviewView({ ...st, series: S.seriesFor(st, p05.range) })
  switch (p.name) {
    case 'history': return V.historyView({ ...st, series: S.seriesFor(st, p05.range) })
    case 'bridge': { const from = rangeStart(st.today, p05.range === 'ALL' ? '1A' : p05.range); return V.bridgeView({ ...st, bridge: S.bridgeFor(st, from), bridgeFrom: from }) }
    case 'portfolio': return V.portfolioView(st)
    case 'results': return V.resultsView(st)
    case 'instrument': { const x = st.model.positions.find(q => q.id === p.id); if (!x) return back(); return V.instrumentView(st, x) }
    case 'trade': return V.tradeView(st, p)
    case 'price': return V.priceView(st, p)
    case 'income': return V.incomeView(st, p)
    case 'allocation': return V.allocationView(st, p)
    case 'assets': return V.assetsView(st)
    case 'asset': { const a = st.model.assets.find(q => q.id === p.id); if (!a) return back(); return V.assetView({ ...st, links: linksOf(st, a.id) }, a) }
    case 'asset-new': return V.assetNewView(st, p)
    case 'dispose': return V.disposeView(st, p)
    case 'debts': return V.debtsView(st)
    case 'loan': { const f = S.loanOf(st, p.id); if (!f) return back(); return V.loanView(st, f) }
    case 'schedule': return V.scheduleView(st, S.loanOf(st, p.id))
    case 'pay': return V.payView(st, p, S.loanOf(st, p.id))
    case 'terms': return V.termsView(st, p)
    case 'sim': return V.simView(st, p)
    case 'sim-result': return V.simResultView(st, p.result, p.input)
    case 'indicators': return V.indicatorsView(st)
    case 'metric': return V.metricView(st, p.id)
  }
  return back()
  function back() { p05.stack.pop(); return drawWealth() }
}
function linksOf(st, pid) {
  const rows = st.rows.records.filter(r => r.kind === 'p5-link' && r.state === 'active' && r.value.positionId === pid)
  return rows.map(r => { const e = st.rows.events.find(x => x.id === r.key)
    const minor = e ? e.postings.filter(l => BigInt(l.minor) > 0n && st.rows.accounts.find(a => a.id === l.accountId)?.monetary).reduce((t, l) => t + BigInt(l.minor), 0n) || e.postings.filter(l => BigInt(l.minor) < 0n && st.rows.accounts.find(a => a.id === l.accountId)?.monetary).reduce((t, l) => t + BigInt(l.minor), 0n) : 0n
    return { id: r.key, label: e?.reason || 'Movimento', date: e?.date ?? '', role: r.value.role, minor } })
}
const rangeStart = (today, range) => { const d = { '1M': 30, '3M': 91, '6M': 182, '1A': 365 }[range] ?? 91; return new Date(Date.parse(today + 'T00:00:00Z') - d * 86400000).toISOString().slice(0, 10) }

export async function homeWealth() { const st = await state(); return V.homeRow(st.model.now.netWorth, st.privacy) }
// Movement detail: link an income or a cost to an asset (once), or mark an expense as an installment already paid.
export async function movementWealth(mv) {
  const st = await state()
  const link = st.rows.records.find(r => r.kind === 'p5-link' && r.key === mv.id && r.state === 'active')
  const inst = st.model.financings.find(f => f.installments.some(i => i.eventId === mv.id))
  const linked = link ? `Collegato a ${st.model.positions.find(p => p.id === link.value.positionId)?.label ?? 'un bene'}.` : inst ? `Rata di ${inst.label}.` : ''
  p05.movement = mv.id
  const canLink = !mv.reversedBy && ['expense', 'income', 'cardPurchase'].includes(mv.kind)
  return V.movementWealth({ linked, assets: canLink ? st.model.assets.filter(a => a.state === 'active') : [],
    canVerify: !mv.reversedBy && ['expense', 'transfer'].includes(mv.kind) && st.model.financings.some(f => f.nature !== 'leasing') })
}

// ---------- writes ----------
async function write(p, f) {
  if (p.busy) return false
  p.busy = true; p.error = null
  try { await f(); S.invalidateWealth(); invalidatePlanning(); invalidateM5(); return true }
  catch (e) { if (['BOOK_CHANGED', 'SCOPE_REQUIRED'].includes(e.code)) { p05.stack = []; p05.notice = say(e); S.invalidateWealth(); return false } p.error = MESSAGES[e.code] ?? say(e); return false }
  finally { p.busy = false }
}
const MESSAGES = {
  WEALTH_PREVIEW_CHANGED: 'I dati sono cambiati dall’anteprima: ricontrolla e conferma di nuovo. Nulla è stato salvato.',
  WEALTH_VERSION_CONFLICT: 'La posizione è cambiata nel frattempo: riapri e riprova. Nulla è stato salvato.',
  POSITION_QUANTITY_EXCEEDED: 'Quantità superiore a quella posseduta.', POSITION_OUT_OF_ORDER: 'Data anteriore all’ultima operazione della posizione: usa la correzione.',
  WEALTH_FX_REQUIRED: 'Indica il cambio manuale per la valuta.', FUTURE_EVENT: 'La data è nel futuro.', CLOSED_PERIOD: 'Il periodo è chiuso.',
  WEALTH_SALE_NOT_POSITIVE: 'Commissioni e imposte superano l’incasso.', INSTALLMENT_DUE_PAID: 'Questa scadenza risulta già pagata.',
  INSTALLMENT_EXCEEDS_BALANCE: 'La quota capitale supera il residuo del debito.', PREPAYMENT_EXCEEDS_BALANCE: 'Il rimborso supera il capitale residuo.',
  WEALTH_LINK_EXISTS: 'Questo movimento è già collegato a un bene.', INSTALLMENT_EVENT_LINKED: 'Questo movimento è già associato a una rata.',
  POSITION_NOT_EMPTY: 'Archivia solo una posizione vuota: archiviare non è vendere.', CORRECTION_REQUIRES_CORE_MANDATE: 'Correzione non ancora disponibile: richiede l’intervento sul motore (mandato C3). Nulla è stato modificato.',
  FINANCING_TERMS_ORDER: 'Le nuove condizioni devono partire dopo le precedenti.', BOOK_PROTECTED: 'Questo libro è protetto: si consulta in sola lettura.',
  WEALTH_SHARE_INVALID: 'La quota va da 0 a 100%.', ACCOUNT_NOT_AVAILABLE: 'Conto non disponibile.', ACCOUNT_OPENING_NOT_ALLOWED: 'Data in un periodo chiuso.'
}
const done = (msg, pops = 1) => { for (let i = 0; i < pops; i++) p05.stack.pop(); p05.notice = msg }

function tradePreview(st, p) {
  const pos = p.positionId ? st.model.positions.find(x => x.id === p.positionId) : null
  const asset = pos?.class === 'asset'
  const q = asset ? pctToShare(p.qtyText) : parseDecimal(p.qtyText)
  const price = asset ? (parseEuro(p.priceText) !== null ? text8(parseEuro(p.priceText) * 1000000n) : null) : parseDecimal(p.priceText)
  const fx = p.currency === 'EUR' ? S.ONE : (parseDecimal(p.fxText) ? S.decimal(parseDecimal(p.fxText)) : null)
  const fee = euroOrZero(p.feeText), tax = euroOrZero(p.taxText), date = italianDate(p.dateText)
  if (!q || !price) return { error: asset ? 'Indica la quota e il valore del bene.' : 'Indica quantità e prezzo.' }
  if (!fx) return { error: 'Indica il cambio manuale: € per unità di valuta.' }
  if (fee === null || tax === null) return { error: 'Controlla commissione e imposta.' }
  if (!date) return { error: 'Data non valida.' }
  if (!p.accountId) return { error: 'Scegli il conto di regolamento.' }
  if (!asset && !pos && !p.label.trim()) return { error: 'Indica lo strumento.' }
  const amount = S.valueCents(S.decimal(q), S.decimal(price), fx)
  let release = null
  if (p.op === 'sell') {
    try { release = S.step(pos.s, { type: 'sell', date, quantity: q, amount: amount.toString(), fee: fee.toString(), tax: tax.toString() }).release }
    catch (e) { return { error: MESSAGES[e.code] ?? 'Operazione non valida.' } }
  }
  return { q, price, fx: p.currency === 'EUR' ? null : text8(fx), fee, tax, date, amount, release }
}

export const p05Actions = {
  'p5-open': () => { hooks.ui.tab = 'wealth'; setMode('patrimonio'); p05.stack = []; scrollTo?.(0, 0) },
  'p5-home': () => { hooks.ui.tab = 'home'; p05.stack = [] },
  'p5-mode': (s, el) => { setMode(el.dataset.id); p05.stack = []; p05.notice = null; if (el.dataset.id === 'piano') hooks.actions['p04-open']?.() },
  'p5-back': () => { p05.stack.pop(); p05.notice = null },
  'p5-range': (s, el) => { p05.range = el.dataset.id },
  'p5-go': async (s, el) => { const wb = await S.wealthBase(), id = el.dataset.id
    if (id === 'sim') return push({ name: 'sim', kind: 'compare', loanId: wb.model.financings.find(f => f.nature !== 'leasing' && f.owed > 0n)?.id ?? null, mode: 'term',
      amountText: '', costText: '', hText: '12', debtText: '50', invText: '50', rateText: '', feeText: '0', terText: '0', error: null }, wb)
    push({ name: id }, wb) },
  'p5-type': async () => { push({ name: 'allocation' }, await S.wealthBase()) },
  'p5-instrument': async (s, el) => push({ name: 'instrument', id: el.dataset.id }, await S.wealthBase()),
  'p5-asset': async (s, el) => push({ name: 'asset', id: el.dataset.id }, await S.wealthBase()),
  'p5-loan': async (s, el) => push({ name: 'loan', id: el.dataset.id }, await S.wealthBase()),
  // From the Radar or the Piano: the installment of a financing opens its page in Patrimonio (one source of dues).
  'p5-due': async (s, el) => { hooks.ui.tab = 'wealth'; hooks.ui.sheet = null; setMode('patrimonio'); p05.stack = []; const wb = await S.wealthBase(); push({ name: 'debts' }, wb); push({ name: 'loan', id: el.dataset.id }, wb) },
  'p5-schedule': async (s, el) => push({ name: 'schedule', id: el.dataset.id }, await S.wealthBase()),
  'p5-metric': async (s, el) => push({ name: 'metric', id: el.dataset.id }, await S.wealthBase()),

  // ---- trade ----
  'p5-trade': async (s, el) => { const wb = await S.wealthBase(), id = el?.dataset?.id ?? null
    const pos = id ? wb.model.positions.find(p => p.id === id) : null
    push({ name: 'trade', positionId: id, op: pos?.class === 'asset' ? 'sell' : 'buy', label: '', type: 'etf', broker: '', ticker: '', qtyText: '', priceText: '', currency: pos?.currency ?? 'EUR',
      fxText: '', feeText: '', taxText: '', dateText: dateText(wb.today), accountId: pos?.settlementId ?? wb.cash[0]?.id ?? null, preview: null, error: null }, wb) },
  'p5-op': (s, el) => { const p = top(); p.op = el.dataset.id; p.preview = null },
  'p5-itype': (s, el) => { top().type = el.dataset.id },
  'p5-cur': (s, el) => { const p = top(); p.currency = el.dataset.id; p.preview = null },
  'p5-account': (s, el) => { const p = top(); p.accountId = el.dataset.id; p.preview = null },
  'p5-trade-preview': async () => { const p = top(), st = await state(); const r = tradePreview(st, p); if (r.error) { p.error = r.error; return } p.preview = r; p.error = null },
  'p5-trade-confirm': async () => {
    const p = top(), wb = await S.wealthBase(), r = p.preview
    if (!r) return
    const pos = p.positionId ? wb.model.positions.find(x => x.id === p.positionId) : null
    const pid = pos?.id ?? 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    const needs = p.op === 'sell' ? ['gains', 'losses', 'taxes'] : []
    const feeCat = wb.expenses.find(a => /commission/i.test(a.label))?.id ?? wb.expenses[0]?.id
    const ok = await write(p, async () => {
      await S.ensureSetup(wb, needs, p.bound)
      await S.send({ id: S.nextId('p5-trade'), action: 'wealth.trade', positionId: pid, expectedVersion: pos?.version ?? 0, ...(p.op === 'sell' ? { equityId: wb.equity.id, confirmed: { cost: r.release.cost.toString(), overlay: r.release.overlay.toString() } } : {}),
        op: { type: p.op, date: r.date, quantity: r.q, price: r.price, currency: p.currency, ...(r.fx ? { fx: r.fx } : {}), amount: r.amount.toString(), fee: r.fee.toString(), ...(p.op === 'sell' ? { tax: r.tax.toString() } : {}),
          settlementId: p.accountId, ...(r.fee > 0n ? { feeAccountId: feeCat } : {}) },
        ...(pos ? {} : { create: { class: 'instrument', type: p.type, label: p.label.trim(), broker: p.broker.trim(), ticker: p.ticker.trim(), currency: p.currency } }) }, p.bound)
    })
    if (ok) done(p.op === 'sell' ? 'Vendita registrata.' : 'Acquisto registrato.')
  },
  'p5-correct': async (s, el) => {
    const p = top(), st = await state(), pos = st.model.positions.find(x => x.id === p.id)
    const index = pos.ops.findIndex(o => String(o.n) === el.dataset.id)
    const r = S.correctionPreview(pos.ops, index, {})
    p05.notice = r.ok ? 'Correzione: l’anteprima ricalcola la catena; applicarla richiede l’intervento sul motore (mandato C3). Nulla è stato modificato.' : 'Correzione bloccata: la catena diventerebbe incoerente.'
  },
  'p5-archive': async (s, el) => { const wb = await S.wealthBase(), pos = wb.model.positions.find(x => x.id === el.dataset.id), p = top()
    if (await write(p, () => S.send({ id: S.nextId('p5-arch'), action: 'wealth.archive', positionId: pos.id, expectedVersion: pos.version }, p.bound))) done('Posizione archiviata.') },

  // ---- price / income ----
  'p5-price': async (s, el) => { const wb = await S.wealthBase(); push({ name: 'price', positionId: el.dataset.id, priceText: '', fxText: '', dateText: dateText(wb.today), source: '', preview: null, error: null }, wb) },
  'p5-price-preview': async () => {
    const p = top(), st = await state(), pos = st.model.positions.find(x => x.id === p.positionId)
    const asset = pos.class === 'asset'
    const price = asset ? (parseEuro(p.priceText) !== null ? text8(parseEuro(p.priceText) * 1000000n) : null) : parseDecimal(p.priceText)
    const fx = pos.currency === 'EUR' ? S.ONE : (parseDecimal(p.fxText) ? S.decimal(parseDecimal(p.fxText)) : null)
    const date = italianDate(p.dateText)
    if (!price || !fx || !date) { p.error = !price ? 'Indica il valore.' : !fx ? 'Indica il cambio manuale.' : 'Data non valida.'; return }
    if (date > st.today) { p.error = MESSAGES.FUTURE_EVENT; return }
    const amount = S.valueCents(pos.s.qty, S.decimal(price), fx)
    let delta
    try { delta = S.step(pos.s, { type: 'value', date, amount: amount.toString() }).delta } catch (e) { p.error = MESSAGES[e.code] ?? 'Valutazione non valida.'; return }
    p.preview = { price, fx: pos.currency === 'EUR' ? null : text8(fx), date, amount, delta }; p.error = null
  },
  'p5-price-confirm': async () => {
    const p = top(), wb = await S.wealthBase(), pos = wb.model.positions.find(x => x.id === p.positionId), r = p.preview
    if (!r) return
    if (await write(p, () => S.send({ id: S.nextId('p5-val'), action: 'wealth.value', positionId: pos.id, expectedVersion: pos.version, equityId: wb.equity.id,
      op: { date: r.date, price: r.price, currency: pos.currency, ...(r.fx ? { fx: r.fx } : {}), amount: r.amount.toString(), ...(p.source.trim() ? { source: p.source.trim() } : {}) }, confirmed: { delta: r.delta.toString() } }, p.bound))) done('Valutazione registrata.')
  },
  'p5-income': async (s, el) => { const wb = await S.wealthBase(); push({ name: 'income', positionId: el.dataset.id, grossText: '', taxText: '', dateText: dateText(wb.today), accountId: wb.cash[0]?.id, gross: null, error: null }, wb) },
  'p5-income-confirm': async () => {
    const p = top(), wb = await S.wealthBase(), pos = wb.model.positions.find(x => x.id === p.positionId)
    const gross = parseEuro(p.grossText), tax = euroOrZero(p.taxText), date = italianDate(p.dateText)
    if (!gross || tax === null || !date) { p.error = 'Controlla importo, ritenuta e data.'; return }
    if (await write(p, async () => { await S.ensureSetup(wb, ['income', 'taxes'], p.bound)
      await S.send({ id: S.nextId('p5-inc'), action: 'wealth.income', positionId: pos.id, expectedVersion: pos.version, op: { date, gross: gross.toString(), tax: tax.toString(), accountId: p.accountId } }, p.bound) })) done('Provento registrato.')
  },

  // ---- allocation target ----
  'p5-target-edit': async () => { const p = top(), wb = await S.wealthBase()
    if (p.editing) { p.editing = false; return }
    p.editing = true; p.lines = Object.fromEntries((wb.model.target?.value.lines ?? []).map(l => [l.key, String(l.bp / 100).replace('.', ',')])); p.error = null },
  'p5-target-save': async () => {
    const p = top(), wb = await S.wealthBase()
    const lines = Object.entries(p.lines).filter(([, v]) => String(v).trim() !== '').map(([key, v]) => ({ key, bp: pctToBp(v) }))
    if (lines.some(l => l.bp === null) || lines.reduce((t, l) => t + l.bp, 0) > 10000) { p.error = 'Percentuali non valide o oltre il 100%.'; return }
    if (await write(p, () => S.send({ id: S.nextId('p5-tgt'), action: 'wealth.target', expectedVersion: wb.model.target?.version ?? 0, lines }, p.bound))) { p.editing = false; p05.notice = 'Target salvato.' }
  },

  // ---- assets ----
  'p5-asset-new': async () => { const wb = await S.wealthBase(); push({ name: 'asset-new', mode: 'open', label: '', type: 'property', wholeText: '', shareText: '100', feeText: '', dateText: dateText(wb.today), accountId: wb.cash[0]?.id, preview: null, error: null }, wb) },
  'p5-amode': (s, el) => { const p = top(); p.mode = el.dataset.id; p.preview = null },
  'p5-atype': (s, el) => { top().type = el.dataset.id },
  'p5-asset-preview': () => {
    const p = top(), whole = parseEuro(p.wholeText), share = pctToShare(p.shareText), fee = euroOrZero(p.feeText), date = italianDate(p.dateText)
    if (!p.label.trim() || !whole || !share || fee === null || !date) { p.error = 'Controlla nome, valore, quota e data.'; return }
    p.preview = { whole, share, fee: p.mode === 'acquire' ? fee : 0n, date, amount: S.shareOf(whole, S.decimal(share)) }; p.error = null
  },
  'p5-asset-confirm': async () => {
    const p = top(), wb = await S.wealthBase(), r = p.preview
    if (!r) return
    const pid = 'a-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    const costCat = wb.expenses.find(a => /casa|abitazione/i.test(a.label))?.id ?? wb.expenses[0]?.id
    if (await write(p, () => S.send({ id: S.nextId('p5-asset'), action: 'wealth.asset', positionId: pid, mode: p.mode, create: { type: p.type, label: p.label.trim() }, date: r.date,
      share: r.share, wholeValue: r.whole.toString(), amount: r.amount.toString(),
      ...(p.mode === 'open' ? { equityId: wb.equity.id } : { costs: r.fee.toString(), settlementId: p.accountId, ...(r.fee > 0n ? { costAccountId: costCat } : {}) }) }, p.bound))) done('Bene registrato.')
  },
  'p5-dispose': async (s, el) => { const wb = await S.wealthBase(); push({ name: 'dispose', positionId: el.dataset.id, reason: '', dateText: dateText(wb.today), error: null }, wb) },
  'p5-dispose-confirm': async () => {
    const p = top(), wb = await S.wealthBase(), a = wb.model.positions.find(x => x.id === p.positionId), date = italianDate(p.dateText)
    if (!p.reason.trim() || !date) { p.error = 'Indica motivo e data.'; return }
    if (await write(p, () => S.send({ id: S.nextId('p5-disp'), action: 'wealth.dispose', positionId: a.id, expectedVersion: a.version, date, equityId: wb.equity.id, reason: p.reason.trim(), confirmed: { carrying: a.carrying.toString() } }, p.bound))) done('Dismissione registrata.', 2)
  },
  'p5-unlink': async (s, el) => { const p = top(), wb = await S.wealthBase(), r = wb.rows.records.find(x => x.kind === 'p5-link' && x.key === el.dataset.id)
    if (await write(p, () => S.send({ id: S.nextId('p5-unl'), action: 'wealth.link', positionId: r.value.positionId, eventId: r.key, role: r.value.role, remove: true }, p.bound))) p05.notice = 'Collegamento rimosso.' },
  'p5-link-asset': async (s, el) => { const wb = await S.wealthBase(), mv = wb.rows.events.find(e => e.id === p05.movement)
    const a = wb.model.assets.find(x => x.id === el.dataset.id && x.state === 'active') // the asset the person chose
    if (!mv || !a) return
    const role = mv.kind === 'income' ? 'income' : 'cost'
    try { await S.send({ id: S.nextId('p5-lnk'), action: 'wealth.link', positionId: a.id, eventId: mv.id, role }, data.shownScope()); S.invalidateWealth(); hooks.ui.sheet = null; p05.notice = null }
    catch (e) { alertNotice(e) } },
  'p5-link-loan': async () => { const wb = await S.wealthBase(), f = wb.model.financings.find(x => x.nature !== 'leasing')
    hooks.ui.tab = 'wealth'; setMode('patrimonio'); p05.stack = []
    push({ name: 'loan', id: f.id }, wb); openPay(wb, f, 'verify', p05.movement) },

  // ---- financings ----
  'p5-loan-new': async () => { const wb = await S.wealthBase(); push({ name: 'terms', financingId: null, nature: 'mortgage', label: '', balanceText: '', paymentText: '', rateText: '', rateType: 'fixed', capText: '', taegText: '', buyoutText: '', nText: '', firstText: '', dateText: dateText(wb.today), error: null }, wb) },
  'p5-nature': (s, el) => { top().nature = el.dataset.id },
  'p5-ratetype': (s, el) => { top().rateType = el.dataset.id },
  'p5-terms': async (s, el) => { const wb = await S.wealthBase(), f = S.loanOf(wb, el.dataset.id), c = f.current
    push({ name: 'terms', financingId: f.id, nature: f.nature, paymentText: c?.payment ? (BigInt(c.payment) / 100n) + ',' + String(BigInt(c.payment) % 100n).padStart(2, '0') : '', rateText: c ? String(Number(c.rate) * 100).replace('.', ',') : '',
      rateType: c?.rateType ?? 'fixed', capText: '', taegText: '', buyoutText: '', nText: String(f.open.length || ''), firstText: f.open[0] ? dateText(f.open[0].date) : '', dateText: dateText(wb.today), error: null }, wb) },
  'p5-terms-save': async () => {
    const p = top(), wb = await S.wealthBase()
    const lease = p.nature === 'leasing'
    const payment = parseEuro(p.paymentText), rate = lease ? '0' : pctToRate(p.rateText), n = Number(p.nText), first = italianDate(p.firstText), from = italianDate(p.dateText)
    const balance = lease || p.financingId ? null : parseEuro(p.balanceText)
    if (!payment || rate === null || !Number.isSafeInteger(n) || n <= 0 || !first || !from || (!lease && !p.financingId && !balance) || (!p.financingId && !p.label.trim())) { p.error = 'Controlla gli importi, le date e il numero di rate.'; return }
    const terms = { from, rate, rateType: lease ? 'fixed' : p.rateType, m: 12, n, firstDue: first, payment: payment.toString(), cost: '0',
      ...(p.rateType === 'variable' && pctToRate(p.capText) ? { cap: pctToRate(p.capText) } : {}), ...(pctToRate(p.taegText) && !lease ? { taeg: pctToRate(p.taegText) } : {}),
      ...(lease && parseEuro(p.buyoutText) ? { buyout: parseEuro(p.buyoutText).toString() } : {}), ...(balance ? { principal: balance.toString() } : {}) }
    if (p.financingId) {
      const f = S.loanOf(wb, p.financingId)
      if (await write(p, () => S.send({ id: S.nextId('p5-terms'), action: 'wealth.terms', financingId: f.id, expectedVersion: f.version, terms }, p.bound))) done('Condizioni salvate.')
    } else {
      const fid = 'f-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
      if (await write(p, () => S.send({ id: S.nextId('p5-fin'), action: 'wealth.financing', financingId: fid, expectedVersion: 0, value: { nature: p.nature, label: p.label.trim(), assets: [] },
        terms, ...(lease ? {} : { open: { date: from, balance: balance.toString(), equityId: wb.equity.id } }) }, p.bound))) done('Finanziamento registrato.')
    }
  },
  'p5-pay': async (s, el) => { const wb = await S.wealthBase(); openPay(wb, S.loanOf(wb, el.dataset.id), 'installment') },
  'p5-paymode': (s, el) => { const p = top(); p.mode = el.dataset.id; payTotals(p) },
  'p5-duekey': (s, el) => { const p = top(); p.dueKey = el.dataset.id },
  'p5-pick': (s, el) => { const p = top(); p.eventId = el.dataset.id },
  'p5-pay-confirm': async () => {
    const p = top(), wb = await S.wealthBase(), f = S.loanOf(wb, p.id), date = italianDate(p.dateText)
    if (p.mode === 'verify') {
      if (!p.eventId) { p.error = 'Scegli il movimento.'; return }
      if (await write(p, () => S.send({ id: S.nextId('p5-ver'), action: 'wealth.verify', financingId: f.id, expectedVersion: f.version, eventId: p.eventId, dueKey: p.dueKey ?? null }, p.bound))) done('Pagamento associato: quota capitale da verificare.')
      return
    }
    payTotals(p)
    if (p.total === null || p.total <= 0n || !date) { p.error = 'Controlla importi e data.'; return }
    const cost = euroOrZero(p.costText)
    if (p.mode === 'prepay') {
      if (await write(p, async () => { await S.ensureSetup(wb, cost > 0n ? ['costs'] : [], p.bound)
        await S.send({ id: S.nextId('p5-pre'), action: 'wealth.prepay', financingId: f.id, expectedVersion: f.version, date, amount: p.principal.toString(), cost: cost.toString(), settlementId: p.accountId }, p.bound) })) done('Rimborso registrato.')
      return
    }
    const interest = euroOrZero(p.interestText)
    const lease = f.nature === 'leasing'
    if (await write(p, async () => { await S.ensureSetup(wb, [interest > 0n ? (lease ? 'costs' : 'interest') : null, cost > 0n ? 'costs' : null].filter(Boolean), p.bound)
      await S.send({ id: S.nextId('p5-rata'), action: 'wealth.installment', financingId: f.id, expectedVersion: f.version, dueKey: p.dueKey ?? null, date,
        principal: lease ? '0' : p.principal.toString(), interest: lease ? '0' : interest.toString(), cost: ((lease ? interest : 0n) + cost).toString(), settlementId: p.accountId }, p.bound) })) done(lease ? 'Canone registrato.' : 'Rata registrata.')
  },

  // ---- simulations ----
  'p5-sim-prepay': async (s, el) => { const wb = await S.wealthBase(); push({ name: 'sim', kind: 'prepay', loanId: el.dataset.id, mode: 'term', amountText: '', costText: '', hText: '12', debtText: '50', invText: '50', rateText: '', feeText: '0', terText: '0', error: null }, wb) },
  'p5-sim-kind': (s, el) => { top().kind = el.dataset.id },
  'p5-sim-loan': (s, el) => { top().loanId = el.dataset.id },
  'p5-sim-mode': (s, el) => { top().mode = el.dataset.id },
  'p5-sim-run': async () => {
    const p = top(), wb = await S.wealthBase(), f = p.loanId ? S.loanOf(wb, p.loanId) : null
    const loan = f ? { input: S.inputOf(f), mode: p.mode } : null
    const amount = parseEuro(p.amountText)
    if (!amount) { p.error = 'Indica la somma.'; return }
    let result, input
    if (p.kind === 'prepay') {
      if (!f) { p.error = 'Scegli il finanziamento.'; return }
      const free = wb.plan?.sts && wb.plan.sts.status !== 'unknown' ? wb.plan.sts.free : null
      result = S.simulatePrepayment({ loan: loan.input ? loan : null, extra: amount, cost: euroOrZero(p.costText) ?? 0n, mode: p.mode, available: free })
      input = { kind: 'prepay' }
    } else {
      const h = Number(p.hText), dBp = pctToBp(p.debtText), iBp = pctToBp(p.invText)
      if (!Number.isSafeInteger(h) || h < 0 || h > 360 || dBp === null || iBp === null || dBp + iBp > 10000) { p.error = 'Controlla orizzonte e quote (somma ≤ 100%).'; return }
      const debt = amount * BigInt(dBp) / 10000n, inv = amount * BigInt(iBp) / 10000n
      const rate = String(p.rateText).trim() === '' ? null : pctToRate(p.rateText)
      const invest = { rate: rate === null ? null : S.decimal(rate), upfront: S.decimal(pctToRate(p.feeText) ?? '0'), annualFee: S.decimal(pctToRate(p.terText) ?? '0') }
      const strategies = { cash: { debt: 0n, invest: 0n }, ...(f ? { debt: { debt: amount, invest: 0n } } : {}), invest: { debt: 0n, invest: amount }, ...(f ? { mix: { debt, invest: inv } } : {}) }
      try { result = S.compareStrategies({ capital: amount, horizon: h, loan: loan?.input ? loan : null, invest, strategies }) } catch (e) { p.error = MESSAGES[e.code] ?? 'Ipotesi non valide.'; return }
      input = { kind: 'compare', capital: amount, horizon: h, rateText: p.rateText }
    }
    p.error = null
    push({ name: 'sim-result', result, input }, wb)
  }
}
function openPay(wb, f, mode, eventId = null) {
  const candidates = wb.rows.events.filter(e => ['expense', 'transfer'].includes(e.kind) && !wb.rows.reversed.has(e.id) && !wb.rows.records.some(r => r.kind === 'p5-installment' && r.value.eventId === e.id))
    .slice(-40).reverse().map(e => ({ id: e.id, label: e.reason || 'Movimento', date: e.date, minor: e.postings.filter(l => BigInt(l.minor) < 0n).reduce((t, l) => t - BigInt(l.minor), 0n) }))
  const due = f.open[0] ?? null
  const plan = f.plan && !f.plan.nd ? f.plan.rows[0] : null
  const cents = v => v === null || v === undefined ? '' : `${v / 100n},${String(v % 100n).padStart(2, '0')}`
  const p = { name: 'pay', id: f.id, mode, dueKey: due?.key ?? null, candidates, eventId, principalText: plan ? cents(plan.principal) : '', interestText: plan ? cents(plan.interest) : (f.nature === 'leasing' && f.current?.payment ? cents(BigInt(f.current.payment)) : ''),
    costText: '', dateText: dateText(wb.today), accountId: wb.cash[0]?.id, total: null, principal: 0n, error: null }
  payTotals(p)
  push(p, wb)
}
function alertNotice(e) { p05.notice = MESSAGES[e.code] ?? say(e) }
