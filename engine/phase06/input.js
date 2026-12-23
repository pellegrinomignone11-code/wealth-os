import { addDays, addMonthsToDate, daysIncl, monthEndDate, addMonths } from '../phase04/dates.js'
import { calendar } from '../phase03/radar.js'
import { balancesAt, classify } from '../phase05/wealth.js'
import { wealthModel, loanInput } from '../phase05/read.js'
import { schedule } from '../phase05/amortization.js'
import { termsAt, lastClosing, cardDebits, debitFor } from '../phase04/cards.js'
import { event } from './project.js'

const total = a => a.reduce((x, y) => x + y, 0n)
const max = (a, b) => a > b ? a : b
const future = (date, today) => date > today ? date : today

export function forecastInput({ rows, view, reserves, context, date, essentialOf = () => false }) {
  // All signed monetary balances are in PN. Restricted accounts are carried, but not counted as accessible cash.
  const [balances] = balancesAt(rows.events, [date])
  const accounts = rows.accounts.filter(a => a.class === 'asset' && a.monetary && a.openingDate <= date).map(a => {
    const details = view.cash.find(x => x.id === a.id)
    return { id: a.id, label: a.label, cash: balances.get(a.id) ?? 0n, accessible: details?.profile?.terms?.access === 'available',
      access: details?.profile?.terms?.access ?? null, held: BigInt(details?.committed ?? '0') }
  })
  const wealth = wealthModel({ ...rows, balances }, date)
  const classified = classify({ accounts: rows.accounts, balances })
  const debt = total(rows.accounts.filter(a => a.class === 'liability').map(a => max(-(balances.get(a.id) ?? 0n), 0n)))
  const assets = classified.netWorth + debt - total(accounts.map(a => a.cash))
  const missing = new Set()
  for (const a of accounts) if (a.access === null && a.cash !== 0n) missing.add('Accessibilità del conto da verificare: ' + a.label)
  for (const p of wealth.positions) if (p.state === 'active' && ['stale','nd'].includes(p.quality.state)) {
    missing.add('Valutazione da verificare: ' + p.label)
  }
  if (rows.events.some(e => e.date > date)) missing.add('Il libro contiene movimenti già registrati con data futura, esclusi alla data di apertura.')
  const contracts = new Map(view.contracts.map(c => [c.id, c]))
  const cardMap = new Map(view.contracts.filter(c => c.type === 'credit').map(c => [c.id, c]))
  const cardsByInstrument = new Map(view.cards?.map(c => [c.id, c.contractId]) ?? [])
  const cycle = id => rows.records.filter(r => r.kind === 'card-cycle-version' && r.target === id).map(r => r.value)
  const reserveRows = reserves.filter(r => r.state === 'active')
  const opening = { bookId: context.activeBookId, generation: context.generation, revision: context.revision, date, accounts, assets, debt,
    reserved: total(reserveRows.map(r => r.accumulated)), holds: total(accounts.filter(a => a.accessible).map(a => a.held)) }
  const end = addMonthsToDate(date, 60), radar = rows.radar
  const dues = calendar([...radar.recurrences, ...radar.retired], date, daysIncl(date, end) - 1, radar.decisions,
    { versions: radar.versions, changedOn: radar.changedOn }).filter(d => !d.settled && d.amount > 0n)
  const bound = new Map(wealth.financings.filter(f => f.binding).map(f => [f.binding.recurrenceId, f]))
  const accountIds = new Set(accounts.map(a => a.id))
  const pending = [], loans = new Map()
  function push({ id, date: due, type, minor, ...rest }) {
    pending.push({ id, date: future(due, date), openingDue: due <= date, contractualDate: due, type, minor, ...rest })
  }
  for (const d of dues) {
    const f = bound.get(d.recurrenceId)
    if (f && d.due >= f.binding.from) continue // the exact same installment is emitted below from the unified contract, with its split
    if (d.sign > 0n && d.date <= date) { missing.add('Entrata scaduta esclusa fino a conferma: ' + d.label); continue }
    const plan = radar.recurrences.find(r => r.id === d.recurrenceId) ?? radar.retired.find(r => r.id === d.recurrenceId)
    const key = d.recurrenceId + '|' + d.due
    const contract = d.cardId ? contracts.get(cardsByInstrument.get(d.cardId)) : null
    const card = contract?.type === 'credit' ? contract : null
    if (d.estimated) missing.add('Importo indicativo: ' + d.label)
    if (d.cardId && !card && !d.accountId) missing.add('Conto di addebito da confermare: ' + d.label)
    push({ id: key, key, date: d.date, type: d.sign > 0n ? 'income' : card ? 'credit' : 'expense', minor: d.amount,
      label: d.label, recurrenceId: d.recurrenceId, source: d.sign > 0n ? 'income' : 'expense', essential: essentialOf(plan?.categoryId),
      account: d.accountId ?? (contract?.type !== 'credit' ? contract?.funding : null), card })
  }
  for (const f of wealth.financings) {
    if (!f.pending.length && f.owed > 0n && f.state === 'active') missing.add('Piano residuo non disponibile: ' + f.label)
    const input = loanInput(f)
    if (input) loans.set(f.id, { ...input, label: f.label, variable: f.current?.rateType === 'variable',
      versions: input.versions.map(v => ({ ...v, variable: f.versions.find(t => t.from === v.from)?.rateType === 'variable' })) })
    const scheduleByDate = new Map((f.plan?.rows ?? []).map(r => [r.date, r]))
    for (const d of f.pending) {
      const match = d.represented ? dues.find(r => r.recurrenceId === f.binding?.recurrenceId && r.due === d.key) : null
      const amount = d.expected === null ? null : d.expected - d.paid
      const split = scheduleByDate.get(d.date)
      const exactSplit = split?.payment === amount && amount !== null
      const key = match ? match.recurrenceId + '|' + match.due : 'p5:' + f.id + '|' + d.key
      if (amount === null || (f.nature !== 'leasing' && !exactSplit)) missing.add('Ripartizione o importo non determinato: ' + f.label)
      push({ id: 'loan:' + f.id + '|' + d.key, key, date: d.date, label: f.label, recurrenceId: match?.recurrenceId ?? f.binding?.recurrenceId, account: match?.accountId,
        source: 'loan', financing: f.id, type: f.nature === 'leasing' ? 'expense' : 'installment', minor: amount,
        principal: exactSplit ? split.principal : null, interest: exactSplit ? split.interest : null, cost: exactSplit ? split.cost : null })
    }
  }
  const mappedDebt = new Set([...cardMap.values()].map(c => c.liability).concat(wealth.financings.map(f => f.liabilityId)))
  if (rows.accounts.some(a => a.class === 'liability' && !mappedDebt.has(a.id) && (balances.get(a.id) ?? 0n) < 0n)) missing.add('Passività priva di calendario.')
  for (const card of cardMap.values()) {
    const due = -(balances.get(card.liability) ?? 0n)
    for (const d of cardDebits({ ...card, due }, cycle(card.id), date, closing => total(rows.events
      .filter(e => e.date > closing && e.date <= date && !['cardSettlement', 'opening'].includes(e.kind))
      .flatMap(e => e.postings.filter(p => p.accountId === card.liability).map(p => -BigInt(p.minor)))))) {
      if (!d.known) missing.add('Scadenza della carta da verificare: ' + card.label)
      if (d.known) push({ id: d.key, key: d.key, date: d.date, contractualDate: d.scheduled, type: 'settlement', minor: d.amount,
        account: d.accountId, label: card.label, source: 'card' })
    }
  }
  return { opening, pending, loans, missing: [...missing], accounts, accountIds, reserveRows, cycle, end,
    positionValues: wealth.now.groups, saved: rows.records.filter(r => r.kind === 'p06-scenario' && r.state === 'active') }
}

export function monthEvents(date, fields, funding) {
  return Array.from({ length: 60 }, (_, i) => {
    const month = addMonths(date.slice(0, 7), i + 1)
    return Object.entries(fields).filter(([, value]) => value !== null).map(([type, value]) => ({
      id: 'manual:' + month + ':' + type, date: monthEndDate(month), label: { income: 'Entrate aggiuntive', expense: 'Spese variabili aggiuntive', investment: 'Investimenti volontari' }[type],
      source: type, type, minor: value, account: funding, essential: type === 'expense',
    }))
  }).flat()
}

export function normalize(input, { funding, manual = [], flat = false, change = null, extra = [] } = {}) {
  const missing = new Set(input.missing)
  if (!flat) missing.add('Ipotesi di valore nominale invariato da confermare.')
  const base = [...input.pending, ...manual, ...extra]
  if (change) {
    const inputLoan = input.loans.get(change.id)
    const indices = base.flatMap((e, i) => e.financing === change.id ? [i] : [])
    if (!inputLoan || !indices.length || indices.some(i => base[i].principal === null)) throw new Error('Piano del finanziamento insufficiente per ricalcolare le rate.')
    let terms = inputLoan.versions
    if (change.rate !== null) {
      const current = terms.filter(v => v.from <= change.date).at(-1)
      if (!current || !(current.variable ?? change.variable)) throw new Error('La variazione richiede un tasso variabile alla data indicata.')
      const stop = change.to ? addDays(change.to, 1) : null
      const stressed = term => ({ ...term, rate: max(0n, term.rate + change.rate) })
      const reset = stop && !terms.some(v => v.from === stop) ? terms.filter(v => v.from < stop).at(-1) : null
      terms = [...terms.filter(v => v.from < change.date), stressed({ ...current, from: change.date }),
        ...terms.filter(v => v.from > change.date).map(v => (!stop || v.from < stop) && (v.variable ?? change.variable) ? stressed(v) : v),
        ...(reset ? [{ ...reset, from: stop }] : [])].sort((a,b) => a.from.localeCompare(b.from))
    }
    const ordinary = schedule(inputLoan)
    const start = indices.findIndex(i => base[i].contractualDate >= change.date)
    if (start >= 0) {
      const date = base[indices[start]].contractualDate
      const before = (ordinary.rows ?? []).filter(r => r.date < date)
      const balance = inputLoan.balance - total(before.map(r => r.principal)) - change.principal
      if (balance < 0n) throw new Error('Rimborso superiore al capitale residuo alla data scelta.')
      const remaining = indices.slice(start)
      const revised = schedule({ ...inputLoan, firstDue: date, balance, n: remaining.length, versions: terms,
        ...(change.rate !== null ? { payment: null } : {}) })
      if (revised.nd || revised.rows.some((row, i) => row.date !== base[remaining[i]]?.contractualDate) || revised.rows.at(-1)?.balance > 0n) {
        throw new Error('Il nuovo piano non è riconciliabile con le scadenze contrattuali.')
      }
      remaining.forEach((index, i) => {
        const row = revised.rows[i]
        base[index] = { ...base[index], minor: row?.payment ?? 0n, principal: row?.principal ?? 0n, interest: row?.interest ?? 0n, cost: row?.cost ?? 0n }
      })
    } else if (change.principal > 0n) throw new Error('Nessuna rata da ricalcolare dopo il rimborso.')
  }
  const post = []
  for (const e of base) {
    if (e.minor === 0n) continue
    const needsCash = !['valuation', 'reserve', 'credit'].includes(e.type)
    const account = e.account ?? funding
    if ((needsCash && !input.accountIds.has(account)) || (e.minor === null && e.type !== 'installment')) {
      missing.add('Importo o conto da confermare: ' + e.label)
      continue
    }
    post.push({ ...e, account })
    if (e.type === 'credit' && e.card) {
      const versions = input.cycle(e.card.id)
      const terms = termsAt(versions, e.date)
      if (!terms || !input.accountIds.has(e.card.funding)) { missing.add('Regolamento futuro non determinato: ' + e.card.label); continue }
      const closing = lastClosing(terms, e.date)
      const next = closing === e.date ? closing : addMonths(closing.slice(0, 7), 1) + '-' + String(terms.closingDay).padStart(2, '0')
      post.push({ id: e.id + ':settlement', key: e.key, recurrenceId: e.recurrenceId, date: debitFor(terms, next), type: 'settlement', minor: e.minor, linkedCharge: e.id,
        account: e.card.funding, label: 'Addebito · ' + e.card.label, source: 'card' })
    }
  }
  return { snapshot: { ...input.opening, missing: [...missing], coverageReserves: input.reserveRows }, events: post.map(e => event(e)) }
}
