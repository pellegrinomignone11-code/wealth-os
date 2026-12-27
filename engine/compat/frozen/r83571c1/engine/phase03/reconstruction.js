// FC-06 — three different reasons why a book written by an earlier QA build does not replay under this build's rules:
//   · economic: a command of its log is refused by these rules (e.g. BOOK_CONTRACT_INCOMPATIBLE, a D77 completion
//     computed on gross partials): the amounts themselves would differ;
//   · projection: the journal, postings, balances and every amount replay identically; only a DERIVED date differs —
//     the payment date of a due, which earlier builds took from the last payment registered and this build takes as
//     the latest date among the valid payments (P2 «date», 27be097);
//   · corruption: any other difference between what is stored and what the log rebuilds.
// The book is protected in all three cases (D83): nothing is rewritten. The classification only says what differs.

const splitKey = key => { const at = key.lastIndexOf(':'); return { recurrenceId: key.slice(0, at), due: key.slice(at + 1) } }

// → { kind, dates: [{ recurrenceId, due, stored, rebuilt }] }
export function classifyReplay(error) {
  if (error?.code !== 'REPLAY_MISMATCH') return { kind: 'economic', code: error?.code ?? null, dates: [] }
  const stores = error.stores ?? []
  const claims = error.claims ?? []
  const derived = stores.length === 1 && stores[0] === 'claims' && claims.length > 0 &&
    claims.every(c => c.type === 'occurrence' && Array.isArray(c.fields) && c.fields.length === 1 && c.fields[0] === 'paidOn')
  if (!derived) return { kind: 'corruption', code: 'REPLAY_MISMATCH', stores, dates: [] }
  return { kind: 'projection', code: 'REPLAY_MISMATCH', dates: claims.map(c => ({ ...splitKey(c.key), stored: c.stored.paidOn, rebuilt: c.rebuilt.paidOn })) }
}

// Restore preview: decided dues of the copy whose payment date, rebuilt from the log, is not the date of the last
// payment registered (what earlier builds showed). Amounts are not concerned.
export function dateReconstructions(claims) {
  const out = []
  for (const c of claims ?? []) {
    if (c.type !== 'occurrence' || !Array.isArray(c.value?.payments) || c.value.payments.length < 2 || !c.value.paidOn) continue
    const registered = c.value.payments[c.value.payments.length - 1].date
    if (registered !== c.value.paidOn) out.push({ ...splitKey(c.key), registered, rebuilt: c.value.paidOn })
  }
  return out.sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : a.recurrenceId < b.recurrenceId ? -1 : 1)
}

const day = date => date.split('-').reverse().slice(0, 2).join('/')
// The protection reason (book.protect, plain text): readable, without amounts or identifiers beyond the due dates.
export function protectionReason(c) {
  if (c.kind === 'projection') {
    const shown = c.dates.slice(0, 3).map(d => `scadenza ${day(d.due)}: ${day(d.stored)} → ${day(d.rebuilt)}`).join('; ')
    return `Date ricostruite: ${c.dates.length === 1 ? 'una data di pagamento derivata differisce' : c.dates.length + ' date di pagamento derivate differiscono'} (${shown}${c.dates.length > 3 ? '; …' : ''}). Registro e importi identici.`
  }
  if (c.kind === 'corruption') return 'Archivio non coerente con il registro: REPLAY_MISMATCH'
  return 'Replay non riuscito: ' + c.code
}
export const protectionKind = reason => typeof reason !== 'string' ? null : reason.startsWith('Date ricostruite:') ? 'projection'
  : reason.startsWith('Archivio non coerente') ? 'corruption' : 'economic'
