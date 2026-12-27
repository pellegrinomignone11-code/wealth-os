import { ACCOUNT_STORE_NAMES, ACCOUNT_VERSIONS } from '../accounts/schema.js'
import { planAccounts, reconciliationEvidence, reconciliationToken } from '../accounts/commands.js'
import { pending, positivePart } from '../accounts/domain.js'
import { requireThat, integer } from '../domain/money.js'
import { identifier, position, replay } from '../domain/ledger.js'
import { clockIn, civilDate } from '../domain/calendar.js'
import { VERSIONS } from '../versions.js'
import { BOOK_STORES, STORE_NAMES } from '../persistence/schema.js'
import { canonical, copyJSON, sha256 } from './canonical.js'
import { exactBalance, overview, planCommand } from './journal.js'
import { PLAN_ACTIONS, PLAN_LIMIT, planMarker, provesPlan } from './plan.js'
import { compileSnapshot, emptySnapshot, encodeBackup } from './snapshot.js'
import { encodeArchive2 } from '../compat/archive2.js'
import { decodeRestore } from '../compat/restore.js'

const CONTROL = 'active'
const INITIAL = Object.freeze({ id: CONTROL, activeBookId: null, revision: 0, generation: 1, purge: null,
  lastPurge: null, datasetVersion: VERSIONS.dataset })
const READ = 'readonly'
const WRITE = 'readwrite'

// Binds a whole plan (including every reconcile.record field) to the context the user confirmed. Plain canonical
// text, like reconciliationToken: no asynchronous digest inside an IndexedDB transaction.
export const planToken = (expected, commands) => canonical(['plan', expected, commands])

function bump(number) {
  requireThat(Number.isSafeInteger(number) && number < Number.MAX_SAFE_INTEGER, 'REVISION_LIMIT')
  return number + 1
}

const sameGeneration = (expected, control) => expected?.generation === control.generation &&
  expected?.activeBookId === control.activeBookId

function compare(expected, control) {
  requireThat(sameGeneration(expected, control) && expected.revision === control.revision, 'STALE_CONTEXT')
  requireThat(!control.purge, 'PURGE_PENDING')
}

// D87 (FC-03): a command may carry `scope` — the book and activation generation the person confirmed it on. It is an
// authorization, not data: checked inside the write transaction against the control row, never stored, never replayed.
function scoped(input) {
  const { scope, ...command } = copyJSON(input)
  if (scope !== undefined) requireThat(scope && typeof scope === 'object' && !Array.isArray(scope) && Object.keys(scope).length === 2 &&
    typeof scope.activeBookId === 'string' && Number.isSafeInteger(scope.generation), 'INVALID_SCOPE')
  return { scope, command }
}
// FC-04 (D83): books marked by the database upgrade (indexed-db.js) and not yet verified by this build.
const unverified = control => control.unverified ?? []
const inScope = (scope, control) => scope === undefined || (scope.activeBookId === control.activeBookId && scope.generation === control.generation)

// FC-06: which claims differ between the stored projection and the replay, and in which fields of their value.
function claimDifferences(diff) {
  if (!diff) return []
  const key = row => canonical([row.type, row.key])
  const rebuilt = new Map(diff.rebuilt.map(row => [key(row), row]))
  const stored = new Map(diff.stored.map(row => [key(row), row]))
  const out = []
  for (const k of [...new Set([...stored.keys(), ...rebuilt.keys()])].sort()) {
    const a = stored.get(k), b = rebuilt.get(k)
    if (a && b && canonical(a) === canonical(b)) continue
    const fields = a && b ? [...new Set([...Object.keys(a.value ?? {}), ...Object.keys(b.value ?? {})])].filter(f => canonical(a.value?.[f] ?? null) !== canonical(b.value?.[f] ?? null)).sort() : null
    const { type, key: claimKey } = a ?? b
    out.push({ type, key: claimKey, fields, stored: a?.value ?? null, rebuilt: b?.value ?? null })
  }
  return out
}

function withoutBook(rows) {
  return rows.map(({ bookId, ...row }) => row)
}

const viewTotals = totals => Object.fromEntries(Object.entries(totals).map(([name, value]) => [name, value.toString()]))

const creditAccounts = async (tx, id) => new Set((await tx.list('cardContracts', [id])).map(row => row.liability))

// F004-2 — parallel requests of one transaction. A synchronous throw while the requests are queued (invalid key,
// inactive transaction, fault hook) aborts the transaction, and the requests already queued then reject with ABORTED.
// Those secondary rejections are marked handled; the error that caused the abort is the one propagated. Once every
// request is queued, Promise.all handles all of them and propagates the first failure.
function requests(items, start) {
  const pending = []
  try {
    for (const item of items) pending.push(start(item))
  } catch (error) {
    for (const request of pending) Promise.resolve(request).catch(() => {})
    return Promise.reject(error)
  }
  return Promise.all(pending)
}

async function addRows(tx, store, bookId, rows) {
  // Bound memory used by in-flight requests. Each await belongs to this transaction.
  for (let start = 0; start < rows.length; start += 512) {
    await requests(rows.slice(start, start + 512), row => tx.add(store, { ...row, bookId }))
  }
}

function postingRows(events) {
  return events.flatMap(event => event.postings.map((row, line) => ({
    ...row, date: event.date, sequence: event.sequence, line
  })))
}

async function sourceMatches(tx, book, readLegacy) {
  if (!book.guardLegacy) return true
  const archive = await tx.get('archives', [book.id, 'source'])
  if (!readLegacy || !archive) return false
  try { return canonical(readLegacy()) === canonical(archive.value.source) } catch { return false }
}

function diagnostic(code) {
  return Object.assign(new Error(code), { code })
}

export function createEngine(port, {
  clock = zone => clockIn(zone)(), digest = sha256, legacyReader = null, notify = () => {}, accountsEnabled = false,
  // Phase 03 extension (engine/phase03/index.js), passed only by Phase 03 builds (D64, D66).
  phase03 = null
} = {}) {
  const run = (stores, mode, action) => port.transaction(stores, mode, action)

  // ---- shared write path (dispatch and D36 plans) ----
  const claimOf = async (tx, id, key) => (await tx.get('claims', [id, 'command', key]))?.value

  // Opens the active book for a write: same generation, no purge, active book, legacy source unchanged.
  async function openForWrite(tx, context, action = null) {
    const control = await readControl(tx)
    requireThat(sameGeneration(context, control) && control.activeBookId && !control.purge, 'STALE_CONTEXT')
    const id = control.activeBookId
    // FC-04 (D83): a book that crossed the database barrier takes no write until this build has verified it; the only
    // write allowed meanwhile is its protection (guard.js). Checked here, in the write transaction, whoever calls.
    requireThat(!unverified(control).includes(id) || action === 'book.protect', 'BOOK_UNVERIFIED')
    const book = await tx.get('books', id)
    requireThat(book?.status === 'active', 'INTEGRITY_ERROR')
    if (book.diverged) throw diagnostic('LEGACY_DIVERGED')
    if (!await sourceMatches(tx, book, legacyReader)) {
      const revision = bump(control.revision)
      await tx.put('books', { ...book, diverged: true })
      await tx.put('control', { ...control, revision })
      return { divergence: true, revision }
    }
    return { control, id, book }
  }

  const readerFor = (tx, id) => ({
    ...(accountsEnabled ? accountReader(tx, id) : {}),
    getEvent: key => tx.get('journal', [id, key], 'eventId'),
    getAccounts: async keys => new Map((await requests(keys, key => tx.get('accounts', [id, key])))
      .filter(Boolean).map(row => [row.id, row])),
    getBalances: async keys => new Map(await Promise.all(keys.map(async key =>
      [key, integer((await tx.get('balances', [id, key]))?.minor ?? '0')]))),
    getClaim: async (type, key) => (await tx.get('claims', [id, type, key]))?.value,
    listEvents: () => tx.list('journal', [id])
  })

  // Plans one command against the book as the transaction sees it and writes every row it produces.
  async function applyCommand(tx, id, book, command, plan, scope) {
    const planner = accountsEnabled ? phase03?.planner ?? planAccounts : planCommand
    const change = await planner(book.meta, command, copyJSON(clock(book.timezone)), {
      timezone: book.timezone, ...readerFor(tx, id), scoped: scope !== undefined
    }, true)
    // D66: the book and its capability markers change in the same transaction as the command that needs them. The first
    // Phase 03 capability promotes the book to dataset 3; plans already in its log are declared with it.
    // A dataset 2 book declares nothing (its envelope already says whether it has plans).
    let capabilities = book.capabilities ?? []
    if (phase03) {
      const needed = phase03.union(change.capabilities ?? [], plan ? ['d36-plans'] : [])
      const p03Book = book.datasetVersion === phase03.versions.dataset
      if (!p03Book && needed.some(name => phase03.p03Capabilities.includes(name))) {
        const plans = (await tx.list('audit', [id])).some(row => row.plan !== undefined)
        capabilities = phase03.union(plans ? ['d36-plans'] : [], needed)
      } else if (p03Book) capabilities = phase03.union(capabilities, needed)
    }
    if (change.account) await tx.add('accounts', { ...change.account, bookId: id })
    // C5 (Phase 05 planner only): the positions of one split are opened with it, in this same transaction.
    for (const account of change.accounts ?? []) await tx.add('accounts', { ...account, bookId: id })
    await addRows(tx, 'journal', id, change.events)
    await addRows(tx, 'postings', id, postingRows(change.events))
    for (const [accountId, minor] of change.balances) {
      await tx.put('balances', { bookId: id, accountId, minor: exactBalance(minor) })
    }
    for (const claim of change.claims) {
      const row = { ...claim, bookId: id }
      if (['posted', 'refund-total', 'reconciliation-head', 'reclassification', 'occurrence', 'occurrence-event', 'import-source', 'import-link'].includes(row.type)) await tx.put('claims', row)
      else await tx.add('claims', row)
    }
    for (const { store, row } of change.changes ?? []) await tx.put(store, { ...row, bookId: id })
    // D36 (F002-1): the plan marker is written with the command, in the same transaction.
    await tx.add('audit', { ...change.audit, ...(plan ? { plan } : {}), bookId: id })
    await tx.add('claims', { bookId: id, type: 'command', key: command.id, value: change.audit.sequence })
    const promoted = phase03 !== null && capabilities.some(name => phase03.p03Capabilities.includes(name))
    return { book: { ...book, meta: change.next, ...(promoted ? { capabilities } : {}),
      ...(promoted ? { datasetVersion: phase03.versions.dataset } : {}) }, result: change.audit.result }
  }

  // D36 — validation of the whole plan before the transaction: 1..PLAN_LIMIT steps, distinct valid ids, reconciliation
  // actions only, every reconcile.record complete when written.
  function planInput(input, complete) {
    requireThat(Array.isArray(input) && input.length > 0 && input.length <= PLAN_LIMIT, 'INVALID_PLAN')
    const steps = copyJSON(input)
    const ids = new Set()
    for (const step of steps) {
      requireThat(step && typeof step === 'object' && !Array.isArray(step) && PLAN_ACTIONS.has(step.action), 'INVALID_PLAN')
      identifier(step.id)
      requireThat(!ids.has(step.id), 'INVALID_PLAN')
      ids.add(step.id)
      if (complete && step.action === 'reconcile.record') requireThat(step.evidence !== undefined, 'INVALID_PLAN')
    }
    return steps
  }

  // A stored reconcile.record is compared without the evidence the plan asked the transaction to derive.
  const withoutDerived = (step, stored) => {
    if (step.action !== 'reconcile.record' || step.evidence !== undefined) return stored
    const { evidence, ...rest } = stored
    return rest
  }

  // Executes a plan inside the caller's transaction. Idempotency is decided on the whole plan before any check of
  // context: all steps stored with the same payloads → stored results; none stored → CAS, token, then every step.
  async function executePlan(tx, context, steps, { preview = false, token } = {}) {
    const opened = await openForWrite(tx, context)
    if (opened.divergence) return opened
    const { control, id } = opened
    let { book } = opened
    const stored = []
    for (const step of steps) {
      const claimed = await claimOf(tx, id, step.id)
      if (claimed === undefined) { stored.push(null); continue }
      const existing = await tx.get('audit', [id, claimed])
      requireThat(existing && canonical(withoutDerived(step, existing.command)) === canonical(step), 'COMMAND_PAYLOAD_MISMATCH')
      stored.push(existing)
    }
    if (stored.every(Boolean)) {
      // Every step id is bound to its payload. Success is attested only for a plan proven to be one committed unit
      // with the same steps in the same order (F002-1): a reordering, a subset, a union of plans or commands stored
      // one by one are refused, and nothing is written.
      if (!provesPlan(stored)) {
        throw Object.assign(diagnostic('PLAN_IDENTITY_UNPROVEN'), { steps: steps.map(step => step.id) })
      }
      const commands = stored.map(entry => entry.command)
      return { retry: true, revision: control.revision, commands, results: stored.map(entry => ({ ...entry.result, retry: true })) }
    }
    if (stored.some(Boolean)) {
      throw Object.assign(diagnostic('PLAN_PARTIALLY_APPLIED'), {
        completed: steps.filter((_, i) => stored[i]).map(step => step.id),
        pending: steps.filter((_, i) => !stored[i]).map(step => step.id)
      })
    }
    compare(context, control)
    requireThat(writable(book), 'PROMOTION_REQUIRED')
    if (!preview) requireThat(token === planToken(context, steps), 'INVALID_PLAN_TOKEN')
    const commands = []
    const results = []
    let revision = control.revision
    for (const step of steps) {
      const command = preview && step.action === 'reconcile.record' && step.evidence === undefined
        ? { ...step, evidence: await reconciliationEvidence(book.meta, step.observation, readerFor(tx, id), clock(book.timezone).today) }
        : step
      // D87: a plan is bound by its token to the context it was previewed on (book, generation, revision), compared above.
      const applied = await applyCommand(tx, id, book, command, commands.length === 0 ? planMarker(steps.length) : undefined,
        { activeBookId: context.activeBookId, generation: context.generation })
      book = applied.book
      // One revision per command, exactly as sequential dispatch() calls would leave the control row.
      revision = bump(revision)
      commands.push(command)
      results.push({ ...applied.result, revision, retry: false })
    }
    await tx.put('books', book)
    await tx.put('control', { ...control, revision, ...(phase03 ? { datasetVersion: book.datasetVersion } : {}) })
    return { retry: false, revision, commands, results }
  }
  // Extra stores of an accounts book; Phase 03 adds its own (D66: staging, restore and purge cover them too).
  const EXTRA = accountsEnabled ? [...ACCOUNT_STORE_NAMES, ...(phase03?.storeNames ?? [])] : []
  const stores = [...STORE_NAMES, ...EXTRA]
  const bookStores = [...BOOK_STORES, ...EXTRA]
  const writable = book => book.datasetVersion === ACCOUNT_VERSIONS.dataset || (phase03 !== null && book.datasetVersion === phase03.versions.dataset)
  async function readControl(tx) {
    const value = await tx.get('control', CONTROL) ?? INITIAL
    requireThat(value.datasetVersion === VERSIONS.dataset ||
      accountsEnabled && value.datasetVersion === ACCOUNT_VERSIONS.dataset ||
      accountsEnabled && phase03 !== null && value.datasetVersion === phase03.versions.dataset, 'INCOMPATIBLE_DATASET')
    return value
  }

  const accountReader = (tx, id) => ({
    getExtra: (store, key) => tx.get(store, [id, key]),
    listExtra: async store => withoutBook(await tx.list(store, [id])),
    accountRows: accountId => tx.list('postings', [id, accountId], 'accountDate')
  })
  function signal(message) {
    try { notify(message) } catch { /* Notification does not affect a durable result. */ }
  }

  // V1-02-R: prepared copies whose restore THIS engine has judged. One prepared by another build (or before a reload) is
  // activated behind the barrier: the verdict of the rules of that time does not authorize a write today.
  const judged = new Map()
  // Phase 07 M5 (E1, EB-04): the copy just previewed, as fully verified from these very bytes, kept for the staging that
  // follows. Used once, only for identical bytes; the confirmation, the context and every write check stay where they were.
  let previewed = null
  const barrier = (tx, control, bookId) => tx.put('control', { ...control, unverified: [...new Set([...unverified(control), bookId])].sort() })

  async function stage(bookId, snapshot, compiled, checksum, expected, purpose, rules = 'current') {
    identifier(bookId)
    requireThat(accountsEnabled || snapshot.datasetVersion === VERSIONS.dataset, 'INCOMPATIBLE_DATASET')
    const staged = await run(stores, WRITE, async tx => {
      const control = await readControl(tx)
      compare(expected, control)
      requireThat(!await tx.get('retired', bookId) && !(await tx.get('retired', snapshot.lineageId))?.lineage, 'RETIRED_BOOK')
      if (purpose === 'migration') requireThat(!control.lastPurge, 'LEGACY_AFTER_PURGE')
      const previous = await tx.get('books', bookId)
      if (previous) {
        requireThat(previous.checksum === checksum && previous.status === 'candidate' && previous.purpose === purpose &&
          previous.preparedGeneration === control.generation && previous.preparedRevision === control.revision, 'BOOK_EXISTS')
        // V1-02-R: the copy may have been prepared by a build whose rules accepted it. What counts is today's verdict: the
        // same barrier as a new staging, in this transaction. A mark already there is never removed here.
        if (rules === 'historical') await barrier(tx, control, bookId)
        return { bookId, checksum, resumed: true, totals: viewTotals(compiled.totals) }
      }
      if (purpose === 'migration') {
        const everyBook = await tx.list('books')
        requireThat(!everyBook.some(book => book.migrationKey === snapshot.archive.migrationKey), 'MIGRATION_EXISTS')
      }
      const hasLegacy = snapshot.archive?.type === 'v4.2'
      // Cross-origin restore from an exported file is explicit. On the original origin, a
      // present legacy source must still match before restoring a migrated dataset.
      const existing = hasLegacy && legacyReader ? legacyReader() : []
      const guardLegacy = purpose === 'migration' || (hasLegacy && existing.some(([, value]) => value !== null))
      const book = { id: bookId, lineageId: snapshot.lineageId, timezone: snapshot.timezone, status: 'candidate',
        purpose, checksum, ...(accountsEnabled ? { datasetVersion: snapshot.datasetVersion } : {}),
        ...(phase03 && snapshot.datasetVersion === phase03.versions.dataset ? { capabilities: compiled.capabilities } : {}), preparedGeneration: control.generation, preparedRevision: control.revision, meta: compiled.meta, guardLegacy, diverged: false,
        migrationKey: hasLegacy ? snapshot.archive.migrationKey : null }
      if (guardLegacy) requireThat(legacyReader && canonical(existing) === canonical(snapshot.archive.source), 'LEGACY_DIVERGED')
      await tx.add('books', book)
      await addRows(tx, 'accounts', bookId, compiled.accounts)
      await addRows(tx, 'journal', bookId, compiled.events)
      await addRows(tx, 'postings', bookId, postingRows(compiled.events))
      await addRows(tx, 'balances', bookId, [...compiled.balances].map(([accountId, minor]) => ({ accountId, minor: exactBalance(minor) })))
      await addRows(tx, 'audit', bookId, compiled.audit)
      await addRows(tx, 'claims', bookId, compiled.claims)
      for (const store of EXTRA) await addRows(tx, store, bookId, compiled.extras[store] ?? [])
      if (snapshot.archive !== null) await tx.add('archives', { bookId, id: 'source', value: snapshot.archive })
      // V1-02 (D83): valid under its frozen rules only → it enters behind the FC-04 barrier, marked in this transaction:
      // readable once activated, no write until the D83 guard has judged it (openForWrite, clearVerification).
      if (rules === 'historical') await barrier(tx, control, bookId)
      return { bookId, checksum, resumed: false, totals: viewTotals(compiled.totals) }
    })
    judged.set(bookId, checksum)
    return staged
  }

  async function readSnapshot(bookId) {
    return run(stores, READ, async tx => {
      const control = await readControl(tx)
      requireThat(!control.purge, 'PURGE_PENDING')
      const resolved = identifier(bookId ?? control.activeBookId)
      const book = await tx.get('books', resolved)
      requireThat(book && book.status !== 'candidate', 'BOOK_NOT_AVAILABLE')
      const audit = withoutBook(await tx.list('audit', [resolved]))
      const snapshot = emptySnapshot(book.lineageId, book.timezone, book.datasetVersion ?? VERSIONS.dataset)
      if (phase03 && book.datasetVersion === phase03.versions.dataset) snapshot.capabilities = book.capabilities
      snapshot.log = audit.map(({ command, clock, plan }) => ({ command, clock, ...(plan ? { plan } : {}) }))
      snapshot.archive = (await tx.get('archives', [resolved, 'source']))?.value ?? null
      const extras = Object.fromEntries(await Promise.all(EXTRA.map(async store =>
        [store, withoutBook(await tx.list(store, [resolved]))])))
      return { snapshot, audit, book, control, extras, events: withoutBook(await tx.list('journal', [resolved])),
        accounts: withoutBook(await tx.list('accounts', [resolved])), postings: withoutBook(await tx.list('postings', [resolved])),
        claims: withoutBook(await tx.list('claims', [resolved])), balances: withoutBook(await tx.list('balances', [resolved])) }
    })
  }

  const sortedRecords = (rows, key) => [...rows].sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)

  // FC-04 (D83): the last replay this engine saw pass, with the book, generation and revision it read. Private: only a
  // replay that matched every store sets it; clearVerification accepts it only on that same control row.
  let passed = null
  async function verifiedSnapshot(bookId) {
    passed = null
    const data = await readSnapshot(bookId)
    const compiled = await compileSnapshot(data.snapshot, phase03)
    // FC-06: every part is compared and the error names those that differ (and, for claims, which claims and fields),
    // so that a difference of a derived projection is told apart from one of the journal. Still REPLAY_MISMATCH.
    const differs = []
    const matches = (store, a, b) => { if (canonical(a) !== canonical(b)) differs.push({ store, stored: a, rebuilt: b }) }
    matches('meta', data.book.meta, compiled.meta)
    matches('journal', data.events, compiled.events)
    matches('audit', data.audit, compiled.audit)
    matches('postings', data.postings, postingRows(compiled.events))
    matches('accounts', data.accounts, sortedRecords(compiled.accounts, row => row.id))
    matches('claims', data.claims, sortedRecords(compiled.claims, row => canonical([row.type, row.key])))
    matches('balances', data.balances, sortedRecords([...compiled.balances].map(([accountId, minor]) =>
      ({ accountId, minor: exactBalance(minor) })), row => row.accountId))
    for (const store of EXTRA) matches(store, data.extras[store], sortedRecords(compiled.extras[store] ?? [], row => row.id))
    // D66: the capabilities the book declares are those its log needs.
    if (phase03 && data.book.datasetVersion === phase03.versions.dataset) matches('capabilities', data.book.capabilities, compiled.capabilities)
    if (differs.length) throw Object.assign(new Error('REPLAY_MISMATCH'), { code: 'REPLAY_MISMATCH', stores: differs.map(d => d.store),
      claims: claimDifferences(differs.find(d => d.store === 'claims')) })
    passed = { bookId: data.book.id, activeBookId: data.control.activeBookId, generation: data.control.generation, revision: data.control.revision }
    return { snapshot: data.snapshot, totals: viewTotals(compiled.totals), events: compiled.events.length }
  }

  // Phase 07 M1 / V1-01 (D142): Ledger Archive 2 of the book, read in ONE read transaction, then READ BACK from the bytes to
  // deliver by the same reader a restore uses. `kind`:
  //   'backup'     a restore accepts these bytes (`rules` says whether this build could also write the restored book);
  //   'diagnostic' the copy keeps what is stored, but a restore refuses it (`reason`): never to be presented as a backup.
  // A book whose copy cannot be produced is refused (KERNEL_*, ARCHIVE_PROJECTION_MISMATCH). Nothing is written, repaired
  // or marked verified. A write or a change of book meanwhile → STALE_CONTEXT: the copy would describe another revision.
  async function prepareBackup(bookId) {
    const data = await readSnapshot(bookId)
    const raw = await encodeArchive2(data, { phase03: accountsEnabled ? phase03 : null, digest })
    let proof = null, reason = null
    try {
      proof = await decodeRestore(raw, digest, phase03)
      requireThat(accountsEnabled || proof.snapshot.datasetVersion === VERSIONS.dataset, 'INCOMPATIBLE_DATASET')
    } catch (error) {
      if (!error?.code) throw error
      proof = null
      reason = error.code
    }
    compare(data.control, await run(['control'], READ, readControl))
    return { kind: proof ? 'backup' : 'diagnostic', raw, reason, rules: proof?.rules ?? null, events: data.events.length,
      context: { bookId: data.book.id, activeBookId: data.control.activeBookId, generation: data.control.generation, revision: data.control.revision } }
  }

  async function inspectLegacy() {
    const result = await run(['control', 'books', 'archives'], WRITE, async tx => {
      const control = await readControl(tx)
      if (!control.activeBookId) return { compatible: true }
      const book = await tx.get('books', control.activeBookId)
      requireThat(book?.status === 'active', 'INTEGRITY_ERROR')
      if (book.diverged) return { compatible: false }
      if (await sourceMatches(tx, book, legacyReader)) return { compatible: true }
      const revision = bump(control.revision)
      await tx.put('books', { ...book, diverged: true })
      await tx.put('control', { ...control, revision })
      return { compatible: false, revision }
    })
    if (result.revision !== undefined) signal({ type: 'legacy-divergence', revision: result.revision })
    return result.compatible
  }

  return {
    context: () => run(['control'], READ, readControl),
    // FC-04 (D83): the guard lifts the barrier mark of the active book only with a proof checked here, in the write
    // transaction, on the context it read (another book, generation or revision → STALE_CONTEXT): the book is protected
    // (nothing more can be written to it), or
    // this engine replayed it with a full match on this very book, generation and revision. V1-02-R: no
    // exemption by capability, a book recovered from history may carry none that the guard knows. Otherwise
    // BOOK_VERIFICATION_REQUIRED and the mark stays.
    async clearVerification(expected) {
      const context = copyJSON(expected)
      return run(['control', ...(EXTRA.includes('records') ? ['records'] : [])], WRITE, async tx => {
        const control = await readControl(tx)
        compare(context, control)
        const marked = unverified(control)
        if (!marked.includes(control.activeBookId)) return false
        const protection = EXTRA.includes('records') ? await tx.get('records', [control.activeBookId, 'protection:book']) : null
        const replayed = passed !== null && passed.bookId === control.activeBookId && passed.activeBookId === control.activeBookId &&
          passed.generation === control.generation && passed.revision === control.revision
        requireThat(protection?.state === 'active' || replayed, 'BOOK_VERIFICATION_REQUIRED')
        const rest = marked.filter(id => id !== control.activeBookId)
        const { unverified: _, ...plain } = control
        await tx.put('control', rest.length ? { ...plain, unverified: rest } : plain)
        return true
      })
    },
    catalog: () => run(['control', 'books'], READ, async tx => ({
      control: await readControl(tx), books: await tx.list('books')
    })),
    async stageEmpty(bookId, timezone, expected) {
      const context = copyJSON(expected)
      const snapshot = emptySnapshot(bookId, timezone, accountsEnabled ? ACCOUNT_VERSIONS.dataset : VERSIONS.dataset)
      return stage(bookId, snapshot, await compileSnapshot(snapshot, phase03), await digest(canonical(snapshot)), context, 'empty')
    },
    async stagePromotion(bookId, expected) {
      requireThat(accountsEnabled, 'INCOMPATIBLE_DATASET')
      expected = copyJSON(expected)
      const { snapshot } = await verifiedSnapshot(expected.activeBookId)
      requireThat(snapshot.datasetVersion === VERSIONS.dataset, 'INCOMPATIBLE_DATASET')
      snapshot.datasetVersion = ACCOUNT_VERSIONS.dataset
      return stage(bookId, snapshot, await compileSnapshot(snapshot, phase03), await digest(canonical(snapshot)), expected, 'promotion')
    },
    async previewRestore(raw) {
      const expected = await run(['control', 'accounts', 'balances', ...(accountsEnabled ? ['cardContracts'] : [])], READ, async tx => {
        const control = await readControl(tx)
        requireThat(!control.purge, 'PURGE_PENDING')
        const id = control.activeBookId
        const accounts = id ? await tx.list('accounts', [id]) : []
        const balances = id ? await tx.list('balances', [id]) : []
        const before = position(accounts, new Map(balances.map(row => [row.accountId, integer(row.minor)])),
          id && accountsEnabled ? await creditAccounts(tx, id) : undefined)
        return { control, totals: viewTotals(before) }
      })
      previewed = null
      const decoded = await decodeRestore(raw, digest, phase03)
      const { checksum, compiled, snapshot, rules, refusal } = decoded
      requireThat(accountsEnabled || snapshot.datasetVersion === VERSIONS.dataset, 'INCOMPATIBLE_DATASET')
      previewed = { raw, decoded }
      const totals = viewTotals(compiled.totals)
      const changes = Object.fromEntries(Object.entries(totals).map(([field, amount]) =>
        [field, (BigInt(amount) - BigInt(expected.totals[field])).toString()]))
      return { checksum, confirmation: await digest(canonical([checksum, expected.control])), expected: expected.control,
        counts: { accounts: compiled.accounts.length, events: compiled.events.length },
        before: expected.totals, totals, changes,
        // V1-02: 'historical' → recoverable and readable, not writable by this build; `refusal` is the current rule that says so.
        rules, refusal,
        // FC-06: derived dates this build rebuilds from the log differently from earlier builds (shown in the preview).
        ...(phase03?.reconstructions ? { reconstructions: phase03.reconstructions(compiled.claims) } : {}) }
    },
    async stageRestore({ bookId, raw, expected, confirmation }) {
      const context = copyJSON(expected)
      const kept = previewed?.raw === raw ? previewed.decoded : null
      previewed = null
      const { snapshot, checksum, compiled, rules } = kept ?? await decodeRestore(raw, digest, phase03)
      requireThat(await digest(canonical([checksum, context])) === confirmation, 'RESTORE_CONFIRMATION_MISMATCH')
      return stage(bookId, snapshot, compiled, checksum, context, 'restore', rules)
    },
    async stageMigration({ bookId, snapshot, expected, confirmedChecksum }) {
      const context = copyJSON(expected)
      snapshot = copyJSON(snapshot)
      const { validateMigrationSnapshot } = await import('./migration.js')
      const compiled = await validateMigrationSnapshot(snapshot, digest)
      const checksum = await digest(canonical(snapshot))
      requireThat(checksum === confirmedChecksum, 'MIGRATION_CONFIRMATION_MISMATCH')
      return stage(bookId, snapshot, compiled, checksum, context, 'migration')
    },
    async activate(bookId, expected, checksum) {
      identifier(bookId)
      const context = copyJSON(expected)
      const control = await run(['control', 'books', 'archives', 'retired'], WRITE, async tx => {
        const current = await readControl(tx)
        compare(context, current)
        const book = await tx.get('books', bookId)
        requireThat(book?.status === 'candidate' && book.preparedGeneration === current.generation &&
          book.preparedRevision === current.revision &&
          book.checksum === checksum, 'INVALID_CANDIDATE')
        requireThat(!await tx.get('retired', bookId) && !(await tx.get('retired', book.lineageId))?.lineage, 'RETIRED_BOOK')
        requireThat(await sourceMatches(tx, book, legacyReader), 'LEGACY_DIVERGED')
        if (current.activeBookId) {
          const previous = await tx.get('books', current.activeBookId)
          requireThat(previous?.status === 'active', 'INTEGRITY_ERROR')
          requireThat(!previous.diverged && await sourceMatches(tx, previous, legacyReader), 'LEGACY_DIVERGED')
          await tx.put('books', { ...previous, status: 'retained' })
        }
        await tx.put('books', { ...book, status: 'active' })
        const next = { ...current, activeBookId: bookId, ...(accountsEnabled ? { datasetVersion: book.datasetVersion ?? VERSIONS.dataset } : {}), generation: bump(current.generation), revision: bump(current.revision) }
        if (phase03 !== null && judged.get(bookId) !== checksum) next.unverified = [...new Set([...unverified(current), bookId])].sort()
        await tx.put('control', next)
        return next
      })
      signal({ type: 'activation', revision: control.revision, generation: control.generation })
      // Activation is already durable. A failed post-check must not look like a rolled-back activation.
      const compatible = await inspectLegacy().catch(() => null)
      return { control, compatible }
    },
    inspectLegacy,
    async dispatch(input, expected, token) {
      const { scope, command } = scoped(input)
      identifier(command.id)
      const context = copyJSON(expected)
      const result = await run(stores, WRITE, async tx => {
        const opened = await openForWrite(tx, context, command.action)
        if (opened.divergence) return opened
        const { control, id, book } = opened
        const claimed = await claimOf(tx, id, command.id)
        if (claimed !== undefined) {
          const existing = await tx.get('audit', [id, claimed])
          requireThat(existing && canonical(existing.command) === canonical(command), 'COMMAND_PAYLOAD_MISMATCH')
          return { ...existing.result, retry: true }
        }
        // D87: confirmed on another book or activation → refused here, in the transaction that would write it.
        requireThat(inScope(scope, control), 'BOOK_CHANGED')
        compare(context, control)
        if (accountsEnabled) {
          requireThat(writable(book), 'PROMOTION_REQUIRED')
          if (command.action === 'reconcile.record') {
            requireThat(token === reconciliationToken(context, command), 'INVALID_RECONCILIATION_TOKEN')
          }
        }
        const applied = await applyCommand(tx, id, book, command, undefined, scope)
        const revision = bump(control.revision)
        await tx.put('books', applied.book)
        // The control row names the active book's dataset (activation does too): a promotion updates it in the same commit.
        await tx.put('control', { ...control, revision, ...(phase03 ? { datasetVersion: applied.book.datasetVersion } : {}) })
        return { ...applied.result, revision, retry: false }
      })
      if (result.divergence) {
        signal({ type: 'legacy-divergence', revision: result.revision })
        throw diagnostic('LEGACY_DIVERGED')
      }
      if (!result.retry) signal({ type: 'commit', revision: result.revision })
      return result
    },
    // D36 — Atomic Reconciliation. A plan is an ordered list of EXISTING commands written in ONE transaction: every
    // step is planned against the writes of the previous steps, and any failure aborts the whole transaction, so no
    // partial financial state can remain. The journal, audit, claims and backup log hold the same commands a sequence
    // of dispatch() calls would hold: no new action, event type or stored field.
    //
    // previewPlan runs the plan in a write transaction that is always rolled back. A reconcile.record step without
    // `evidence` receives the evidence of the book as the previous steps leave it. The returned commands are the exact
    // payloads dispatchPlan will store, and `token` binds them to the context the user confirmed.
    // Phase 03 (gate M1, receipt after a lost outcome): the receipt of a command already written, read in one snapshot
    // with the active book. Same book and generation as `scope`, or STALE_CONTEXT; the stored command must be canonically
    // identical to `input`, or COMMAND_PAYLOAD_MISMATCH. An id alone is never taken as proof. null when not written.
    async receipt(input, scope) {
      const { command } = scoped(input)
      identifier(command.id)
      return run(['control', 'claims', 'audit'], READ, async tx => {
        const control = await readControl(tx)
        requireThat(sameGeneration(scope, control) && control.activeBookId && !control.purge, 'STALE_CONTEXT')
        const claimed = await claimOf(tx, control.activeBookId, command.id)
        if (claimed === undefined) return null
        const existing = await tx.get('audit', [control.activeBookId, claimed])
        requireThat(existing && canonical(existing.command) === canonical(command), 'COMMAND_PAYLOAD_MISMATCH')
        return { ...existing.result, revision: control.revision, retry: true }
      })
    },
    async previewPlan(input, expected) {
      requireThat(accountsEnabled, 'INCOMPATIBLE_DATASET')
      const steps = planInput(input, false)
      const context = copyJSON(expected)
      const rollback = Symbol('preview')
      let preview
      try {
        await run(stores, WRITE, async tx => {
          preview = await executePlan(tx, context, steps, { preview: true })
          if (!preview.retry && !preview.divergence) throw rollback // never commit a preview (a divergence flag is kept)
          return null
        })
      } catch (error) {
        if (error !== rollback) throw error
      }
      if (preview.divergence) {
        signal({ type: 'legacy-divergence', revision: preview.revision })
        throw diagnostic('LEGACY_DIVERGED')
      }
      return { ...preview, expected: context, token: planToken(context, preview.commands) }
    },
    // Writes a plan returned by previewPlan. The same plan again returns the stored results (retry: true); a step id
    // already used with another payload is COMMAND_PAYLOAD_MISMATCH; a plan only partly present (steps written one by
    // one before D36) is PLAN_PARTIALLY_APPLIED, never completed silently. Success is reported only after `complete`.
    async dispatchPlan(input, expected, token) {
      requireThat(accountsEnabled, 'INCOMPATIBLE_DATASET')
      const steps = planInput(input, true)
      const context = copyJSON(expected)
      const result = await run(stores, WRITE, tx => executePlan(tx, context, steps, { token }))
      if (result.divergence) {
        signal({ type: 'legacy-divergence', revision: result.revision })
        throw diagnostic('LEGACY_DIVERGED')
      }
      if (!result.retry) signal({ type: 'commit', revision: result.revision })
      return result
    },
    async previewReconciliation(input) {
      requireThat(accountsEnabled, 'INCOMPATIBLE_DATASET')
      const observation = copyJSON(input)
      return run(['control', 'books', 'accounts', 'postings'], READ, async tx => {
        const expected = await readControl(tx)
        requireThat(expected.activeBookId && !expected.purge, 'NO_ACTIVE_BOOK')
        const id = expected.activeBookId
        const book = await tx.get('books', id)
        requireThat(writable(book), 'PROMOTION_REQUIRED')
        const evidence = await reconciliationEvidence(book.meta, observation, {
          ...accountReader(tx, id),
          getAccounts: async ids => new Map(await Promise.all(ids.map(async key => [key, await tx.get('accounts', [id, key])])))
        }, clock(book.timezone).today)
        return { observation, evidence, expected }
      })
    },
    async accountHistory(accountId) {
      requireThat(accountsEnabled, 'INCOMPATIBLE_DATASET')
      identifier(accountId)
      return run(['control', 'postings', 'journal'], READ, async tx => {
        const { activeBookId: id, purge } = await readControl(tx)
        requireThat(id && !purge, 'NO_ACTIVE_BOOK')
        const rows = await tx.list('postings', [id, accountId], 'accountDate')
        const last = [...new Set(rows.reverse().map(row => row.sequence))].slice(0, 100)
        return withoutBook(await requests(last, sequence => tx.get('journal', [id, sequence])))
      })
    },
    async accountsView({ through, watermark } = {}) {
      requireThat(accountsEnabled, 'INCOMPATIBLE_DATASET')
      if (through !== undefined) civilDate(through)
      if (watermark !== undefined) requireThat(through && Number.isSafeInteger(watermark) && watermark >= 0, 'INVALID_WATERMARK')
      return run(stores, READ, async tx => {
        const control = await readControl(tx)
        const id = control.activeBookId
        requireThat(id && !control.purge, 'NO_ACTIVE_BOOK')
        const book = await tx.get('books', id)
        const date = clock(book.timezone)
        const [accounts, profiles, contracts, cards, holds, reconciliations, balances] = await requests(
          ['accounts', ...ACCOUNT_STORE_NAMES, 'balances'], store => tx.list(store, [id]).then(withoutBook)
        )
        const reconciledAccounts = [...new Set(reconciliations.map(row => row.accountId))]
        const rows = through ? await tx.list('postings', [id], 'accountDate') :
          (await requests(reconciledAccounts, accountId => tx.list('postings', [id, accountId], 'accountDate'))).flat()
        const current = new Map(balances.map(row => [row.accountId, integer(row.minor)]))
        const booked = through ? new Map() : current
        if (through) for (const row of rows) {
          if (row.date <= through && row.sequence <= (watermark ?? book.meta.events))
            booked.set(row.accountId, (booked.get(row.accountId) ?? 0n) + integer(row.minor))
        }
        const money = accountId => current.get(accountId) ?? 0n
        const reserved = predicate => holds.filter(predicate).reduce((sum, hold) => sum + pending(hold, date.timestamp), 0n)
        const cash = accounts.filter(account => account.monetary).map(account => {
          const profile = profiles.find(row => row.id === account.id) ?? null
          const amount = money(account.id)
          const committed = reserved(hold => hold.funding === account.id && contracts.some(c => c.id === hold.contractId && c.type !== 'credit'))
          const access = profile?.terms.access
          const overdraft = profile?.terms.overdraftMinor
          const estimatedAvailable = access === 'available' ? amount - committed + integer(overdraft ?? '0') : null
          return { ...account, profile, booked: (booked.get(account.id) ?? 0n).toString(), committed: committed.toString(),
            overdraft: overdraft ?? null, estimatedAvailable: estimatedAvailable?.toString() ?? null,
            accessibleOwn: access === 'available' ? positivePart(amount - committed).toString() : access === 'restricted' ? '0' : null }
        })
        const credit = contracts.map(contract => {
          const value = money(contract.liability)
          const committed = reserved(hold => hold.contractId === contract.id)
          const due = positivePart(-value)
          return { ...contract, due: due.toString(), credit: positivePart(value).toString(), committed: committed.toString(),
            operationalState: contract.state === 'closed' && value !== 0n ? 'closed-unsettled' : contract.state,
            estimatedLimit: contract.state === 'closed' || contract.limitMinor == null ? null :
              (integer(contract.limitMinor) - due - committed).toString() }
        })
        const reversed = new Set(reconciliations.filter(row => row.decision === 'reversed').map(row => row.originalId))
        const verification = reconciliations.sort((a, b) => a.commandSequence - b.commandSequence).map(row => ({ ...row, reversed: reversed.has(row.id), superseded: rows.some(posting =>
          posting.accountId === row.accountId && posting.date <= row.date && posting.sequence > row.evidence.throughSequence &&
          (row.eventId === null || posting.sequence !== row.evidence.throughSequence + 1)) }))
        return { control, throughSequence: Math.min(watermark ?? book.meta.events, book.meta.events), cash, contracts: credit, cards,
          holds: holds.map(hold => ({ ...hold, effectiveState: ['open', 'partial'].includes(hold.state) &&
            hold.expiresAt <= date.timestamp ? 'expired' : hold.state })), reconciliations: verification }
      })
    },
    async query({ through } = {}) {
      if (through !== undefined) civilDate(through)
      return run(['control', 'books', 'accounts', 'journal', 'balances', ...(accountsEnabled ? ['cardContracts'] : [])], READ, async tx => {
        const control = await readControl(tx)
        requireThat(control.activeBookId && !control.purge, 'NO_ACTIVE_BOOK')
        const book = await tx.get('books', control.activeBookId)
        requireThat(book?.status === 'active', 'INTEGRITY_ERROR')
        const accounts = await tx.list('accounts', [book.id])
        const credit = accountsEnabled ? await creditAccounts(tx, book.id) : undefined
        let totals
        let eventCount = book.meta.events
        if (through === undefined) {
          const balances = await tx.list('balances', [book.id])
          totals = position(accounts, new Map(balances.map(row => [row.accountId, integer(row.minor)])), credit)
        } else {
          const events = (await tx.list('journal', [book.id], 'date')).filter(event => event.date <= through)
          totals = accountsEnabled ? position(accounts, replay(events, through), credit) : overview(accounts, events, through)
          eventCount = events.length
        }
        return { totals: viewTotals(totals), eventCount, control, closed: book.meta.closed, diverged: book.diverged }
      })
    },
    async verify(bookId) {
      const { totals, events } = await verifiedSnapshot(bookId)
      return { totals, events }
    },
    async exportBackup(bookId) {
      const { snapshot } = await verifiedSnapshot(bookId)
      return encodeBackup(snapshot, digest, phase03)
    },
    prepareBackup,
    // The ordinary backup: the bytes, or an explicit refusal. A copy that would not restore is never returned as one.
    async exportArchive(bookId) {
      const copy = await prepareBackup(bookId)
      if (copy.kind !== 'backup') throw Object.assign(diagnostic('BACKUP_NOT_RECOVERABLE'), { reason: copy.reason })
      return copy.raw
    },
    async discardCandidate(bookId, expected, checksum) {
      identifier(bookId)
      const context = copyJSON(expected)
      const revision = await run(stores, WRITE, async tx => {
        const control = await readControl(tx)
        compare(context, control)
        const book = await tx.get('books', bookId)
        requireThat(book?.status === 'candidate' && book.checksum === checksum, 'INVALID_CANDIDATE')
        for (const store of bookStores) await tx.removePrefix(store, [bookId])
        await tx.remove('books', bookId)
        await tx.add('retired', { id: bookId })
        const revision = bump(control.revision)
        const { unverified: marks = [], ...plain } = control
        const rest = marks.filter(id => id !== bookId)
        await tx.put('control', { ...plain, ...(rest.length ? { unverified: rest } : {}), revision })
        return revision
      })
      signal({ type: 'candidate-discard', revision })
      return { revision }
    },
    async beginPurge(expected, confirmation, purgeId) {
      requireThat(confirmation === 'PURGE', 'PURGE_CONFIRMATION_REQUIRED')
      identifier(purgeId)
      const context = copyJSON(expected)
      const next = await run(['control'], WRITE, async tx => {
        const control = await readControl(tx)
        compare(context, control)
        requireThat(purgeId !== control.lastPurge, 'PURGE_ID_REUSE')
        const next = { ...control, activeBookId: null, revision: bump(control.revision), generation: bump(control.generation),
          purge: purgeId, lastPurge: purgeId }
        await tx.put('control', next)
        return next
      })
      signal({ type: 'purge', revision: next.revision, generation: next.generation })
      return next
    },
    async continuePurge(purgeId, generation) {
      identifier(purgeId)
      return run(stores, WRITE, async tx => {
        const control = await readControl(tx)
        requireThat(control.purge === purgeId && control.generation === generation, 'STALE_PURGE')
        const [book] = await tx.list('books')
        if (book) {
          await tx.put('retired', { id: book.id, lineage: book.id === book.lineageId ||
            (await tx.get('retired', book.id))?.lineage === true })
          await tx.put('retired', { id: book.lineageId, lineage: true })
          for (const store of bookStores) await tx.removePrefix(store, [book.id])
          await tx.remove('books', book.id)
          return { complete: false }
        }
        for (const store of bookStores) requireThat((await tx.list(store)).length === 0, 'PURGE_RESIDUE')
        await tx.put('control', { ...control, purge: null, revision: bump(control.revision) })
        return { complete: true }
      })
    }
  }
}

export function crossTabNotifications(name, onChange, factory = globalThis.BroadcastChannel) {
  if (!factory) return { notify() {}, close() {} }
  const channel = new factory(name)
  channel.onmessage = ({ data }) => {
    if (data && Number.isSafeInteger(data.revision)) onChange(data)
  }
  return { notify: message => channel.postMessage(message), close: () => channel.close() }
}
