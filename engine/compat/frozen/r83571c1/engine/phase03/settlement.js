// Phase 03 · Structural Hardening — the ONE rule for what a due is still owed (D77).
// Pure functions, no storage and no clock. The engine (recording a decision, in its transaction), the read model
// (Radar, calendar, forecast, detail), Smart Import C3 and the replay all compute the residue of a due with these
// functions, on facts read from the ledger as it is: never on amounts stored when an earlier decision was taken.
// Amounts: BigInt cents. Dates: civil 'YYYY-MM-DD'.

export const INCOME_DUE_KINDS = new Set(['income', 'salary', 'pension'])
export const directionOf = recurrence => INCOME_DUE_KINDS.has(recurrence.kind) ? 'in' : 'out'
// The movements that can pay a due: an expense due takes an expense or a card purchase, an income due an income.
export const PAYMENT_KINDS = Object.freeze({ out: Object.freeze(['expense', 'cardPurchase']), in: Object.freeze(['income']) })

// Phase 05 core mandate C4: a due explicitly bound to a financing is paid by the installment's CASH outflow (principal +
// interest + costs), not only by its expense lines. The rule is stated by the decision itself (claim `rule`), so a book
// replays each decision under the rule it was recorded with: decisions without it never accept a debtPayment (they could
// not link one) and keep their meaning exactly.
export const C4_RULE = 'p05-c4'
export const C4_KINDS = Object.freeze(['debtPayment', 'expense'])
// What an installment pays out: its principal and cost lines (the debtPayment shape: cash out = liability + expense in).
export const installmentOutflow = (postings, classOf) =>
  postings.reduce((t, line) => ['liability', 'expense'].includes(classOf(line.accountId)) && BigInt(line.minor) > 0n ? t + BigInt(line.minor) : t, 0n)

// The economic amount of a movement in the due's direction: its expense (or income) postings, before refunds.
// classOf(accountId) → 'expense' | 'income' | … ; minor values are canonical integer strings.
export function economicGross(postings, classOf, direction) {
  const cls = direction === 'in' ? 'income' : 'expense'
  return postings.reduce((t, line) => classOf(line.accountId) === cls ? t + (direction === 'in' ? -BigInt(line.minor) : BigInt(line.minor)) : t, 0n)
}
// The fact of one payment, as the ledger shows it now. raw: { event, reversed, refunded (BigInt), cardId (of the card
// claim, or null), classOf }. account: the movement moves the due's account, or is a purchase on the due's card.
// D86 (FC-02): `instruments` — the accounts or cards that pay the due: by default the recurrence's own; for a plan with
// lifecycle versions a function of the payment's date (dues.js dueInstruments): the instrument of the due, and for an
// advance the one in force on the payment's date. A movement on any other instrument never pays the due.
export function paymentFact({ event, reversed, refunded, cardId, classOf }, recurrence, instruments = [recurrence]) {
  const direction = directionOf(recurrence)
  const gross = event.kind === 'debtPayment' && direction === 'out' ? installmentOutflow(event.postings, classOf) : economicGross(event.postings, classOf, direction)
  const net = gross - refunded
  const list = typeof instruments === 'function' ? instruments(event.date) : instruments
  const account = list.some(i => paysWith(i, event, cardId, direction))
  return { kind: event.kind, date: event.date, reversed: Boolean(reversed), net, account }
}
// Does the movement move this instrument ({ accountId, cardId }) in the due's direction? A plan with neither accepts any.
export function paysWith(instrument, event, cardId, direction) {
  if (instrument.cardId) return cardId === instrument.cardId
  if (instrument.accountId) return event.kind !== 'cardPurchase' && event.postings.some(l => l.accountId === instrument.accountId &&
    (direction === 'in' ? BigInt(l.minor) > 0n : BigInt(l.minor) < 0n))
  return true
}
// The payments a decision relied on, in the order they were recorded (registration order, D79).
export const paymentsOf = claim => claim.payments ?? (claim.eventId ? [{ eventId: claim.eventId, minor: claim.minor }] : [])

// The amount the due is an obligation for. A partial payment leaves the expected amount owed; a decision that closed the
// due states its real amount (the person's explicit «final», a confirmation of earlier builds that trusted the typed
// amount, an exact payment): that amount is the obligation. A recurrence edited later never changes it.
// A decision whose movement never was a payment of the due (missing, other direction, other account) states nothing
// about the obligation: the due is owed for its expected amount, as the plan stated it (FD D77, Codex retest).
export function obligationOf(claim, fallbackMinor, unrelated = false) {
  if (claim.state === 'partial' || unrelated) return BigInt(claim.expected ?? fallbackMinor)
  return BigInt(claim.minor ?? claim.expected ?? fallbackMinor)
}

// The settlement of a decided due against the facts of now. facts: eventId → paymentFact (or undefined).
//   covered   — what the payments still pay: a reversed or incompatible payment counts nothing, a refunded one its net;
//   residue   — obligation − covered, never negative: what is still owed;
//   ok/reason — false with the first reason when a payment no longer is what the decision recorded;
//   worths    — every payment with what it is worth now and its economic date (registration order kept);
//   paidOn    — the latest economic date among the payments that still pay (D79: never the last one registered).
// null for a due without payments (skipped, postponed, reopened, undecided).
export function settlement(recurrence, claim, facts, fallbackMinor = recurrence.minor) {
  if (!claim || !['confirmed', 'linked', 'partial'].includes(claim.state)) return null
  const kinds = claim.rule === C4_RULE ? C4_KINDS : PAYMENT_KINDS[directionOf(recurrence)]
  let covered = 0n, reason = null, paidOn = null, unrelated = false
  const worths = []
  for (const p of paymentsOf(claim)) {
    const f = facts.get(p.eventId)
    let worth = 0n
    if (!f || !kinds.includes(f.kind) || f.account === false) unrelated = true
    if (!f) reason ??= 'Movimento associato non trovato'
    else if (f.reversed) reason ??= 'Pagamento associato stornato: la scadenza è di nuovo aperta'
    else if (!kinds.includes(f.kind)) reason ??= 'Movimento di direzione o tipo incompatibile con la scadenza'
    else if (f.account === false) reason ??= 'Il movimento non riguarda il conto o la carta della scadenza'
    else if (f.net <= 0n) reason ??= 'Rimborso successivo: copertura ridotta'
    else {
      worth = f.net
      if (worth !== BigInt(p.minor)) reason ??= worth < BigInt(p.minor) ? 'Rimborso successivo: copertura ridotta' : 'Importo registrato diverso da quello del movimento'
    }
    if (worth > 0n && (paidOn === null || f.date > paidOn)) paidOn = f.date
    covered += worth
    worths.push({ eventId: p.eventId, worth, date: f?.date ?? p.date ?? null })
  }
  const obligation = obligationOf(claim, fallbackMinor, unrelated)
  const residue = obligation > covered ? obligation - covered : 0n
  return { ok: reason === null, reason, covered, obligation, residue, paidOn, worths }
}
// A decided due takes a new decision only while something is still owed on it, or when its record no longer matches its
// payments (the person regularizes it). Partial dues stay open by definition.
export const reopenable = (claim, s) => claim?.state === 'partial' || Boolean(s && (s.residue > 0n || !s.ok))

// The economic conditions a confirmation is bound to (D68): what the person saw. Canonical strings.
export const conditionsOf = ({ obligation, covered, version }) => ({ obligation: String(obligation), covered: String(covered), version })
