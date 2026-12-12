// Intelligent Card Operations — EXPERIMENTAL (Mandate 001, Workstream D). No planner rule or stored format changes.
// Suggests which open pre-authorization a card expense captures, and splits liquidity into figures that are never
// summed by accident. Suggestions are deterministic and explained; a suggestion is never a confirmation (D34).
//
// Codex review of 743692e, corrected here:
// - same perimeter as the engine: only holds that the engine counts as bank commitments can be estimated as paid;
// - the confirmed figure (prudential) is the engine's own; the estimate is separate and moves by the captured amount only;
// - an estimate needs temporal evidence (the expense recorded after the hold) and a unique pairing;
// - capture is proposed on the same card only, as the engine's capture rule requires;
// - expiry uses the engine boundary (expired when expiresAt <= now) on every path;
// - unknown accessibility stays unknown, never zero and never available.
import { integer } from '../domain/money.js'

const DAY = 86_400_000
export const RULES = Object.freeze({
  expiredGraceDays: 7,     // a capture often arrives a few days after the hold expired (hotels, car rental)
  tipToleranceBps: 2000,   // restaurants and fuel: the final amount may exceed the hold by up to 20%
  partialMinShareBps: 2500, // a partial capture below 25% of the hold is more likely an unrelated purchase (a coffee)
  maxCandidates: 3
})
const bps = (part, whole) => whole === 0n ? 0n : part * 10000n / whole
const min = (a, b) => a < b ? a : b
const positive = value => value > 0n ? value : 0n
const live = hold => ['open', 'partial'].includes(hold.state)
const expiredAt = (hold, now) => hold.expiresAt <= now // engine: pending() is zero from expiresAt on

// Read-only evidence the engine already stores, without any format change: the audit sequence of each hold.create and
// of each recorded command, and the book's civil date at which the hold was recorded (audit clock.today).
// A purchase recorded before its hold existed, or dated before the day the hold was created, cannot be its capture.
// (D34 approves storing the creation date; until its contract is approved, the audit entry is the evidence.)
export async function holdEvidence(port, view) {
  const bookId = view.control.activeBookId
  const audit = await port.transaction(['audit'], 'readonly', tx => tx.list('audit', [bookId]))
  const sequence = new Map(audit.map(entry => [entry.command.id, entry.sequence]))
  const day = new Map(audit.map(entry => [entry.command.id, entry.clock?.today ?? null]))
  return { ...view, holds: view.holds.map(hold => ({ ...hold, createdSequence: sequence.get(hold.id) ?? null,
    createdOn: hold.createdOn ?? day.get(hold.id) ?? null })),
    sequenceOf: commandId => sequence.get(commandId),
    // An expense being entered now (Quick Entry) follows every recorded command.
    nextSequence: audit.length + 1 }
}

// Temporal evidence (Codex review of 67418aa): recording order and effective date are TWO conditions.
//   'before'     — either one proves the expense precedes the hold (recorded earlier, or dated before the hold's day);
//   'after'      — both are known and both say the expense follows the hold;
//   'incomplete' — nothing contradicts the pairing, but one of the two is missing: never preselected, never estimated.
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
function chronology(hold, movement) {
  const sequences = Number.isSafeInteger(hold.createdSequence) && Number.isSafeInteger(movement.sequence)
  const dates = isDate(hold.createdOn) && isDate(movement.date)
  if (sequences && movement.sequence <= hold.createdSequence) return 'before'
  if (dates && movement.date < hold.createdOn) return 'before'
  return sequences && dates ? 'after' : 'incomplete'
}

// movement: { cardId, minor, date (YYYY-MM-DD), sequence?, merchant? }; view from accountsView() (+ holdEvidence).
export function suggestHoldMatches({ holds, cards }, movement, now) {
  const card = cards.find(c => c.id === movement.cardId)
  if (!card) return { candidates: [], preselect: null, reason: 'Carta sconosciuta' }
  const amount = integer(movement.minor)
  const candidates = []
  for (const hold of holds) {
    if (!live(hold) || hold.cardId !== card.id) continue // the engine captures only on the same card
    const when = chronology(hold, movement)
    if (when === 'before') continue
    const remaining = integer(hold.remaining)
    const expired = expiredAt(hold, now)
    if (expired && (Date.parse(now) - Date.parse(hold.expiresAt)) / DAY > RULES.expiredGraceDays) continue
    const reasons = ['stessa carta']
    let score = 40
    let capture
    if (amount === remaining) { score += 50; capture = 'total'; reasons.push('importo identico') }
    else if (amount < remaining) {
      if (bps(amount, remaining) < BigInt(RULES.partialMinShareBps)) continue
      score += 30; capture = 'partial'; reasons.push('importo inferiore: cattura parziale')
    }
    else if (bps(amount - remaining, remaining) <= BigInt(RULES.tipToleranceBps)) {
      score += 15; capture = 'excess'; reasons.push('importo superiore entro il 20%: serve conferma')
    } else continue
    if (expired) { score -= 15; reasons.push('preautorizzazione scaduta: serve conferma') }
    if (when === 'incomplete') reasons.push('evidenza temporale incompleta: serve conferma')
    else reasons.push('registrata dopo la preautorizzazione')
    if (movement.merchant && hold.merchant && movement.merchant.toLowerCase() === hold.merchant.toLowerCase()) {
      score += 10; reasons.push('stesso esercente')
    }
    candidates.push({ holdId: hold.id, score, capture, remaining: remaining.toString(), reasons,
      needsConfirmation: capture === 'excess' || expired || when === 'incomplete' })
  }
  candidates.sort((a, b) => b.score - a.score || (a.holdId < b.holdId ? -1 : 1))
  const top = candidates.slice(0, RULES.maxCandidates)
  // Preselect only when exactly one candidate exists and it needs no confirmation. The user still confirms.
  const preselect = top.length === 1 && !top[0].needsConfirmation ? top[0].holdId : null
  return { candidates: top, preselect, reason: top.length > 1 ? 'Più preautorizzazioni compatibili: scegli tu' :
    top.length ? null : 'Nessuna preautorizzazione compatibile' }
}

// Open holds that an expense recorded WITHOUT a link probably captured: shown as "probably already paid".
// movements: recent card expenses { id, cardId, minor, date, holdId, sequence }.
// Only candidates the suggester would not ask to confirm qualify (same rule on both paths). Each hold is paired with at
// most one movement and each movement with at most one hold, best score first (D28). A pairing with an equally good
// alternative on either side is reported with ambiguous: true and never moves the estimate. Nothing is released here.
export function probableDuplicates({ holds, cards }, movements, now) {
  const pairs = []
  for (const movement of movements.filter(m => !m.holdId)) {
    for (const c of suggestHoldMatches({ holds, cards }, movement, now).candidates) {
      if (c.needsConfirmation || !['total', 'partial'].includes(c.capture)) continue
      pairs.push({ holdId: c.holdId, movementId: movement.id, score: c.score, reasons: c.reasons,
        minor: min(integer(movement.minor), integer(c.remaining)).toString() })
    }
  }
  pairs.sort((a, b) => b.score - a.score || (a.movementId < b.movementId ? -1 : a.movementId > b.movementId ? 1 : a.holdId < b.holdId ? -1 : 1))
  const flagged = []
  for (const pair of pairs) {
    if (flagged.some(f => f.holdId === pair.holdId || f.movementId === pair.movementId)) continue
    const rivals = pairs.filter(p => p !== pair && p.score === pair.score && (p.holdId === pair.holdId || p.movementId === pair.movementId))
    flagged.push({ holdId: pair.holdId, movementId: pair.movementId, minor: pair.minor, reasons: pair.reasons, ambiguous: rivals.length > 0 })
  }
  return flagged
}

// Figures that must never be added together. Bank credit (overdraft, card limit) is NOT money owned.
// availablePrudential is the engine's accessibleOwn summed over accounts whose access is known to be 'available'
// (confirmed: no suggestion moves it). availableEstimated adds back only the captured amounts of unique,
// temporally evidenced pairings on holds the engine counts as bank commitments. Unknown access is listed, not guessed.
export function liquidityBreakdown(view, duplicates = []) {
  const counted = hold => live(hold) && hold.effectiveState !== 'expired' &&
    view.contracts.some(c => c.id === hold.contractId && c.type !== 'credit') // engine perimeter of `committed`
  const holdsById = new Map(view.holds.map(hold => [hold.id, hold]))
  const paidByAccount = new Map(), likelyByAccount = new Map()
  for (const d of duplicates) {
    const hold = holdsById.get(d.holdId)
    if (!hold || !counted(hold)) continue
    const amount = min(integer(d.minor), integer(hold.remaining))
    likelyByAccount.set(hold.funding, (likelyByAccount.get(hold.funding) ?? 0n) + amount)
    if (!d.ambiguous) paidByAccount.set(hold.funding, (paidByAccount.get(hold.funding) ?? 0n) + amount)
  }
  let booked = 0n, committed = 0n, likelyPaid = 0n, prudential = null, estimated = null, overdraft = 0n
  const unknownAccess = []
  for (const account of view.cash) {
    const balance = integer(account.booked), held = integer(account.committed)
    booked += balance
    committed += held
    likelyPaid += likelyByAccount.get(account.id) ?? 0n
    const access = account.profile?.terms?.access
    if (access === 'available') {
      prudential = (prudential ?? 0n) + positive(balance - held)
      estimated = (estimated ?? 0n) + positive(balance - held + min(paidByAccount.get(account.id) ?? 0n, held))
      if (account.overdraft !== null) {
        const used = balance - held < 0n ? held - balance : 0n
        overdraft += positive(integer(account.overdraft) - used)
      }
    } else if (access !== 'restricted') unknownAccess.push(account.id)
  }
  const cardCredit = view.contracts.filter(c => c.estimatedLimit !== null)
    .reduce((sum, c) => sum + positive(integer(c.estimatedLimit)), 0n)
  return {
    booked: booked.toString(),                         // saldo contabile
    committed: committed.toString(),                   // somme impegnate dal motore (debito e prepagata)
    committedLikelyPaid: likelyPaid.toString(),        // di cui probabilmente già registrate come spesa (anche ambigue)
    availablePrudential: prudential?.toString() ?? null, // Verificato: vista del motore, nessun suggerimento
    availableEstimated: estimated?.toString() ?? null,   // Stima: solo abbinamenti univoci e successivi alla preautorizzazione
    availabilityComplete: unknownAccess.length === 0,
    unknownAccess: unknownAccess.sort(),               // accessibilità ignota: né disponibile né zero
    overdraftUsable: overdraft.toString(),             // fido utilizzabile: è debito, non patrimonio
    cardCreditAvailable: cardCredit.toString()         // credito disponibile sulle carte: è debito, non patrimonio
  }
}
