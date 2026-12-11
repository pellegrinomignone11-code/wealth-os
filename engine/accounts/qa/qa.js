import { renderCertification } from './certification.js'
import { deleteTrial, percentiles, runTrial } from '../engine/accounts/qa/performance.js'

import { createEngine } from '../engine/application/engine.js'
import { openAccountsIndexedDB } from '../engine/persistence/indexed-db.js'
import { reconciliationToken } from '../engine/accounts/commands.js'
import { encodeBackup } from '../engine/application/snapshot.js'
import { generatedSnapshot } from '../engine/qa/fixtures.js'
import { seed } from '../engine/accounts/fixtures.js'
import { byId, button, cents, euro, field, group, make, today } from './forms.js'
import { icon, informationLabel } from './signature.js'
import { COMMIT } from './build-info.js'

const screen = byId('screen')
const status = byId('feedback')
const displayEuro = value => euro(value).replace(/^(−?)€ (.+)$/, (_, sign, amount) => {
  const [whole, fraction] = amount.split(',')
  return sign + whole.replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + fraction + ' €'
})
const newId = () => 'qa-' + crypto.randomUUID()
const command = (action, data) => ({ id: newId(), action, ...data })
let engine
let model
let totals
let catalog
let route = 'accounts'
let detailId
let busy = false
let blocked = false
let lastExportDigest
let downloadURL
const errors = {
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
  feedback(errors[error.code] ?? (error.code ? 'Controlla i dati inseriti e riprova.' : error.message), true)
}

async function refresh() {
  catalog = await engine.catalog()
  if (!catalog.control.activeBookId) { model = null; totals = null; return }
  model = await engine.accountsView()
  totals = (await engine.query()).totals
}

async function guarded(action) {
  if (busy || blocked) return
  const navigation = [...document.querySelectorAll('[data-route]')]
  busy = true
  screen.setAttribute('aria-busy', 'true')
  for (const control of navigation) control.disabled = true
  try { await action() }
  catch (error) { fail(error) }
  finally {
    busy = false
    screen.setAttribute('aria-busy', 'false')
    for (const control of navigation) control.disabled = blocked
  }
}

async function save(cmd, expected, token, next = route, id = detailId) {
  await engine.dispatch(cmd, expected, token)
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
const named = (description, value) => make('p', description + ' · ' + value)
const moneyLine = (description, value) => {
  const line = make('p', description + ' · ')
  line.append(make('span', euro(value), 'money-value'))
  return line
}
const note = text => make('p', text, 'meta')
const go = (text, next, id, primary) => button(text, () => { feedback(''); show(next, id) }, primary)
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
    row.setAttribute('aria-label', label(account) + ' ' + euro(account.booked))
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
    named('Fido accordato', euro(account.overdraft)), note(verified ? 'Saldo verificato per il ' + verified.date : 'Saldo da verificare.'),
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
  if (clickable) tile.setAttribute('aria-label', card.label + (card.lastFour ? ' · ' + digits : '') +
    (owner.type === 'credit' ? ' Da pagare ' + euro(owner.due) : ' ' + label(funding)))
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
      note('Scadenza: ' + new Date(hold.expiresAt).toLocaleString('it-IT')))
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
    field(form, 'from', 'Da', { options: fundingOptions(), value: kind === 'transfer' ? selectedId ?? undefined : undefined })
    field(form, 'to', 'A', { options: fundingOptions(kind === 'topup' ? 'prepaid' : undefined), value: kind === 'topup' ? selectedId : undefined })
    amountField(form, 'fee', 'Commissione (facoltativa)', false)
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
  if (expense || kind === 'income') field(form, 'category', 'Categoria', {
    options: [[expense ? 'expense' : 'income', expense ? 'Spese generali' : 'Entrate generali']]
  })
  field(form, 'date', 'Data del movimento già avvenuto', { type: 'date', required: true, value: today() })
  field(form, 'reason', 'Nota (facoltativa)', { maxlength: '120' })
  configureForm(form, 'Controlla registrazione', data => {
    const minor = cents(data.amount)
    const common = { date: data.date, minor, reason: data.reason }
    let movement
    let description
    if (transfer) {
      const feeMinor = optionalCents(data.fee) ?? '0'
      movement = { ...common, type: 'transfer', accountId: data.from, to: data.to, feeMinor, feeAccountId: 'expense' }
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
    area.append(make('h2', 'Saldo di fine giornata del ' + data.date), named('In Wealth OS', euro(visible(balance))),
      named('Sull’estratto', euro(visible(BigInt(comparison.observation.minor)))), named('Differenza', euro(visible(delta))))
    if (comparison.evidence.candidates.length) area.append(note('Questi movimenti hanno lo stesso importo. Controlla se coincidono con l’estratto.'))
    for (const row of comparison.evidence.candidates) area.append(named(row.date, euro(row.minor)))
    const returnRoute = account ? 'account' : 'history'
    const record = (decision, effectiveDate = data.date, reason = '') => command('reconcile.record', {
      observation: comparison.observation, evidence: comparison.evidence, decision, effectiveDate, equityId: 'equity', reason
    })
    const store = cmd => save(cmd, comparison.expected, reconciliationToken(comparison.expected, cmd), returnRoute, accountId)
    if (!delta) area.append(button('Conferma saldi uguali', () => void guarded(() => store(record('matched'))), true))
    else {
      area.append(button('Lascia da verificare', () => void guarded(() =>
        store(record('review')))))
      area.append(button('Correggi saldo', () => {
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
    const data = make('details')
    const summary = make('summary', row.date + ' · ' + (movementLabel[row.kind] ?? 'Movimento') + ' · ')
    summary.append(make('span', euro(magnitude), 'history-amount'))
    data.append(summary)
    if (row.reason) data.append(note(row.reason))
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
    verification.append(named(row.date, row.decision === 'reversed' || row.reversed ? 'Correzione annullata' :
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
  configureForm(form, 'Controlla annullamento', data => confirmBox(form, 'Verrà aggiunta una correzione collegata al movimento del ' + row.date + '.',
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
  field(form, 'reason', 'Nota (facoltativa)', { maxlength: '120' })
  configureForm(form, 'Controlla rimborso', data => {
    const minor = cents(data.amount)
    confirmBox(form, 'Il rimborso di ' + euro(minor) + ' riduce il costo della spesa del ' + row.date + '.',
      command('money.record', { movement: { type: 'refund', minor, date: data.date, originalId: row.id,
        accountId: data.account ?? accountId, categoryId: 'expense', reason: data.reason } }), 'history', accountId)
  })
}

async function hash(raw) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')
}
function recovery() {
  heading('Copie di prova e ripristino', go('Prova tempi', 'performance'))
  const area = panel('Copia di prova', note('Usa solo dati inventati. Puoi ricaricare il file creato durante questa sessione.'))
  area.append(button('Prepara copia', () => void guarded(async () => {
    const raw = await engine.exportBackup()
    lastExportDigest = await hash(raw)
    if (downloadURL) URL.revokeObjectURL(downloadURL)
    downloadURL = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
    area.querySelector('a')?.remove()
    const link = make('a', 'Scarica copia di prova')
    link.href = downloadURL
    link.download = 'Wealth-OS-Accounts-Dati-di-prova.json'
    area.append(link)
  })))
  const form = formFor()
  const file = field(form, 'backup', 'Seleziona copia di prova', { type: 'file', accept: '.json,application/json' })
  configureForm(form, 'Mostra anteprima ripristino', async () => {
    if (!file.files[0] || file.files[0].size > 192 * 1024 * 1024 || !lastExportDigest)
      throw new Error('Prepara una copia di prova in questa sessione e selezionala.')
    const raw = await file.files[0].text()
    if (await hash(raw) !== lastExportDigest) throw new Error('Scegli la copia di prova appena creata.')
    const restore = await engine.previewRestore(raw)
    form.querySelector('[data-restore]')?.remove()
    const details = make('div')
    details.dataset.restore = ''
    details.append(named('Patrimonio nella copia', euro(restore.totals.netWorth)), note(restore.counts.events + ' movimenti nella copia.'),
      button('Prepara ripristino', () => void guarded(async () => {
        await engine.stageRestore({ raw, bookId: newId(), expected: restore.expected, confirmation: restore.confirmation })
        await refresh()
        show('recovery')
        feedback('Copia preparata. I dati attivi sono ancora quelli precedenti.')
      }), true))
    form.append(details)
  })
  const prepared = catalog.books.filter(book => book.status === 'candidate')
  if (prepared.length && !catalog.control.purge) {
    const section = panel('Copie preparate', note('Quando attivi una copia, i dati attivi restano come copia precedente.'))
    for (const candidate of prepared) {
      const current = candidate.preparedRevision === catalog.control.revision &&
        candidate.preparedGeneration === catalog.control.generation
      section.append(group(current ? button('Attiva copia preparata', () => void guarded(async () => {
        await engine.activate(candidate.id, catalog.control, candidate.checksum)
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
      await engine.stagePromotion(newId(), catalog.control)
      await refresh()
      show('recovery')
    })))
  }
  const fixture = panel('Prova una copia precedente', note('Prepara una copia inventata della versione certificata. Il libro attivo resta disponibile.'))
  fixture.append(button('Prepara copia di prova Phase 01', () => void guarded(async () => {
    const raw = await encodeBackup(generatedSnapshot(10))
    const preview = await engine.previewRestore(raw)
    await engine.stageRestore({ raw, bookId: newId(), expected: preview.expected, confirmation: preview.confirmation })
    await refresh()
    show('recovery')
  })))
  const purge = panel('Cancella dati di prova', note('Rimuove libri e copie conservate in questa app di collaudo. I file scaricati restano in File.'))
  purge.append(button(catalog.control.purge ? 'Riprendi cancellazione di prova' : 'Cancella dati di prova', () => void guarded(async () => {
    if (!window.confirm('Vuoi cancellare tutti i libri sintetici di questa app di collaudo?')) return
    const active = catalog.control.purge ? catalog.control : await engine.beginPurge(catalog.control, 'PURGE', newId())
    while (!(await engine.continuePurge(active.purge, active.generation)).complete) { /* resumable */ }
    await refresh()
    show('accounts')
    feedback('Dati di prova cancellati.')
  })))
  if (catalog.books.some(book => book.status === 'retained')) {
    const history = panel('Copie precedenti conservate')
    history.append(note(catalog.books.filter(book => book.status === 'retained').length + ' copie nel dispositivo.'))
  }
}
function performancePanel() {
  heading('Prova tempi')
  const form = formFor()
  form.append(note('Usa solo dati inventati. Inizia da 1.000 movimenti. I risultati si salvano separatamente dai conti di prova.'))
  field(form, 'size', 'Numero di movimenti', { options: [['1000', '1.000'], ['10000', '10.000'], ['50000', '50.000']] })
  field(form, 'repetitions', 'Ripetizioni', { options: [['3', '3'], ['5', '5']] })
  configureForm(form, 'Avvia la prova', async input => {
    const size = Number(input.size)
    const repetitions = Number(input.repetitions)
    if (![1000, 10000, 50000].includes(size) || ![3, 5].includes(repetitions)) throw new Error('Seleziona una prova valida.')
    if (size > 1000) {
      const storage = await navigator.storage?.estimate?.()
      const free = storage?.quota - storage?.usage
      if (!Number.isFinite(free) || free < size * 10000) throw new Error('Spazio stimato insufficiente o non disponibile per questa prova.')
      if (!window.confirm('Vuoi eseguire questa prova più grande? Inizia da 1.000 movimenti se non l’hai già fatto.')) return
    }
    const rows = []
    let cancelled = false
    const cancel = button('Interrompi dopo il tentativo in corso', () => { cancelled = true })
    form.append(cancel)
    try {
      for (let index = 0; index < repetitions && !cancelled; index++) {
        const name = 'wealth-os-v5-accounts-bench-' + newId()
        try {
          rows.push(await runTrial(size, name, () => feedback('Tentativo ' + (index + 1) + ' di ' + repetitions + ' in corso.')))
        } finally { await deleteTrial(name) }
      }
      if (!rows.length) return
      const result = { commit: COMMIT, mode: navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'Safari',
        userAgent: navigator.userAgent, size, repetitions: rows.length, samples: rows, ...percentiles(rows),
        warmScreen: 'Da misurare manualmente separatamente sul dispositivo' }
      if (downloadURL) URL.revokeObjectURL(downloadURL)
      downloadURL = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }))
      const link = make('a', 'Scarica risultati della prova')
      link.href = downloadURL
      link.download = 'Wealth-OS-Accounts-Tempi-' + size + '.json'
      form.append(link)
      feedback('Prova completata. Tentativi registrati: ' + rows.length + '.')
    } finally { cancel.remove() }
  })
}
const currentMode = navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'Dalla schermata Home' : 'Da browser'
function loadSample() {
  return button('Carica dati di prova', () => void guarded(async () => {
    await seed(engine, newId())
    await refresh()
    show('accounts')
    feedback('Dati di prova pronti.')
  }), true)
}
function settings() {
  heading('Altro')
  panel('Impostazioni', named('Modalità', currentMode))
  panel('Collaudo', go('Strumenti QA', 'qa'))
}
function diagnostics() {
  heading('Strumenti QA')
  panel('Versione', note('Commit ' + COMMIT), note(currentMode), note(connectionText()))
  if (!model && !catalog.control.purge) panel('Dati sintetici', loadSample())
  if (model || catalog.control.purge) panel('Dati sintetici', go('Copie di prova e ripristino', 'recovery'))
  panel('Prestazioni', go('Prova tempi', 'performance'), go('Certificazione iPhone', 'certification'))
}
function future(name) {
  heading(name)
  panel(null, note('Questa sezione sarà disponibile in una fase successiva.'), go('Vai ai conti', 'accounts'))
}
let viewSequence = 0
function show(next = route, id = detailId) {
  const initial = viewSequence === 0
  route = next
  detailId = id
  const sequence = ++viewSequence
  screen.replaceChildren()
  const activeSection = ['entry','expense','income','transfer','topup','capture','settlement'].includes(next) ? 'entry' :
    ['settings','qa','recovery','performance','certification'].includes(next) ? 'settings' : ['home','wealth'].includes(next) ? next : 'accounts'
  for (const nav of document.querySelectorAll('.signature-nav button')) {
    if (nav.dataset.route === activeSection) nav.setAttribute('aria-current', 'page')
    else nav.removeAttribute('aria-current')
  }
  if (next === 'settings') settings()
  else if (next === 'qa') diagnostics()
  else if (next === 'home' || next === 'wealth') future(next === 'home' ? 'Home' : 'Patrimonio')
  else if (next === 'performance') performancePanel()
  else if (next === 'certification') {
    heading('Certificazione iPhone')
    const container = panel(null, note('Usa esclusivamente dati sintetici nelle prove e nelle annotazioni.'))
    void renderCertification(container, COMMIT, {
      context: () => engine.context(), query: () => engine.query(), exportBackup: () => engine.exportBackup()
    }).catch(fail)
  }
  else if (!model) {
    if (catalog.control.purge) {
      recovery()
      return
    }
    heading('Conti e carte')
    panel('Nessun conto', go('Strumenti QA', 'qa'))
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
      case 'performance': performancePanel(); break
      default: movementEditor(next, id)
    }
  }
  if (!initial) screen.querySelector('h1')?.focus()
}

for (const nav of document.querySelectorAll('[data-route]')) {
  nav.addEventListener('click', () => {
    if (busy || blocked) return
    feedback('')
    void guarded(async () => { await refresh(); show(nav.dataset.route, null) })
  })
}
function connectionText() {
  return (navigator.onLine ? 'Online' : 'Senza connessione') +
    (navigator.serviceWorker?.controller ? ' · Disponibile anche offline' : '')
}
for (const control of document.querySelectorAll('[data-icon]')) control.prepend(icon(control.dataset.icon))
try {
  const port = await openAccountsIndexedDB({ name: 'wealth-os-v5-accounts-qa', onBlocked: () => {
    feedback('Chiudi le altre schede di collaudo per completare l’apertura.', true)
  }, onVersionChange: () => {
    blocked = true
    feedback('È disponibile una nuova versione. Riapri la pagina per continuare.', true)
  } })
  engine = createEngine(port, { accountsEnabled: true })
  await refresh()
  show()
  if (navigator.serviceWorker) void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() =>
    feedback('L’apertura senza connessione non è ancora pronta.', true))
} catch (error) {
  blocked = true
  screen.replaceChildren()
  heading('Apertura non riuscita')
  fail(error)
} finally {
  screen.setAttribute('aria-busy', 'false')
}
