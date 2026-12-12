import { canonical } from '../application/canonical.js'
import { MAX_COMMANDS, planCommand, validateClock } from '../application/journal.js'
import { civilDate, clockIn, timestamp } from '../domain/calendar.js'
import { identifier, record } from '../domain/ledger.js'
import { bounded, integer, requireThat } from '../domain/money.js'
import { minor, minimum, MONETARY_TYPES, partial, pending, positivePart, safeText, terms, observed } from './domain.js'

const fields = {
  'account.open': ['account', 'type', 'terms', 'lastFour', 'institution', 'openingMinor', 'equityId'],
  'account.profile': ['accountId', 'type', 'terms', 'lastFour', 'institution'],
  'account.edit': ['accountId', 'displayName', 'lastFour', 'institution'],
  'account.terms': ['accountId', 'terms'],
  'account.state': ['accountId', 'state'],
  'card.open': ['contract', 'openingMinor', 'equityId', 'instrument'],
  'card.contract': ['contract', 'openingMinor', 'equityId'],
  'card.funding': ['contractId', 'funding'],
  'card.contractState': ['contractId', 'state'],
  'card.add': ['instrument'],
  'card.state': ['cardId', 'state'],
  'card.replace': ['cardId', 'instrument'],
  'hold.create': ['cardId', 'minor', 'expiresAt'],
  'hold.release': ['holdId'],
  'money.record': ['movement'],
  'money.reverse': ['originalId', 'date', 'reason'],
  'reconcile.reverse': ['reconciliationId', 'date', 'reason'],
  'reconcile.record': ['observation', 'evidence', 'decision', 'effectiveDate', 'equityId', 'reason']
}

export function extended(command) { return Object.hasOwn(fields, command?.action) }

const entry = (accountId, amount) => ({ accountId, minor: amount.toString() })
const posting = (id, kind, date, postings, reason = '', originalId) =>
  ({ id, kind, date, postings, reason, ...(originalId === undefined ? {} : { originalId }) })

export function reconciliationToken(expected, command) {
  return canonical([expected, command.observation, command.evidence, command.decision,
    command.effectiveDate, command.equityId, command.reason])
}

const movementFields = {
  transfer: ['accountId', 'to', 'feeMinor', 'feeAccountId'],
  settlement: ['contractId', 'confirmExcess'],
  refund: ['accountId', 'categoryId', 'originalId'],
  expense: ['accountId', 'categoryId', 'cardId', 'holdId', 'confirmExcess'],
  fee: ['accountId', 'categoryId', 'cardId'],
  income: ['accountId', 'categoryId']
}

export async function reconciliationEvidence(meta, input, reader, today) {
  observed(input, today)
  const account = (await reader.getAccounts([input.accountId])).get(input.accountId)
  requireThat(account && ['asset', 'liability'].includes(account.class) && account.openingDate <= input.date, 'ACCOUNT_NOT_AVAILABLE')
  const rows = await reader.accountRows(input.accountId)
  let balance = 0n
  for (const row of rows) if (row.date <= input.date && row.sequence <= meta.events) balance += integer(row.minor)
  const delta = integer(input.minor) - balance
  const candidates = delta === 0n ? [] : rows.filter(row => row.date <= input.date && row.sequence <= meta.events &&
    (integer(row.minor) === delta || integer(row.minor) === -delta)).reverse().slice(0, 10).map(row => ({
      date: row.date, sequence: row.sequence, minor: row.minor,
      reason: integer(row.minor) === delta ? 'SAME_AMOUNT_AND_DIRECTION' : 'SAME_AMOUNT_OPPOSITE_DIRECTION'
    }))
  return { throughDate: input.date, throughSequence: meta.events, balance: balance.toString(), delta: delta.toString(), candidates }
}

export async function planAccounts(meta, command, clock, reader, live = false) {
  if (!extended(command)) {
    if (live && ['post', 'correct'].includes(command.action)) requireThat(false, 'USE_ACCOUNTS_COMMAND')
    return planCommand(meta, command, clock, reader)
  }

  validateClock(clock, reader.bookClock ?? clockIn(reader.timezone))
  record(command, ['id', 'action', ...fields[command.action]])
  const id = identifier(command.id)
  const changes = []
  const claims = []
  let aggregate
  let result = { id }
  const get = (store, key) => reader.getExtra(store, identifier(key))
  const put = (store, row) => changes.push({ store, row })
  const balance = async accountId => (await reader.getBalances([accountId])).get(accountId) ?? 0n
  const profile = id => get('accountProfiles', id)
  const activeMoney = async (accountId, type) => {
    const row = await profile(accountId)
    requireThat(row?.state === 'active' && (!type || row.type === type), 'ACCOUNT_NOT_AVAILABLE')
    return row
  }
  const contract = async contractId => {
    const row = await get('cardContracts', contractId)
    requireThat(row, 'CARD_CONTRACT_NOT_FOUND')
    return row
  }
  const instrument = async cardId => {
    const row = await get('cardInstruments', cardId)
    requireThat(row, 'CARD_NOT_FOUND')
    return row
  }
  async function addInstrument(input, predecessor = null, stagedOwner = null) {
    record(input, ['id', 'contractId', 'label', 'medium', 'lastFour', 'expiresMonth'])
    requireThat(!await get('cardInstruments', input.id), 'DUPLICATE_CARD')
    const owner = stagedOwner ?? await contract(input.contractId)
    requireThat(owner.id === input.contractId, 'CARD_CONTRACT_NOT_FOUND')
    requireThat(owner.state === 'active' && (!predecessor || predecessor.contractId === owner.id), 'CARD_NOT_AVAILABLE')
    requireThat(['physical', 'virtual'].includes(input.medium), 'INVALID_CARD')
    if (input.expiresMonth !== null) {
      requireThat(typeof input.expiresMonth === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(input.expiresMonth) &&
        input.expiresMonth >= clock.today.slice(0, 7), 'INVALID_EXPIRY')
    }
    put('cardInstruments', { ...input, label: safeText(input.label, true), lastFour: partial(input.lastFour),
      state: 'active', predecessor: predecessor?.id ?? null })
  }
  const post = event => planCommand(meta, { id, action: 'post', event }, clock, reader)
  async function open(account, amount, equityId) {
    safeText(account.label, true)
    const creation = await planCommand(meta, { id, action: 'account', account }, clock, reader)
    if (!amount) return creation
    const event = posting(id, 'opening', account.openingDate, [entry(account.id, amount), entry(identifier(equityId), -amount)])
    const opening = await planCommand({ ...creation.next, entries: meta.entries }, { id, action: 'post', event }, clock, {
      ...reader, getAccounts: async ids => {
        const rows = await reader.getAccounts(ids)
        if (ids.includes(account.id)) rows.set(account.id, creation.account)
        return rows
      }
    })
    return { ...opening, account: creation.account }
  }

  switch (command.action) {
    case 'account.open':
    case 'account.profile': {
      const accountId = command.account?.id ?? identifier(command.accountId)
      requireThat(MONETARY_TYPES.includes(command.type) && !await profile(accountId), 'INVALID_ACCOUNT_PROFILE')
      const row = { id: accountId, type: command.type, state: 'active', terms: terms(command.terms),
        lastFour: partial(command.lastFour), institution: safeText(command.institution ?? '') }
      if (command.action === 'account.open') {
        requireThat(command.account.monetary === true && command.account.class === 'asset', 'INVALID_ACCOUNT_PROFILE')
        aggregate = await open(command.account, minor(command.openingMinor), command.equityId)
      } else {
        const account = (await reader.getAccounts([accountId])).get(accountId)
        requireThat(account?.monetary, 'INVALID_ACCOUNT_PROFILE')
      }
      put('accountProfiles', row)
      result = { accountId }
      break
    }
    case 'account.edit': {
      const old = await profile(command.accountId)
      requireThat(old, 'ACCOUNT_NOT_AVAILABLE')
      put('accountProfiles', { ...old, displayName: safeText(command.displayName, true),
        lastFour: partial(command.lastFour), institution: safeText(command.institution ?? '') })
      break
    }
    case 'account.terms': {
      const old = await profile(command.accountId)
      requireThat(old, 'ACCOUNT_NOT_AVAILABLE')
      put('accountProfiles', { ...old, terms: terms(command.terms) })
      break
    }
    case 'account.state': {
      const old = await profile(command.accountId)
      requireThat(old && ['active', 'archived'].includes(command.state) && old.state !== command.state, 'INVALID_ACCOUNT_STATE')
      if (command.state === 'archived') {
        const cards = await reader.listExtra('cardContracts')
        const holds = await reader.listExtra('holds')
        requireThat(await balance(old.id) === 0n && !cards.some(c => c.state !== 'closed' && c.funding === old.id) &&
          !holds.some(h => h.funding === old.id && pending(h, clock.timestamp)), 'ACCOUNT_HAS_COMMITMENTS')
      }
      put('accountProfiles', { ...old, state: command.state })
      break
    }
    case 'card.open':
    case 'card.contract': {
      const c = command.contract
      record(c, ['id', 'label', 'type', 'funding', 'liability', 'limitMinor'])
      requireThat(!await get('cardContracts', c.id) && ['debit', 'credit', 'prepaid'].includes(c.type), 'INVALID_CARD_CONTRACT')
      safeText(c.label, true)
      await activeMoney(c.funding, c.type === 'prepaid' ? 'prepaid' : undefined)
      let row = { ...c, state: 'active' }
      if (c.type === 'credit') {
        const liability = c.liability
        record(liability, ['id', 'openingDate'])
        const openingAmount = minor(command.openingMinor, { nonnegative: true })
        if (c.limitMinor !== null) minor(c.limitMinor, { nonnegative: true })
        aggregate = await open({ id: liability.id, openingDate: liability.openingDate, label: c.label,
          class: 'liability', currency: 'EUR', monetary: false }, -openingAmount, command.equityId)
        claims.push({ type: 'contract-liability', key: liability.id, value: c.id })
        row = { ...row, liability: liability.id }
      } else {
        requireThat(c.liability === null && c.limitMinor === null && minor(command.openingMinor) === 0n, 'INVALID_CARD_CONTRACT')
      }
      if (command.action === 'card.open') await addInstrument(command.instrument, null, row)
      put('cardContracts', row)
      break
    }
    case 'card.funding': {
      const old = await contract(command.contractId)
      requireThat(old.type === 'credit' && (old.state !== 'closed' || await balance(old.liability) < 0n), 'INVALID_CARD_CONTRACT')
      await activeMoney(command.funding)
      put('cardContracts', { ...old, funding: command.funding })
      break
    }
    case 'card.contractState': {
      const old = await contract(command.contractId)
      const state = command.state
      requireThat(old.state !== 'closed' && ['active', 'suspended', 'closed'].includes(state) && state !== old.state, 'INVALID_CARD_STATE')
      if (state === 'closed') requireThat((!old.liability || await balance(old.liability) === 0n) &&
        !(await reader.listExtra('holds')).some(h => h.contractId === old.id && pending(h, clock.timestamp)), 'CARD_HAS_COMMITMENTS')
      put('cardContracts', { ...old, state })
      break
    }
    case 'card.add':
      await addInstrument(command.instrument)
      break
    case 'card.replace': {
      const old = await instrument(command.cardId)
      requireThat(['active', 'suspended'].includes(old.state), 'INVALID_CARD_STATE')
      await addInstrument(command.instrument, old)
      put('cardInstruments', { ...old, state: 'replaced' })
      break
    }
    case 'card.state': {
      const old = await instrument(command.cardId)
      const next = { active: ['suspended', 'archived'], suspended: ['active', 'archived'], replaced: ['archived'], archived: [] }
      requireThat(next[old.state].includes(command.state), 'INVALID_CARD_STATE')
      put('cardInstruments', { ...old, state: command.state })
      break
    }
    case 'hold.create': {
      const card = await instrument(command.cardId)
      const owner = await contract(card.contractId)
      const value = minor(command.minor, { positive: true })
      requireThat(card.state === 'active' && owner.state === 'active' &&
        (!card.expiresMonth || card.expiresMonth >= clock.today.slice(0, 7)), 'CARD_NOT_AVAILABLE')
      requireThat(timestamp(command.expiresAt) > clock.timestamp && !await get('holds', id), 'INVALID_EXPIRY')
      put('holds', { id, cardId: card.id, contractId: owner.id, funding: owner.funding, amount: value.toString(),
        remaining: value.toString(), expiresAt: command.expiresAt, state: 'open' })
      break
    }
    case 'hold.release': {
      const hold = await get('holds', command.holdId)
      requireThat(hold && ['open', 'partial'].includes(hold.state), 'HOLD_NOT_AVAILABLE')
      put('holds', { ...hold, remaining: '0', state: 'released' })
      break
    }
    case 'money.record': {
      const m = command.movement
      requireThat(Object.hasOwn(movementFields, m?.type), 'INVALID_MOVEMENT')
      record(m, ['type', 'date', 'minor', 'reason', ...movementFields[m.type]])
      civilDate(m.date)
      const amount = minor(m.minor, { positive: true })
      const reason = safeText(m.reason ?? '')
      let event
      if (m.type === 'transfer') {
        await activeMoney(m.accountId)
        await activeMoney(m.to)
        requireThat(m.accountId !== m.to, 'INVALID_TRANSFER')
        const fee = minor(m.feeMinor ?? '0', { nonnegative: true })
        event = posting(id, 'transfer', m.date, [entry(m.accountId, -amount - fee), entry(m.to, amount),
          ...(fee === 0n ? [] : [entry(identifier(m.feeAccountId), fee)])], reason)
      } else if (m.type === 'settlement') {
        const owner = await contract(m.contractId)
        requireThat(owner.type === 'credit', 'CARD_NOT_AVAILABLE')
        const due = positivePart(-await balance(owner.liability))
        requireThat(owner.state !== 'closed' || due > 0n, 'CARD_NOT_AVAILABLE')
        await activeMoney(owner.funding)
        const historical = await reconciliationEvidence(meta, { accountId: owner.liability, date: m.date, minor: '0',
          source: 'internal', kind: 'statement-eod' }, reader, clock.today)
        requireThat(amount <= minimum(due, positivePart(-integer(historical.balance))) ||
          owner.state !== 'closed' && m.confirmExcess === true && reason.length > 0, 'EXCESS_SETTLEMENT')
        event = posting(id, 'cardSettlement', m.date, [entry(owner.funding, -amount), entry(owner.liability, amount)], reason)
        claims.push({ type: 'card-event', key: id, value: { contractId: owner.id, funding: owner.funding } })
      } else if (m.type === 'refund') {
        const original = await reader.getEvent(identifier(m.originalId))
        requireThat(original, 'INVALID_REFUND_ORIGINAL')
        const cardClaim = await reader.getClaim('card-event', original.id)
        const holdOwner = cardClaim ? await contract(cardClaim.contractId) : null
        const destination = m.accountId ?? holdOwner?.liability ?? cardClaim?.funding
        if (destination !== holdOwner?.liability) await activeMoney(destination)
        if (cardClaim) requireThat(destination === (holdOwner.liability ?? cardClaim.funding) || reason.length > 0, 'REFUND_DESTINATION')
        else requireThat(original.postings.some(row => row.accountId === destination && integer(row.minor) < 0n) ||
          reason.length > 0, 'REFUND_DESTINATION')
        event = posting(id, 'refund', m.date, [entry(destination, amount), entry(identifier(m.categoryId), -amount)], reason, original.id)
      } else {
        requireThat(['expense', 'income', 'fee'].includes(m.type), 'INVALID_MOVEMENT')
        requireThat(!m.cardId || m.type !== 'income', 'INVALID_MOVEMENT')
        let accountId = m.accountId
        let kind = m.type === 'fee' ? 'expense' : m.type
        if (m.cardId) {
          const card = await instrument(m.cardId)
          const owner = await contract(card.contractId)
          requireThat(owner.state !== 'closed', 'CARD_NOT_AVAILABLE')
          if (owner.type === 'credit') kind = 'cardPurchase'
          accountId = owner.liability ?? owner.funding
          if (!owner.liability) await activeMoney(accountId)
          if (m.holdId) {
            const hold = await get('holds', m.holdId)
            requireThat(hold && hold.cardId === card.id && hold.contractId === owner.id, 'HOLD_NOT_AVAILABLE')
            const remaining = pending(hold, clock.timestamp)
            requireThat(amount <= remaining || m.confirmExcess === true && reason.length > 0, 'HOLD_CONFIRMATION_REQUIRED')
            if (remaining > 0n) {
              const next = remaining - minimum(remaining, amount)
              put('holds', { ...hold, remaining: next.toString(), state: next ? 'partial' : 'captured' })
            }
          }
          claims.push({ type: 'card-event', key: id, value: { contractId: owner.id, cardId: card.id, funding: owner.funding,
            holdId: m.holdId ?? null } })
        } else {
          requireThat(!m.holdId, 'HOLD_NOT_AVAILABLE')
          await activeMoney(accountId)
        }
        const signed = m.type === 'income' ? amount : -amount
        event = posting(id, kind, m.date, [entry(accountId, signed), entry(identifier(m.categoryId), -signed)], reason)
      }
      aggregate = await post(event)
      break
    }
    case 'money.reverse': {
      const originalId = identifier(command.originalId)
      const link = await reader.getClaim('card-event', originalId)
      requireThat(!link?.holdId, 'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
      requireThat(!(await reader.listExtra('reconciliations')).some(row => row.eventId === originalId),
        'CORRECTION_REQUIRES_DOMAIN_WORKFLOW')
      aggregate = await planCommand(meta, { id, action: 'correct', originalId, reversalId: id,
        date: command.date, replacement: null, reason: safeText(command.reason, true) }, clock, reader)
      for (const line of aggregate.events[0].postings) {
        const row = await profile(line.accountId)
        requireThat(!row || row.state === 'active', 'ACCOUNT_NOT_AVAILABLE')
      }
      break
    }
    case 'reconcile.reverse': {
      const row = await get('reconciliations', command.reconciliationId)
      requireThat(row?.eventId && row.decision === 'adjusted', 'INVALID_RECONCILIATION')
      const accountProfile = await profile(row.accountId)
      requireThat(!accountProfile || accountProfile.state === 'active', 'ACCOUNT_NOT_AVAILABLE')
      const reason = safeText(command.reason, true)
      aggregate = await planCommand(meta, { id, action: 'correct', originalId: row.eventId, reversalId: id,
        date: command.date, replacement: null, reason }, clock, reader)
      claims.push({ type: 'reconciliation-reversal', key: row.id, value: id })
      put('reconciliations', { id, accountId: row.accountId, date: row.date, commandSequence: meta.entries + 1,
        observation: row.observation, evidence: row.evidence, decision: 'reversed', reason, eventId: id,
        effectiveDate: command.date, originalId: row.id })
      break
    }
    case 'reconcile.record': {
      const observation = command.observation
      const row = await profile(observation?.accountId)
      const account = (await reader.getAccounts([identifier(observation?.accountId)])).get(observation.accountId)
      requireThat(row?.state === 'active' || account?.class === 'liability' &&
        await reader.getClaim('contract-liability', account.id), 'ACCOUNT_NOT_AVAILABLE')
      const evidence = await reconciliationEvidence(meta, observation, reader, clock.today)
      requireThat(canonical(command.evidence) === canonical(evidence), 'RECONCILIATION_CHANGED')
      const delta = integer(evidence.delta)
      const decision = command.decision
      requireThat(['matched', 'review', 'adjusted'].includes(decision) && (decision !== 'matched' || delta === 0n),
        'INVALID_RECONCILIATION')
      const reason = safeText(command.reason, decision === 'adjusted')
      if (decision !== 'review') {
        const key = canonical([observation.accountId, observation.date, observation.minor])
        const first = await reader.getClaim('reconciliation-resolution', key)
        const latest = await reader.getClaim('reconciliation-head', key) ?? first
        if (latest) {
          requireThat(await reader.getClaim('reconciliation-reversal', latest), 'RECONCILIATION_ALREADY_RESOLVED')
          const previous = await get('reconciliations', latest)
          requireThat(previous?.decision === 'adjusted', 'INVALID_RECONCILIATION')
          claims.push({ type: 'reconciliation-head', key, value: id })
          result = { previousResolutionId: latest, observationVersion: (previous.observationVersion ?? 1) + 1 }
        } else {
          claims.push({ type: 'reconciliation-resolution', key, value: id })
        }
      }
      if (decision === 'adjusted') {
        requireThat(delta !== 0n && civilDate(command.effectiveDate) >= observation.date, 'INVALID_RECONCILIATION')
        aggregate = await post(posting(id, 'adjustment', command.effectiveDate, [entry(observation.accountId, delta),
          entry(identifier(command.equityId), -delta)], reason))
      }
      const version = result.previousResolutionId ? result : {}
      put('reconciliations', { ...version, id, commandSequence: meta.entries + 1, accountId: observation.accountId, date: observation.date, observation, evidence, decision,
        reason, eventId: decision === 'adjusted' ? id : null, effectiveDate: decision === 'adjusted' ? command.effectiveDate : null })
      result = { ...version, reconciliationId: id, decision }
      break
    }
  }

  const next = aggregate?.next ?? { ...meta, entries: meta.entries + 1 }
  requireThat(next.entries <= MAX_COMMANDS, 'JOURNAL_LIMIT')
  return { next, events: aggregate?.events ?? [], account: aggregate?.account ?? null,
    balances: aggregate?.balances ?? new Map(), claims: [...(aggregate?.claims ?? []), ...claims], changes,
    audit: { sequence: next.entries, command, clock, result: { ...aggregate?.audit.result, ...result } } }
}
