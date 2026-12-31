// M2 · Wealth Intelligence 1.0 (B1) — eighteen deterministic checks on the person's own book, offline. Pure functions: they
// only READ figures already computed by the shared rules (insights, radar, planning, wealth) and say what deserves a look.
// No second formula for a figure the app already shows, no score, no advice, no promise. Each check returns either signals
// or the reason why it cannot say anything (N/D); each signal states figures, period, rule and hypotheses.
import { addDays, dayDiff } from '../../../engine/phase03/radar.js'
import { simulate, divRound } from '../../../engine/phase03/insights.js'
import { addMonths, monthIndex } from '../../../engine/phase04/dates.js'

export const LIMITS = Object.freeze({
  liquidityDays: 90, dueDays: 7, longDueDays: 30, increaseDays: 90, feeMonths: 12, feeMinMinor: 100n,
  driftBp: 500, concentrationBp: 4000, debtServiceBp: 3300, subscriptionMonths: 3, reductions: [1000, 1500, 2000, 3000], reductionBp: 1500
})
export const RULES = Object.freeze([
  ['liquidity', 'Carenza di liquidità'], ['dues', 'Scadenze imminenti o insolute'], ['budget', 'Superamento del budget'],
  ['increases', 'Aumenti delle spese ricorrenti'], ['anomalies', 'Spese anomale'], ['duplicates', 'Impegni forse duplicati'],
  ['missing', 'Informazioni mancanti'], ['review', 'Revisione del mese'], ['growing', 'Categorie in forte aumento'],
  ['small', 'Piccole spese ripetute'], ['goals', 'Obiettivi in ritardo'], ['autonomy', 'Autonomia sotto l’obiettivo'],
  ['fees', 'Costi bancari'], ['valuations', 'Valutazioni da aggiornare'], ['drift', 'Scostamento dall’allocazione'],
  ['concentration', 'Concentrazione degli investimenti'], ['debt', 'Peso delle rate sul reddito'], ['merchants', 'Nuovi esercenti insoliti']
])
export const LABEL = Object.fromEntries(RULES)
// Three levels, by what they ask: act (a date or a limit is at stake) · check (worth verifying) · know (for information).
export const LEVELS = ['act', 'check', 'know']

const eur = v => { const n = BigInt(v), a = n < 0n ? -n : n; return `${n < 0n ? '−' : ''}${String(a / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(a % 100n).padStart(2, '0')} €` }
const pct = bp => { const t = Math.round(Math.abs(bp) / 10); return `${bp < 0 ? '−' : ''}${Math.floor(t / 10)},${t % 10} %` }
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const itDay = d => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${d.slice(0, 4)}`
const itMonth = m => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const months = n => `${Math.floor(n / 10)},${n % 10}`
const inDays = n => n === 0 ? 'oggi' : n === 1 ? 'domani' : `tra ${n} giorni`
const sum = list => list.reduce((a, b) => a + b, 0n)
const nd = reason => ({ signals: [], nd: reason })
const ok = signals => ({ signals, nd: null })
// facts: [label, text]; movementIds: the movements behind the figure; go: the page of the app where it is handled.
const signal = (rule, key, level, title, detail, more = {}) => ({ rule, key, level, title, detail, estimate: false, facts: [], movementIds: [], go: null, hypothesis: null, reduce: null, minor: 0n, ...more })

const LONG = new Set(['quarterly', 'semiannual', 'annual', 'custom-months'])

const checks = {
  // The Radar's own forecast (D78), 90 days: the same figure as Financial Radar.
  liquidity: ({ forecast: f }) => {
    if (!f?.available) return nd('La liquidità disponibile non è nota: completa saldi e condizioni dei conti.')
    if (!f.deficit) return ok([])
    const d = f.deficit
    return ok([signal('liquidity', `liq:${d.current ? 'now' : d.date}`, 'act', d.current ? 'La liquidità è già sotto zero' : `Possibile carenza di liquidità il ${itDay(d.date)}`,
      d.current ? `Mancano ${eur(d.amount)} considerando saldi e impegni di oggi.` : `Considerando gli impegni registrati potrebbero mancare ${eur(d.amount)}.`,
      { estimate: true, minor: d.amount, date: d.date, go: ['radar'], facts: [['Liquidità di partenza', eur(f.effective)], ['Punto più basso previsto', eur(f.minimum)],
        ...d.causes.map(c => [`${c.label} · ${itDay(c.date)}`, '−' + eur(c.amount)]), ...(f.recovery ? [['Rientro previsto', itDay(f.recovery.date)]] : [['Rientro', 'non previsto nei prossimi 90 giorni']])],
        why: 'Liquidità effettiva di oggi più entrate e uscite previste dal Financial Radar, giorno per giorno, per 90 giorni.',
        hypothesis: 'Vale solo per gli impegni registrati: spese quotidiane e scadenze non inserite non sono comprese.' })])
  },
  dues: ({ items, today, frequencyOf, noticeOf = () => null, reminders = [] }) => {
    const out = []
    for (const r of reminders) { const n = dayDiff(today, r.date); if (n > r.notice) continue
      out.push(signal('dues', `rem:${r.id}:${r.date}`, n <= 2 ? 'act' : 'know', n < 0 ? `${r.label}: data passata` : `${r.label} ${inDays(n)}`, itDay(r.date), { date: r.date, go: ['tl-open', null, r.go[1]], facts: [['Data', itDay(r.date)]], why: `Data scritta da te, con preavviso di ${r.notice} giorni.` })) }
    for (const i of items) {
      if (i.confirmed || i.settled || i.status === 'skipped' || i.amount === 0n) continue
      const n = dayDiff(today, i.date), late = i.status === 'overdue' || i.date < today
      if (i.sign > 0n && !late) continue
      const chosen = noticeOf(i.recurrenceId), reach = chosen !== null ? chosen : LONG.has(frequencyOf(i.recurrenceId)) ? LIMITS.longDueDays : LIMITS.dueDays
      if (!late && n > reach) continue
      const title = i.sign > 0n ? `${i.label}: entrata attesa non confermata` : late ? `${i.label}: scaduta, da confermare` : `${i.label} scade ${inDays(n)}`
      out.push(signal('dues', `due:${i.recurrenceId}:${i.due}:${late ? 'late' : 'soon'}`, late || n <= 2 ? 'act' : 'know', title,
        `${itDay(i.date)} · ${eur(i.amount)}${i.estimated ? ' (stima)' : ''}`, { minor: i.amount, date: i.date, estimate: Boolean(i.estimated), go: ['radar'],
          facts: [['Data', itDay(i.date)], ['Importo', eur(i.amount) + (i.estimated ? ' (stima)' : '')]],
          why: late ? 'La data è passata e nessun movimento è collegato a questa scadenza.' : chosen !== null ? `Preavviso di ${reach} giorni scelto da te.` : `Preavviso di ${reach} giorni: ${reach === LIMITS.dueDays ? 'scadenza frequente' : 'scadenza trimestrale o più rara'}.` }))
    }
    return ok(out)
  },
  budget: ({ budget: b, category }) => {
    if (!b || (b.total === null && !b.rows.length)) return nd('Nessun budget impostato per il mese in corso.')
    const out = [], p = b.projection
    for (const r of b.rows) if (r.state === 'over' || r.state === 'near')
      out.push(signal('budget', `bud:${b.month}:${r.target}:${r.state}`, r.state === 'over' ? 'act' : 'check', `${category(r.target)}: ${r.state === 'over' ? 'budget superato' : 'vicino al limite'}`,
        r.state === 'over' ? `${eur(-r.rest)} oltre il limite di ${eur(r.limit)}.` : `Restano ${eur(r.rest)} su ${eur(r.limit)}.`,
        { minor: r.spent, go: ['p04-open', ['p04-go', 'budget']], facts: [['Limite', eur(r.limit)], ['Speso', `${eur(r.spent)} · ${pct(r.shareBp)}`], ['Giorno del mese', `${b.elapsed} su ${b.days}`]],
          why: 'Spese del mese nella categoria confrontate con il budget: «vicino» dall’80 %, «superato» oltre il 100 %.' }))
    if (b.total !== null && (b.state === 'over' || p.state === 'over'))
      out.push(signal('budget', `bud:${b.month}:total:${b.state === 'over' ? 'over' : 'risk'}`, 'act', b.state === 'over' ? 'Budget del mese superato' : 'Rischio di superare il budget del mese',
        b.state === 'over' ? `${eur(-b.rest)} oltre ${eur(b.total)}.` : `Stima di fine mese ${eur(p.minor)}, ${eur(p.versus)} oltre il limite.`,
        { minor: b.state === 'over' ? -b.rest : p.versus, estimate: b.state !== 'over', go: ['p04-open', ['p04-go', 'budget']],
          facts: [['Budget totale', eur(b.total)], ['Speso finora', eur(b.spent)], ...(p.available ? [['Scadenze ancora da pagare', eur(p.coming)], ['Proiezione delle spese variabili', eur(p.extension)], ['Stima di fine mese', eur(p.minor)]] : [])],
          why: 'Speso, più le scadenze ancora da pagare, più il ritmo delle sole spese variabili esteso ai giorni che restano.' }))
    return ok(out)
  },
  increases: ({ subscriptions, anomalies, today, merchant, normalize }) => {
    const out = [], seen = new Set(), since = addDays(today, -LIMITS.increaseDays)
    for (const s of subscriptions) { const i = s.increases.at(-1); if (s.state !== 'active' || !i || i.date < since) continue
      seen.add(normalize(s.label))
      out.push(signal('increases', `subscription:${s.id}:${i.date}`, 'check', `${s.label} è aumentato`, `Da ${eur(i.from)} a ${eur(i.to)} dal ${itDay(i.date)}.`,
        { minor: i.to - i.from, go: ['radar', ['m34-go', 'subscriptions']], facts: [['Prima', eur(i.from)], ['Ora', eur(i.to)], ['Costo annuo attuale', eur(s.annual)]], why: 'Confronto fra gli ultimi pagamenti collegati all’abbonamento.' })) }
    for (const a of anomalies) if (a.type === 'increase' && !seen.has(normalize(merchant(a.merchant))))
      out.push(signal('increases', a.key, 'check', `${merchant(a.merchant)} è aumentato`, `${eur(a.observed)} contro ${eur(a.reference)} abituali (${pct(a.bp)} in più).`,
        { minor: a.observed - a.reference, movementIds: a.movementIds, facts: [['Ultimo pagamento', eur(a.observed)], ['Importo abituale', eur(a.reference)]], why: a.reason }))
    return ok(out)
  },
  anomalies: ({ anomalies, category, merchant, enough }) => enough ? ok(anomalies.filter(a => a.type === 'high').map(a => signal('anomalies', a.key, 'check',
    `Spesa insolita: ${a.merchant ? merchant(a.merchant) : category(a.groupId)}`, `${eur(a.observed)} il ${itDay(a.date)}. In ${category(a.groupId)} di solito circa ${eur(a.reference)}.`,
    { minor: a.observed, date: a.date, movementIds: a.movementIds, facts: [['Importo', eur(a.observed)], ['Mediana della categoria', eur(a.reference)]], why: a.reason,
      hypothesis: 'È un segnale statistico, non un giudizio di errore o frode.' }))) : nd('Servono almeno 5 acquisti in una stessa categoria.'),
  // Two active plans that look like one: never merged, never hidden from the figures; the person decides.
  duplicates: ({ recurrences, financings, normalize, nextOf }) => {
    const out = [], list = recurrences.filter(r => r.state === 'active')
    const near = (a, b) => { const x = nextOf(a.id), y = nextOf(b.id); return x && y ? Math.abs(dayDiff(x, y)) <= 3 : false }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]
      if (a.schedule.frequency !== b.schedule.frequency || a.schedule.interval !== b.schedule.interval) continue
      const name = normalize(a.label) === normalize(b.label), same = BigInt(a.minor) === BigInt(b.minor) && near(a, b) && a.kind === b.kind
      if (!name && !same) continue
      out.push(signal('duplicates', `dup:${[a.id, b.id].sort().join(':')}`, 'check', `${a.label} e ${b.label}: forse lo stesso impegno`,
        `${eur(a.minor)} e ${eur(b.minor)}, stessa frequenza${name ? ' e stesso nome' : ' e date vicine'}.`,
        { minor: BigInt(b.minor), go: ['radar', ['m34-go', 'recurrences']], facts: [[a.label, eur(a.minor)], [b.label, eur(b.minor)]], why: 'Due ricorrenze attive con stessa frequenza e stesso nome, oppure con importo uguale e date entro 3 giorni.',
          hypothesis: 'Finché restano due, le previsioni li contano entrambi.' }))
    }
    for (const f of financings) { if (f.binding || f.state === 'cancelled' || !f.current?.payment || !(f.owed > 0n)) continue
      const pay = BigInt(f.current.payment)
      for (const r of list) { if (!['mortgage', 'loan', 'leasing'].includes(r.kind)) continue
        const diff = BigInt(r.minor) - pay
        if ((diff < 0n ? -diff : diff) * 50n > pay) continue
        out.push(signal('duplicates', `dup:${f.id}:${r.id}`, 'act', `${r.label}: rata forse contata due volte`, `La ricorrenza di ${eur(r.minor)} e la rata di ${eur(pay)} di «${f.label}» non sono collegate.`,
          { minor: pay, go: ['p5-open', ['p5-go', 'debts']], facts: [['Ricorrenza', eur(r.minor)], ['Rata del finanziamento', eur(pay)]], why: 'Finanziamento non collegato al Radar e ricorrenza di rata con importo uguale entro il 2 %.',
            hypothesis: 'Collegandoli l’impegno viene contato una volta sola.' })) } }
    return ok(out)
  },
  missing: ({ declared, gap, liquidityComplete, unknownCards, noValue, projection, autonomy, recurrences }) => {
    const out = [], add = (id, title, detail, go, why) => out.push(signal('missing', 'miss:' + id, 'check', title, detail, { go, why }))
    if (!declared) add('coverage', 'Copertura dei dati non dichiarata', 'Medie, confronti e proiezioni restano N/D finché non indichi da quando registri tutto.', ['analysis', ['m5-coverage']], 'Senza una data di inizio non si distingue «nessuna spesa» da «spesa non registrata».')
    if (gap > 0n) add('gap', 'Differenze ancora da classificare', `${eur(gap)} nel mese in corso non hanno una spiegazione.`, ['home'], 'Differenza fra il saldo verificato e i movimenti registrati.')
    if (!liquidityComplete) add('liquidity', 'Liquidità non completa', 'Per almeno un conto mancano condizioni o disponibilità.', ['accounts'], 'La disponibilità usa solo conti con accesso dichiarato.')
    for (const c of unknownCards) add('card:' + c.id, `${c.label}: date della carta mancanti`, 'L’addebito è stimato: imposta giorno di chiusura e di addebito.', ['p04-open', ['p04-go', 'cycle']], 'Debito della carta presente, ciclo non registrato.')
    if (noValue.length) add('values:' + noValue.length, 'Beni o strumenti senza valore', `${noValue.join(', ')}: valore mai registrato.`, ['p5-open'], 'Senza un valore il patrimonio usa il costo o resta N/D.')
    if (autonomy?.status === 'nd' && autonomy.reason === 'classification') add('need', 'Spese essenziali da indicare', `Il ${pct(autonomy.unclassifiedBp)} delle spese non è classificato: l’autonomia resta N/D.`, ['analysis', ['m5-go', 'structure']], 'Serve non più del 10 % di spese non classificate.')
    if (!recurrences.length) add('radar', 'Nessuna scadenza registrata', 'Previsioni e disponibilità non conoscono i tuoi impegni.', ['radar'], 'Il Financial Radar è vuoto.')
    void projection
    return ok(out)
  },
  review: ({ review: r, today }) => {
    if (!r) return nd('Nessun mese concluso con movimenti.')
    if (dayDiff(r.month + '-01', today) > 61) return ok([])
    const t = r.overview
    return ok([signal('review', `review:${r.month}`, 'know', `Revisione di ${itMonth(r.month)}`, `Entrate ${eur(t.income)}, uscite ${eur(t.expenses)}${r.toVerify ? `, ${r.toVerify} da verificare` : ''}.`,
      { minor: t.income - t.expenses, go: ['analysis', ['m5-go', 'review']], facts: [['Entrate', eur(t.income)], ['Uscite', eur(t.expenses)], ['Saldo del mese', eur(t.income - t.expenses)],
        ...r.variations.slice(0, 3).map(v => [`${v.label}, sul mese prima`, `${v.delta > 0n ? '+' : ''}${eur(v.delta)}`])], why: 'Riepilogo dell’ultimo mese concluso, con le stesse cifre di Movimenti e Analisi.' })])
  },
  growing: ({ trends, anomalies, category, covered }) => {
    if (!covered) return nd('Servono almeno 4 mesi completi con copertura dichiarata.')
    const out = [], seen = new Set()
    for (const m of trends.moving.filter(x => x.direction === 'up')) { seen.add(m.id)
      out.push(signal('growing', `growing:${m.id}`, 'check', `${category(m.id)} in aumento`, `Media di ${eur(m.recent)} al mese contro ${eur(m.before)} del trimestre precedente.`,
        { minor: m.delta, reduce: m.recent, facts: [['Ultimi 3 mesi', `${eur(m.recent)} al mese`], ['3 mesi precedenti', `${eur(m.before)} al mese`]], why: 'Media degli ultimi 3 mesi completi superiore di almeno il 20 % a quella dei 3 precedenti.' })) }
    for (const a of anomalies) if (a.type === 'category' && !seen.has(a.groupId))
      out.push(signal('growing', a.key, 'check', `${category(a.groupId)}: ${itMonth(a.month)} sopra la media`, `${eur(a.observed)} contro ${eur(a.reference)} di media.`,
        { minor: a.observed - a.reference, movementIds: a.movementIds, reduce: a.reference, facts: [['Spesa del mese', eur(a.observed)], ['Media precedente', eur(a.reference)]], why: a.reason }))
    return ok(out)
  },
  small: ({ patterns, merchant }) => patterns.sufficient ? ok(patterns.small.map(s => signal('small', `small:${s.merchant}`, 'know', `Piccole spese da ${merchant(s.merchant)}`,
    `${s.count} acquisti in 3 mesi, ${eur(s.monthly)} al mese.`, { minor: s.monthly, reduce: s.monthly, movementIds: s.movementIds, facts: [['Acquisti al mese', String(s.perMonth).replace('.', ',')], ['Spesa media mensile', eur(s.monthly)], ['In un anno', eur(s.monthly * 12n)]],
      why: 'Acquisti fino a 10 €, almeno 4 al mese nello stesso posto, negli ultimi 3 mesi completi.' }))) : nd('Servono almeno 30 acquisti in 8 settimane con copertura dichiarata.'),
  goals: ({ goals }) => goals.length ? ok(goals.filter(g => ['late', 'stalled'].includes(g.status)).map(g => signal('goals', `goal:${g.id}:${g.status}`, 'check', `${g.def.label}: ${g.status === 'late' ? 'in ritardo' : 'fermo'}`,
    `Mancano ${eur(g.missing)}${g.needed ? `: servirebbero ${eur(g.needed)} al mese` : ''}.`, { minor: g.missing, estimate: true, go: ['p04-open', ['p04-reserve', g.id]],
      facts: [['Accantonato', eur(g.accumulated)], ['Traguardo', eur(g.target)], ['Ritmo degli ultimi 3 mesi', g.rhythm === null ? 'N/D' : `${eur(g.rhythm)} al mese`], ...(g.estimate ? [['Arrivo stimato', itMonth(g.estimate)]] : []), ...(g.def.date ? [['Data scelta', itDay(g.def.date)]] : [])],
      why: 'Il ritmo medio degli ultimi 3 mesi confrontato con la data che hai scelto.' }))) : nd('Nessun obiettivo con un traguardo.'),
  autonomy: ({ autonomy: a, goalMonths }) => {
    if (!goalMonths) return nd('Imposta i mesi del fondo di emergenza nel Piano.')
    if (a?.status !== 'ok' && a?.status !== 'negative') return nd('Servono 3 mesi completi e le spese essenziali indicate.')
    if (a.emergency >= goalMonths * 10) return ok([])
    return ok([signal('autonomy', `auto:${goalMonths}:${Math.floor(a.emergency / 10)}`, 'check', 'Autonomia sotto il tuo obiettivo', `${months(a.emergency)} mesi contro i ${goalMonths} che hai scelto.`,
      { minor: a.capital ?? 0n, estimate: true, go: ['p04-open', ['p04-go', 'autonomy']], facts: [['Spese essenziali medie', `${eur(a.E)} al mese`], ['Risorse utilizzabili', eur(a.We)], ['Autonomia', `${months(a.emergency)} mesi`]],
        why: 'Liquidità meno debiti delle carte e riserve non utilizzabili, divisa per le spese essenziali medie.' })])
  },
  fees: ({ fees, merchant }) => {
    if (!fees.known) return nd('Il libro non ha una categoria per le commissioni.')
    if (fees.total < LIMITS.feeMinMinor) return ok([])
    return ok([signal('fees', `fees:${fees.to.slice(0, 7)}`, 'know', 'Quanto ti costano banche e carte', `${eur(fees.total)} registrati in ${fees.months} ${fees.months === 1 ? 'mese' : 'mesi'}.`,
      { minor: fees.total, movementIds: fees.ids, facts: [...fees.byMerchant.slice(0, 5).map(([k, v]) => [k ? merchant(k) : 'Senza esercente', eur(v)]), ['Media mensile', eur(divRound(fees.total, BigInt(fees.months)))]], go: ['accounts'],
        why: `Movimenti della categoria Commissioni dal ${itDay(fees.from)} a oggi.`, hypothesis: 'Comprende solo i costi registrati in quella categoria. Il mese in corso conta come mese anche se non è finito.' })])
  },
  valuations: ({ positions, today }) => positions.length ? ok(positions.filter(p => p.quality.state !== 'effective' && p.quality.since).map(p => signal('valuations', `val:${p.id}:${p.quality.since}`, 'check', `${p.label}: valore da aggiornare`,
    `Ultimo riferimento del ${itDay(p.quality.since)}, ${dayDiff(p.quality.since, today)} giorni fa.`, { minor: p.carrying, go: ['p5-open', [p.class === 'instrument' ? 'p5-instrument' : 'p5-asset', p.id]], facts: [['Valore nel patrimonio', eur(p.carrying)], ['Aggiornato il', itDay(p.quality.since)]],
      why: p.class === 'instrument' ? 'Strumenti: valore più vecchio di 7 giorni.' : 'Beni: valore più vecchio di un anno.' }))) : nd('Nessun bene o investimento registrato.'),
  drift: ({ drift, type }) => drift ? ok(drift.filter(d => Math.abs(d.drift) >= LIMITS.driftBp).map(d => signal('drift', `drift:${d.key}:${d.drift > 0 ? 'over' : 'under'}`, 'know', `${type(d.key)} ${d.drift > 0 ? 'sopra' : 'sotto'} la tua quota`,
    `${pct(d.current)} contro il ${pct(d.target)} che hai scelto.`, { minor: d.move === null ? 0n : d.move < 0n ? -d.move : d.move, go: ['p5-open', ['p5-go', 'allocation']], facts: [['Quota attuale', pct(d.current)], ['Quota scelta', pct(d.target)], ...(d.move === null ? [] : [['Differenza in euro', eur(d.move < 0n ? -d.move : d.move)]])],
      why: 'Scostamento di almeno 5 punti dalle quote scelte da te.', hypothesis: 'Confronto informativo: non è un invito a comprare o vendere.' }))) : nd('Nessuna allocazione desiderata impostata.'),
  concentration: ({ instruments, totalInvestments }) => {
    const active = instruments.filter(p => p.state === 'active' && p.carrying > 0n)
    if (active.length < 2) return nd('Servono almeno due investimenti con un valore.')
    return ok(active.map(p => ({ p, bp: Number(p.carrying * 10000n / totalInvestments) })).filter(x => x.bp >= LIMITS.concentrationBp).map(({ p, bp }) => signal('concentration', `conc:${p.id}`, 'know',
      `${p.label} pesa il ${pct(bp)} degli investimenti`, `${eur(p.carrying)} su ${eur(totalInvestments)}.`, { minor: p.carrying, go: ['p5-open', ['p5-go', 'allocation']], facts: [['Valore', eur(p.carrying)], ['Totale investimenti', eur(totalInvestments)], ['Tipo', p.typeLabel]],
        why: 'Un solo strumento vale almeno il 40 % degli investimenti.', hypothesis: 'Un fondo o un ETF può essere diversificato al suo interno: questa verifica guarda solo il peso dello strumento.' })))
  },
  debt: ({ indicators: i, financings }) => {
    if (!financings.length) return nd('Nessun finanziamento registrato.')
    if (i.debtService === null) return nd('Servono tre mesi completi di entrate e l’importo delle rate.')
    if (i.debtService < LIMITS.debtServiceBp) return ok([])
    return ok([signal('debt', `debt:${Math.floor(i.debtService / 500)}`, 'check', `Le rate pesano il ${pct(i.debtService)} delle entrate`, `${eur(i.serviceMonthly)} al mese su ${eur(i.income)} di entrate medie.`,
      { minor: i.serviceMonthly, go: ['p5-open', ['p5-go', 'indicators']], facts: [['Rate mensili', eur(i.serviceMonthly)], ['Entrate medie', eur(i.income)]], why: 'Rate dei finanziamenti divise per le entrate medie degli ultimi 3 mesi completi; avviso dal 33 %.',
        hypothesis: 'La soglia è un riferimento comune, non una regola di legge né un giudizio sul credito.' })])
  },
  merchants: ({ anomalies, merchant, purchases }) => purchases >= 30 ? ok(anomalies.filter(a => a.type === 'unusual').map(a => signal('merchants', a.key, 'check', `Primo pagamento insolito: ${merchant(a.merchant)}`,
    `${eur(a.observed)} il ${itDay(a.date)}, più del 95 % dei tuoi pagamenti.`, { minor: a.observed, date: a.date, movementIds: a.movementIds, facts: [['Importo', eur(a.observed)], ['Soglia dei pagamenti precedenti', eur(a.reference)]], why: a.reason,
      hypothesis: 'È un segnale statistico: verifica solo se riconosci il pagamento.' }))) : nd('Servono almeno 30 acquisti registrati.')
}

// All the checks on one input. disabled: rule ids switched off; dismissed(key): signals the person asked not to see.
// One signal per key: two rules never report the same fact twice.
export function evaluate(input, { disabled = new Set(), dismissed = () => false } = {}) {
  const signals = [], status = [], seen = new Set()
  for (const [id, label] of RULES) {
    if (disabled.has(id)) { status.push({ id, label, state: 'off', count: 0, nd: null }); continue }
    const r = checks[id](input), kept = []
    for (const s of r.signals) { if (seen.has(s.key) || dismissed(s.key)) continue; seen.add(s.key); kept.push(s) }
    signals.push(...kept)
    status.push({ id, label, state: r.nd ? 'nd' : 'on', count: kept.length, nd: r.nd })
  }
  const rank = s => LEVELS.indexOf(s.level)
  signals.sort((a, b) => rank(a) - rank(b) || ((a.date ?? '9999') < (b.date ?? '9999') ? -1 : (a.date ?? '9999') > (b.date ?? '9999') ? 1 : 0) || (b.minor > a.minor ? 1 : b.minor < a.minor ? -1 : a.key < b.key ? -1 : 1))
  return { signals, status }
}
// «Riducendo del 15 %…»: the person's own average and a chosen reduction; a hypothesis, never a promise.
export const reduction = (base, bp) => simulate(base, bp)
// O1: the period of «Costi bancari» — the month in progress and the eleven before it: LIMITS.feeMonths calendar months, never
// thirteen — starting later when the book itself does. The average divides by the months of this period.
export function feeWindow(today, dataFrom) {
  const month = today.slice(0, 7), first = addMonths(month, 1 - LIMITS.feeMonths) + '-01', from = dataFrom && dataFrom > first ? dataFrom : first
  return { from, months: monthIndex(month) - monthIndex(from.slice(0, 7)) + 1 }
}
// What subscriptions cost on average: paid in the last three complete months, never the price list.
export function subscriptionSpending(lines, monthsList, categoryIds) {
  if (monthsList.length < LIMITS.subscriptionMonths) return null
  const last = monthsList.slice(-LIMITS.subscriptionMonths)
  const list = lines.filter(l => l.class === 'expense' && last.includes(l.month) && categoryIds.has(l.categoryId))
  return { months: last, monthly: divRound(sum(list.map(l => l.minor)), BigInt(last.length)), movementIds: [...new Set(list.map(l => l.id))] }
}
