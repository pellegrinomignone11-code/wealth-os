// Phase 05 · Patrimonio — views (Signature Editorial; P05-WEALTH.md § 9). Pure functions of the read model: every figure
// arrives computed by engine/phase05; the views only place it. One dominant figure per page; rows with hairlines;
// N/D where a datum is missing, the date of every valuation, no decorative charts. Amounts in accessible labels and
// tooltips are never written in clear: privacy mode (class «private») masks the .money spans.
import * as E from '../p03/editorial.js'

const { escape, money, plain } = E
const m = v => v === null || v === undefined ? '<span class="money nd">N/D</span>' : money(v)
const ms = v => v === null || v === undefined ? '<span class="money nd">N/D</span>' : money(v, { sign: true })
const pct = b => b === null || b === undefined ? 'N/D' : E.percent(b, false)
const pp = b => b === null || b === undefined ? 'N/D' : `${b > 0 ? '+' : b < 0 ? '−' : ''}${(Math.abs(b) / 100).toFixed(1).replace('.', ',')} pp`
const day = d => d ? E.day(d) : '—'
const qty = units => { if (units === null || units === undefined) return 'N/D'; const neg = units < 0n, a = neg ? -units : units
  const w = (a / 100000000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'), f = (a % 100000000n).toString().padStart(8, '0').replace(/0+$/, '')
  return (neg ? '−' : '') + w + (f ? ',' + f : '') }
const sharePct = units => units === null ? 'N/D' : `${qty(units * 100n)} %`
export const TYPE = { stock: 'Azioni', etf: 'ETF', bond: 'Obbligazioni e titoli di Stato', crypto: 'Crypto', fund: 'Fondi', other: 'Altro' }
export const ASSET = { property: 'Immobili', vehicle: 'Veicoli', other: 'Altri beni' }
export const NATURE = { mortgage: 'Mutuo', loan: 'Prestito', leasing: 'Leasing', other: 'Altro finanziamento' }
const QUALITY = { effective: 'Aggiornato', estimated: 'Stimato', stale: 'Obsoleto', nd: 'N/D' }
const GROUP = { liquidity: 'Liquidità', restricted: 'Conti vincolati', investments: 'Investimenti', property: 'Immobili', vehicle: 'Veicoli', other: 'Altri beni',
  otherAssets: 'Altri asset', cardCredit: 'Credito carte', otherCredits: 'Crediti', overdraft: 'Scoperti', cardDebt: 'Debiti carte', loans: 'Finanziamenti', otherLiabilities: 'Altre passività' }
const BUCKET = { income: 'Redditi', consumption: 'Consumi', investments: 'Risultato investimenti', assets: 'Beni: rivalutazioni e risultati', finance: 'Interessi e costi finanziari', perimeter: 'Ingressi, uscite e rettifiche' }
const ND = { RATE_MISSING: 'manca il tasso in vigore', NEGATIVE_AMORTIZATION: 'la rata non copre gli interessi', NO_DUES_LEFT: 'nessuna rata residua', TERMS_MISSING: 'condizioni non registrate', RETURN_MISSING: 'rendimento ipotetico non indicato' }
const ERR = id => escape(id ?? '')

const switcher = mode => `<div class="w5-switch">${E.segmented('p5-mode', [['piano', 'Piano'], ['patrimonio', 'Patrimonio']], id => id === mode, 'Sezione')}</div>`
export { switcher }
const page = (st, opts) => E.page({ ...opts, cls: `wealth5 ${st.privacy ? 'private' : ''} ${opts.cls ?? ''}`, notice: st.notice ?? '' })
const centre = (label, value, context = '') => `<section class="ed-hero w5-centre">${label ? `<p class="label">${escape(label)}</p>` : ''}<p class="ed-figure">${value}</p>${context ? `<p class="ed-context">${context}</p>` : ''}</section>`
const qualityTag = q => q?.state && q.state !== 'effective' ? E.status(QUALITY[q.state]) : ''
const stack = (parts, label) => { const pos = parts.filter(p => p.v > 0n), total = pos.reduce((t, p) => t + p.v, 0n)
  return total > 0n ? `<div class="w5-stack" role="img" aria-label="${escape(label)}">${pos.map(p => `<i class="${p.tone}" style="flex:${Number(p.v * 1000n / total) || 1}"></i>`).join('')}</div>` : '' }

// Real series (history): a line of the effective points, gaps where nothing was known, estimated points dotted.
function series(points, privacy) {
  const pts = points.map(p => ({ label: p.date ? E.day(p.date).replace(/ \d{4}$/, '') : '', minor: p.netWorth, estimated: p.state === 'estimated' }))
  return E.lineChart(pts, { height: 110, values: !privacy, label: privacy ? 'Andamento del patrimonio netto (importi nascosti)' : 'Andamento del patrimonio netto: valori nella tabella Storico' })
}

// ---------- 01 · Overview ----------
export function overviewView(st) {
  const n = st.model.now, ind = st.model.indicators
  const missing = ind.missingValues.length
  const groups = Object.entries(n.groups)
  const assetsRows = groups.filter(([k]) => ['liquidity', 'restricted', 'investments', 'property', 'vehicle', 'other', 'otherAssets', 'cardCredit', 'otherCredits'].includes(k))
  return page(st, { title: 'Patrimonio', back: 'p5-home', body: `${switcher('patrimonio')}
    ${centre('Patrimonio netto', money(n.netWorth), `${missing ? 'Valore noto' : 'Al'} ${day(st.today)}${missing ? ` · ${missing} ${missing === 1 ? 'bene senza valore' : 'beni senza valore'}` : ''}`)}
    ${series(st.series, st.privacy)}
    ${E.segmented('p5-range', [['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['1A', '1A'], ['ALL', 'Tutto']], id => id === st.range, 'Periodo')}
    ${E.pair([{ label: 'Attività', value: money(n.assets) }, { label: 'Passività', value: money(n.liabilities) }])}
    ${stack([{ v: n.netWorth > 0n ? n.netWorth : 0n, tone: 'a' }, { v: n.liabilities, tone: 'd' }], 'Quota delle attività coperta da passività: ' + (n.netWorth > 0n ? Number(n.liabilities * 100n / (n.netWorth + n.liabilities)) : 100) + ' per cento')}
    ${E.rows([
      ...(typeof __PHASE06__ !== 'undefined' && __PHASE06__ ? [E.row({ icon: 'trend', label: 'Previsioni', action: 'p06-open' })] : []),
      ...assetsRows.map(([k, v]) => E.row({ icon: k === 'investments' ? 'trend' : k === 'property' ? 'home' : k === 'liquidity' ? 'accounts' : 'coins', label: GROUP[k], trailing: money(v),
        action: k === 'investments' ? 'p5-go' : ['property', 'vehicle', 'other'].includes(k) ? 'p5-go' : '', id: k === 'investments' ? 'portfolio' : 'assets' })),
      E.row({ icon: 'calendar', label: 'Debiti e impegni', trailing: money(n.liabilities), action: 'p5-go', id: 'debts' }),
      E.row({ icon: 'bar', label: 'Evoluzione del patrimonio', detail: 'Da dove viene la variazione', action: 'p5-go', id: 'bridge' }),
      E.row({ icon: 'layers', label: 'Storico', detail: 'Valori di fine giornata', action: 'p5-go', id: 'history' }),
      E.row({ icon: 'percent', label: 'Indicatori', action: 'p5-go', id: 'indicators' }),
      E.row({ icon: 'scale', label: 'Simulazioni', detail: 'Rimborso extra, confronto strategie', action: 'p5-go', id: 'sim' })])}
    ${E.note('Patrimonio netto = attività − passività del libro contabile, lo stesso numero di Home. Riserve, fidi, limiti delle carte e stipendi futuri non sono patrimonio.')}` })
}

// ---------- 02 · History ----------
export function historyView(st) {
  const pts = st.series.filter(p => p.netWorth !== null)
  return page(st, { title: 'Storico', back: 'p5-back', body: `
    ${E.segmented('p5-range', [['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['1A', '1A'], ['ALL', 'Tutto']], id => id === st.range, 'Periodo')}
    ${series(st.series, st.privacy)}
    ${E.section('Valori di fine giornata', pts.length ? E.rows(pts.slice().reverse().map(p => E.row({ label: day(p.date), statusText: p.state === 'estimated' ? 'Stimato' : '', trailing: ms(p.netWorth) })))
      : E.empty('Nessun dato nel periodo'), { count: pts.length })}
    ${st.series.some(p => p.state === 'nd') ? E.note('Prima del primo movimento del libro non ci sono valori: nessuna linea inventata.') : ''}
    ${E.note('Ogni punto usa solo i dati noti a quella data: un prezzo registrato dopo non viene riportato indietro. «Stimato»: almeno una posizione era valutata da più giorni della soglia (7 per gli strumenti, 12 mesi per i beni) o al costo.')}` })
}

// ---------- 03 · Bridge ----------
export function bridgeView(st) {
  const b = st.bridge, from = st.bridgeFrom
  return page(st, { title: 'Evoluzione', back: 'p5-back', body: `
    ${E.segmented('p5-range', [['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['1A', '1A']], id => id === st.range, 'Periodo')}
    ${centre('Variazione del patrimonio netto', ms(b.delta), `dal ${day(from)} al ${day(st.today)}`)}
    ${E.rows(Object.entries(b.buckets).map(([k, v]) => E.row({ label: BUCKET[k], trailing: ms(v) })))}
    ${b.unattributed !== 0n ? E.note('Differenza non attribuita: ' + plain(b.unattributed)) : E.note('La somma delle voci è esattamente la variazione: nulla è contato due volte. Giroconti, rimborsi del capitale e accantonamenti non cambiano il patrimonio.')}
    ${st.model.incomplete.length ? E.note(`${st.model.incomplete.length} posizioni con valutazione non aggiornata: la variazione le usa all’ultima data nota.`) : ''}` })
}

// ---------- 04 · Portfolio ----------
export function portfolioView(st) {
  const inv = st.model.instruments.filter(p => p.state === 'active')
  const total = st.model.totalInvestments
  const byType = st.model.allocation
  const res = inv.reduce((t, p) => ({ unrealized: p.results.unrealized === null || t.unrealized === null ? null : t.unrealized + p.results.unrealized,
    income: t.income + p.results.incomeNet, total: p.results.total === null || t.total === null ? null : t.total + p.results.total }), { unrealized: 0n, income: 0n, total: 0n })
  const broker = st.cash.filter(a => st.brokerCash.has(a.id))
  return page(st, { title: 'Portafoglio', back: 'p5-back', body: `
    ${centre('Valore strumenti', money(total), st.model.incomplete.length ? `${st.model.incomplete.length} valutazioni non aggiornate` : 'Valutazioni aggiornate')}
    ${stack(byType.map((a, i) => ({ v: a.value, tone: ['a', 'b', 'c', 'd', 'e', 'f'][i % 6] })), 'Allocazione per classe')}
    ${byType.length ? E.rows(byType.map(a => E.row({ label: TYPE[a.key], detail: pct(a.bp), trailing: money(a.value), action: 'p5-type', id: a.key }))) : E.empty('Nessuno strumento in portafoglio', 'trend')}
    ${E.section('Strumenti', inv.length ? E.rows(inv.map(p => E.row({ icon: 'trend', label: p.label, statusText: p.quality.state !== 'effective' ? QUALITY[p.quality.state] : '',
      detail: `${p.broker || 'Broker'} · ${qty(p.s.qty)} quote`, trailing: money(p.carrying), action: 'p5-instrument', id: p.id }))) : '', { count: inv.length || null })}
    ${E.rows([E.row({ icon: 'coins', label: 'Risultato e proventi', detail: `Latente ${res.unrealized === null ? 'N/D' : plain(res.unrealized)} · proventi netti ${plain(res.income)}`, trailing: ms(res.total), action: 'p5-go', id: 'results' }),
      ...broker.map(a => E.row({ icon: 'accounts', label: a.label, detail: 'Liquidità del broker (non inclusa nel valore strumenti)', trailing: money(st.model.now.lines.find(l => l.accountId === a.id)?.minor ?? 0n) })),
      E.row({ icon: 'percent', label: 'Allocazione e target', action: 'p5-go', id: 'allocation' })])}
    ${st.model.legacy.length ? E.section('Aggregati da scomporre', E.rows(st.model.legacy.map(a => E.row({ icon: 'layers', label: a.label, detail: 'Saldo storico senza dettaglio: scomponilo nelle posizioni reali',
      trailing: money(a.balance), action: 'p5-split', id: a.id })))) : ''}
    ${E.primary('p5-trade', 'Nuova operazione', { glyphName: 'plus' })}
    ${E.note('Gli investimenti non sono liquidità disponibile: la Disponibilità libera del Piano non li conta.')}` })
}

// Results of the portfolio (part of 04/08): every component separately, each fee once.
export function resultsView(st) {
  const inv = st.model.instruments
  const sum = k => inv.reduce((t, p) => p.results[k] === null || t === null ? null : t + p.results[k], 0n)
  return page(st, { title: 'Risultato e proventi', back: 'p5-back', body: `
    ${centre('Risultato economico cumulato', ms(sum('total')), 'latente + realizzato + proventi netti − commissioni − imposte')}
    <div class="ed-rows w5-kv">${E.kv('Latente', ms(sum('unrealized')))}${E.kv('Realizzato lordo', ms(sum('realizedGross')))}${E.kv('Proventi lordi', money(sum('incomeGross')))}
      ${E.kv('Ritenute', money(-sum('withheld')))}${E.kv('Commissioni', money(-sum('fees')))}${E.kv('Imposte sulle vendite', money(-sum('taxes')))}</div>
    ${E.note('Nessun rendimento annualizzato (non TWR né XIRR): solo euro e rapporti con il denominatore dichiarato. Le posizioni aperte con costo ignoto rendono N/D i totali che ne dipendono.')}` })
}

// ---------- 05 · Instrument ----------
export function instrumentView(st, p) {
  const r = p.results
  const ratio = r.cost !== null && r.cost > 0n && r.unrealized !== null ? Number(r.unrealized * 10000n / r.cost) : null
  const avg = r.averageCost ? `${plain(r.averageCost.cost * 100000000n / r.averageCost.quantity).replace(' €', '')} € per quota` : 'N/D'
  const ops = p.ops.slice().reverse()
  return page(st, { title: p.label, back: 'p5-back', body: `
    ${centre(`${TYPE[p.type] ?? ''} · ${p.broker || 'Broker'}`, money(p.carrying), `${qty(p.s.qty)} quote · ${p.quality.since ? 'valore al ' + day(p.quality.since) : 'al costo'} ${qualityTag(p.quality)}`)}
    <div class="ed-rows w5-kv">${E.kv('Costo residuo', m(r.cost))}${E.kv('Costo medio', avg)}${E.kv('Latente', `${ms(r.unrealized)}<span class="caption"> ${ratio === null ? '' : pct(ratio) + ' sul costo'}</span>`)}
      ${E.kv('Realizzato lordo', ms(r.realizedGross))}${E.kv('Proventi netti', money(r.incomeNet))}${E.kv('Commissioni', money(-r.fees))}${E.kv('Risultato cumulato', ms(r.total))}</div>
    ${p.price ? E.note(`Ultimo prezzo ${qty(decimalOf(p.price))} ${p.currency}${p.s.lastValue?.fx ? ` · cambio ${qty(decimalOf(p.s.lastValue.fx))} € per ${p.currency}` : ''}`) : ''}
    <div class="w5-actions">${E.primary('p5-trade', 'Compra o vendi', { glyphName: 'plus', id: p.id })}</div>
    <div class="pl-quiet">${E.secondary('p5-price', 'Aggiorna prezzo', p.id)}${E.secondary('p5-income', 'Provento', p.id)}${p.s.qty === 0n ? E.secondary('p5-archive', 'Archivia', p.id) : ''}</div>
    ${E.section('Operazioni', E.rows(ops.map(o => E.row({ icon: o.type === 'buy' ? 'plus' : o.type === 'sell' ? 'coins' : o.type === 'value' ? 'trend' : 'calendar',
      label: OPS[o.type], detail: `${day(o.date)}${o.quantity && ['buy', 'sell'].includes(o.type) ? ' · ' + qty(decimalOf(o.quantity)) + ' quote' : ''}${o.fee && o.fee !== '0' ? ' · commissione ' + plain(BigInt(o.fee)) : ''}`,
      trailing: o.amount ? money(BigInt(o.amount)) : '', action: ['buy', 'sell', 'value', 'income'].includes(o.type) ? 'p5-correct' : '', id: String(o.n) }))), { count: ops.length })}
    ${ops.some(o => ['buy', 'sell', 'value', 'income'].includes(o.type)) ? E.note('Tocca un’operazione per correggerla: la catena successiva viene ricalcolata e compensata alle sue date, l’originale resta nello storico.') : ''}` })
}
const OPS = { buy: 'Acquisto', sell: 'Vendita', value: 'Valutazione', income: 'Provento', adopt: 'Apertura (posizione esistente)', open: 'Apertura (bene posseduto)', dispose: 'Dismissione' }
const decimalOf = text => { const [w, f = ''] = String(text).split('.'); const neg = w.startsWith('-'); const v = BigInt(neg ? w.slice(1) : w) * 100000000n + BigInt((f + '00000000').slice(0, 8)); return neg ? -v : v }

// ---------- 06 · Trade form (buy / sell, new instrument or share) ----------
export function tradeView(st, f) {
  const isNew = !f.positionId
  const pos = f.positionId ? st.model.positions.find(p => p.id === f.positionId) : null
  const preview = f.preview
  return page(st, { title: isNew ? 'Nuova operazione' : (f.op === 'sell' ? 'Vendita' : 'Acquisto'), back: 'p5-back', body: `
    ${!isNew && pos.class === 'instrument' ? E.segmented('p5-op', [['buy', 'Acquisto'], ['sell', 'Vendita']], id => id === f.op, 'Operazione') : ''}
    ${isNew ? `${E.field('Strumento', 'p5-label', f.label)}${E.chips('p5-itype', Object.entries(TYPE), id => id === f.type)}${E.field('Broker', 'p5-broker', f.broker)}${E.field('ISIN o ticker (facoltativo)', 'p5-ticker', f.ticker)}` : ''}
    ${pos?.class === 'asset' ? E.note(`Quota posseduta ${sharePct(pos.share)}: vendi una parte della quota, al valore del bene intero.`) : ''}
    ${E.field(pos?.class === 'asset' ? 'Quota da vendere (es. 0,25 = 25%)' : 'Quantità', 'p5-qty', f.qtyText, 'inputmode="decimal"')}
    ${E.field(pos?.class === 'asset' ? 'Valore del bene intero €' : 'Prezzo unitario', 'p5-price', f.priceText, 'inputmode="decimal"')}
    ${pos?.class === 'asset' ? '' : `${E.chips('p5-cur', [['EUR', 'EUR'], ['USD', 'USD'], ['GBP', 'GBP'], ['CHF', 'CHF']], id => id === f.currency)}
    ${f.currency !== 'EUR' ? E.field(`Cambio manuale: € per 1 ${f.currency}`, 'p5-fx', f.fxText, 'inputmode="decimal"') : ''}`}
    ${E.field('Commissione €', 'p5-fee', f.feeText, 'inputmode="decimal"')}
    ${f.op === 'sell' ? E.field('Imposta trattenuta €', 'p5-tax', f.taxText, 'inputmode="decimal"') : ''}
    ${E.field('Data (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${E.chips('p5-account', st.cash.map(a => [a.id, a.label]), id => id === f.accountId)}
    ${preview ? previewTrade(preview, f) : ''}
    ${E.formError(f.error)}
    ${preview ? E.primary('p5-trade-confirm', `Conferma ${f.op === 'sell' ? 'vendita' : 'acquisto'}`, { disabled: f.busy }) : E.primary('p5-trade-preview', 'Anteprima', { glyphName: 'scale', disabled: f.busy })}
    ${E.note('Registra un’operazione già avvenuta: non invia ordini al mercato. Il cambio è quello indicato, mai uno corrente applicato al passato.')}` })
}
function previewTrade(p, f) {
  return E.section('Anteprima', `<div class="ed-rows w5-kv">${E.kv('Controvalore', money(p.amount))}${E.kv('Commissione', money(p.fee))}
    ${f.op === 'sell' ? `${E.kv('Costo rilasciato', money(p.release.cost))}${E.kv('Rivalutazione rilasciata', ms(p.release.overlay))}${E.kv('Realizzato lordo', ms(p.amount - p.release.cost))}${E.kv('Realizzato netto', ms(p.amount - p.release.cost - p.fee - p.tax))}${E.kv('Incasso', money(p.amount - p.fee - p.tax))}`
      : E.kv('Uscita dal conto', money(-(p.amount + p.fee)))}
    ${E.kv('Patrimonio netto', ms(-(p.fee + p.tax)))}</div>`)
}

// ---------- 07 · Price / FX ----------
export function priceView(st, f) {
  const pos = st.model.positions.find(p => p.id === f.positionId)
  return page(st, { title: pos.class === 'asset' ? 'Aggiorna valore' : 'Aggiorna prezzo', back: 'p5-back', body: `
    ${centre(pos.label, money(pos.carrying), pos.quality.since ? `ultimo valore al ${day(pos.quality.since)}` : 'al costo, nessuna valutazione')}
    ${E.field(pos.class === 'asset' ? 'Valore del bene intero €' : `Prezzo unitario (${pos.currency})`, 'p5-price', f.priceText, 'inputmode="decimal"')}
    ${pos.currency !== 'EUR' ? E.field(`Cambio manuale: € per 1 ${pos.currency}`, 'p5-fx', f.fxText, 'inputmode="decimal"') : ''}
    ${E.field('Data dell’osservazione (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${E.field('Fonte (facoltativa)', 'p5-source', f.source)}
    ${f.preview ? E.section('Anteprima', `<div class="ed-rows w5-kv">${E.kv('Nuovo valore', money(f.preview.amount))}${E.kv('Variazione', ms(f.preview.delta))}${E.kv('Liquidità', 'invariata')}</div>`) : ''}
    ${E.formError(f.error)}
    ${f.preview ? E.primary('p5-price-confirm', 'Conferma valutazione', { disabled: f.busy }) : E.primary('p5-price-preview', 'Anteprima', { glyphName: 'scale', disabled: f.busy })}
    ${E.note('Una valutazione cambia il patrimonio, mai la liquidità disponibile. Non si registrano prezzi futuri; una data anteriore all’ultima operazione non modifica la catena.')}
    ${E.section('Osservazioni', E.rows(pos.ops.filter(o => ['value', 'open', 'adopt', 'buy', 'sell'].includes(o.type)).slice().reverse().map(o => E.row({ label: day(o.date), detail: OPS[o.type], trailing: o.amount ? money(BigInt(o.amount)) : '' }))))}` })
}

// ---------- 08 · Income ----------
export function incomeView(st, f) {
  const pos = st.model.positions.find(p => p.id === f.positionId)
  return page(st, { title: 'Provento', back: 'p5-back', body: `
    ${centre(pos.label, f.gross ? money(f.gross) : '<span class="money nd">0,00 €</span>', 'Dividendo, cedola o interesse')}
    ${E.field('Importo lordo €', 'p5-gross', f.grossText, 'inputmode="decimal"')}${E.field('Ritenuta €', 'p5-tax', f.taxText, 'inputmode="decimal"')}
    ${E.field('Data (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}${E.chips('p5-account', st.cash.map(a => [a.id, a.label]), id => id === f.accountId)}
    ${E.formError(f.error)}${E.primary('p5-income-confirm', 'Registra provento', { disabled: f.busy })}
    ${E.note('Accredito = lordo − ritenuta. Il provento entra nel risultato del portafoglio una volta sola.')}` })
}

// ---------- 09 · Allocation and target ----------
export function allocationView(st, f) {
  const d = st.model.drift
  return page(st, { title: 'Allocazione', back: 'p5-back', aside: E.headAction('p5-target-edit', f?.editing ? 'Annulla' : 'Target'), body: `
    ${centre('Valore strumenti', money(st.model.totalInvestments), st.model.incomplete.length ? 'Valore noto: alcune valutazioni non sono aggiornate' : '')}
    ${f?.editing ? `${Object.entries(TYPE).map(([k, l]) => E.field(`${l} %`, 'p5-tgt-' + k, f.lines[k] ?? '', 'inputmode="decimal"')).join('')}${E.formError(f.error)}${E.primary('p5-target-save', 'Salva target')}`
      : d ? E.rows(d.map(x => E.row({ label: TYPE[x.key], detail: `attuale ${pct(x.current)} · target ${pct(x.target)}`, trailing: `<span class="w5-pp">${pp(x.drift)}</span>` })))
        : E.rows(st.model.allocation.map(a => E.row({ label: TYPE[a.key], trailing: pct(a.bp) })))}
    ${d && !f?.editing ? E.section('Prospetto di riequilibrio', E.rows(d.filter(x => x.move !== null && x.move !== 0n).map(x => E.row({ label: TYPE[x.key], detail: x.move > 0n ? 'da aumentare' : 'da ridurre', trailing: ms(x.move) }))) + E.note('Informativo, sui valori noti: nessun ordine, nessuna stima di imposte.')) : ''}
    ${st.model.indicators.concentration ? E.note(`Concentrazione: la classe più grande (${TYPE[st.model.indicators.concentration.key]}) pesa ${pct(st.model.indicators.concentration.bp)}.`) : ''}` })
}

// ---------- 10–14 · Assets ----------
export function assetsView(st) {
  const list = st.model.assets.filter(a => a.state === 'active')
  const by = Object.keys(ASSET).map(k => [k, list.filter(a => a.type === k)]).filter(([, l]) => l.length)
  const total = list.reduce((t, a) => t + a.carrying, 0n)
  return page(st, { title: 'Beni', back: 'p5-back', aside: E.headAction('p5-asset-new', 'Nuovo'), body: `
    ${centre('Valore per la quota posseduta', money(total), `${list.length} ${list.length === 1 ? 'bene' : 'beni'}`)}
    ${by.length ? by.map(([k, l]) => E.section(ASSET[k], E.rows(l.map(a => E.row({ icon: k === 'property' ? 'home' : k === 'vehicle' ? 'transport' : 'coins', label: a.label,
      statusText: a.quality.state === 'stale' ? 'Obsoleto' : '', detail: `quota ${sharePct(a.share)} · valutato il ${day(a.quality.since ?? a.ops[0]?.date)}`, trailing: money(a.carrying), action: 'p5-asset', id: a.id }))))).join('')
      : E.empty('Nessun bene registrato', 'home')}
    ${E.note('Un veicolo in leasing non è un bene posseduto: è tra gli impegni.')}` })
}
export function assetView(st, a) {
  const debt = a.ties.reduce((t, x) => t + (x.exposure ?? 0n), 0n)
  const whole = a.s.lastValue?.price ? decimalOf(a.s.lastValue.price) / 1000000n : null
  return page(st, { title: a.label, back: 'p5-back', body: `
    ${centre(`${ASSET[a.type]} · proprietà ${sharePct(a.share)}`, m(a.equity), 'Equity personale')}
    ${a.ties.length ? `<p class="w5-under"><span>Valore ${a.carrying !== null ? plain(a.carrying) : 'N/D'}</span><span>Debito imputato ${a.equity === null ? 'N/D' : plain(debt)}</span></p>${stack([{ v: debt, tone: 'd' }, { v: a.carrying > debt ? a.carrying - debt : 0n, tone: 'a' }], 'Parte finanziata e parte posseduta')}` : ''}
    <div class="ed-rows w5-kv">${E.kv('Ultima valutazione', `${money(a.carrying)}<span class="caption"> ${day(a.quality.since)} ${qualityTag(a.quality)}</span>`)}
      ${whole !== null ? E.kv('Valore del bene intero', money(whole)) : ''}${E.kv('Quota posseduta', sharePct(a.share))}${E.kv('Costo di carico', m(a.results.cost))}
      ${a.results.cost !== null ? E.kv('Rivalutazione sul costo', ms(a.results.unrealized)) : E.kv('Variazione dal valore di apertura', ms(a.carrying - BigInt(a.ops[0]?.amount ?? a.carrying)))}${a.ltv !== null ? E.kv('LTV personale', pct(a.ltv)) : ''}</div>
    ${a.ties.length ? E.section('Finanziamenti collegati', E.rows(a.ties.map(t => E.row({ icon: 'calendar', label: t.label, detail: t.exposure === null ? 'quota del debito non attribuita: equity N/D' : 'quota del residuo attribuita a questo bene', trailing: m(t.exposure), action: 'p5-loan', id: t.financingId })))) : ''}
    ${st.links.length ? E.section('Redditi e costi effettivi', E.rows(st.links.map(l => E.row({ label: l.label, detail: `${day(l.date)} · ${l.role === 'income' ? 'reddito' : 'costo'}`, trailing: money(l.minor), action: 'p5-unlink', id: l.id })))) : ''}
    <div class="w5-actions">${E.primary('p5-price', 'Aggiorna valore', { glyphName: 'trend', id: a.id })}</div>
    <div class="pl-quiet">${a.type === 'property' && st.yields ? E.secondary('tl-property', 'Rendimento e costi', a.id) : ''}${E.secondary('p5-trade', 'Vendi una quota', a.id)}${E.secondary('p5-dispose', 'Dismetti', a.id)}</div>
    ${E.section('Storico', E.rows(a.ops.slice().reverse().map(o => E.row({ label: OPS[o.type], detail: day(o.date), trailing: o.amount ? money(BigInt(o.amount)) : '' }))))}` })
}
export function assetNewView(st, f) {
  return page(st, { title: 'Nuovo bene', back: 'p5-back', body: `
    ${E.segmented('p5-amode', [['open', 'Già posseduto'], ['acquire', 'Acquisto ora']], id => id === f.mode, 'Origine')}
    ${E.field('Nome', 'p5-label', f.label)}${E.chips('p5-atype', Object.entries(ASSET), id => id === f.type)}
    ${E.field('Valore del bene intero €', 'p5-whole', f.wholeText, 'inputmode="decimal"')}${E.field('Quota posseduta % (es. 50)', 'p5-share', f.shareText, 'inputmode="decimal"')}
    ${f.mode === 'acquire' ? `${E.field('Costi accessori € (notaio, imposte)', 'p5-fee', f.feeText, 'inputmode="decimal"')}${E.chips('p5-account', st.cash.map(a => [a.id, a.label]), id => id === f.accountId)}` : ''}
    ${E.field('Data (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${f.preview ? E.section('Anteprima', `<div class="ed-rows w5-kv">${E.kv('Valore per la tua quota', money(f.preview.amount))}${f.mode === 'acquire' ? E.kv('Uscita dal conto', money(-(f.preview.amount + f.preview.fee))) + E.kv('Patrimonio netto', ms(-f.preview.fee)) : E.kv('Patrimonio netto', ms(f.preview.amount)) + E.kv('Liquidità', 'invariata')}</div>`) : ''}
    ${E.formError(f.error)}
    ${f.preview ? E.primary('p5-asset-confirm', 'Conferma', { disabled: f.busy }) : E.primary('p5-asset-preview', 'Anteprima', { glyphName: 'scale' })}
    ${E.note(f.mode === 'open' ? 'Un bene già posseduto entra con la sua apertura: non è una spesa recente e il costo resta ignoto (N/D).' : 'Il prezzo della quota e i costi escono dal conto una sola volta. Un finanziamento si collega dal debito.')}` })
}
export function disposeView(st, f) {
  const a = st.model.positions.find(p => p.id === f.positionId)
  return page(st, { title: 'Dismissione', back: 'p5-back', body: `
    ${centre(a.label, ms(-a.carrying), 'Variazione del patrimonio netto')}
    ${E.field('Motivo (obbligatorio)', 'p5-reason', f.reason)}${E.field('Data (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${E.formError(f.error)}${E.primary('p5-dispose-confirm', 'Conferma dismissione', { disabled: f.busy })}
    ${E.note('Per una vendita con incasso usa «Vendi una quota». La dismissione resta nello storico: il bene non viene cancellato.')}` })
}

// ---------- 15–20 · Debts ----------
export function debtsView(st) {
  const fin = st.model.financings
  const owned = fin.filter(f => f.nature !== 'leasing'), leases = fin.filter(f => f.nature === 'leasing')
  const g = st.model.now.groups
  return page(st, { title: 'Debiti e impegni', back: 'p5-back', aside: E.headAction('p5-loan-new', 'Nuovo'), body: `
    ${centre('Passività', money(st.model.now.liabilities), 'Capitale residuo imputabile, scoperti e carte')}
    ${E.section('Finanziamenti', owned.length ? E.rows(owned.map(f => E.row({ icon: f.nature === 'mortgage' ? 'home' : 'calendar', label: f.label, statusText: f.state === 'cancelled' ? 'Annullato' : f.open.some(d => d.state === 'overdue') ? 'Scaduto, da confermare' : f.verifying ? 'Da verificare' : '',
      detail: `${NATURE[f.nature]}${f.current?.payment ? ' · rata ' + plain(BigInt(f.current.payment)) : ''}`, trailing: m(f.owed), action: 'p5-loan', id: f.id }))) : E.empty('Nessun finanziamento registrato', 'calendar'))}
    ${(g.overdraft || g.cardDebt || g.otherLiabilities) ? E.section('Altre passività', E.rows([g.overdraft ? E.row({ label: 'Scoperti', trailing: money(g.overdraft) }) : '', g.cardDebt ? E.row({ label: 'Debiti carte', trailing: money(g.cardDebt) }) : '', g.otherLiabilities ? E.row({ label: 'Altre passività', trailing: money(g.otherLiabilities) }) : ''].filter(Boolean))) : ''}
    ${leases.length ? E.section('Leasing (impegni, non patrimonio)', E.rows(leases.map(f => E.row({ icon: 'transport', label: f.label, detail: `canone ${f.current?.payment ? plain(BigInt(f.current.payment)) : 'N/D'} · ${f.open.length} canoni residui`, action: 'p5-loan', id: f.id })))) : ''}` })
}
export function loanView(st, f) {
  const lease = f.nature === 'leasing'
  const next = f.open[0] ?? null
  const plan = f.plan && !f.plan.nd ? f.plan : null
  const repaid = f.paidPrincipal
  if (lease) return page(st, { title: f.label, back: 'p5-back', body: `
    ${centre('Leasing', m(f.current?.payment ? BigInt(f.current.payment) : null), 'Canone')}
    <div class="ed-rows w5-kv">${E.kv('Canoni residui', String(f.open.length))}${E.kv('Prossimo canone', next ? day(next.date) : '—')}${E.kv('Riscatto (facoltativo)', m(f.current?.buyout ? BigInt(f.current.buyout) : null))}</div>
    ${E.note('Il veicolo in leasing non è un bene posseduto e il riscatto facoltativo non è un debito certo. I canoni sono impegni nel Piano e nel Radar.')}
    ${next ? E.primary('p5-pay', 'Registra canone', { glyphName: 'check', id: f.id }) : ''}
    ${E.section('Canoni', E.rows(f.dues.slice(0, 12).map(d => E.row({ label: day(d.date), statusText: DUE[d.state], trailing: m(d.expected) }))))}` })
  if (f.state === 'cancelled') return page(st, { title: f.label, back: 'p5-back', body: `
    ${centre(NATURE[f.nature], money(0n), 'Erogazione annullata')}
    ${E.note(`Erogazione del ${day(f.disbursement?.date)} annullata il ${day(f.cancelled?.date)}: i movimenti restano nello storico, compensati da uno storno.`)}` })
  return page(st, { title: f.label, back: 'p5-back', aside: E.headAction('p5-terms', 'Condizioni', f.id), body: `
    ${centre(NATURE[f.nature], m(f.owed), 'Capitale residuo effettivo')}
    ${f.current?.principal ? `${stack([{ v: f.owed ?? 0n, tone: 'd' }, { v: BigInt(f.current.principal) > (f.owed ?? 0n) ? BigInt(f.current.principal) - (f.owed ?? 0n) : 0n, tone: 'a' }], 'Capitale residuo e rimborsato')}<p class="w5-under"><span>Residuo</span><span>Rimborsato</span></p>` : ''}
    <div class="ed-rows w5-kv">${E.kv('Rata contrattuale', m(f.current?.payment ? BigInt(f.current.payment) : null))}
      ${plan?.rows[0] ? E.kv('Prossima rata (modello)', `${plain(plan.rows[0].principal)} capitale · ${plain(plan.rows[0].interest)} interessi`) : E.kv('Piano stimato', f.plan?.nd ? 'N/D: ' + (ND[f.plan.nd] ?? f.plan.nd) : 'N/D')}
      ${E.kv('Tasso nominale (TAN)', f.current ? `${qty(decimalOf(f.current.rate) * 100n)} %${f.current.rateType === 'variable' ? ' variabile' : ' fisso'}` : 'N/D')}
      ${f.current?.cap ? E.kv('Cap', `${qty(decimalOf(f.current.cap) * 100n)} %`) : ''}${f.current?.taeg ? E.kv('TAEG (informativo)', `${qty(decimalOf(f.current.taeg) * 100n)} %`) : ''}
      ${E.kv('Rimborsato finora', money(repaid))}${E.kv('Interessi pagati', money(f.paidInterest))}
      ${f.contractTotal ? E.kv('Debito totale del contratto', money(BigInt(f.contractTotal))) : ''}${f.responsibility ? E.kv('Tua responsabilità', sharePct(decimalOf(f.responsibility))) : ''}
      ${f.disbursement ? E.kv('Erogazione', `${money(BigInt(f.disbursement.received))}<span class="caption"> ricevuti il ${day(f.disbursement.date)} · costi ${plain(BigInt(f.disbursement.costs))}</span>`) : ''}
      ${f.binding ? E.kv('Ricorrenza del Radar', `${escape(f.bindingLabel ?? 'collegata')}<span class="caption"> dal ${day(f.binding.from)}</span>`) : ''}</div>
    ${f.verifying ? E.note(`${f.verifying} ${f.verifying === 1 ? 'pagamento' : 'pagamenti'} con quota capitale da verificare: il residuo non li considera finché non sono ripartiti.`) : ''}
    <div class="w5-actions">${E.primary('p5-pay', 'Registra pagamento', { glyphName: 'check', id: f.id })}</div>
    <div class="pl-quiet">${E.secondary('p5-sim-prepay', 'Simula rimborso extra', f.id)}${E.secondary('p5-schedule', 'Rate e piano', f.id)}${f.binding ? '' : E.secondary('p5-bind', 'Collega al Radar', f.id)}${f.disbursement && f.paidPrincipal === 0n && !f.installments.some(i => !i.reversed) ? E.secondary('p5-cancel', 'Annulla erogazione', f.id) : ''}</div>
    ${f.binding ? E.note('Le rate alla stessa data e per lo stesso importo della ricorrenza collegata sono le sue scadenze: un solo impegno in Radar, Piano, Disponibilità libera, Autonomia e calendario. Una rata copre la scadenza per l’uscita di cassa; il debito scende della quota capitale; la spesa economica è interessi e costi.') : ''}
    ${f.open.length ? E.section(f.binding ? 'Rate del finanziamento' : 'Prossime rate', E.rows(f.open.slice(0, 4).map(d => E.row({ label: day(d.date), statusText: DUE[d.state], detail: d.conflict ? CONFLICT[d.conflict] : d.contractual !== undefined ? `ridotta al debito residuo · contratto ${m(d.contractual)}` : d.estimated ? 'importo stimato' : '', trailing: m(d.expected - d.paid) })))) : ''}
    ${f.conflicts?.any ? conflictView(f) : ''}
    ${E.note('Il piano è un modello dichiarato (rata costante sul TAN), non il piano della banca: non modifica mai il capitale effettivo.')}` })
}
// Unified obligations: why a due of a bound financing is not the Radar's, and what the Radar withholds (never deleted).
const CONFLICT = { missing: 'non nella ricorrenza a questa data · resta del finanziamento', amount: 'importo diverso dalla ricorrenza · resta del finanziamento', payments: 'pagamenti diversi nel Radar · resta del finanziamento', moved: 'rinviata nel Radar · resta dovuta alla data del contratto' }
function conflictView(f) {
  const w = f.conflicts.withheld
  const within = w.filter(x => !x.afterContract), after = w.filter(x => x.afterContract)
  return E.section('Collegamento da riallineare', `${E.note(`La ricorrenza collegata non corrisponde più al finanziamento${f.conflicts.dues.length ? `: ${f.conflicts.dues.length} ${f.conflicts.dues.length === 1 ? 'rata resta' : 'rate restano'} del finanziamento alla data del contratto` : ''}.${within.length ? ` ${within.length} ${within.length === 1 ? 'scadenza' : 'scadenze'} della ricorrenza in altre date o importi non ${within.length === 1 ? 'è contata' : 'sono contate'} nel Radar.` : ''}${after.length ? ' La ricorrenza continua dopo l’ultima rata: le sue scadenze non sono contate.' : ''} Riallinea la ricorrenza nel Radar (importo, date o fine) oppure scollegala.`)}
    ${within.length ? E.rows(within.slice(0, 4).map(x => E.row({ label: day(x.date), statusText: 'Non contata', detail: 'scadenza della ricorrenza', trailing: m(x.amount) }))) : ''}
    <div class="pl-quiet">${E.secondary('p5-unbind', 'Scollega dal Radar', f.id)}</div>`)
}
const DUE = { paid: 'Pagato', partial: 'Pagato in parte', verify: 'Da verificare', overdue: 'Scaduto, da confermare', planned: 'Previsto', extinguished: 'Estinta (debito rimborsato)' }
export function scheduleView(st, f) {
  const plan = f.plan && !f.plan.nd ? f.plan : null
  const done = f.installments.slice().reverse()
  return page(st, { title: 'Rate e piano', back: 'p5-back', body: `
    ${E.section('Pagamenti effettivi', done.length ? E.rows(done.map(i => E.row({ label: day(i.date), statusText: i.reversed ? (i.state === 'aligned' ? 'Ripartito' : 'Annullata') : i.state === 'verify' ? 'Da verificare' : '',
      action: i.state === 'verify' && !i.reversed ? 'p5-align' : '', id: i.state === 'verify' && !i.reversed ? i.eventId : '',
      detail: i.state === 'aligned' ? 'registrato come spesa generica, poi ripartito' : i.principal === null ? 'quota capitale non nota · tocca per ripartire' : `${plain(BigInt(i.principal))} capitale · ${plain(BigInt(i.interest))} interessi${i.cost !== '0' ? ' · ' + plain(BigInt(i.cost)) + ' costi' : ''}${i.aligned ? ' · ripartito da una spesa' : ''}`, trailing: money(BigInt(i.total)) }))) : E.empty('Nessun pagamento registrato'), { count: done.length })}
    ${E.section('Piano stimato (modello)', plan ? `<div class="w5-table" role="table" aria-label="Piano stimato">${plan.rows.slice(0, 24).map(r => `<p role="row"><span>${day(r.date)}</span><span>${money(r.principal)}</span><span>${money(r.interest)}</span><span>${money(r.balance)}</span></p>`).join('')}</div>
      <p class="caption">Data · capitale · interessi · residuo. ${plan.rows.length > 24 ? `Prime 24 di ${plan.rows.length}.` : ''} Interessi stimati totali ${plain(plan.totals.interest)}.</p>` : E.note('Piano N/D: ' + (ND[f.plan?.nd] ?? 'condizioni incomplete')))}` })
}
export function payView(st, f, loan) {
  const lease = loan.nature === 'leasing'
  return page(st, { title: lease ? 'Registra canone' : 'Registra pagamento', back: 'p5-back', body: `
    ${lease ? '' : E.segmented('p5-paymode', [['installment', 'Rata'], ['prepay', 'Rimborso extra'], ['verify', 'Già registrato'], ['align', 'Ripartisci']], id => id === f.mode, 'Tipo')}
    ${f.bound4 && f.mode === 'installment' ? `${E.note(`Scadenze della ricorrenza «${f.bound4.label ?? ''}» del Radar${loan.open.length ? ' e rate del finanziamento' : ''}.`)}${E.chips('p5-duekey', [...f.bound4.dues.map(d => [d.due, `${day(d.due)} · ${plain(d.amount)}${d.status === 'overdue' ? ' · scaduta' : d.status === 'partial' ? ' · residuo' : ''}`]),
        ...loan.open.map(d => [d.key, `${day(d.date)} · ${plain(d.expected - d.paid)} · del finanziamento`])].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, 6), id => id === f.dueKey)}`
      : ['installment', 'verify', 'align'].includes(f.mode) && !(f.mode === 'align' && f.bound4) ? E.chips('p5-duekey', loan.open.slice(0, 6).map(d => [d.key, `${day(d.date)}${d.state === 'overdue' ? ' · scaduta' : ''}`]), id => id === f.dueKey) : ''}
    ${f.mode === 'installment' || f.mode === 'align' ? `${lease ? '' : E.field('Quota capitale €', 'p5-principal', f.principalText, 'inputmode="decimal"')}${E.field(lease ? 'Canone €' : 'Interessi €', 'p5-interest', f.interestText, 'inputmode="decimal"')}${E.field('Costi €', 'p5-cost', f.costText, 'inputmode="decimal"')}` : ''}
    ${f.mode === 'prepay' ? `${E.field('Capitale rimborsato €', 'p5-principal', f.principalText, 'inputmode="decimal"')}${E.field('Costo di estinzione €', 'p5-cost', f.costText, 'inputmode="decimal"')}` : ''}
    ${['verify', 'align'].includes(f.mode) ? (f.candidates.length ? E.rows(f.candidates.map(c => E.row({ label: c.label, detail: `${day(c.date)}${c.verify ? ' · da verificare' : ''}`, trailing: money(c.minor), selected: f.eventId === c.id, action: 'p5-pick', id: c.id }))) : E.empty('Nessun movimento disponibile')) : ''}
    ${diffChoice(f)}
    ${!['verify', 'align'].includes(f.mode) ? `${E.field('Data (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}${E.chips('p5-account', st.cash.map(a => [a.id, a.label]), id => id === f.accountId)}` : ''}
    ${f.mode === 'align' && f.total !== null ? `<div class="ed-rows w5-kv">${E.kv('Nuova uscita dal conto', money(0n))}${E.kv('Debito', ms(-f.principal))}${E.kv('Spesa economica', money(f.total - f.principal))}</div>` : ''}
    ${f.total !== null && f.mode !== 'align' ? `<div class="ed-rows w5-kv">${E.kv('Uscita dal conto', money(-f.total))}${lease ? '' : E.kv('Capitale residuo dopo', m(loan.owed === null ? null : loan.owed - f.principal))}${E.kv('Patrimonio netto', ms(-(f.total - f.principal)))}</div>` : ''}
    ${E.formError(f.error)}${E.primary('p5-pay-confirm', 'Conferma', { disabled: f.busy })}
    ${E.note(f.mode === 'align' ? 'La spesa già registrata diventa la rata che era: stessa data e stessa uscita, ripartita in capitale (riduce il debito), interessi e costi (spesa economica). L’originale resta nello storico, compensato.'
      : f.mode === 'verify' ? 'Il movimento è già nel libro: la rata risulta pagata senza una seconda uscita. La quota capitale resta da verificare: nessuna ripartizione inventata.'
      : 'Capitale: riduce il debito, non è un consumo. Interessi e costi sono costi economici. La scadenza risulta pagata una sola volta.')}` })
}
export function termsView(st, f) {
  return page(st, { title: f.financingId ? 'Condizioni' : 'Nuovo finanziamento', back: 'p5-back', body: `
    ${f.financingId ? E.note('Le nuove condizioni valgono dalla loro data: rate già maturate e capitale effettivo non cambiano.') : `${E.chips('p5-nature', Object.entries(NATURE), id => id === f.nature)}${E.field('Nome', 'p5-label', f.label)}
      ${f.nature !== 'leasing' ? `${E.segmented('p5-origin', [['existing', 'Debito esistente'], ['new', 'Nuova erogazione']], id => id === f.origin, 'Origine')}
        ${E.field(f.origin === 'new' ? 'Capitale finanziato €' : 'Capitale residuo oggi €', 'p5-balance', f.balanceText, 'inputmode="decimal"')}
        ${f.origin === 'new' ? `${E.field('Costi iniziali € (istruttoria, imposte)', 'p5-upfront', f.upfrontText, 'inputmode="decimal"')}${E.chips('p5-account', st.cash.map(a => [a.id, a.label]), id => id === f.accountId)}${disbursePreview(f)}` : ''}` : ''}`}
    ${E.field(f.nature === 'leasing' ? 'Canone €' : 'Rata contrattuale €', 'p5-payment', f.paymentText, 'inputmode="decimal"')}
    ${f.nature !== 'leasing' ? `${E.field('TAN % annuo', 'p5-rate', f.rateText, 'inputmode="decimal"')}${E.segmented('p5-ratetype', [['fixed', 'Fisso'], ['variable', 'Variabile']], id => id === f.rateType, 'Tasso')}
      ${f.rateType === 'variable' ? E.field('Cap % (facoltativo)', 'p5-cap', f.capText, 'inputmode="decimal"') : ''}${E.field('TAEG % (informativo)', 'p5-taeg', f.taegText, 'inputmode="decimal"')}` : E.field('Riscatto facoltativo €', 'p5-buyout', f.buyoutText, 'inputmode="decimal"')}
    ${E.field('Rate residue', 'p5-n', f.nText, 'inputmode="numeric"')}${E.field('Prossima scadenza (gg/mm/aaaa)', 'p5-first', f.firstText, 'inputmode="numeric"')}
    ${E.field(!f.financingId && f.origin === 'new' && f.nature !== 'leasing' ? 'Data dell’erogazione (gg/mm/aaaa)' : 'Valida dal (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${E.formError(f.error)}${E.primary('p5-terms-save', 'Salva', { disabled: f.busy })}
    ${!f.financingId && f.nature !== 'leasing' ? E.note(f.origin === 'new' ? 'Erogazione: il conto riceve il netto, il debito è il capitale finanziato, i costi iniziali sono una spesa. Il capitale ricevuto non è un reddito: il patrimonio cambia solo dei costi.'
      : 'Un debito che esisteva già entra con la sua apertura, per la parte a tuo carico: non è un’entrata né una spesa.') : ''}` })
}

// C1: received = financed capital − initial costs, shown before saving; the engine checks the same rule.
function disbursePreview(f) {
  const debt = euroText(f.balanceText), costs = String(f.upfrontText ?? '').trim() === '' ? 0n : euroText(f.upfrontText)
  if (!debt || costs === null || costs >= debt) return ''
  return `<div class="ed-rows w5-kv">${E.kv('Accredito sul conto', money(debt - costs))}${E.kv('Debito', money(debt))}${E.kv('Costi iniziali (spesa)', money(costs))}${E.kv('Patrimonio netto', ms(-costs))}</div>`
}
const euroText = t => { const x = String(t ?? '').trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); if (!/^\d{1,13}(\.\d{1,2})?$/.test(x)) return null; const [w, d = ''] = x.split('.'); return BigInt(w) * 100n + BigInt((d + '00').slice(0, 2)) }
// C4: the amount paid differs from the due's: the person says whether it is partial or the due's real amount (D77).
function diffChoice(f) {
  const due = f.bound4 && f.mode === 'installment' ? f.bound4.dues.find(d => d.due === f.dueKey) : null
  if (!due || f.total === null || f.total === due.amount) return ''
  return `${E.note(`Importo diverso dalla scadenza (${plain(due.amount)}).`)}${E.chips('p5-diff', [...(f.total < due.amount ? [['partial', 'Pagamento parziale']] : []), ['final', 'Importo reale della scadenza']], id => id === f.difference)}`
}

// ---------- C3 · Correction of an operation ----------
export function correctView(st, f, pos) {
  const r = f.preview, trade = ['buy', 'sell'].includes(f.type)
  return page(st, { title: 'Correggi ' + (OPS[f.type] ?? '').toLowerCase(), back: 'p5-back', body: `
    ${centre(pos.label, money(pos.carrying), `${qty(pos.s.qty)} quote oggi`)}
    ${trade ? `${E.field('Quantità', 'p5-qty', f.qtyText, 'inputmode="decimal"')}${E.field('Prezzo unitario', 'p5-price', f.priceText, 'inputmode="decimal"')}${E.field('Commissione €', 'p5-fee', f.feeText, 'inputmode="decimal"')}
      ${f.type === 'sell' ? E.field('Imposta trattenuta €', 'p5-tax', f.taxText, 'inputmode="decimal"') : ''}` : ''}
    ${f.type === 'value' ? E.field('Prezzo unitario', 'p5-price', f.priceText, 'inputmode="decimal"') : ''}
    ${f.type === 'income' ? `${E.field('Importo lordo €', 'p5-gross', f.grossText, 'inputmode="decimal"')}${E.field('Ritenuta €', 'p5-tax', f.taxText, 'inputmode="decimal"')}` : ''}
    ${E.field('Data (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${E.field('Motivo (obbligatorio)', 'p5-reason', f.reason)}
    ${r ? E.section('Catena ricalcolata', `<div class="ed-rows w5-kv">${E.kv('Quantità', `${qty(r.quantity)}<span class="caption"> prima ${qty(r.before.quantity)}</span>`)}
      ${E.kv('Valore di carico', `${money(r.carrying)}<span class="caption"> prima ${plain(r.before.carrying ?? pos.carrying)}</span>`)}${E.kv('Costo residuo', m(r.cost))}
      ${E.kv('Realizzato lordo', ms(r.realized))}${E.kv('Patrimonio netto', ms(r.carrying - pos.carrying))}</div>`) : ''}
    ${E.formError(f.error)}
    ${r ? E.primary('p5-fix-confirm', 'Applica correzione', { disabled: f.busy }) : E.primary('p5-fix-preview', 'Anteprima', { glyphName: 'scale', disabled: f.busy })}
    ${E.note('Le operazioni successive vengono ricalcolate con le regole del contratto: quelle che cambiano sono stornate alle loro date e registrate di nuovo, le altre restano. Nessuna quantità può diventare negativa a nessuna data; i periodi chiusi non si toccano.')}` })
}

// ---------- C1 · Cancel a disbursement ----------
export function cancelView(st, f, loan) {
  return page(st, { title: 'Annulla erogazione', back: 'p5-back', body: `
    ${centre(loan.label, money(BigInt(loan.disbursement.debt)), `erogato il ${day(loan.disbursement.date)}`)}
    <div class="ed-rows w5-kv">${E.kv('Uscita dal conto', money(-BigInt(loan.disbursement.received)))}${E.kv('Debito', ms(-BigInt(loan.disbursement.debt)))}${E.kv('Patrimonio netto', ms(BigInt(loan.disbursement.costs)))}</div>
    ${E.field('Motivo (obbligatorio)', 'p5-reason', f.reason)}
    ${E.formError(f.error)}${E.primary('p5-cancel-confirm', 'Annulla erogazione', { disabled: f.busy })}
    ${E.note('Solo un’erogazione senza rate: l’evento viene stornato, non cancellato. Per un errore negli importi annulla e registra di nuovo.')}` })
}

// ---------- C4 · Link a financing to a Radar recurrence ----------
export function bindView(st, f, loan) {
  return page(st, { title: 'Collega al Radar', back: 'p5-back', body: `
    ${centre(loan.label, m(loan.current?.payment ? BigInt(loan.current.payment) + BigInt(loan.current.cost ?? '0') : null), 'Rata da collegare (spese incluse)')}
    ${f.options.length ? E.section('Ricorrenza del Radar', E.rows(f.options.map(o => E.row({ icon: 'calendar', label: o.label, detail: o.anchor ? 'dal ' + day(o.anchor) : '', trailing: money(o.minor), selected: f.recurrenceId === o.id, action: 'p5-bind-pick', id: o.id }))))
      : E.empty('Nessuna ricorrenza in uscita da collegare', 'calendar')}
    ${E.field('Dalla scadenza del (gg/mm/aaaa)', 'p5-date', f.dateText, 'inputmode="numeric"')}
    ${E.formError(f.error)}${E.primary('p5-bind-confirm', 'Collega', { disabled: f.busy || !f.options.length })}
    ${E.note('Scegli tu la ricorrenza: importo o descrizione uguali non bastano a dire che è la stessa rata. La ricorrenza deve avere una scadenza a ogni data di rata, per lo stesso importo (spese incluse), e nessuna scadenza in altre date prima dell\'ultima rata, altrimenti il collegamento è rifiutato. Da quella data ogni rata compare una sola volta, alla sua data. Il collegamento non è un pagamento e non cambia il contratto; le decisioni già registrate non cambiano.')}` })
}
// Unified obligations: the way out of a binding.
export function unbindView(st, f, loan) {
  return page(st, { title: 'Scollega dal Radar', back: 'p5-back', body: `
    ${E.note(`La ricorrenza «${escape(loan.bindingLabel ?? '')}» torna indipendente: le sue scadenze tornano nel Radar come impegni della ricorrenza e le rate di «${escape(loan.label)}» restano del finanziamento, ciascuna alla sua data. Pagamenti e decisioni già registrati non cambiano. Se le scadenze della ricorrenza sono le stesse rate, riallineala o chiudila nel Radar.`)}
    ${E.formError(f.error)}${E.primary('p5-unbind-confirm', 'Scollega', { disabled: f.busy })}` })
}

// ---------- C5 · Split a legacy aggregate ----------
export function splitView(st, f) {
  const a = st.model.legacy.find(x => x.id === f.sourceId)
  const r = f.preview
  return page(st, { title: 'Scomponi aggregato', back: 'p5-back', body: `
    ${centre(a?.label ?? 'Aggregato', a ? money(a.balance) : 'N/D', 'Saldo da scomporre')}
    ${f.parts.map((x, i) => E.section(`Parte ${i + 1}`, `${E.field('Strumento', `p5-sp-${i}-label`, x.label)}${E.chips('p5-split-type', Object.entries(TYPE).map(([k, l]) => [`${i}:${k}`, l]), id => id === `${i}:${x.type}`)}
      ${E.field('Valore €', `p5-sp-${i}-amount`, x.amount, 'inputmode="decimal"')}${E.field('Quantità posseduta', `p5-sp-${i}-qty`, x.qty, 'inputmode="decimal"')}${E.field('Costo di carico € (facoltativo)', `p5-sp-${i}-cost`, x.cost, 'inputmode="decimal"')}`)).join('')}
    ${f.parts.length < 10 ? `<div class="pl-quiet">${E.secondary('p5-split-add', 'Aggiungi parte')}</div>` : ''}
    ${r ? E.section('Anteprima', `<div class="ed-rows w5-kv">${E.kv('Totale delle parti', money(r.total))}${E.kv('Resta sull’aggregato', money(r.rest))}${E.kv('Patrimonio netto', 'invariato')}${E.kv('Liquidità', 'invariata')}</div>`) : ''}
    ${E.formError(f.error)}
    ${r ? E.primary('p5-split-confirm', 'Conferma scomposizione', { disabled: f.busy }) : E.primary('p5-split-preview', 'Anteprima', { glyphName: 'scale', disabled: f.busy })}
    ${E.note('Una riclassificazione: nessuna entrata, nessuna spesa, nessun duplicato. Il costo storico resta N/D se non lo indichi: nessun prezzo d’acquisto inventato. La provenienza resta nello storico di ogni posizione.')}` })
}

// ---------- 21–23 · Simulations ----------
export function simView(st, s) {
  const loans = st.model.financings.filter(f => f.nature !== 'leasing' && f.owed > 0n)
  return page(st, { title: 'Simulazioni', back: 'p5-back', body: `
    ${E.segmented('p5-sim-kind', [['prepay', 'Rimborso extra'], ['compare', 'Confronta strategie']], id => id === s.kind, 'Simulazione')}
    ${loans.length ? E.chips('p5-sim-loan', loans.map(f => [f.id, f.label]), id => id === s.loanId) : E.note('Nessun finanziamento con capitale residuo: il confronto usa solo liquidità e investimento.')}
    ${s.kind === 'prepay' ? `${E.field('Somma da rimborsare €', 'p5-sim-amount', s.amountText, 'inputmode="decimal"')}${E.field('Costo di estinzione €', 'p5-sim-cost', s.costText, 'inputmode="decimal"')}
      ${E.segmented('p5-sim-mode', [['term', 'Riduci la durata'], ['payment', 'Riduci la rata']], id => id === s.mode, 'Effetto')}`
      : `${E.field('Capitale da destinare €', 'p5-sim-amount', s.amountText, 'inputmode="decimal"')}${E.field('Orizzonte (mesi)', 'p5-sim-h', s.hText, 'inputmode="numeric"')}
      ${E.field('Quota al debito %', 'p5-sim-debt', s.debtText, 'inputmode="decimal"')}${E.field('Quota all’investimento %', 'p5-sim-inv', s.invText, 'inputmode="decimal"')}
      ${E.field('Rendimento ipotetico % annuo', 'p5-sim-rate', s.rateText, 'inputmode="decimal"')}${E.field('Commissione d’ingresso %', 'p5-sim-fee', s.feeText, 'inputmode="decimal"')}${E.field('Costo annuo %', 'p5-sim-ter', s.terText, 'inputmode="decimal"')}`}
    ${E.formError(s.error)}${E.primary('p5-sim-run', 'Simula', { glyphName: 'scale' })}
    ${E.note('Simulazione in memoria: nessun movimento, nessun impegno, nessuna modifica al libro. Ipotesi tue, nessuna fiscalità, nessuna raccomandazione.')}` })
}
export function simResultView(st, r, s) {
  if (s.kind === 'prepay') {
    const x = r
    return page(st, { title: 'Rimborso extra', back: 'p5-back', body: x.nd || x.refused ? `${E.empty(x.refused === 'PREPAYMENT_EXCEEDS_BALANCE' ? 'La somma supera il capitale residuo.' : 'Simulazione N/D: ' + (ND[x.nd] ?? x.nd))}` : `
      ${centre('Interessi stimati risparmiati', ms(x.interestSaved), 'al netto del costo di estinzione')}
      <div class="pl-ba" role="table" aria-label="Prima e dopo"><p class="h"></p><p class="h">Prima</p><p class="h">Dopo</p><p class="h"></p>
        ${row('Rata', x.before.payment, x.after.payment)}${row('Interessi stimati', x.before.interest, x.after.interest)}<p>Rate residue</p><p class="v">${x.before.dues}</p><p class="v">${x.after.dues}</p><p class="d"></p>
        <p>Ultima rata</p><p class="v">${day(x.before.end)}</p><p class="v">${day(x.after.end)}</p><p class="d"></p></div>
      ${x.liquidity.before !== null ? `<div class="ed-rows w5-kv">${E.kv('Disponibilità libera oggi', money(x.liquidity.before))}${E.kv('Dopo il rimborso', ms(x.liquidity.after))}</div>` : ''}
      ${x.liquidity.deficit ? E.note('La somma supera la disponibilità libera: userebbe denaro già destinato a impegni o riserve. Valuta prima il Piano.', 'alert') : ''}
      <p class="pl-nothing">Nessun movimento registrato.</p>${E.primary('p5-back', 'Modifica simulazione', { glyphName: 'scale' })}` })
  }
  const names = { cash: 'Tieni liquidità', debt: 'Rimborsa il debito', invest: 'Investi', mix: 'Strategia mista' }
  const list = Object.entries(r)
  const base = r.cash && !r.cash.nd && !r.cash.refused ? r.cash.netWorth : null
  const ok = list.filter(([, v]) => !v.nd && !v.refused)
  const lo = ok.reduce((t, [, v]) => v.netWorth < t ? v.netWorth : t, ok[0]?.[1].netWorth ?? 0n), hi = ok.reduce((t, [, v]) => v.netWorth > t ? v.netWorth : t, lo)
  const width = v => hi === lo ? 100 : 8 + Number((v - lo) * 92n / (hi - lo))
  return page(st, { title: 'Confronto', back: 'p5-back', body: `
    <p class="caption w5-hyp">Capitale ${plain(s.capital)} · ${s.horizon} mesi · stessa rata mensile per tutti · rendimento ipotetico ${escape(s.rateText || '—')} % · nessuna fiscalità</p>
    ${E.section('Saldo del perimetro a fine orizzonte', `<div class="w5-bars">${list.map(([k, v]) => `<div class="w5-bar"><p><span>${names[k]}</span><span>${v.nd ? 'N/D' : v.refused ? '—' : ms(v.netWorth)}</span></p>
      ${v.nd || v.refused ? `<p class="caption">${v.nd ? escape(ND[v.nd] ?? v.nd) : 'supera il capitale residuo'}</p>` : `<i style="width:${width(v.netWorth)}%"></i>${base !== null && k !== 'cash' ? `<p class="caption">rispetto alla liquidità ${plain(v.netWorth - base).replace(/^(?!−)/, '+')}</p>` : ''}`}</div>`).join('')}</div>`)}
    ${ok.map(([k, v]) => E.section(names[k], `<div class="ed-rows w5-kv">${E.kv('Liquidità', money(v.cash))}${E.kv('Investimento', money(v.investment))}${E.kv('Debito residuo', money(v.debt))}${E.kv('Interessi e costi del debito', money(v.interest))}${E.kv('Commissioni', money(v.fees))}</div>`)).join('')}
    ${E.note('Saldo del perimetro = liquidità + investimento − debito simulati: solo il capitale destinato e il finanziamento scelto, non tutto il patrimonio. Le rate risparmiate restano liquidità simulata.')}
    ${E.note('Il valore futuro di un investimento è incerto. Nessuna strategia è indicata come migliore.')}
    <p class="pl-nothing">Nessun movimento registrato.</p>${E.primary('p5-back', 'Modifica ipotesi', { glyphName: 'scale' })}` })
}
const row = (label, b, a) => `<p>${escape(label)}</p><p class="v">${plain(b).replace(' €', '')}</p><p class="v">${plain(a).replace(' €', '')}</p><p class="d">${a - b === 0n ? '' : (a > b ? '+' : '−') + plain(a > b ? a - b : b - a).replace(' €', '')}</p>`

// ---------- 24–25 · Indicators ----------
export const METRICS = {
  netWorth: ['Patrimonio netto', 'Attività − passività del libro, a oggi. Lo stesso numero di Home.'],
  financial: ['Patrimonio finanziario netto', 'Conti, conti vincolati, investimenti e crediti − tutte le passività. Esclude immobili e altri beni.'],
  liquidNet: ['Patrimonio liquido netto', 'Saldi disponibili positivi − scoperti − debiti carte. Esclude investimenti e conti vincolati; non sottrae riserve né impegni (li considera la Disponibilità libera).'],
  leverage: ['Indebitamento', 'Passività / attività, con attività positive e tutti i valori noti. N/D se manca un valore.'],
  debtService: ['Servizio del debito', 'Rate contrattuali mensili (capitale + interessi) / reddito netto medio osservato degli ultimi mesi completi. Il leasing è indicato a parte. N/D se i mesi non sono coperti.'],
  savings: ['Tasso di risparmio', '(Reddito netto − consumo economico) / reddito netto, media degli ultimi mesi completi. Esclusi giroconti, aperture, rivalutazioni e risultati degli investimenti.'],
  concentration: ['Concentrazione', 'Peso della classe di strumenti più grande sul valore noto del portafoglio. Nessuna soglia di «salute».'],
  autonomy: ['Autonomia', 'Dal Piano (Phase 04): mesi di spesa essenziale coperti da oggi senza entrate.'],
  free: ['Disponibilità libera', 'Dal Piano (Phase 04): liquidità ammissibile − impegni − carte − riserve, fino a fine mese.']
}
export function indicatorsView(st) {
  const i = st.model.indicators
  const auto = st.plan?.autonomy, sts = st.plan?.sts
  const v = { netWorth: ms(i.netWorth), financial: ms(i.financial), liquidNet: ms(i.liquidNet), leverage: pct(i.leverage), debtService: pct(i.debtService), savings: pct(i.savings),
    concentration: i.concentration ? `${TYPE[i.concentration.key]} ${pct(i.concentration.bp)}` : 'N/D',
    autonomy: auto && auto.status !== 'nd' ? `${(auto.emergency / 10).toFixed(1).replace('.', ',')} mesi` : 'N/D', free: sts && sts.status !== 'unknown' ? money(sts.free) : 'N/D' }
  return page(st, { title: 'Indicatori', back: 'p5-back', body: `
    ${centre('Patrimonio netto', money(i.netWorth), `al ${day(st.today)}`)}
    ${E.rows(Object.keys(METRICS).filter(k => k !== 'netWorth').map(k => E.row({ label: METRICS[k][0], trailing: `<span class="w5-metric">${v[k]}</span>`, action: 'p5-metric', id: k })))}
    ${E.note('Ogni indicatore ha data, perimetro e fonti; N/D quando un dato indispensabile manca. Nessun punteggio sintetico.')}` })
}
export function metricView(st, k) {
  const i = st.model.indicators
  const parts = {
    financial: [['Attività finanziarie', i.financial + i.liabilities], ['Passività', -i.liabilities]],
    liquidNet: [['Liquidità disponibile', st.model.now.groups.liquidity ?? 0n], ['Scoperti', -(st.model.now.groups.overdraft ?? 0n)], ['Debiti carte', -(st.model.now.groups.cardDebt ?? 0n)]],
    leverage: [['Passività', i.liabilities], ['Attività', i.assets]],
    debtService: [['Rate mensili', i.serviceMonthly], ['Reddito netto medio', i.flowsComplete ? i.income : null], ['Leasing (a parte)', i.leasingMonthly]],
    savings: [['Reddito netto medio', i.flowsComplete ? i.income : null], ['Consumo medio', i.flowsComplete ? i.consumption : null]]
  }[k] ?? []
  return page(st, { title: METRICS[k][0], back: 'p5-back', body: `
    ${E.note(METRICS[k][1])}
    ${parts.length ? `<div class="ed-rows w5-kv">${parts.map(([l, x]) => E.kv(l, m(x))).join('')}</div>` : ''}
    ${['debtService', 'savings'].includes(k) ? E.note(`Periodo: ultimi ${i.flowMonths} mesi completi${i.flowsComplete ? '' : ' — non coperti dal libro: N/D'}.`) : ''}
    ${k === 'leverage' && i.missingValues.length ? E.note(`N/D: ${i.missingValues.length} beni senza valore.`) : ''}
    ${['autonomy', 'free'].includes(k) ? E.secondary('p5-mode', 'Apri il Piano', 'piano') : ''}` })
}

// ---------- Home row and movement link ----------
export const homeRow = (nw, privacy) => `<button class="list-row" data-action="p5-open" aria-label="Patrimonio netto${privacy ? '' : ''}">
  <span class="list-label">Patrimonio netto<span class="caption">Patrimonio · storico, portafoglio, beni, debiti</span></span><span class="list-value">${money(nw)}</span></button>`
export const movementWealth = ({ assets, canVerify, linked }) => linked ? E.section('Patrimonio', E.note(linked)) : (assets.length || canVerify) ? E.section('Patrimonio',
  `${assets.length ? E.rows(assets.map(a => E.row({ icon: 'home', label: 'Collega a ' + a.label, detail: 'reddito o costo di questo bene', action: 'p5-link-asset', id: a.id }))) : ''}${canVerify ? `<div class="pl-quiet">${E.secondary('p5-link-loan', 'È una rata già pagata')}</div>` : ''}`) : ''

export const P05_CSS = `
.wealth5 .w5-switch { margin: var(--s2) 0 var(--s3); }
.wealth5 .w5-centre { text-align: center; }
.wealth5 .w5-centre .ed-figure { font-size: clamp(34px, 10.5vw, 44px); font-weight: 200; }
.wealth5 .w5-centre .ed-context { justify-content: center; }
.wealth5 .ed-pair { margin-top: var(--s4); }
.w5-stack { display: flex; gap: 2px; height: 10px; margin: var(--s4) 0 var(--s2); border-radius: 6px; overflow: hidden; }
.w5-stack i { display: block; min-width: 3px; }
.w5-stack .a { background: #E6D3AE; } .w5-stack .b { background: #C4A875; } .w5-stack .c { background: #A88F66; } .w5-stack .d { background: #6E604B; } .w5-stack .e { background: #4F463A; } .w5-stack .f { background: #3A352E; }
.w5-under { display: flex; justify-content: space-between; color: var(--muted); font-size: var(--t-label); margin-top: var(--s3); }
.w5-kv .ed-kv .caption { margin-left: 6px; }
.w5-actions { margin-top: var(--s5); }
.w5-pp, .w5-metric { color: var(--ivory); font-variant-numeric: tabular-nums; }
.w5-table p { display: grid; grid-template-columns: 1.1fr 1fr 1fr 1.2fr; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: var(--t-label); }
.w5-table .money { font-size: var(--t-label); }
.w5-hyp { margin-top: var(--s3); }
.w5-bars { display: grid; gap: var(--s4); margin-top: var(--s3); }
.w5-bar p { display: flex; justify-content: space-between; color: var(--ivory); font-size: var(--t-body); }
.w5-bar i { display: block; height: 8px; margin-top: 8px; border-radius: 4px; background: var(--gold); opacity: .85; }
.w5-bar .caption { margin-top: 6px; }
.wealth5.private .ed-chart, .wealth5.private .w5-stack { visibility: hidden; }
`
