// Intelligent Card Operations — EXPERIMENTAL (Mandate 001, Workstream D). No planner rule or stored format changes.
// Suggests which open pre-authorization a card expense captures, and splits liquidity into figures that are never
// summed by accident. Suggestions are deterministic and explained; nothing is confirmed automatically when ambiguous.
import { integer } from '../domain/money.js'

const DAY = 86_400_000
export const RULES = Object.freeze({
  expiredGraceDays: 7,     // a capture often arrives a few days after the hold expired (hotels, car rental)
  tipToleranceBps: 2000,   // restaurants and fuel: the final amount may exceed the hold by up to 20%
  partialMinShareBps: 2500, // a partial capture below 25% of the hold is more likely an unrelated purchase (a coffee)
  maxCandidates: 3
})
const bps = (part, whole) => whole === 0n ? 0n : part * 10000n / whole

// movement: { cardId, minor, date (YYYY-MM-DD), merchant? }; holds and cards as returned by accountsView().
export function suggestHoldMatches({ holds, cards }, movement, now) {
  const card = cards.find(c => c.id === movement.cardId)
  if (!card) return { candidates: [], preselect: null, reason: 'Carta sconosciuta' }
  const amount = integer(movement.minor)
  const at = Date.parse(movement.date + 'T23:59:59.999Z')
  const candidates = []
  for (const hold of holds) {
    if (!['open', 'partial'].includes(hold.state)) continue
    const sameCard = hold.cardId === card.id
    if (!sameCard && hold.contractId !== card.contractId) continue
    const remaining = integer(hold.remaining)
    if (hold.createdOn && movement.date < hold.createdOn) continue // a purchase cannot capture a later hold
    const expiredDays = (Math.max(Date.parse(now), at) - Date.parse(hold.expiresAt)) / DAY
    if (expiredDays > RULES.expiredGraceDays) continue
    const reasons = [sameCard ? 'stessa carta' : 'altra carta dello stesso contratto']
    let score = sameCard ? 40 : 20
    let capture
    if (amount === remaining) { score += 50; capture = 'total'; reasons.push('importo identico') }
    else if (amount < remaining) {
      if (bps(amount, remaining) < BigInt(RULES.partialMinShareBps)) continue
      score += 30; capture = 'partial'; reasons.push('importo inferiore: cattura parziale')
    }
    else if (bps(amount - remaining, remaining) <= BigInt(RULES.tipToleranceBps)) {
      score += 15; capture = 'excess'; reasons.push('importo superiore entro il 20%: serve conferma')
    } else continue
    if (expiredDays > 0) { score -= 15; reasons.push('preautorizzazione scaduta da poco') }
    if (movement.merchant && hold.merchant && movement.merchant.toLowerCase() === hold.merchant.toLowerCase()) {
      score += 10; reasons.push('stesso esercente')
    }
    candidates.push({ holdId: hold.id, score, capture, remaining: remaining.toString(), reasons,
      needsConfirmation: capture === 'excess' || expiredDays > 0 })
  }
  candidates.sort((a, b) => b.score - a.score || (a.holdId < b.holdId ? -1 : 1))
  const top = candidates.slice(0, RULES.maxCandidates)
  // Preselect only when exactly one candidate exists and it needs no confirmation. The user still confirms.
  const preselect = top.length === 1 && !top[0].needsConfirmation ? top[0].holdId : null
  return { candidates: top, preselect, reason: top.length > 1 ? 'Più preautorizzazioni compatibili: scegli tu' :
    top.length ? null : 'Nessuna preautorizzazione compatibile' }
}

// Open holds that an expense recorded WITHOUT a link probably captured: shown as "probably already paid"
// instead of being subtracted a second time. movements: recent card expenses { id, cardId, minor, date, holdId }.
// Each hold is paired with at most ONE movement and each movement with at most one hold, best score first, so that two
// identical purchases on the same card and day never both "explain" a single hold (D28). Nothing is released here.
export function probableDuplicates({ holds, cards }, movements, now) {
  const pairs = []
  for (const movement of movements.filter(m => !m.holdId)) {
    for (const c of suggestHoldMatches({ holds, cards }, movement, now).candidates) {
      if (c.capture === 'total' || c.capture === 'partial') pairs.push({ holdId: c.holdId, movementId: movement.id, score: c.score, reasons: c.reasons })
    }
  }
  pairs.sort((a, b) => b.score - a.score || (a.movementId < b.movementId ? -1 : 1))
  const flagged = []
  for (const pair of pairs) {
    if (flagged.some(f => f.holdId === pair.holdId || f.movementId === pair.movementId)) continue
    flagged.push({ holdId: pair.holdId, movementId: pair.movementId, reasons: pair.reasons })
  }
  return flagged
}

// Figures that must never be added together. Bank credit (overdraft, card limit) is NOT money owned.
export function liquidityBreakdown(view, duplicates = []) {
  const suspicious = new Set(duplicates.map(d => d.holdId))
  let booked = 0n, committed = 0n, likelyPaid = 0n, availableOwn = 0n, overdraft = 0n
  for (const account of view.cash) {
    const balance = integer(account.booked)
    const own = view.holds.filter(h => h.funding === account.id && ['open', 'partial'].includes(h.effectiveState))
    const doubt = own.filter(h => suspicious.has(h.id)).reduce((s, h) => s + integer(h.remaining), 0n)
    const held = integer(account.committed)
    booked += balance
    committed += held
    likelyPaid += doubt
    if (account.profile?.terms.access !== 'restricted') {
      const free = balance - (held - doubt)
      availableOwn += free > 0n ? free : 0n
    }
    if (account.overdraft !== null && account.profile?.terms.access === 'available') {
      const limit = integer(account.overdraft)
      const used = balance - (held - doubt) < 0n ? -(balance - (held - doubt)) : 0n
      overdraft += limit > used ? limit - used : 0n
    }
  }
  const cardCredit = view.contracts.filter(c => c.estimatedLimit !== null)
    .reduce((sum, c) => sum + (integer(c.estimatedLimit) > 0n ? integer(c.estimatedLimit) : 0n), 0n)
  return {
    booked: booked.toString(),                  // saldo contabile
    committed: committed.toString(),            // somme impegnate (preautorizzazioni aperte su debito e prepagata)
    committedLikelyPaid: likelyPaid.toString(), // di cui probabilmente già registrate come spesa
    availableOwn: availableOwn.toString(),      // liquidità propria disponibile, ogni preautorizzazione contata una volta
    overdraftUsable: overdraft.toString(),      // fido utilizzabile: è debito, non patrimonio
    cardCreditAvailable: cardCredit.toString()  // credito disponibile sulle carte: è debito, non patrimonio
  }
}
