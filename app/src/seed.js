// Synthetic demo book for the experience prototype. Fictional people, merchants and amounts; deterministic.
// It runs through the REAL engine: every movement is a command validated by the planner.
import { ensureSuspense, explainDifference, resolveDifference } from '../../engine/experimental/reconciliation2.js'

export const CATEGORIES = {
  groceries: 'Spesa', bar: 'Bar e caffè', restaurants: 'Ristoranti', transport: 'Trasporti', fuel: 'Carburante',
  home: 'Casa e bollette', subscriptions: 'Abbonamenti', health: 'Salute', shopping: 'Acquisti', leisure: 'Tempo libero'
}
// Income categories: the engine records income with the same command as an expense (type "income").
export const INCOME_CATEGORIES = { salary: 'Stipendio', refund: 'Rimborso', sale: 'Vendita', 'other-income': 'Altra entrata' }
export const INCOME_METHODS = ['bank', 'cash']
export const METHODS = {
  debit: { label: 'Debito', detail: '•• 4821', cardId: 'debit-card' },
  credit: { label: 'Credito', detail: '•• 7710', cardId: 'credit-card' },
  cash: { label: 'Contanti', detail: '', accountId: 'cash' },
  bank: { label: 'Conto', detail: 'addebito', accountId: 'bank' }
}

function random(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
const iso = date => date.toISOString().slice(0, 10)
const addDays = (date, n) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + n))
export const movementOf = (method, fields) => ({ ...fields, ...(METHODS[method].cardId ? { cardId: METHODS[method].cardId } : { accountId: METHODS[method].accountId }) })

// Idempotent: the command ids make a second call return the stored result. Also adds them to books saved before they existed.
export async function ensureIncomeCategories(engine) {
  for (const [id, label] of Object.entries(INCOME_CATEGORIES)) await engine.dispatch({ id: 'setup-' + id, action: 'account',
    account: { id, class: 'income', label, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }, await engine.context())
}

// ctx = { engine, port }: the reconciliation workflows (#11) read the store through the port.
// recordedAt(iso | null): D35 derives the Quick Entry index from the command log, so each demo expense is recorded with
// its synthetic time of day (Europe/Rome) through the seeding engine's clock; null returns to the real clock.
const romeInstant = (date, hour, minute) => {
  const guess = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), hour, minute)
  const local = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(new Date(guess)))
  return new Date(guess - (((local - hour) % 24 + 24) % 24) * 3600000).toISOString()
}
// `legacy` (Phase 05 QA only): creates and activates the book itself — a Foundation book promoted to accounts, holding
// an aggregate as a V4 book would — instead of an empty accounts book; its equity account is already there.
export async function seedBook(ctx, today, progress = () => {}, recordedAt = () => {}, { days = 75, legacy = null } = {}) {
  const { engine } = ctx
  const rnd = random(20261212)
  const start = addDays(new Date(today + 'T00:00:00Z'), -days) // Phase 04 QA: a longer history (confirmed months)
  const opening = iso(start)
  const index = []
  let n = 0
  const send = async command => { n++; if (n % 20 === 0) progress(n); return engine.dispatch(command, await engine.context()) }
  if (legacy) await legacy(opening)
  else {
    const expected = await engine.context()
    const book = await engine.stageEmpty('demo-book', 'Europe/Rome', expected)
    await engine.activate(book.bookId, expected, book.checksum)
  }
  const technical = [...(legacy ? [] : [['equity', 'equity', 'Patrimonio iniziale']]),
    ...Object.entries(CATEGORIES).map(([id, label]) => [id, 'expense', label])]
  for (const [id, cls, label] of technical) await send({ id: 'setup-' + id, action: 'account',
    account: { id, class: cls, label, currency: 'EUR', openingDate: '2000-01-01', monetary: false } })
  await ensureIncomeCategories(engine)
  await ensureSuspense(engine)
  const open = (id, label, type, minor, access = 'available') => send({ id: 'open-' + id, action: 'account.open',
    account: { id, label, class: 'asset', monetary: true, currency: 'EUR', openingDate: opening }, type, terms: { access },
    openingMinor: minor, equityId: 'equity' })
  await open('bank', 'Conto principale', 'current', '320000')
  await open('cash', 'Contanti', 'cash', '8000')
  await open('savings', 'Conto deposito', 'savings', '1200000', 'restricted')
  await send({ id: 'terms-bank', action: 'account.terms', accountId: 'bank', terms: { access: 'available', overdraftMinor: '100000' } })
  await send({ id: 'contract-debit', action: 'card.contract', contract: { id: 'debit', label: 'Carta di debito', type: 'debit',
    funding: 'bank', liability: null, limitMinor: null }, openingMinor: '0' })
  await send({ id: 'add-debit', action: 'card.add', instrument: { id: 'debit-card', contractId: 'debit', medium: 'physical',
    label: 'Debito', expiresMonth: '2029-04', lastFour: '4821' } })
  await send({ id: 'contract-credit', action: 'card.contract', contract: { id: 'credit', label: 'Carta di credito', type: 'credit',
    funding: 'bank', liability: { id: 'credit-debt', openingDate: opening }, limitMinor: '300000' }, openingMinor: '0', equityId: 'equity' })
  await send({ id: 'add-credit', action: 'card.add', instrument: { id: 'credit-card', contractId: 'credit', medium: 'physical',
    label: 'Credito', expiresMonth: '2028-11', lastFour: '7710' } })

  let creditDue = 0
  const expense = async (date, hour, merchant, categoryId, method, minor) => {
    const id = `m-${date}-${n}`
    recordedAt(date < today ? romeInstant(date, hour, 10 + n % 40) : null)
    await send({ id, action: 'money.record', movement: movementOf(method, { type: 'expense', date, categoryId, minor: String(minor), reason: merchant }) })
    recordedAt(null)
    if (method === 'credit') creditDue += minor
    index.push({ id, merchant, categoryId, method, minor: String(minor), date, hour,
      weekday: new Date(date + 'T12:00:00Z').getUTCDay(), at: `${date}T${String(hour).padStart(2, '0')}:${String(10 + n % 40).padStart(2, '0')}:00.000Z` })
  }
  const between = (low, high) => Math.round((low + rnd() * (high - low)) / 10) * 10
  for (let date = start; iso(date) < today; date = addDays(date, 1)) {
    const d = iso(date), day = date.getUTCDate(), weekday = date.getUTCDay(), workday = weekday > 0 && weekday < 6
    if (day === 3) await expense(d, 7, 'Palestra FitLife', 'leisure', 'debit', 3900)
    if (day === 5) await expense(d, 9, 'Enel Energia', 'home', 'bank', 7840)
    if (day === 12) await expense(d, 6, 'Netflix', 'subscriptions', 'credit', 1399)
    if (day === 18) await expense(d, 6, 'Spotify', 'subscriptions', 'credit', 1099)
    if (workday && rnd() < 0.3) await expense(d, 7, 'ATM Milano', 'transport', 'cash', 220)
    if (workday && rnd() < 0.85) await expense(d, 8, 'Bar Centrale', 'bar', 'debit', rnd() < 0.8 ? 150 : 120)
    if (weekday === 2 || weekday === 6) await expense(d, 18, 'Esselunga', 'groceries', 'credit', between(3500, 9000))
    if (weekday === 4) await expense(d, 19, 'Conad', 'groceries', 'debit', between(2000, 4500))
    if (weekday === 5 && rnd() < 0.5) await expense(d, 21, 'Trattoria da Mario', 'restaurants', 'credit', between(4000, 7500))
    if (rnd() < 0.07) await expense(d, 17, 'Farmacia San Marco', 'health', 'debit', between(800, 3200))
    if (rnd() < 0.1) await expense(d, 22, 'Amazon', 'shopping', 'credit', between(1500, 6000))
    if ((date - start) / 86400000 % 9 === 4) await expense(d, 19, 'Q8', 'fuel', 'debit', between(5500, 7000))
    if ((date - start) / 86400000 % 21 === 10) await send({ id: 'atm-' + d, action: 'money.record',
      movement: { type: 'transfer', date: d, accountId: 'bank', to: 'cash', minor: '10000', reason: 'Prelievo' } })
    if (day === 15 && creditDue > 0) {
      await send({ id: 'settle-' + d, action: 'money.record', movement: { type: 'settlement', date: d, contractId: 'credit', minor: String(creditDue) } })
      creditDue = 0
    }
    if (day === 27) await send({ id: 'salary-' + d, action: 'money.record',
      movement: { type: 'income', date: d, accountId: 'bank', categoryId: 'salary', minor: '245000', reason: 'Stipendio Studio Rossi' } })
    if (day === 28) await send({ id: 'save-' + d, action: 'money.record',
      movement: { type: 'transfer', date: d, accountId: 'bank', to: 'savings', minor: '30000', reason: 'Accantonamento mensile' } })
  }
  // Things that need attention, so the Home has something real to show.
  const yesterday = iso(addDays(new Date(today + 'T00:00:00Z'), -1))
  const soon = days => new Date(Date.now() + days * 86400000).toISOString()
  await send({ id: 'hold-hotel', action: 'hold.create', cardId: 'debit-card', minor: '15000', expiresAt: soon(5) })
  await send({ id: 'hold-fuel', action: 'hold.create', cardId: 'debit-card', minor: '10000', expiresAt: soon(4) })
  await expense(today, 8, 'Q8', 'fuel', 'debit', 6340) // the final charge, recorded without linking the pump pre-authorization
  // Statement of yesterday shows 12,40 € less than the book at that date (not counting today's movements).
  const base = { accountId: 'bank', date: yesterday, minor: '0', source: 'Estratto conto online', kind: 'statement-eod' }
  const atDate = (await engine.previewReconciliation(base)).evidence.balance
  const shown = await explainDifference(ctx, { ...base, minor: String(BigInt(atDate) - 1240n) })
  await resolveDifference(ctx, { key: 'demo-reconciliation', preview: shown, choice: 'unexplained' })
  progress(n)
  return { index, start: opening, holds: { 'hold-hotel': { label: 'Hotel Bellavista', createdOn: today }, 'hold-fuel': { label: 'Q8', createdOn: today } } }
}
