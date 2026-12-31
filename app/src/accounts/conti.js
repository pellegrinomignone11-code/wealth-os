// Conti e Carte of Phase 02 inside the unified app (UF1, D45/D46). The view code is the Phase 02 shell's
// (engine/accounts/qa/qa.js, frozen there as the historical QA reference) with the same forms.js, signature.js and
// qa.css, so the approved Conti screen renders identically. Differences from the Phase 02 shell:
// - mounted in a Shadow DOM (qa.css and the Signature Design System never touch each other);
// - the app's engine and book (wealth-os-v5), not an archive of its own; no boot, no navigation bar, no service worker;
// - Home, Patrimonio, Nuovo and Altro belong to the app; the Phase 02 QA tools (performance, certification,
//   diagnostics, sample data, Phase 01 fixture) are replaced by the QA Center and are not here;
// - backup and restore cover the whole book; the QA-only parts of that screen exist only in the QA build.
import { scaled } from '../ui/scale.js'
import { SAFETY_MESSAGES } from '../security/messages.js'
import { reconciliationToken } from '../../../engine/accounts/commands.js'
import { button, cents, euro as phase02Euro, field, group, make, today } from '../../../engine/accounts/qa/forms.js'
import { icon, informationLabel } from '../../../engine/accounts/qa/signature.js'
import { MIN_PASSPHRASE, openVault, sealBackup } from '../../../engine/compat/vault.js'
import { begin } from '../worker/progress.js'
import { coverNodes } from '../ui/privacy.js'
import phase02Css from '../../../engine/accounts/qa/qa.css'

// ---------- Signature formatting (Design System § 9, § 12): the same figures and dates as Home and Quick Entry ----------
// Amounts: "6.433,83 €", minus sign "−", euro after the amount. Dates: "Oggi", "Ieri", "10 dic", "10 dic 2025".
const euro = value => {
  if (value == null) return 'Non disponibile'
  return phase02Euro(value).replace(/^(−?)€ (.+)$/, (_, sign, amount) => {
    const [whole, fraction] = amount.split(',')
    return sign + whole.replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + fraction + ' €'
  })
}
const signedEuro = value => (BigInt(value) > 0n ? '+' : '') + euro(value)
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const shift = (iso, days) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10) }
function day(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '')) return iso ?? ''
  const now = today()
  if (iso === now) return 'Oggi'
  if (iso === shift(now, -1)) return 'Ieri'
  const [y, m, d] = iso.split('-')
  return Number(d) + ' ' + MONTHS[Number(m) - 1] + (y === now.slice(0, 4) ? '' : ' ' + y)
}
const moment = instant => {
  const local = new Date(instant)
  const date = local.toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })
  return day(date) + ', ' + local.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })
}

const displayEuro = euro
const newId = () => 'qa-' + crypto.randomUUID()
const command = (action, data) => ({ id: newId(), action, ...data })
let engine
let root
let screen
let status
// The screen on its own (Phase 02 shell): no reminder, no encrypted copy, no safety archive.
const COPIES = { diagnostic: async () => null, downloaded: () => {}, missing: async () => ({ count: 0, rows: [] }), openCopy: async file => { if (file.size > 192 * 1024 * 1024) throw new Error('Seleziona una copia valida.'); return file.text() }, preloaded: () => null, archive: async () => {} }
let hooks = { ...COPIES, navigate: () => {}, changed: () => {}, activated: async () => false, qa: false, categories: () => [], feeCategory: () => null }
// The book's categories (UF2): Phase 02 offered the two generic test categories; the app's book has the Signature ones.
const categoryField = (form, kind, label = 'Categoria') => {
  const options = hooks.categories(kind)
  if (!options.length) throw Object.assign(new Error('Nessuna categoria nel libro.'), { code: 'NO_CATEGORY' })
  field(form, 'category', label, { options })
}
let model
let totals
let catalog
let route = 'accounts'
let detailId
let busy = false
let blocked = false
let lastExportDigest
let preview = null // the copy being previewed: a safety archive opened from «Sicurezza dei dati»
let downloadURL
const errors = {
  // FC Final Corrective: readable messages instead of codes (D83 protection, D87 book changed under a preview).
  ...(__PHASE03__ ? { BOOK_PROTECTED: 'Questo libro è protetto: si consulta ma non accetta nuove registrazioni. Nulla è stato modificato. Da Altro puoi creare un nuovo libro; quello protetto resta conservato.',
    BOOK_CHANGED: 'Il libro attivo è cambiato dopo l’anteprima: nulla è stato registrato. Controlla i dati aggiornati e conferma di nuovo.' } : {}),
  ...(__PHASE03__ ? { BOOK_CONTRACT_INCOMPATIBLE: 'Questo libro di prova è stato scritto con una regola di associazione delle scadenze poi corretta (D83): non può essere verificato né ripristinato; se ne può scaricare solo una copia diagnostica. Nulla è stato modificato. Nella build QA puoi ricreare i dati dimostrativi da Altro; il libro attuale resta conservato.' } : {}),
  QUOTA: 'Spazio di salvataggio insufficiente. I dati precedenti sono conservati. Esporta una copia prima di riprovare.',
  CLOSED_CONNECTION: 'I dati sono aperti in un’altra versione. Riapri la pagina.',
  CONNECTION_CLOSED: 'I dati sono aperti in un’altra versione. Riapri la pagina.',
  STALE_CONTEXT: 'I dati sono cambiati. Controlla la nuova anteprima prima di confermare.',
  INVALID_RECONCILIATION_TOKEN: 'Questa anteprima è scaduta. Verifica di nuovo il saldo.',
  PERIOD_CLOSED: 'Questo periodo è chiuso. Scegli una data in un periodo aperto.',
  INCOMPATIBLE_DATABASE: 'Questa versione non può aprire i dati salvati.',
  ACCOUNT_HAS_COMMITMENTS: 'Prima di archiviare il conto, chiudi i collegamenti e porta il saldo a zero.',
  CARD_HAS_COMMITMENTS: 'La carta ha ancora un importo da pagare o pagamenti in sospeso.',
  EXCESS_SETTLEMENT: 'L’importo supera quanto resta da pagare. Controlla il pagamento già eseguito.',
  HOLD_CONFIRMATION_REQUIRED: 'L’importo supera quello in sospeso o il pagamento in sospeso è scaduto.',
  ARCHIVE_PARITY_MISMATCH: 'Questa copia non è coerente con il proprio registro: non può essere ripristinata. Nulla è stato modificato.',
  ARCHIVE_PROJECTION_MISMATCH: 'La copia non può essere preparata: i saldi salvati non corrispondono ai movimenti. Nulla è stato modificato; il libro resta conservato.',
  CHECKSUM_MISMATCH: 'Il file è danneggiato o modificato: non può essere ripristinato. Nulla è stato modificato.',
  INVALID_JSON: 'Il file è incompleto o danneggiato: non può essere ripristinato. Nulla è stato modificato.',
  BACKUP_FROM_NEWER_RELEASE: 'Questa copia viene da una versione più recente di Wealth OS. Aggiorna l’app per ripristinarla. Nulla è stato modificato.',
  PASSPHRASE_TOO_SHORT: 'Scegli una passphrase più lunga: almeno ' + MIN_PASSPHRASE + ' caratteri. Quattro o più parole a caso funzionano bene.',
  PASSPHRASE_REQUIRED: 'Questa copia è cifrata: inserisci la passphrase.',
  VAULT_OPEN_FAILED: 'La passphrase non è corretta oppure il file è stato modificato. Nulla è stato modificato nel libro.',
  INVALID_VAULT: 'Questa copia cifrata è danneggiata o non è valida. Nulla è stato modificato.',
  ENCRYPTION_NOT_ENABLED: 'Le copie cifrate non sono ancora attive in questa versione.',
  BACKUP_SIZE: 'Il file è troppo grande per essere una copia di Wealth OS.',
  ...SAFETY_MESSAGES,
  BOOK_UNVERIFIED: 'Libro non ancora verificato da questa versione: nessuna modifica è stata salvata. Riapri la pagina.',
  SENSITIVE_TEXT: 'Rimuovi le informazioni riservate e riprova.',
  INVALID_PARTIAL_IDENTIFIER: 'Inserisci solo le ultime quattro cifre.',
  REFUND_EXCEEDS_ORIGINAL: 'L’importo supera quanto resta da rimborsare.',
  INVALID_TRANSFER: 'Scegli due conti distinti e controlla gli importi.',
  FUTURE_EVENT: 'Scegli la data di un movimento già avvenuto.',
  PROMOTION_REQUIRED: 'Questa copia è precedente. Preparane una versione compatibile prima di procedere.'
}
const accountTypes = [['current', 'Conto corrente'], ['savings', 'Risparmio'], ['deposit', 'Deposito'],
  ['cash', 'Contanti'], ['prepaid', 'Saldo prepagata'], ['brokerCash', 'Liquidità broker']]
const cardTypes = [['debit', 'Debito'], ['credit', 'Credito'], ['prepaid', 'Prepagata']]
const stateLabel = { active: 'Attiva', suspended: 'Sospesa', archived: 'Archiviata', replaced: 'Sostituita', closed: 'Chiusa',
  open: 'In sospeso', partial: 'Parzialmente confermato', captured: 'Confermato', released: 'Rilasciato', expired: 'Scaduto' }
const label = account => account.profile?.displayName ?? account.label
const fundingOptions = (type) => model.cash.filter(row => row.profile?.state === 'active' && (!type || row.profile.type === type))
  .map(row => [row.id, label(row)])
const normalizeEmpty = value => String(value ?? '').trim()

function feedback(text, error = false) {
  status.textContent = text
  status.dataset.error = String(error)
}

function fail(error) {
  feedback(errors[error.code] ?? (error.code?.startsWith('KERNEL_') ? 'Il contenuto del libro non è coerente: l’operazione è stata rifiutata. Nulla è stato modificato.' : error.code ? 'Controlla i dati inseriti e riprova.' : error.message), true)
}

async function refresh() {
  catalog = await engine.catalog()
  if (!catalog.control.activeBookId) { model = null; totals = null; return }
  model = await engine.accountsView()
  totals = (await engine.query()).totals
}

// F004-1: what an update of the QA package (service worker) must never interrupt on these screens: an operation in
// progress, a form the person has started to fill, a confirmation on screen, a restore being previewed or a prepared
// copy waiting for activation. The app's wealthIdle() asks this; when the screen becomes idle again, wealth:idle.
let dirty = false
export function accountsIdle() {
  if (!root?.host?.isConnected) return true
  return !busy && !dirty && !screen.querySelector('[data-preview], [data-restore], [data-pending]')
}
const announceIdle = () => queueMicrotask(() => { if (accountsIdle()) dispatchEvent(new Event('wealth:idle')) })

async function guarded(action) {
  if (busy || blocked) return
  const navigation = [...root.querySelectorAll('[data-route]')]
  busy = true
  screen.setAttribute('aria-busy', 'true')
  for (const control of navigation) control.disabled = true
  const work = begin('Operazione in corso') // V3-M5-01: said only when it takes longer than 400 ms
  try { await action() }
  catch (error) { fail(error) }
  finally {
    work.end()
    busy = false
    screen.setAttribute('aria-busy', 'false')
    for (const control of navigation) control.disabled = blocked
    announceIdle()
  }
}

async function save(cmd, expected, token, next = route, id = detailId) {
  // D87: the operation is bound to the book and generation of the preview it was confirmed on (checked by the engine in
  // the write transaction, never stored).
  await engine.dispatch(expected?.activeBookId ? { ...cmd, scope: { activeBookId: expected.activeBookId, generation: expected.generation } } : cmd, expected, token)
  hooks.changed()
  await refresh()
  show(next, id)
  feedback('Registrato.')
}

function heading(title, action) {
  const h = make('h1', title)
  h.tabIndex = -1
  const wrapper = make('div', undefined, 'title-row')
  wrapper.append(h)
  if (action) wrapper.append(action)
  screen.append(wrapper)
}

function panel(title, ...children) {
  const area = make('section', undefined, 'panel')
  if (title) area.append(make('h2', title))
  area.append(...children)
  screen.append(area)
  return area
}
// A figure: label on the left, value on the right (amounts thin and white), one hairline per row.
const named = (description, value) => {
  const line = make('p', undefined, 'kv')
  line.append(make('span', description), make('span', value, / €$/.test(value) ? 'kv-value money-value' : 'kv-value'))
  return line
}
const moneyLine = (description, value) => named(description, euro(value))
const note = text => make('p', text, 'meta')
const go = (text, next, id, primary) => { const control = button(text, () => { feedback(''); show(next, id) }, primary); control.classList.add('go'); return control }
function item(container, primary, secondary, next, id) {
  const control = go(primary, next, id)
  control.classList.add('item')
  if (secondary) control.append(make('span', secondary, 'meta'))
  container.append(control)
}
function configureForm(form, submit, handler) {
  const action = make('button', submit, 'primary')
  action.type = 'submit'
  form.append(action)
  form.onsubmit = event => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(form))
    void guarded(() => handler(values))
  }
  return form
}
const formFor = () => { const form = make('form'); screen.append(form); return form }
const amountField = (form, key, title, required = true, value) => field(form, key, title, { inputmode: 'decimal', required, value })
const optionalCents = value => normalizeEmpty(value) ? cents(value) : null

const accountColor = index => ['#C4A875', '#91B5A0', '#7892AF', '#A4A5A5'][index % 4]

function section(title, actionText, destination) {
  const block = make('section', undefined, 'signature-section')
  const heading = make('div', undefined, 'title-row')
  const action = go(actionText, destination)
  action.classList.add('section-action')
  action.append(icon('add'))
  heading.append(make('h2', title), action)
  block.append(heading)
  screen.append(block)
  return block
}

function accountList() {
  const hero = make('section', undefined, 'signature-hero')
  const title = make('h1', 'Liquidità complessiva', 'eyebrow')
  title.setAttribute('aria-label', 'Conti')
  title.tabIndex = -1
  const access = model.cash.map(row => row.accessibleOwn)
  const info = informationLabel(title, { name: 'Dettagli della liquidità', id: 'liquidity-information' },
    named('Quanto puoi usare con denaro tuo', access.includes(null) ? 'Stima incompleta' :
      euro(access.reduce((sum, amount) => sum + BigInt(amount), 0n))), named('Debiti', euro(totals.liabilities)))
  hero.append(info, make('p', displayEuro(totals.cash), 'amount'))
  const current = model.cash.filter(row => row.profile?.state !== 'archived').sort((a, b) => {
    const difference = BigInt(b.booked) - BigInt(a.booked)
    return difference < 0n ? -1 : difference > 0n ? 1 : 0
  })
  const archived = model.cash.filter(row => row.profile?.state === 'archived')
  const visible = [...current, ...archived]
  const positive = visible.filter(row => BigInt(row.booked) > 0n)
  const totalPositive = positive.reduce((sum, row) => sum + BigInt(row.booked), 0n)
  if (totalPositive > 0n) {
    const bar = make('div', undefined, 'liquidity-bar')
    bar.setAttribute('role', 'img')
    bar.setAttribute('aria-label', 'Distribuzione dei saldi positivi: ' +
      positive.map(row => label(row) + ' ' + displayEuro(row.booked)).join(', '))
    for (const row of positive) {
      const segment = make('span')
      segment.style.flexGrow = String(BigInt(row.booked) * 1000000n / totalPositive)
      segment.style.backgroundColor = accountColor(visible.indexOf(row))
      bar.append(segment)
    }
    hero.append(bar)
  }
  screen.append(hero)
  const list = section('I miei conti', 'Aggiungi conto', 'account-new')
  const rows = make('div', undefined, 'account-rows')
  list.append(rows)
  function appendRow(container, account) {
    const tint = accountColor(visible.indexOf(account))
    const row = go('', 'account', account.id)
    row.className = 'account-row'
    const tile = make('span', undefined, 'account-type')
    const kind = account.profile?.type
    tile.style.setProperty('--account-color', tint)
    tile.append(icon(kind === 'cash' ? 'cash' : ['savings', 'deposit'].includes(kind) ? 'savings' : 'bank'))
    const text = make('span')
    text.append(make('span', label(account), 'account-label'), make('span',
      (accountTypes.find(([value]) => value === kind)?.[1] ?? 'Conto') +
      (account.profile?.state === 'archived' ? ' · Archiviato' : ''), 'account-caption'))
    row.append(tile, text, make('span', displayEuro(account.booked), 'account-value'), icon('chevron'))
    container.append(row)
  }
  for (const account of current) appendRow(rows, account)
  if (!current.length) list.append(note('Nessun conto aggiunto.')) // empty state, as for the cards
  populateCards(section('Le mie carte', 'Aggiungi carta', 'card-new'))
  if (archived.length) {
    const disclosure = make('details', undefined, 'archived-accounts')
    disclosure.append(make('summary', 'Conti archiviati'))
    for (const account of archived) appendRow(disclosure, account)
    screen.append(disclosure)
  }
}
function accountDetail(account) {
  heading(label(account), go('Modifica conto', 'account-edit', account.id))
  const verified = model.reconciliations.filter(row => row.accountId === account.id && ['matched', 'adjusted'].includes(row.decision) && !row.superseded && !row.reversed).at(-1)
  panel('Saldo registrato', make('p', euro(account.booked), 'amount balance-amount'),
    named('Pagamenti in sospeso', euro(account.committed)), moneyLine('Quanto puoi usare (stima)', account.estimatedAvailable),
    named('Fido accordato', euro(account.overdraft)), note(verified ? 'Ultima verifica del saldo: ' + day(verified.date).toLowerCase() : 'Saldo da verificare.'),
    ...(BigInt(account.booked) < 0n ? [note('Il conto è in negativo.')] : []))
  panel(null, group(go('Sposta denaro', 'transfer', account.id, true), go('Verifica saldo', 'reconcile', account.id),
    go('Storico', 'history', account.id), go('Costi e condizioni', 'terms', account.id)))
  if (!account.profile) panel(null, go('Completa i dati del conto', 'account-edit', account.id))
}

function accountEditor(account) {
  heading(account ? 'Modifica conto' : 'Nuovo conto')
  const form = formFor()
  field(form, 'label', 'Nome', { required: true, value: account ? label(account) : '', maxlength: '80' })
  field(form, 'institution', 'Istituto (facoltativo)', { value: account?.profile?.institution ?? '', maxlength: '80' })
  field(form, 'lastFour', 'Ultime quattro cifre (facoltative)', { value: account?.profile?.lastFour ?? '', inputmode: 'numeric', maxlength: '4' })
  if (!account?.profile) {
    field(form, 'type', 'Tipo di conto', { options: accountTypes })
    if (!account) {
      field(form, 'date', 'Data del saldo iniziale', { type: 'date', value: today(), required: true })
      amountField(form, 'opening', 'Saldo iniziale', true, '0')
    }
  }
  configureForm(form, account ? 'Salva modifiche' : 'Controlla e crea conto', async input => {
    const metadata = { institution: input.institution, lastFour: input.lastFour || null }
    if (account) {
      const action = account.profile ? 'account.edit' : 'account.profile'
      const data = account.profile ? { displayName: input.label } : { type: input.type, terms: {} }
      return save(command(action, { accountId: account.id, ...data, ...metadata }), model.control, undefined, 'account', account.id)
    }
    const id = newId()
    const openingMinor = cents(input.opening)
    const cmd = command('account.open', { account: { id, label: input.label, class: 'asset', monetary: true,
      openingDate: input.date, currency: 'EUR' }, openingMinor, equityId: 'equity', type: input.type, terms: {}, ...metadata })
    confirmBox(form, 'Saldo iniziale di ' + input.label + ' · ' + euro(openingMinor), cmd, 'account', id)
  })
  if (account?.profile) {
    const archived = account.profile.state === 'archived'
    const state = archived ? 'active' : 'archived'
    form.append(button(archived ? 'Riattiva conto' : 'Archivia conto', () =>
      confirmBox(form, archived ? 'I movimenti precedenti resteranno visibili.' : 'Potrai consultare i movimenti precedenti nello storico.',
        command('account.state', { state, accountId: account.id }), 'account', account.id)))
  }
}

function conditions(account) {
  heading('Costi e condizioni')
  const terms = account.profile?.terms ?? {}
  const form = formFor()
  const money = [['fee', 'Canone'], ['transferFee', 'Costo bonifici'], ['withdrawalFee', 'Costo prelievi'],
    ['threshold', 'Soglia'], ['dailyLimit', 'Limite giornaliero'], ['overdraftMinor', 'Fido accordato']]
  const rates = [['creditRateBps', 'Tasso creditore (%)'], ['debitRateBps', 'Tasso debitore (%)'],
    ['fxFeeBps', 'Commissione cambio (%)'], ['cashbackBps', 'Cashback (%)']]
  const value = stored => {
    if (stored == null) return ''
    const minor = BigInt(stored)
    const absolute = minor < 0n ? -minor : minor
    return (minor < 0n ? '-' : '') + (absolute / 100n) + ',' + (absolute % 100n).toString().padStart(2, '0')
  }
  form.append(note('Lascia vuoto ciò che non conosci. Inserisci 0 quando il costo o il tasso è zero.'))
  for (const [key, title] of [...money, ...rates]) amountField(form, key, title, false, value(terms[key]))
  field(form, 'verifiedOn', 'Data di verifica', { type: 'date', value: terms.verifiedOn ?? '' })
  field(form, 'source', 'Fonte della verifica', { value: terms.source ?? '' })
  field(form, 'taxRegime', 'Regime fiscale', { value: terms.taxRegime ?? '' })
  field(form, 'access', 'Accesso al denaro', { options: [['', 'Non indicato'], ['available', 'Disponibile'], ['restricted', 'Vincolato']], value: terms.access ?? '' })
  configureForm(form, 'Salva condizioni', data => {
    const values = Object.fromEntries([...money, ...rates].map(([key]) => [key, optionalCents(data[key])]))
    for (const key of ['verifiedOn', 'source', 'taxRegime', 'access']) values[key] = data[key] || null
    return save(command('account.terms', { accountId: account.id, terms: values }), model.control, undefined, 'account', account.id)
  })
}
function confirmBox(form, description, cmd, next, id, token, expected = model.control) {
  form.querySelector('[data-preview]')?.remove()
  const holder = make('div', undefined, 'panel')
  holder.dataset.preview = ''
  holder.append(make('h2', 'Controlla prima di confermare'), make('p', description),
    group(button('Annulla', () => holder.remove()), button('Conferma registrazione', () =>
      void guarded(() => save(cmd, expected, token, next, id)), true)))
  form.append(holder)
  holder.querySelector('button').focus()
}

function cardSurface(card, owner, funding, clickable = true) {
  const tile = clickable ? go('', 'card', card.id) : make('div')
  tile.className = 'signature-card' + (clickable ? '' : ' card-detail-banner')
  tile.dataset.type = owner.type
  const digits = card.lastFour ? '•••• ' + card.lastFour : card.label
  const line = make('span', undefined, 'card-line')
  line.append(make('span', { debit: 'DEBIT', credit: 'CREDIT', prepaid: 'PREPAGATA' }[owner.type], 'card-kind'), icon('contactless'))
  const caption = owner.type === 'credit' && clickable ? 'Da pagare: ' + displayEuro(owner.due) : label(funding)
  const captionLine = make('span', owner.type === 'credit' && clickable ? 'Da pagare: ' : caption, 'card-caption')
  if (owner.type === 'credit' && clickable) captionLine.append(make('span', displayEuro(owner.due), 'money-value'))
  tile.append(line, make('span', digits, 'card-digits'), captionLine)
  return tile
}

function populateCards(section) {
  if (!model.cards.length) {
    section.append(note('Nessuna carta aggiunta.'))
    return
  }
  const grid = make('div', undefined, 'signature-cards')
  for (const type of ['debit', 'credit', 'prepaid']) {
    for (const card of model.cards) {
      const owner = model.contracts.find(row => row.id === card.contractId)
      if (owner.type === type) grid.append(cardSurface(card, owner, model.cash.find(row => row.id === owner.funding)))
    }
  }
  section.append(grid)
}
function cardDetail(card) {
  const owner = model.contracts.find(row => row.id === card.contractId)
  const funding = model.cash.find(row => row.id === owner.funding)
  const accountId = owner.liability ?? owner.funding
  const expired = card.expiresMonth !== null && card.expiresMonth < today().slice(0, 7)
  heading(card.label, go('Gestisci carta', 'card-edit', card.id))
  screen.append(cardSurface(card, owner, funding, false))
  const details = [note((card.medium === 'physical' ? 'Fisica' : 'Virtuale') +
    ' · ' + (owner.operationalState === 'closed-unsettled' ? 'Chiusa · Da regolarizzare' : owner.state === 'closed' ? 'Chiusa' : expired ? 'Scaduta' : stateLabel[card.state]) + ' · ' + label(funding))]
  if (owner.type === 'credit') details.push(make('p', euro(owner.due), 'amount balance-amount'),
    named('Pagamenti in sospeso', euro(owner.committed)), moneyLine('Credito ancora utilizzabile (stima)', owner.estimatedLimit),
    ...(owner.credit !== '0' ? [named('Somma a tuo favore sulla carta', euro(owner.credit)), note('Questa somma non è disponibile sul conto bancario.')] : []))
  else details.push(make('p', euro(funding.booked), 'amount balance-amount'), named('Pagamenti in sospeso', euro(owner.committed)))
  panel(owner.type === 'credit' ? 'Importo da pagare' : 'Saldo del conto collegato', ...details)
  panel(null, group(...(owner.state !== 'closed' ? [go('Registra spesa', 'expense', card.id, true)] : []),
    ...(owner.type === 'credit' ? [
      ...(owner.state !== 'closed' || BigInt(owner.due) > 0n ? [go('Registra pagamento carta', 'settlement', card.id)] : []),
      go('Verifica saldo', 'reconcile', accountId)] : []),
    ...(owner.type === 'prepaid' && owner.state !== 'closed' ? [go('Registra ricarica', 'topup', funding.id)] : []),
    go('Pagamenti in sospeso', 'pending', card.id), go('Storico', 'history', accountId)))
}
function addCard(replacing) {
  heading(replacing ? 'Sostituisci carta' : 'Aggiungi carta')
  const form = formFor()
  const previous = replacing && model.cards.find(card => card.id === replacing)
  field(form, 'label', 'Nome della carta', { required: true, maxlength: '80' })
  field(form, 'medium', 'Supporto', { options: [['physical', 'Fisica'], ['virtual', 'Virtuale']] })
  field(form, 'lastFour', 'Ultime quattro cifre (facoltative)', { maxlength: '4', inputmode: 'numeric' })
  field(form, 'expiry', 'Scadenza (facoltativa)', { type: 'month' })
  if (!replacing) {
    const contracts = model.contracts.filter(row => row.state === 'active')
    if (contracts.length) field(form, 'existing', 'Usa un collegamento esistente', {
      options: [['', 'Crea nuovo collegamento'], ...contracts.map(row => [row.id, row.label])] })
    const type = field(form, 'type', 'Tipo di carta', { options: cardTypes })
    const funding = field(form, 'funding', 'Conto collegato', { options: fundingOptions() })
    const limit = amountField(form, 'limit', 'Limite di credito (facoltativo)', false)
    const opening = amountField(form, 'opening', 'Importo iniziale da pagare', false, '0')
    const update = () => {
      funding.replaceChildren(...fundingOptions(type.value === 'prepaid' ? 'prepaid' : undefined).map(([id, name]) => {
        const option = make('option', name); option.value = id; return option
      }))
      limit.closest('label').hidden = type.value !== 'credit'
      opening.closest('label').hidden = type.value !== 'credit'
    }
    type.onchange = update
    update()
  }
  configureForm(form, replacing ? 'Conferma sostituzione' : 'Aggiungi carta', async input => {
    const needsContract = !previous && !input.existing
    const contractId = previous?.contractId ?? (input.existing || newId())
    const cardId = newId()
    const instrument = { id: cardId, contractId, label: input.label, medium: input.medium, lastFour: input.lastFour || null,
      expiresMonth: input.expiry || null }
    if (needsContract) {
      const credit = input.type === 'credit'
      return save(command('card.open', { contract: {
        id: contractId, label: input.label, type: input.type, funding: input.funding,
        liability: credit ? { id: newId(), openingDate: today() } : null,
        limitMinor: credit ? optionalCents(input.limit) : null
      }, openingMinor: credit && input.opening ? cents(input.opening) : '0', equityId: 'equity', instrument }),
      model.control, undefined, 'card', cardId)
    }
    const cmd = previous ? command('card.replace', { cardId: replacing, instrument }) : command('card.add', { instrument })
    return save(cmd, model.control, undefined, 'card', cardId)
  })
}
function manageCard(card) {
  const owner = model.contracts.find(row => row.id === card.contractId)
  heading('Gestisci carta')
  panel(null, group(go('Sostituisci carta', 'card-replace', card.id),
    ...(['active', 'suspended', 'replaced'].includes(card.state) ? [button('Archivia carta', () => void guarded(() =>
      save(command('card.state', { cardId: card.id, state: 'archived' }), model.control, undefined, 'card', card.id)))] : []),
    ...(['active', 'suspended'].includes(card.state) ? [button(card.state === 'active' ? 'Sospendi carta' : 'Riattiva carta',
      () => void guarded(() => save(command('card.state', { cardId: card.id, state: card.state === 'active' ? 'suspended' : 'active' }),
        model.control, undefined, 'card', card.id)))] : [])))
  if (owner.type === 'credit' && (owner.state !== 'closed' || BigInt(owner.due) > 0n)) {
    const form = formFor()
    field(form, 'funding', 'Conto usato per pagare la carta', { options: fundingOptions(), value: owner.funding })
    configureForm(form, 'Salva nuovo conto per i prossimi pagamenti', input => save(command('card.funding', {
      contractId: owner.id, funding: input.funding }), model.control, undefined, 'card', card.id))
  }
  if (owner.state !== 'closed') {
    const box = formFor()
    box.append(button('Chiudi il collegamento della carta', () => confirmBox(box, 'Lo storico della carta resterà consultabile.',
      command('card.contractState', { contractId: owner.id, state: 'closed' }), 'card', card.id)))
  }
}
function pendingList(card) {
  const owner = model.contracts.find(row => row.id === card.contractId)
  heading('Pagamenti in sospeso')
  const holds = model.holds.filter(row => row.cardId === card.id)
  const list = panel(card.label)
  if (!holds.length) list.append(note('Nessun pagamento in sospeso.'))
  for (const hold of holds) {
    list.append(named(stateLabel[hold.effectiveState], euro(hold.remaining)),
      note('Scade ' + moment(hold.expiresAt)))
    if (owner.state !== 'closed' && ['open', 'partial', 'expired'].includes(hold.effectiveState)) list.append(group(
      go('Registra addebito', 'capture', hold.id),
      ...(['open', 'partial'].includes(hold.effectiveState) ? [button('Segna come rilasciato', () => void guarded(() =>
        save(command('hold.release', { holdId: hold.id }), model.control, undefined, 'pending', card.id)))] : [])))
  }
  if (owner.state === 'closed') return
  const form = formFor()
  amountField(form, 'amount', 'Importo in sospeso')
  field(form, 'expiry', 'Scadenza', { type: 'datetime-local', required: true })
  configureForm(form, 'Aggiungi pagamento in sospeso', data => save(command('hold.create', {
    cardId: card.id, minor: cents(data.amount), expiresAt: new Date(data.expiry).toISOString()
  }), model.control, undefined, 'pending', card.id))
}

function intentTabs(active) {
  const tabs = make('div', undefined, 'intent-tabs')
  tabs.setAttribute('role', 'group')
  tabs.setAttribute('aria-label', 'Tipo di movimento')
  for (const [kind, title, glyph] of [['expense', 'Spesa', 'up'], ['income', 'Entrata', 'down'], ['transfer', 'Sposta denaro', 'move']]) {
    const control = go(title, kind)
    control.prepend(icon(glyph))
    control.setAttribute('aria-pressed', String(kind === active))
    tabs.append(control)
  }
  return tabs
}
function movementEditor(kind, selectedId) {
  const title = { expense: 'Spesa', income: 'Entrata', transfer: 'Sposta denaro', topup: 'Registra ricarica',
    capture: 'Registra addebito', settlement: 'Registra pagamento carta' }[kind]
  const standardIntent = ['expense', 'income', 'transfer'].includes(kind) && !selectedId
  heading(standardIntent ? 'Nuovo movimento' : title)
  if (standardIntent) screen.append(intentTabs(kind))
  const form = formFor()
  form.className = 'movement-form'
  const selectedHold = kind === 'capture' && model.holds.find(h => h.id === selectedId)
  const selectedCard = model.cards.find(c => c.id === (selectedHold ? selectedHold.cardId : selectedId))
  const fixedContract = selectedCard && model.contracts.find(c => c.id === selectedCard.contractId)
  amountField(form, 'amount', 'Importo', true, selectedHold ? euro(selectedHold.remaining).slice(2) : undefined)
  const transfer = kind === 'transfer' || kind === 'topup'
  const expense = kind === 'expense' || kind === 'capture'
  if (transfer) {
    const from = field(form, 'from', 'Da', { options: fundingOptions(), value: kind === 'transfer' ? selectedId ?? undefined : undefined })
    const to = field(form, 'to', 'A', { options: fundingOptions(kind === 'topup' ? 'prepaid' : undefined), value: kind === 'topup' ? selectedId : undefined })
    // The destination is never the origin: another compatible account is proposed; with none, an explicit choice.
    const distinct = () => {
      if (to.value !== from.value) return
      const other = [...to.options].find(option => option.value && option.value !== from.value)
      if (other) to.value = other.value
      else to.value = ''
    }
    if (![...to.options].some(option => option.value === '')) { const choose = make('option', 'Scegli il conto'); choose.value = ''; choose.disabled = true; to.prepend(choose) }
    if (kind === 'topup' && from.value === to.value) { const other = [...from.options].find(option => option.value !== to.value); if (other) from.value = other.value }
    distinct()
    from.addEventListener('change', distinct)
    to.required = true
    // D52: the fee is a real expense on the Commissioni category of the book, recorded once inside the transfer.
    if (hooks.feeCategory()) amountField(form, 'fee', 'Commissione (facoltativa)', false)
    form.append(note('Registra uno spostamento già fatto.'))
  } else if (expense) {
    const methods = [...fundingOptions().map(([id, text]) => ['account/' + id, text]),
      ...model.cards.filter(card => model.contracts.find(row => row.id === card.contractId).state !== 'closed')
        .map(card => ['card/' + card.id, card.label])]
    field(form, 'method', 'Come hai pagato?', { options: selectedHold ? [['card/' + selectedCard.id, selectedCard.label]] : methods,
      value: selectedCard ? 'card/' + selectedCard.id : undefined })
  } else if (kind === 'income') field(form, 'account', 'Dove hai ricevuto il denaro?', { options: fundingOptions() })
  else {
    form.append(note('Hai già pagato la carta? Registra qui quel pagamento. Wealth OS non invia denaro.'))
    form.append(named('Conto usato per il pagamento', label(model.cash.find(a => a.id === fixedContract.funding))))
    form.append(named('Importo da pagare', euro(fixedContract.due)))
  }
  if (kind === 'capture' || kind === 'settlement' && fixedContract.state !== 'closed') field(form, 'confirmExcess',
    kind === 'settlement' ? 'Ho già pagato un importo superiore' : 'L’addebito è arrivato dopo la scadenza o con un importo maggiore', { type: 'checkbox' })
  if (expense || kind === 'income') categoryField(form, expense ? 'expense' : 'income')
  field(form, 'date', 'Data del movimento già avvenuto', { type: 'date', required: true, value: today() })
  field(form, 'reason', 'Nota (facoltativa)', { maxlength: '120' })
  configureForm(form, 'Controlla registrazione', data => {
    const minor = cents(data.amount)
    const common = { date: data.date, minor, reason: data.reason }
    let movement
    let description
    if (transfer) {
      const feeMinor = optionalCents(data.fee) ?? '0'
      movement = { ...common, type: 'transfer', accountId: data.from, to: data.to, feeMinor, ...(feeMinor !== '0' ? { feeAccountId: hooks.feeCategory() } : {}) }
      const from = model.cash.find(a => a.id === data.from)
      const to = model.cash.find(a => a.id === data.to)
      if (!from || !to || from.id === to.id) throw new Error('Scegli due conti distinti.')
      description = label(from) + ' passa a ' + euro(BigInt(from.booked) - BigInt(minor) - BigInt(feeMinor)) +
        '. ' + label(to) + ' passa a ' + euro(BigInt(to.booked) + BigInt(minor)) + '. Commissione ' + euro(feeMinor) + '.'
    } else if (expense) {
      const [method, target] = data.method.split('/')
      movement = { ...common, type: 'expense', categoryId: data.category, ...(method === 'card' ? { cardId: target } : { accountId: target }),
        ...(selectedHold ? { holdId: selectedHold.id, confirmExcess: data.confirmExcess === 'on' } : {}) }
      const card = model.cards.find(x => x.id === target)
      const owner = card && model.contracts.find(x => x.id === card.contractId)
      description = owner?.type === 'credit' ? 'Pagamento con carta di credito · ' + euro(minor) + '. ' +
        (BigInt(owner.credit) >= BigInt(minor) ? 'La somma a tuo favore scende a ' + euro(BigInt(owner.credit) - BigInt(minor)) :
          'L’importo da pagare diventa ' + euro(BigInt(owner.due) + BigInt(minor) - BigInt(owner.credit))) + '.' :
        'Spesa · ' + euro(minor) + '. Il saldo del conto collegato diminuisce.'
    } else if (kind === 'income') {
      movement = { ...common, type: 'income', accountId: data.account, categoryId: data.category }
      description = 'Entrata · ' + euro(minor) + '. Il saldo aumenterà su ' + label(model.cash.find(a => a.id === data.account)) + '.'
    } else {
      movement = { ...common, type: 'settlement', contractId: fixedContract.id, confirmExcess: data.confirmExcess === 'on' }
      const remaining = BigInt(fixedContract.due) - BigInt(minor)
      description = 'Registra il pagamento di ' + euro(minor) + '. ' + (remaining >= 0n ? 'Resta da pagare ' + euro(remaining) :
        'La somma a tuo favore aumenta di ' + euro(-remaining)) + '. Le spese già registrate restano invariate.'
    }
    confirmBox(form, description, command('money.record', { movement }), selectedCard ? 'card' : 'accounts', selectedCard?.id)
  })
}

function reconcileEditor(accountId) {
  const account = model.cash.find(a => a.id === accountId)
  heading('Verifica saldo')
  const form = formFor()
  field(form, 'date', 'Data dell’estratto', { type: 'date', required: true, value: today() })
  amountField(form, 'amount', account ? 'Saldo di fine giornata' : 'Importo da pagare a fine giornata (usa un valore negativo per un credito)')
  field(form, 'source', 'Fonte della verifica', { required: true, value: 'Estratto di prova', maxlength: '120' })
  configureForm(form, 'Confronta saldi', async data => {
    const input = cents(data.amount)
    const comparison = await engine.previewReconciliation({ accountId, date: data.date, minor: account ? input : (-BigInt(input)).toString(),
      kind: 'statement-eod', source: data.source })
    form.querySelector('[data-compare]')?.remove()
    const area = make('div', undefined, 'panel')
    area.dataset.compare = ''
    const balance = BigInt(comparison.evidence.balance)
    const delta = BigInt(comparison.evidence.delta)
    const visible = amount => account ? amount : -amount
    area.append(make('h2', 'Saldo di fine giornata · ' + day(data.date)), named('In Wealth OS', euro(visible(balance))),
      named('Sull’estratto', euro(visible(BigInt(comparison.observation.minor)))), named('Differenza', euro(visible(delta))))
    if (comparison.evidence.candidates.length) area.append(note('Questi movimenti hanno lo stesso importo. Controlla se coincidono con l’estratto.'))
    for (const row of comparison.evidence.candidates) area.append(named(day(row.date), euro(row.minor)))
    const returnRoute = account ? 'account' : 'history'
    const record = (decision, effectiveDate = data.date, reason = '') => command('reconcile.record', {
      observation: comparison.observation, evidence: comparison.evidence, decision, effectiveDate, equityId: 'equity', reason
    })
    const store = cmd => save(cmd, comparison.expected, reconciliationToken(comparison.expected, cmd), returnRoute, accountId)
    if (!delta) area.append(button('Conferma saldi uguali', () => void guarded(() => store(record('matched'))), true))
    else {
      const decisions = group()
      area.append(decisions)
      decisions.append(button('Lascia da verificare', () => void guarded(() =>
        store(record('review')))))
      decisions.append(button('Correggi saldo', () => {
        area.querySelector('[data-correction]')?.remove()
        const correction = make('div', undefined, 'panel')
        correction.dataset.correction = ''
        correction.append(make('h2', 'Correggi saldo'),
          make('p', 'La correzione di ' + euro(visible(delta)) + ' modifica il saldo alla data scelta. ' +
            'Il valore del tuo patrimonio cambia di ' + euro(delta) + '. Le spese ordinarie restano invariate.'),
          note('Se scegli una data successiva a quella dell’estratto, il saldo storico dell’estratto non cambia.'))
        const when = field(correction, 'effectiveDate', 'Data della correzione', { type: 'date', value: data.date, required: true })
        const why = field(correction, 'reason', 'Motivo della correzione', { required: true, maxlength: '120' })
        correction.append(button('Conferma correzione', () => void guarded(async () => {
          if (!why.value.trim()) throw new Error('Scrivi il motivo della correzione.')
          const cmd = record('adjusted', when.value, why.value)
          if (correction.dataset.confirming !== undefined) return
          correction.dataset.confirming = ''
          const summary = make('p', 'Correzione di ' + euro(visible(delta)) + ' con effetto dal ' + when.value + '. Motivo: ' + why.value + '.')
          const send = button('Registra correzione', () => void guarded(() => store(cmd)), true)
          correction.append(summary, send)
          send.focus()
        }), true))
        area.append(correction)
        why.focus()
      }, true))
    }
    form.append(area)
    area.querySelector('button').focus()
  })
}

const movementLabel = { opening: 'Saldo iniziale', income: 'Entrata', expense: 'Spesa', transfer: 'Denaro spostato',
  cardPurchase: 'Pagamento con carta di credito', cardSettlement: 'Pagamento carta registrato',
  refund: 'Rimborso', adjustment: 'Saldo corretto', reversal: 'Registrazione annullata' }
async function history(accountId, currentScreen) {
  heading('Storico')
  const list = panel('Movimenti')
  const rows = await engine.accountHistory(accountId)
  if (currentScreen !== viewSequence) return
  if (!rows.length) list.append(note('Nessun movimento per questo conto.'))
  for (const row of rows) {
    const magnitude = row.postings.filter(p => p.accountId === accountId).reduce((sum, p) => sum + BigInt(p.minor), 0n)
    const data = make('details', undefined, 'history-row')
    const summary = make('summary')
    const text = make('span', undefined, 'history-text')
    text.append(make('span', movementLabel[row.kind] ?? 'Movimento'), make('span', [day(row.date), row.reason].filter(Boolean).join(' · '), 'meta'))
    summary.append(text, make('span', signedEuro(magnitude), 'history-amount'))
    data.append(summary)
    if (['expense', 'cardPurchase'].includes(row.kind)) data.append(button('Registra rimborso', () => refundForm(row, accountId)))
    if (['expense', 'income', 'transfer', 'cardPurchase', 'cardSettlement'].includes(row.kind)) {
      data.append(button('Annulla registrazione', () => reverseForm(row, accountId)))
    }
    list.append(data)
  }
  const verification = panel('Verifiche saldo')
  const matches = model.reconciliations.filter(row => row.accountId === accountId).toReversed()
  if (!matches.length) verification.append(note('Nessuna verifica registrata.'))
  for (const row of matches) {
    verification.append(named(day(row.date), row.decision === 'reversed' || row.reversed ? 'Correzione annullata' :
      row.superseded || row.decision === 'review' ? 'Da verificare' : row.decision === 'matched' ? 'Saldi uguali' : 'Saldo corretto'))
    if (row.decision === 'adjusted' && !row.reversed) {
      verification.append(button('Annulla correzione saldo', () => reverseForm({ reconciliationId: row.id, date: row.date }, accountId)))
    }
  }
}
function reverseForm(row, accountId) {
  screen.replaceChildren()
  heading('Annulla registrazione')
  const form = formFor()
  form.append(note('La registrazione originale resterà visibile. Wealth OS non annulla operazioni bancarie.'))
  field(form, 'date', 'Data della correzione', { type: 'date', required: true, value: today() })
  field(form, 'reason', 'Motivo', { required: true, maxlength: '120' })
  configureForm(form, 'Controlla annullamento', data => confirmBox(form, 'Verrà aggiunta una correzione collegata al movimento di ' + day(row.date).toLowerCase() + '.',
    row.reconciliationId ? command('reconcile.reverse', { reconciliationId: row.reconciliationId, date: data.date, reason: data.reason }) :
      command('money.reverse', { originalId: row.id, date: data.date, reason: data.reason }), 'history', accountId))
}
function refundForm(row, accountId) {
  screen.replaceChildren()
  heading('Registra rimborso')
  const form = formFor()
  amountField(form, 'amount', 'Importo ricevuto')
  field(form, 'date', 'Data del rimborso', { type: 'date', required: true, value: today() })
  if (row.kind === 'expense') field(form, 'account', 'Conto che ha ricevuto il rimborso', { options: fundingOptions(), value: accountId })
  categoryField(form, 'expense', 'Categoria della spesa rimborsata')
  field(form, 'reason', 'Nota (facoltativa)', { maxlength: '120' })
  configureForm(form, 'Controlla rimborso', data => {
    const minor = cents(data.amount)
    confirmBox(form, 'Il rimborso di ' + euro(minor) + ' riduce il costo della spesa di ' + day(row.date).toLowerCase() + '.',
      command('money.record', { movement: { type: 'refund', minor, date: data.date, originalId: row.id,
        accountId: data.account ?? accountId, categoryId: data.category, reason: data.reason } }), 'history', accountId)
  })
}

// D148: the later operations a copy does not hold.
function laterOperations({ same, count, rows }) {
  const box = make('div')
  box.dataset.later = String(count)
  box.append(note((same ? 'Questa copia non contiene ' + (count === 1 ? 'un’operazione registrata' : count + ' operazioni registrate') + ' nel libro attuale' : 'Questa copia viene da un altro libro: non contiene ' + (count === 1 ? 'l’operazione' : 'le ' + count + ' operazioni') + ' del libro attuale') +
    '. Il libro attuale resta conservato su questo dispositivo, non attivo.'))
  const list = make('ul')
  for (const row of rows) list.append(make('li', day(row.date) + ' · ' + row.label + (row.minor ? ' · ' + euro(row.minor) : '')))
  if (count > rows.length) list.append(make('li', 'e altre ' + (count - rows.length)))
  box.append(list)
  return box
}

async function hash(raw) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')
}
// D145: optional, recommended, explicit. The file is opened again with the passphrase and read as a restore would read it
// BEFORE it is offered. The passphrase lives in the two fields only and is cleared as soon as it has been used.
function encryptForm(copy, outcome) {
  const form = formFor()
  form.dataset.vault = ''
  form.append(note('Senza la passphrase questa copia non si apre più: nessuno può recuperarla, nemmeno Wealth OS. Conservala in un posto diverso dal file.'))
  const first = field(form, 'passphrase', 'Passphrase (almeno ' + MIN_PASSPHRASE + ' caratteri)', { type: 'password', required: true, autocomplete: 'new-password' })
  const second = field(form, 'passphrase2', 'Ripeti la passphrase', { type: 'password', required: true, autocomplete: 'new-password' })
  configureForm(form, 'Crea copia cifrata', async () => {
    if (first.value !== second.value) throw new Error('Le due passphrase non coincidono.')
    const sealed = await sealBackup(copy.raw, first.value)
    const opened = await openVault(sealed, first.value)
    if (opened !== copy.raw) throw new Error('La prova di apertura non è riuscita: la copia cifrata non è stata creata.')
    await engine.previewRestore(opened)
    first.value = second.value = ''
    if (downloadURL) URL.revokeObjectURL(downloadURL)
    downloadURL = URL.createObjectURL(new Blob([sealed], { type: 'application/json' }))
    const link = make('a', 'Scarica copia cifrata')
    link.href = downloadURL
    link.download = 'Wealth-OS-Copia-cifrata-' + today() + '.json'
    link.addEventListener('click', () => hooks.downloaded({ bookId: copy.context.bookId, events: copy.events, encrypted: true }))
    outcome.replaceChildren(note('Copia cifrata verificata: ' + copy.events + ' movimenti, aperta con la passphrase e riletta come in un ripristino.'), link)
  })
  outcome.append(form)
  first.focus()
}
function recovery() {
  const qa = hooks.qa
  heading(qa ? 'Copie di prova e ripristino' : 'Backup e ripristino')
  const area = panel(qa ? 'Copia di prova' : 'Copia del libro', note(qa ? 'Usa solo dati inventati. Puoi ricaricare il file creato durante questa sessione.'
    : 'La copia contiene l’intero libro: conti, carte, movimenti, verifiche e storico.'))
  area.append(button('Prepara copia', () => void guarded(async () => {
    // Phase 07 M1 (D142): a Ledger Archive 2; any earlier copy still restores. V1-01: the engine has read these very bytes
    // back as a restore would. Only a copy that passed is offered as a backup; the other kind is announced BEFORE any
    // download and never counts as one (contract for the M3 reminders: only kind 'backup' may set «ultima copia»).
    area.querySelector('[data-copy]')?.remove()
    if (downloadURL) URL.revokeObjectURL(downloadURL)
    downloadURL = undefined
    const copy = await engine.prepareBackup().catch(async error => {
      const rows = /^(KERNEL_|ARCHIVE_PROJECTION)/.test(error?.code ?? '') ? await hooks.diagnostic(error.code) : null
      if (!rows) throw error
      return rows
    })
    const outcome = make('div')
    outcome.dataset.copy = copy.kind
    const offer = (label, name) => {
      downloadURL = URL.createObjectURL(new Blob([copy.raw], { type: 'application/json' }))
      const link = make('a', label)
      link.href = downloadURL
      link.download = name
      // D146: the download of a verified copy sets «ultima copia»; a diagnostic copy never does.
      if (copy.kind === 'backup') link.addEventListener('click', () => hooks.downloaded({ bookId: copy.context.bookId, events: copy.events }))
      outcome.append(link)
    }
    if (copy.kind === 'backup') {
      lastExportDigest = await hash(copy.raw)
      outcome.append(note('Copia verificata: ' + copy.events + ' movimenti, riletta come in un ripristino.' +
        (copy.rules === 'historical' ? ' Il libro segue regole precedenti: dopo un ripristino si consulta in sola lettura.' : '')))
      offer(qa ? 'Scarica copia di prova' : 'Scarica copia', qa ? 'Wealth-OS-Accounts-Dati-di-prova.json' : 'Wealth-OS-Copia-' + today() + '.json')
      if (__QA_BUILD__ && qa) { // D145: not for real data before the independent technical verification
        const protect = button('Proteggi con passphrase (consigliato)', () => { protect.remove(); encryptForm(copy, outcome) })
        outcome.append(protect)
      }
    } else {
      const warning = make('div')
      warning.setAttribute('role', 'alert')
      warning.append(make('h2', 'Questa copia non è un backup'), note('Il contenuto del libro non supera la verifica: Wealth OS non potrà ripristinare questo file. ' +
        'Il libro resta su questo dispositivo, non modificato. Non cancellare i dati dell’app e conserva le copie precedenti.'), note('Codice: ' + copy.reason))
      const accept = button('Prepara copia diagnostica', () => {
        accept.remove()
        offer('Scarica copia diagnostica', 'Wealth-OS-Diagnostica-NON-ripristinabile-' + today() + '.json')
      })
      outcome.append(warning, note('La copia diagnostica conserva i dati così come sono e serve solo per l’assistenza.'), accept)
    }
    area.append(outcome)
  })))
  const form = formFor()
  const file = field(form, 'backup', qa ? 'Seleziona copia di prova' : 'Seleziona una copia', { type: 'file', accept: '.json,application/json' })
  let secret = null
  const show_ = async raw => {
    const restore = await engine.previewRestore(raw)
    const later = await hooks.missing(raw)
    form.querySelector('[data-restore]')?.remove()
    const details = make('div')
    details.dataset.restore = ''
    // FC-06: payment dates this version rebuilds from the copy's log differently from the build that wrote it.
    const rebuilt = restore.reconstructions ?? []
    const day = date => date.split('-').reverse().slice(0, 2).join('/')
    details.append(named('Patrimonio nella copia', euro(restore.totals.netWorth)), note(restore.counts.events + ' movimenti nella copia.'),
      // D148: what the current book holds and this copy does not, before any confirmation.
      ...(later.count ? [laterOperations(later)] : []),
      ...(restore.rules === 'historical' ? [note('Copia valida con le regole con cui è stata scritta, non con tutte quelle di questa versione. Dopo l’attivazione si consulta in sola lettura; il libro attuale resta conservato.')] : []),
      ...(rebuilt.length ? [note('Date ricostruite: ' + (rebuilt.length === 1 ? 'per una scadenza' : 'per ' + rebuilt.length + ' scadenze') +
        ' la data di pagamento sarà la più recente tra i pagamenti validi, non quella dell’ultimo pagamento registrato (' +
        rebuilt.slice(0, 3).map(r => 'scadenza ' + day(r.due) + ': ' + day(r.registered) + ' → ' + day(r.rebuilt)).join('; ') + (rebuilt.length > 3 ? '; …' : '') +
        '). Importi e movimenti invariati.')] : []),
      button('Prepara ripristino', () => void guarded(async () => {
        await engine.stageRestore({ raw, bookId: newId(), expected: restore.expected, confirmation: restore.confirmation })
        await refresh()
        show('recovery')
        feedback('Copia preparata. I dati attivi sono ancora quelli precedenti.')
      }), true))
    form.append(details)
  }
  configureForm(form, 'Mostra anteprima ripristino', async () => {
    // QA build: only the copy made in this session (Phase 02 rule). Normal build: any copy; the engine verifies it.
    if (!file.files[0] || (qa && !lastExportDigest))
      throw new Error(qa ? 'Prepara una copia di prova in questa sessione e selezionala.' : 'Seleziona una copia valida.')
    let raw
    try { raw = await hooks.openCopy(file.files[0], secret?.value ?? '') } catch (error) {
      if (error.code === 'PASSPHRASE_REQUIRED' && !secret) secret = field(form, 'open-passphrase', 'Passphrase della copia', { type: 'password', autocomplete: 'current-password' })
      throw error
    }
    if (secret) secret.value = ''
    if (qa && await hash(raw) !== lastExportDigest) throw new Error('Scegli la copia di prova appena creata.')
    await show_(raw)
  })
  preview = hooks.preloaded() ?? preview
  if (preview) { // a safety archive kept by this device: same preview, same confirmations
    const { raw, label } = preview
    preview = null
    form.prepend(note(label))
    void guarded(() => show_(raw))
  }
  const prepared = catalog.books.filter(book => book.status === 'candidate')
  if (prepared.length && !catalog.control.purge) {
    const section = panel('Copie preparate', note('Quando attivi una copia, i dati attivi restano come copia precedente.'))
    section.dataset.pending = '' // a restore in progress: no update until it is activated or discarded
    for (const candidate of prepared) {
      const current = candidate.preparedRevision === catalog.control.revision &&
        candidate.preparedGeneration === catalog.control.generation
      section.append(group(current ? button('Attiva copia preparata', () => void guarded(async () => {
        await engine.activate(candidate.id, catalog.control, candidate.checksum)
        if (await hooks.activated()) return // protected (D83): the app shows it, read-only
        hooks.changed()
        await refresh()
        show('accounts')
        feedback('Copia attivata. I dati precedenti sono conservati.')
      }), true) : note('I dati sono cambiati dopo la preparazione. Prepara una nuova copia.'),
      button('Scarta copia preparata', () => void guarded(async () => {
        await engine.discardCandidate(candidate.id, catalog.control, candidate.checksum)
        await refresh()
        show('recovery')
        feedback('Copia preparata scartata.')
      }))))
    }
  }
  if (catalog.control.datasetVersion === 1) {
    const section = panel('Copia della versione precedente', note('Puoi consultarla. Per registrare nuovi movimenti, prepara una copia compatibile.'))
    section.append(button('Prepara copia compatibile', () => void guarded(async () => {
      await hooks.archive() // D147: verified copy first, otherwise nothing is prepared
      await engine.stagePromotion(newId(), catalog.control)
      await refresh()
      show('recovery')
    })))
  }
  if (qa) {
    const purge = panel('Cancella dati di prova', note('Rimuove libri e copie conservate in questa app di collaudo. I file scaricati restano in File.'))
    purge.append(button(catalog.control.purge ? 'Riprendi cancellazione di prova' : 'Cancella dati di prova', () => void guarded(async () => {
      if (!window.confirm('Vuoi cancellare tutti i libri sintetici di questa app di collaudo?')) return
      const active = catalog.control.purge ? catalog.control : await engine.beginPurge(catalog.control, 'PURGE', newId())
      while (!(await engine.continuePurge(active.purge, active.generation)).complete) { /* resumable */ }
      hooks.changed()
      await refresh()
      show('accounts')
      feedback('Dati di prova cancellati.')
    })))
  }
  if (catalog.books.some(book => book.status === 'retained')) {
    const history = panel('Copie precedenti conservate')
    history.append(note(catalog.books.filter(book => book.status === 'retained').length + ' copie nel dispositivo.'))
  }
}

let viewSequence = 0
function show(next = route, id = detailId) {
  const initial = viewSequence === 0
  route = next
  detailId = id
  const sequence = ++viewSequence
  screen.replaceChildren()
  dirty = false // a new screen: whatever was typed before has been left by the person
  announceIdle()
  const activeSection = ['entry','expense','income','transfer','topup','capture','settlement'].includes(next) ? 'entry' :
    ['settings','qa','recovery','performance','certification'].includes(next) ? 'settings' : ['home','wealth'].includes(next) ? next : 'accounts'
  if (['home', 'wealth', 'settings', 'qa', 'performance', 'certification', 'entry', 'expense', 'income'].includes(next)) {
    // Home, Patrimonio, Altro and every expense or income (Quick Entry, D47; from a card, with that card) are the app's.
    // Transfers, top-ups, captures, settlements, reversals and refunds stay here.
    hooks.navigate(next, id)
    return
  }
  root.host.dataset.route = next
  if (!model) {
    if (catalog.control.purge) {
      recovery()
      return
    }
    heading('Conti e carte')
    panel('Nessun conto', go('Aggiungi conto', 'account-new', undefined, true))
  } else {
    if (catalog.control.datasetVersion === 1 && !['accounts', 'account', 'history', 'recovery'].includes(next)) {
      recovery()
      return
    }
    const account = model.cash.find(row => row.id === id)
    const card = model.cards.find(row => row.id === id)
    switch (next) {
      case 'accounts': accountList(); break
      case 'account': accountDetail(account); break
      case 'account-new': accountEditor(); break
      case 'account-edit': accountEditor(account); break
      case 'terms': conditions(account); break
      case 'card': cardDetail(card); break
      case 'card-new': addCard(); break
      case 'card-edit': manageCard(card); break
      case 'card-replace': addCard(id); break
      case 'pending': pendingList(card); break
      case 'entry': movementEditor('expense'); break
      case 'reconcile': reconcileEditor(id); break
      case 'history': void history(id, sequence).catch(fail); break
      case 'recovery': recovery(); break
      default: movementEditor(next, id)
    }
  }
  if (!initial) screen.querySelector('h1')?.focus()
}

// Mounts Conti e Carte in `host` (Shadow DOM) on the app's engine. `route` / `id` as in the Phase 02 shell.
// hooks.navigate(route): a route that belongs to the app; hooks.changed(): the book changed (refresh the app's views).
const header = `<header class="signature-header">
  <button type="button" class="brand" data-route="accounts" aria-label="Wealth OS, Conti">
    <svg viewBox="0 0 100 90" aria-hidden="true"><path d="M8 16 L28 73 L50 31 L72 73 L92 16" stroke="#C4A875" stroke-width="3" fill="none"/></svg>
    <span>WEALTH OS</span>
  </button>
  <button type="button" class="icon-button" data-route="settings" data-icon="settings" aria-label="Impostazioni"></button>
</header>
<div id="feedback" role="status" aria-live="polite"></div>
<main id="screen" aria-busy="true"></main>`
// qa.css written for a whole page: :root → :host, body → the wrapper that stands for it. Nothing leaves the shadow root.
// Phase 07 M6 and V3-M6-01: contrast of the card texts, and large text (ui/a11y.js marks the host): one column, nothing cut.
const ACCESSIBLE = `
/* V3-M6-01, approved by the PO: on the bright strokes of the textures the card type is ivory and the amount to pay has a veil
   behind it, for everyone (≥ 4.5:1). The textures and the rest of the screen approved in Phase 02 do not change. */
.signature-card[data-type=debit] .card-kind, .signature-card[data-type=credit] .card-kind { color: var(--ivory); }
.signature-card[data-type=credit]:not(.card-detail-banner)::before { content: ""; position: absolute; inset: 62% 0 0; background: linear-gradient(to top, #080A0D99, #080A0D80 55%, transparent); }
.signature-card > * { position: relative; }
:host([data-large]) .account-row { grid-template-columns: auto minmax(0, 1fr) auto; }
:host([data-large]) .account-row > .glyph:last-child { grid-column: 3; grid-row: 1; }
:host([data-large]) .account-value { grid-column: 2; grid-row: 2; font-size: calc(15 * var(--u)); }
:host([data-large]) .signature-cards { grid-template-columns: minmax(0, 1fr); }
:host([data-large]) .title-row { flex-wrap: wrap; display: flex; }
:host([data-large]) .kv { display: grid; gap: 2px; justify-items: start; }
:host([data-large]) .intent-tabs { grid-template-columns: minmax(0, 1fr); }
:host([data-large]) .amount { font-size: min(calc(34 * var(--u)), 12.5vw) !important; }`
const scopedCss = phase02Css.replace(/:root\s*\{/, ':host {').replace(/(^|\n)body\s*\{/, '$1.phase02-body {')
  .replace(/url\("\.\/fonts\//g, 'url("./assets/')
  // rem in a shadow root is the APP's root size: Phase 02's root is 15px (qa.css :root font), so rem becomes 15px.
  .replace(/(\d*\.?\d+)rem\b/g, (_, value) => `calc(${value} * 15px)`)
// Signature Compact Flat Edition for every secondary screen of Conti e Carte (details, editors, history, verification,
// cards, backup): Home and Quick Entry are the reference (Design System § 11–12). Same tokens as the app; flat panels
// barely lighter than Obsidian, hairlines, thin white amounts, one champagne accent, light buttons, rows with chevrons
// for navigation. The approved Conti screen (route "accounts") is untouched: no rule below can match it.
const COMPACT_FLAT = `
$ { --hair: #FFFFFF12; --surface: #FFFFFF08; --gold-soft: #C4A8751F; --gold-line: #C4A8754D; --faint: #8C8882; --warn: #D6B07A;
  --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238C8882' stroke-width='1.45' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m9 6 6 6-6 6'/%3E%3C/svg%3E");
  --chevron-down: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23A7A49F' stroke-width='1.45' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E"); }
/* Composition: title, then sections 16 px apart; nothing boxed twice */
$ .title-row { min-height: 44px; margin: 4px 0 16px; flex-wrap: nowrap; }
$ h1 { font-size: 28px; font-weight: 300; letter-spacing: -.02em; margin: 0; }
$ h2 { font-size: 17px; font-weight: 400; letter-spacing: 0; margin: 0 0 8px; color: var(--ivory); }
$ p { margin: 0; }
$ .meta { font-size: 13px; color: var(--muted); line-height: 1.45; }
$ .panel { background: var(--surface); border: 1px solid var(--hair); border-radius: 16px; padding: 16px; margin: 0 0 16px; }
$ .panel:has(> .actions:only-child), $ .panel:not(:has(> :not(.actions, h2))) { background: none; border: 0; padding: 0; }
$ form { background: none; border: 0; border-radius: 0; padding: 0; margin: 0 0 16px; }
$ form .panel { margin-top: 16px; }
/* Figures: label left, value right; amounts thin and white */
$ .kv { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; min-height: 40px; padding: 9px 0; border-bottom: 1px solid var(--hair); font-size: 15px; }
$ .kv > span:first-child { color: var(--muted); font-size: 13px; }
$ .kv-value { text-align: right; color: var(--ivory); }
$ .kv:last-of-type { border-bottom: 0; }
$ .money-value, $ .history-amount { color: var(--money); font-weight: 300; white-space: nowrap; }
$ .amount.balance-amount { font-size: clamp(32px, 9vw, 40px); font-weight: 200; letter-spacing: -.03em; line-height: 1.15; margin: 2px 0 8px; }
$ .panel > h2 + .amount { margin-top: 0; }
$ .panel > .meta { margin-top: 8px; }
$ .panel > .meta:first-child { margin-top: 0; margin-bottom: 4px; }
/* Buttons: light. Navigation = rows with a chevron; one primary per screen in champagne; decisions side by side */
$ button, $ a[download] { min-height: 44px; padding: 10px 16px; border-radius: 12px; background: transparent; border: 1px solid var(--hair); color: var(--ivory); font-weight: 400; font-size: 15px; }
$ .primary { background: linear-gradient(135deg, #DFC298, var(--gold)); border: 0; color: #080A0D; font-weight: 600; min-height: 52px; }
$ form > .primary, $ .panel > .primary { width: 100%; margin-top: 16px; border-radius: 16px; }
$ .actions { display: grid; gap: 0; }
$ .actions > .go:not(.primary) { display: flex; justify-content: space-between; align-items: center; width: 100%; min-height: 52px; padding: 0 2px;
  border: 0; border-bottom: 1px solid var(--hair); border-radius: 0; text-align: left; }
$ .actions > .go:not(.primary)::after { content: ""; width: 20px; height: 20px; background: var(--chevron) center / 20px no-repeat; flex: none; }
$ .actions > .go:not(.primary):last-child { border-bottom: 0; }
$ .actions > .primary { width: 100%; margin-bottom: 8px; border-radius: 16px; }
$ .actions:not(:has(> .go)) { gap: 8px; margin-top: 16px; }
$ .actions:not(:has(> .go)) > button { width: 100%; }
$ .actions:not(:has(> .go)) > .primary { order: -1; margin: 0; border-radius: 16px; } /* decisions: the confirmation first, as in the app's sheets */
$ .signature-header button { border: 0; background: none; padding: 0; }
$ form > .meta { margin: 0 0 14px; }
$ form > button:not(.primary), $ .panel > button:not(.primary) { width: 100%; margin-top: 8px; }
$ .actions:has(> .go) > button:not(.go):not(.primary) { width: 100%; min-height: 52px; padding: 0 2px; border: 0; border-bottom: 1px solid var(--hair); border-radius: 0; text-align: left; }
$ .actions:has(> .go) > button:last-child { border-bottom: 0; }
$ .title-row > button { min-height: 44px; padding: 0 0 0 12px; border: 0; color: var(--gold); font-size: 13px; background: none; white-space: nowrap; }
/* Fields: like the app's — surface, hairline, 12 px radius; amounts typed thin and white */
$ label { display: grid; gap: 6px; margin: 0 0 14px; font-size: 13px; color: var(--muted); }
$ label[hidden] { display: none; }
$ input, $ select, $ textarea { min-height: 48px; padding: 12px 14px; border-radius: 12px; background: var(--surface); border: 1px solid var(--hair); color: var(--ivory); font-size: 16px; }
$ input:focus, $ select:focus { outline: none; border-color: var(--gold-line); }
$ select { appearance: none; -webkit-appearance: none; padding-right: 40px; background: var(--surface) var(--chevron-down) right 12px center / 20px no-repeat; }
$ input::placeholder { color: var(--faint); }
$ input[type=date], $ input[type=month], $ input[type=datetime-local] { color-scheme: dark; }
$ input[type=checkbox] { accent-color: var(--gold); width: 22px; min-height: 22px; margin: 0; }
$ .checkbox { display: flex; align-items: center; gap: 12px; color: var(--ivory); font-size: 15px; }
$ input[type=file] { padding: 8px; font-size: 13px; color: var(--muted); }
$ input[type=file]::file-selector-button { margin-right: 12px; min-height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--hair); background: transparent; color: var(--ivory); font: inherit; }
$ .movement-form input[name=amount] { font-size: 32px; font-weight: 200; color: var(--money); min-height: 60px; letter-spacing: -.02em; }
$ .movement-form > .meta { margin: -4px 0 14px; }
$ .intent-tabs { gap: 8px; margin: 0 0 16px; }
$ .intent-tabs button { min-height: 64px; padding: 8px 4px; font-size: 13px; color: var(--muted); }
$ .intent-tabs [aria-pressed=true] { color: var(--gold); background: var(--gold-soft); border-color: var(--gold-line); }
/* History: rows like Home's — what · when, amount right; actions open below */
$ .history-row { border-bottom: 1px solid var(--hair); }
$ .history-row:last-of-type { border-bottom: 0; }
$ .history-row > summary { list-style: none; display: grid; grid-template-columns: minmax(0, 1fr) max-content 20px; align-items: center; gap: 12px; min-height: 60px; padding: 8px 0; cursor: pointer; }
$ .history-row > summary::-webkit-details-marker { display: none; }
$ .history-row > summary::after { content: ""; width: 20px; height: 20px; background: var(--chevron-down) center / 20px no-repeat; opacity: .8; transition: transform .22s cubic-bezier(.2,.7,.2,1); }
$ .history-row[open] > summary::after { transform: rotate(180deg); }
$ .history-text { display: grid; gap: 2px; }
$ .history-text > .meta { font-size: 12px; color: var(--faint); overflow-wrap: anywhere; }
$ .history-row > button { min-height: 44px; margin: 0 8px 12px 0; font-size: 13px; padding: 8px 12px; }
$ .history-row > .meta { margin: 0 0 8px; }
/* Messages: one quiet line, sage when done, warm when something needs attention (no red in the system) */
$ #feedback:not(:empty) { display: flex; gap: 10px; align-items: baseline; margin: 0 0 12px; padding: 12px 14px; border: 1px solid var(--hair); border-left: 1px solid var(--hair);
  border-radius: 12px; background: var(--surface); font-size: 13px; color: var(--ivory); }
$ #feedback:not(:empty)::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--sage); flex: none; transform: translateY(-1px); }
$ #feedback[data-error=true]::before { background: var(--warn); }
$ #feedback[data-error=true] { color: var(--warn); border-color: #D6B07A33; }
/* Cards: the surface stays the approved one; captions quiet */
$ .signature-card { margin-bottom: 16px; }
$ .archived-accounts summary { color: var(--muted); }
/* V1-01: outcome of «Prepara copia» */
$ [data-copy] { display: grid; gap: 12px; justify-items: start; margin-top: 16px; }
$ [data-copy] p, $ [data-copy] h2 { margin: 0; }
$ [data-copy] [role=alert] { display: grid; gap: 8px; }
`.replaceAll('$ ', ':host(:not([data-route="accounts"])) ').replaceAll(', :host(:not([data-route="accounts"])) ', ', :host(:not([data-route="accounts"])) ')
const COVERED = `.covered { filter: blur(9px); } .private-voice { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }`
export async function mountAccounts(host, { engine: shared, route: next = 'accounts', id, navigate, changed, activated, diagnostic, downloaded, missing, openCopy, preloaded, archive, privacy = false, qa = false, categories, feeCategory }) {
  engine = shared
  hooks = { diagnostic: diagnostic ?? COPIES.diagnostic, downloaded: downloaded ?? COPIES.downloaded, missing: missing ?? COPIES.missing, openCopy: openCopy ?? COPIES.openCopy, preloaded: preloaded ?? COPIES.preloaded, archive: archive ?? COPIES.archive,
    navigate: navigate ?? (() => {}), changed: changed ?? (() => {}), activated: activated ?? (async () => false), qa, categories: categories ?? (() => []), feeCategory: feeCategory ?? (() => null) }
  if (!host.shadowRoot) {
    const shadow = host.attachShadow({ mode: 'open' })
    for (const type of ['input', 'change']) shadow.addEventListener(type, event => { if (event.target.closest?.('form')) dirty = true })
    shadow.innerHTML = `<style>${scaled(scopedCss + COMPACT_FLAT) + ACCESSIBLE + COVERED}</style><div class="phase02-body">${header}</div>`
    for (const control of shadow.querySelectorAll('[data-icon]')) control.prepend(icon(control.dataset.icon))
    for (const nav of shadow.querySelectorAll('header [data-route]')) {
      nav.addEventListener('click', () => {
        if (busy || blocked) return
        feedback('')
        void guarded(async () => { await refresh(); show(nav.dataset.route, null) })
      })
    }
  }
  // «Nascondi importi»: every node this screen draws is covered as it arrives, except in the forms.
  if (privacy && next === 'accounts' && !host.covered) {
    host.covered = new MutationObserver(() => { coverNodes(host.shadowRoot); host.covered.takeRecords() })
    host.covered.observe(host.shadowRoot, { childList: true, subtree: true, characterData: true })
  }
  root = host.shadowRoot
  screen = root.getElementById('screen')
  status = root.getElementById('feedback')
  route = next
  detailId = id
  busy = false
  try {
    await refresh()
    show(next, id)
  } catch (error) {
    screen.replaceChildren()
    heading('Apertura non riuscita')
    fail(error)
  } finally {
    screen.setAttribute('aria-busy', 'false')
  }
}
