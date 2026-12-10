import { FIELD_LABELS, createDefaultState, fieldKind, rateLimit } from '../schema/fields.js'
import { formatCount, formatMoney, formatMonths, formatPercent, formatWhen, moneyToInput, parseDecimalInput, rateToInput } from '../format/format.js'
import { formatGoalPercent, fundsExceedCash, goalReached, goalRemainingCents } from '../finance/goals.js'
import { liabilityCents, netWorthCents } from '../finance/networth.js'
import { marginCents, monthActual, plannedCents, spendingCapCents } from '../finance/budget.js'
import { amortize } from '../finance/amortization.js'
import { projectGrowth } from '../finance/compound.js'
import { financialRunway } from '../finance/freedom.js'
import { propertyFlows } from '../finance/property.js'
import { stressLiquidity } from '../finance/stress.js'
import { addTransaction, recordSnapshot, removeTransaction } from '../finance/ledger.js'
import { isIsoDate, isYearMonth, localDate, localYearMonth, monthLabel, periodCutoff, shiftYearMonth } from '../dates/local.js'
import { previewBackup, prepareExport, transactionsToCsv } from '../persist/backup.js'
import { VAULT_STATUS } from '../security/vault.js'
import { bars, donut, emptySeries, lineChart } from './charts.js'
import { freedomClock } from './clock.js'
import { el, svg } from './dom.js'
import { icon } from './icons.js'

const TABS = ['Dashboard', 'Patrimonio', 'Movimenti', 'Budget', 'Altro']
const CATS = ['Stipendio', 'Casa', 'Prestito', 'Auto', 'Assicurazione', 'Abbonamenti', 'Alimentazione', 'Trasporti', 'Svago', 'Salute', 'Viaggi', 'Investimenti', 'Altro']
const DESC = {
  Laboratorio: 'Scenari e decisioni',
  Identità: 'Il tuo percorso finanziario',
  Rendiconto: 'La tua revisione mensile',
  Dashboard: 'Il tuo quadro finanziario in un colpo d’occhio',
  Patrimonio: 'Aggiorna i valori dei tuoi beni e debiti',
  Movimenti: 'Registra e controlla le tue transazioni',
  Budget: 'Pianifica il mese e confronta le spese reali',
  Debiti: 'Controlla finanziamenti e rimborsi',
  Immobile: 'Valuta il potenziale della tua casa',
  Obiettivi: 'Segui i progressi dei tuoi risparmi',
  Simulazioni: 'Esplora scenari futuri',
  Backup: 'Proteggi e gestisci i tuoi dati',
  Altro: 'Tutti gli strumenti di Wealth OS'
}

let dialog

export function mount(root, controller) {
  const session = {
    tab: 'Dashboard',
    selectedMonth: localYearMonth(),
    dashPeriod: '1M',
    notice: '',
    mask: false,
    lab: { years: 20, cost: 150000, shock: 500000 }
  }
  function state() { return controller.state }
  const messages = {
    invalid: 'Dati non validi. Controlla i valori immessi.',
    quota: 'Spazio di archiviazione insufficiente. Esporta un backup e riprova.',
    readonly: 'L’archiviazione è in sola lettura. Puoi esportare i dati.',
    stale: 'I dati sono cambiati in un’altra scheda. Rileggi i dati prima di salvare.',
    busy: 'Un salvataggio è già in corso.',
    reset: 'Esiste già una copia dell’azzeramento. Recuperala prima di azzerare ancora.',
    undo: 'Ci sono modifiche dopo l’azzeramento. Usa il ripristino con anteprima.',
    purge: 'Cancellazione incompleta. Controlla le copie V4.1 residue e riprova.',
    'legacy-changed': 'Le copie V4.1 sono cambiate. Verificale prima di confermare la cancellazione.'
  }
  async function action(result) {
    const outcome = await result
    if (outcome.reason === 'stale' && controller.check() === 'purged') clearPurgedView()
    if (!outcome.ok) fail([messages[outcome.reason], ...(outcome.errors ?? [])].join(' '))
    return outcome
  }
  function save(next) { return action(controller.save(next)) }
  const statusBox = el('div', { 'aria-live': 'polite' })
  let update
  let updateLabel
  let legacyStatus = 'clear'
  let legacyCheck = 0
  async function refreshLegacy() {
    const check = ++legacyCheck
    try {
      const result = await controller.inspectLegacy()
      if (check !== legacyCheck) return
      legacyStatus = result.status
      refreshStatus()
    } catch { /* mantiene l’ultimo avviso verificato */ }
  }
  async function openLegacy() {
    let result
    try { result = await controller.inspectLegacy() }
    catch { fail('Le copie V4.1 non sono più verificabili. Riapri la verifica.'); return }
    openSheet('Copie locali V4.1', body => {
      body.append(el('p', { text: 'Le copie seguenti sono separate dai dati V4.2. Scaricale prima di procedere con un recupero o un rollback.' }))
      if (!result.records.length) body.append(el('p', { text: 'Nessuna chiave V4.1 da scaricare.' }))
      for (const { key, raw } of result.records) {
        body.append(el('div', { class: 'sectionrow' }, [
          el('span', { text: key }),
          el('button', { type: 'button', onclick: () => download(key + '.json', raw, 'application/json') }, 'Scarica')
        ]))
      }
      if (result.status === 'residue') body.append(el('button', { type: 'button', onclick: () => cleanupLegacy(result.deletion) }, 'Completa pulizia V4.1'))
    })
  }
  function cleanupLegacy(expected) {
    openSheet('Completa pulizia V4.1', (body, close) => {
      body.append(el('p', { text: 'Questa operazione elimina le copie V4.1 residue. I dati V4.2 creati dopo la cancellazione restano disponibili.' }))
      const input = el('input', { autocomplete: 'off', placeholder: 'ELIMINA' })
      body.append(el('label', { text: 'Conferma' }, [input]))
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (input.value !== 'ELIMINA') return fail('Conferma non valida')
        if ((await action(controller.cleanLegacy(expected))).ok) close()
      } }, 'Elimina copie V4.1'))
    })
  }
  function refreshStatus() {
    statusBox.replaceChildren()
    const notice = message => statusBox.append(el('div', { class: 'notice', text: message }))
    if (controller.mode === 'memory') notice('Modalità volatile. Le modifiche restano in questa scheda fino alla chiusura. Esporta un backup.')
    if (controller.mode === 'readonly') {
      const reason = { lock: ' Il browser non offre il blocco tra schede.', quota: ' Lo spazio di archiviazione è esaurito.' }
      notice(messages.readonly + (reason[controller.storageIssue] ?? ''))
    }
    const legacyMessages = {
      diverged: 'Le chiavi V4.1 sono cambiate dopo la migrazione. I due archivi restano separati.',
      unknown: 'Sono presenti copie V4.1 precedenti al controllo delle divergenze. Conservale prima del rollback.',
      residue: 'Cancellazione incompleta. Sono presenti copie V4.1 residue o riscritte dopo il purge.'
    }
    if (legacyMessages[legacyStatus]) {
      notice(legacyMessages[legacyStatus])
      statusBox.append(el('button', { type: 'button', onclick: openLegacy }, 'Verifica copie V4.1'))
    }
    if (controller.stale) {
      notice(messages.stale)
      statusBox.append(el('button', { type: 'button', onclick: () => {
        if (controller.pending) return fail(messages.busy)
        if (hasDraft() && !confirm('Scartare i campi non salvati e rileggere i dati?')) return
        closeSheet()
        action(controller.reload())
      } }, 'Rileggi dati locali'))
    }
    if (update) statusBox.append(el('div', { class: 'notice' }, [
      updateLabel || 'Nuova versione disponibile. ',
      el('button', { type: 'button', onclick: () => {
        if (controller.pending || hasDraft()) { fail('Salva o chiudi i campi in modifica prima di aggiornare.'); return }
        update()
      } }, 'Aggiorna')
    ]))
  }
  let draft = false
  root.addEventListener('input', () => { draft = true })
  function hasDraft() { return draft || Boolean(dialog?.open) }
  function draw() {
    const current = state()
    document.body.classList.toggle('light', Boolean(current?.light))
    document.body.classList.toggle('mask', session.mask)
    const theme = document.querySelector('meta[name="theme-color"]')
    if (theme) theme.content = current?.light ? '#f3f0e9' : '#080b10'
    draft = false
    refreshStatus()
    root.replaceChildren(statusBox, shell(controller.status === 'corrupt' ? corruptView() : page()))
  }
  function shell(content) {
    const main = el('div')
    main.append(topbar(), content)
    if (controller.status !== 'corrupt') main.append(navigation())
    return main
  }
  function topbar() {
    return el('div', { class: 'top' }, [
      el('div', {}, [el('div', { class: 'eyebrow', text: 'SIGNATURE EDITION · V4.2' }), el('h1', { text: 'Wealth OS' })]),
      el('button', { type: 'button', 'aria-label': 'Cambia tema', onclick: () => { if (!state()) return; save({ ...state(), light: !state().light }) } }, '◐')
    ])
  }
  function navigation() {
    const nav = el('nav', { id: 'nav' })
    for (const tab of TABS) {
      const active = session.tab === tab || (tab === 'Altro' && !TABS.includes(session.tab))
      nav.append(el('button', {
        type: 'button',
        class: `${active ? 'active' : ''} ${tab === 'Movimenti' ? 'central' : ''}`.trim(),
        'aria-label': tab === 'Dashboard' ? 'Home' : tab,
        'aria-current': active ? 'page' : 'false',
        onclick: () => go(tab)
      }, [el('span', { class: 'navicon' }, [icon(tab === 'Movimenti' ? 'Plus' : tab)]), el('span', { class: 'navdot' })]))
    }
    return nav
  }
  function go(tab) {
    if (tab === session.tab) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const views = document.getElementById('views')
    if (!views || reduce) { session.tab = tab; draw(); window.scrollTo(0, 0); return }
    views.classList.add('leaving')
    setTimeout(() => { session.tab = tab; draw(); window.scrollTo(0, 0); document.getElementById('views')?.classList.add('entering') }, 100)
  }
  function page() {
    const views = el('div', { id: 'views' })
    if (session.notice) views.append(el('div', { class: 'notice', role: 'status', text: session.notice }))
    const warnings = Array.isArray(state().meta.migrationWarnings) ? state().meta.migrationWarnings.filter(warning => typeof warning === 'string') : []
    if (warnings.length) views.append(el('div', { class: 'notice' }, [
      el('p', { text: 'Anomalie rilevate nella conversione precedente.' }),
      el('ul', {}, warnings.map(warning => el('li', { text: warning }))),
      el('button', { class: 'quiet', type: 'button', onclick: () => save({ ...state(), meta: { ...state().meta, migrationWarnings: [] } }) }, 'Ho capito')
    ]))
    if (session.tab === 'Dashboard') views.append(el('p', { class: 'dashgreeting', text: greeting() }))
    else views.append(el('div', { class: 'pagehead' }, [el('h2', { text: session.tab }), el('p', { text: DESC[session.tab] || '' })]))
    views.append(renderTab(), el('div', { class: 'navpad' }))
    return views
  }
  function renderTab() {
    const views = { Dashboard: dashboard, Patrimonio: patrimonio, Movimenti: movimenti, Budget: budget, Debiti: debiti, Immobile: immobile, Obiettivi: obiettivi, Simulazioni: simulazioni, Backup: backup, Laboratorio: laboratorio, Identità: identita, Rendiconto: rendiconto }
    return (views[session.tab] || altro)()
  }
  function dashboard() {
    const s = state()
    const hero = el('div', { class: 'card hero dashhero' }, [
      el('span', { class: 'tag', text: 'PATRIMONIO NETTO' }),
      el('div', { class: 'metric', text: formatMoney(netWorthCents(s)) }),
      el('small', { text: 'Escluso leasing' }),
      chartNode(),
    ])
    const periods = el('div', { class: 'dashperiods' })
    for (const period of ['1M', '3M', '6M', '1A', 'MAX']) {
      periods.append(el('button', { type: 'button', class: session.dashPeriod === period ? 'chosen' : '', 'aria-pressed': String(session.dashPeriod === period), onclick: () => { session.dashPeriod = period; draw() } }, period))
    }
    hero.append(periods)
    const tiles = el('div', { class: 'grid dashgrid' })
    tiles.append(tile('Liquidità', s.cash, 'Patrimonio'), tile('Investimenti', s.invest, 'Simulazioni'), tile('Immobili', s.house, 'Immobile'), tile('Debiti', liabilityCents(s), 'Debiti'))
    const wrap = el('div', { class: 'dash' }, [hero, tiles, el('div', { class: 'card dashcfo' }, [
      el('div', { class: 'dashlabel' }, [icon('Spark'), ' PERSONAL CFO']),
      el('h3', { text: 'La tua prossima priorità' }),
      el('p', { text: s.loan > 0 ? 'Valuta il costo dei debiti e confronta le strategie disponibili.' : 'Controlla la sostenibilità del budget.' }),
      el('button', { class: 'quiet', type: 'button', onclick: () => go('Debiti') }, 'Esplora →')
    ]), mirrorCard(), el('button', { class: 'quiet dashsnapshot', type: 'button', onclick: () => save(recordSnapshot(s, localDate())) }, '＋ Registra rilevazione patrimoniale'), freedomClock({
      runway: financialRunway(s), unit: s.signature.unit, goal: s.signature.goal, cashCents: s.cash, onCycle: cycleUnit, onSettings: clockSettings
    })])
    const quick = el('div', { class: 'quick' })
    for (const [tab, label] of [['Movimenti', 'Registra movimento'], ['Patrimonio', 'Aggiorna saldi'], ['Budget', 'Budget'], ['Obiettivi', 'Obiettivi']]) quick.append(el('button', { type: 'button', onclick: () => go(tab) }, [icon(tab), label]))
    wrap.append(quick, el('div', { class: 'card' }, [el('h3', { text: 'Composizione delle attività' }), donut([['Liquidità', s.cash], ['Investimenti', s.invest], ['Immobile', s.house]])]), el('div', { class: 'card' }, [el('h3', { text: 'Storico patrimoniale' }), table(s.history.map(item => [item.date, formatMoney(item.netCents, 'full')]))]))
    return wrap
  }
  function chartNode() {
    const all = [...state().history].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    const shown = chartHistory(all)
    if (shown.length >= 1) return lineChart(shown.map(item => [item.date, item.netCents]))
    if (all.length) return emptySeries('Nessuna rilevazione in questo periodo.')
    return emptySeries('Nessuna rilevazione. Lo storico inizia quando registri un punto.')
  }
  function chartHistory(sorted = [...state().history].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) {
    const cut = periodCutoff(localDate(), session.dashPeriod)
    return cut ? sorted.filter(item => item.date >= cut) : sorted
  }
  function patrimonio() {
    const s = state()
    return el('div', {}, [
      el('div', { class: 'card hero' }, [el('small', { text: 'Patrimonio netto escluso leasing' }), el('div', { class: 'metric', text: formatMoney(netWorthCents(s)) })]),
      el('div', { class: 'card' }, [el('h3', { text: 'Attività' }), donut([['Liquidità', s.cash], ['Investimenti', s.invest], ['Immobile', s.house]])]),
      panel('Liquidità e investimenti', ['cash', 'invest']),
      panel('Immobili', ['house']),
      panel('Passività e impegni', ['mortgage', 'loan', 'lease'], 'Non includere il valore dell’auto in leasing. I fondi sono già inclusi nella liquidità.')
    ])
  }
function movimenti() {
    const s = state()
    const actual = monthActual(s.transactions, session.selectedMonth)
    const cats = Object.create(null)
    for (const tx of actual.rows) if (tx.type === 'Spesa') cats[tx.cat] = (cats[tx.cat] || 0) + tx.amountCents
    const amount = el('input', { id: 'amount', inputmode: 'decimal', type: 'number', min: '0.01', step: '0.01', required: true, placeholder: '0,00' })
    const type = el('select', { id: 'type' }, ['Spesa', 'Entrata', 'Trasferimento'].map(name => el('option', { text: name })))
    const cat = el('select', { id: 'cat' }, CATS.map(name => el('option', { text: name })))
    const date = el('input', { id: 'date', type: 'date', required: true, value: localDate() })
    const note = el('input', { id: 'note' })
    const list = el('div')
    for (const tx of [...actual.rows].reverse()) {
      list.append(el('div', { class: 'tx', 'data-sensitive': '' }, [
        el('div', {}, [el('b', { text: tx.cat }), el('small', { text: `${tx.date} · ${tx.type}${tx.note ? ` · ${tx.note}` : ''}` })]),
        el('b', { class: tx.type === 'Entrata' ? 'positive' : '', text: `${tx.type === 'Spesa' ? '−' : tx.type === 'Entrata' ? '+' : ''}${formatMoney(tx.amountCents, 'full')}` }),
        el('button', { type: 'button', 'aria-label': 'Elimina movimento', onclick: () => removeMovement(tx.id) }, '×')
      ]))
    }
    if (!actual.rows.length) list.append(el('p', { text: 'Nessun movimento.' }))
    return el('div', {}, [
      monthPicker(),
      el('div', { class: 'grid' }, [metricCard('Entrate registrate', formatMoney(actual.incomeCents, 'full')), metricCard('Uscite registrate', formatMoney(actual.expenseCents, 'full'))]),
      el('div', { class: 'card' }, [el('h3', { text: 'Nuovo movimento' }), el('form', { onsubmit: event => addMovement(event, amount, type, cat, date, note) }, [
        el('label', { text: 'Importo (€)' }, [amount]), el('label', { text: 'Tipo' }, [type]), el('label', { text: 'Categoria' }, [cat]), el('label', { text: 'Data' }, [date]), el('label', { text: 'Nota facoltativa' }, [note]),
        el('button', { class: 'primary', type: 'submit' }, '＋ Registra movimento')
      ])]),
      el('div', { class: 'card' }, [el('h3', { text: 'Spese per categoria' }), Object.keys(cats).length ? donut(Object.entries(cats), 'full') : el('p', { text: 'Nessuna spesa registrata per questo mese.' })]),
      el('div', { class: 'card' }, [el('h3', { text: `Movimenti del mese · ${actual.rows.length}` }), list, el('small', { text: 'I trasferimenti non incidono sul saldo. Aggiorna i saldi in Patrimonio.' })])
    ])
  }
  function budget() {
    const s = state()
    const actual = monthActual(s.transactions, session.selectedMonth)
    const cap = spendingCapCents(s)
    const byCat = spentByCat(actual.rows)
    const names = [...new Set([...Object.keys(byCat), ...Object.keys(s.categoryLimits)])]
    const spend = el('div', { class: 'card' }, [el('div', { class: 'sectionrow' }, [el('h3', { text: 'Spending Control' }), el('button', { class: 'quiet', type: 'button', onclick: editLimits }, 'Limiti')])])
    if (!names.length) spend.append(el('small', { text: 'Nessuna spesa o limite impostato.' }))
    for (const name of names) {
      const value = byCat[name] || 0
      const limit = Object.hasOwn(s.categoryLimits, name) ? s.categoryLimits[name] : 0
      spend.append(el('div', { class: 'chartrow', 'data-sensitive': '' }, [el('span', { text: name }), el('b', { text: limit ? `${formatMoney(value, 'full')} / ${formatMoney(limit, 'full')}` : formatMoney(value, 'full') })]))
      if (limit) spend.append(el('progress', { max: String(limit), value: String(value), class: value > limit ? 'over' : '' }))
    }
    return el('div', {}, [
      monthPicker(),
      el('div', { class: 'card hero' }, [
        el('small', { text: 'Reddito mensile previsto' }),
        el('div', { class: 'metric', text: formatMoney(s.income) }),
        donut([['Spese fisse', s.mortgagePay + s.loanPay + s.leasePay + s.insurance + s.subscriptions], ['Vita quotidiana', s.living], ['Extra', s.extra], ['Rimborso anticipato', s.repay], ['Fondi e PAC', s.carSave + s.pac]]),
        table([['Margine non allocato', formatMoney(marginCents(s))]])
      ]),
      el('div', { class: 'card' }, [
        el('h3', { text: 'Spese del mese' }),
        el('div', { class: 'metric' }, [formatMoney(actual.expenseCents, 'full'), ' ', el('small', { text: `/ ${formatMoney(cap, 'full')}` })]),
        el('progress', { max: String(cap || 1), value: String(actual.expenseCents) }),
        table([['Budget residuo', formatMoney(cap - actual.expenseCents, 'full')], ['Entrate registrate', formatMoney(actual.incomeCents, 'full')]]),
        el('small', { text: 'Il tetto include impegni, vita, extra e rimborso anticipato. PAC e accantonamento auto restano nel piano e nel margine, non in questo tetto.' })
      ]),
      spend,
      panel('Reddito', ['income']),
      panel('Impegni fissi', ['mortgagePay', 'loanPay', 'leasePay', 'insurance', 'subscriptions']),
      panel('Vita quotidiana', ['living', 'extra']),
      panel('Risparmio e rimborso', ['repay', 'carSave', 'pac']),
      mirrorCard()
    ])
  }
  function debiti() {
    const s = state()
    const loan = amortize({ balanceCents: s.loan, rateHundredths: s.loanRate, paymentCents: s.loanPay + s.repay })
    const loanBase = amortize({ balanceCents: s.loan, rateHundredths: s.loanRate, paymentCents: s.loanPay })
    const mortgage = amortize({ balanceCents: s.mortgage, rateHundredths: s.mortgageRate, paymentCents: s.mortgagePay })
    return el('div', {}, [
      el('div', { class: 'card' }, [el('h3', { text: 'Debiti e leasing indicativo' }), bars([['Mutuo', s.mortgage], ['Prestito', s.loan], ['Leasing', s.lease]])]),
      panel('Prestito personale', ['loan', 'loanRate', 'loanPay', 'repay']),
      amortCard('Estinzione stimata del prestito', loan, loanBase),
      panel('Mutuo', ['mortgage', 'mortgageRate', 'mortgagePay']),
      amortCard('Estinzione stimata del mutuo', mortgage),
      panel('Leasing auto', ['lease', 'leaseRate', 'leasePay', 'carGoal'], 'Il leasing non entra nel patrimonio netto e non è ammortizzato.')
    ])
  }
  function immobile() {
    const s = state()
    const flow = propertyFlows(s)
    return el('div', {}, [
      el('div', { class: 'grid' }, [metricCard('Valore immobile', formatMoney(s.house)), metricCard('Equity immobiliare', formatMoney(s.house - s.mortgage))]),
      el('div', { class: 'card hero' }, [el('small', { text: 'Flusso netto mensile stimato' }), el('div', { class: 'metric', text: formatMoney(flow.monthlyNetCents) }), table([['Dopo nuovo costo abitativo', formatMoney(flow.afterHousingCents)]])]),
      panel('Scenario di affitto', ['rent', 'tax', 'vacancy', 'propertyCost', 'newHousing']),
      el('div', { class: 'card' }, [el('h3', { text: 'Bilancio annuale' }), table([['Canoni', formatMoney(flow.grossCents)], ['Imposte stimate', formatMoney(flow.taxCents)], ['Costi', formatMoney(flow.costCents)], ['Rate mutuo', formatMoney(flow.mortgageCents)], ['Flusso netto', formatMoney(flow.netCents)]]), el('small', { text: 'Stima semplificata; verifica i requisiti fiscali.' })])
    ])
  }
  function obiettivi() {
    const s = state()
    const goals = [
      ['Fondo emergenza', s.emergency, s.emergencyGoal, 'emergency,emergencyGoal'],
      ['Riscatto auto', s.carFund, s.carGoal, 'carFund,carGoal'],
      ['Primi 100.000 € investiti', s.invest, 10000000, ''],
      ['The Million', s.invest, 100000000, ''],
      ...s.customGoals.map((goal, index) => [goal.name, goal.valueCents, goal.targetCents, `custom:${index}`])
    ]
    const wrap = el('div')
    for (const [title, value, target, key] of goals) {
      const head = el('div', { class: 'sectionrow' }, [el('h3', { text: title })])
      if (key) head.append(el('button', { class: 'quiet', type: 'button', 'aria-label': `Modifica ${title}`, onclick: () => key.startsWith('custom:') ? customGoal(Number(key.split(':')[1])) : editFields(key.split(',')) }, '···'))
      wrap.append(el('div', { class: 'card' }, [
        head,
        el('div', { class: 'metric' }, [formatMoney(value), ' ', el('small', { text: `/ ${formatMoney(target)}` })]),
        el('progress', { max: String(target || 1), value: String(Math.max(0, value)) }),
        el('small', { text: goalReached(value, target) ? '✓ Obiettivo raggiunto' : `${formatGoalPercent(value, target)} · Mancano ${formatMoney(goalRemainingCents(value, target))}` })
      ]))
    }
    wrap.append(el('button', { class: 'primary', type: 'button', onclick: () => customGoal(-1) }, '＋ Nuovo obiettivo'), el('p', { class: 'quote', text: 'Non è la velocità a determinare il tuo successo. È la direzione.' }))
    if (fundsExceedCash(s)) wrap.append(el('p', { class: 'warn', text: 'Fondi superiori alla liquidità totale.' }))
    return wrap
  }
function simulazioni() {
    const s = state()
    const model = { initial: s.invest, monthly: s.pac, rate: 500, years: 30 }
    const result = el('div', { id: 'result' })
    const card = el('div', { class: 'card' }, [el('div', { class: 'signature', text: 'Investment Lab' }), result])
    card.append(rangeField('Capitale iniziale', model, 'initial', 0, Math.max(10000000, s.invest), 10000, result))
    card.append(rangeField('Versamento mensile', model, 'monthly', 0, Math.max(300000, s.pac), 5000, result))
    card.append(rangeField('Rendimento annuo %', model, 'rate', 0, 2000, 10, result))
    card.append(rangeField('Orizzonte temporale', model, 'years', 1, 50, 1, result))
    card.append(el('small', { text: 'Scenario ipotetico nominale, senza tasse, costi e inflazione.' }))
    paintProjection(result, model)
    return card
  }
  function laboratorio() {
    const s = state()
    const years = el('input', { id: 'laby', type: 'number', min: '1', max: '50', value: String(session.lab.years) })
    const cost = el('input', { id: 'labcost', type: 'number', min: '0', step: '0.01', value: moneyToInput(session.lab.cost) })
    const shock = el('input', { id: 'labshock', type: 'number', min: '0', step: '0.01', value: moneyToInput(session.lab.shock) })
    const out = el('div', { id: 'labresult' })
    const paint = () => {
      session.lab.years = Math.min(50, Math.max(1, Math.floor(Number(years.value) || 1)))
      session.lab.cost = parseDecimalInput(cost.value, 2) ?? 0
      session.lab.shock = parseDecimalInput(shock.value, 2) ?? 0
      const rows = [3, 7, 10].map(rate => [`${rate === 3 ? 'Prudente' : rate === 7 ? 'Intermedio' : 'Ottimistico'} · ${rate},00%`, projectGrowth({ initialCents: s.invest, monthlyCents: s.pac, annualPercentHundredths: rate * 100, years: session.lab.years }).finalCents])
      rows.push(['Costo opportunità acquisto · 7,00%', projectGrowth({ initialCents: session.lab.cost, monthlyCents: 0, annualPercentHundredths: 700, years: session.lab.years }).finalCents])
      const stressed = stressLiquidity(s.cash, session.lab.shock, s.mortgagePay + s.loanPay + s.leasePay + s.insurance + s.subscriptions + s.living + s.extra)
      out.replaceChildren(table([...rows.map(([label, cents]) => [label, formatMoney(cents)]), ['Liquidità dopo imprevisto', formatMoney(stressed.afterCents)]]))
      out.append(el('p', { text: stressed.runwayMonths == null ? 'Autonomia dopo imprevisto: non calcolabile' : `Autonomia dopo imprevisto: ${stressed.runwayMonths.toFixed(1)} mesi` }))
    }
    for (const input of [years, cost, shock]) input.addEventListener('input', paint)
    paint()
    return el('div', { class: 'card' }, [
      el('div', { class: 'signature', text: 'Future You · Investment Lab' }),
      el('label', { text: 'Anni' }, [years]), el('label', { text: 'Acquisto ipotetico (€)' }, [cost]), el('label', { text: 'Spesa imprevista (€)' }, [shock]), out,
      el('small', { text: 'Scenari nominali senza tasse, costi e inflazione; rendimenti non garantiti. Il versamento mensile è quello del piano.' })
    ])
  }
  function identita() {
    const s = state()
    const letter = el('textarea', { id: 'letter', 'data-sensitive': '' })
    letter.value = s.signature.letter
    const decision = el('textarea', { id: 'decision', placeholder: 'Decisione, motivazioni e aspettative' })
    const journal = el('div', { 'data-sensitive': '' })
    for (const entry of [...s.signature.journal].reverse()) journal.append(el('p', {}, [el('small', { text: entry.date }), el('br'), entry.text]))
    return el('div', {}, [
      mirrorCard(),
      el('div', { class: 'card' }, [el('div', { class: 'signature', text: 'Letter to my future self' }), letter, el('button', { type: 'button', onclick: () => save({ ...state(), signature: { ...state().signature, letter: letter.value.slice(0, 20000) } }) }, 'Salva lettera')]),
      el('div', { class: 'card' }, [el('div', { class: 'signature', text: 'Decision Journal' }), decision, el('button', { type: 'button', onclick: () => {
        const text = decision.value.trim()
        if (!text) return
        save({ ...state(), signature: { ...state().signature, journal: [...state().signature.journal, { date: localDate(), text: text.slice(0, 2000) }] } })
      } }, 'Registra decisione'), journal]),
      el('div', { class: 'card' }, [el('button', { type: 'button', onclick: () => save({ ...state(), signature: { ...state().signature, mirror: !state().signature.mirror } }) }, state().signature.mirror ? 'Disattiva Wealth Mirror' : 'Attiva Wealth Mirror')])
    ])
  }
  function rendiconto() {
    const s = state()
    const actual = monthActual(s.transactions, session.selectedMonth)
    const note = el('textarea', { id: 'reflection', placeholder: 'Riflessione del mese' })
    const month = el('input', { type: 'month', value: session.selectedMonth })
    month.addEventListener('change', () => {
      if (!isYearMonth(month.value)) { month.value = session.selectedMonth; fail('Seleziona un mese valido.'); return }
      session.selectedMonth = month.value
      draw()
    })
    const cards = el('div')
    for (const report of [...s.signature.reports].reverse()) cards.append(el('div', { class: 'card' }, [el('h3', { text: report.month }), table([['Patrimonio rilevato', formatMoney(report.netCents, 'full')], ['Liquidità', formatMoney(report.cashCents, 'full')], ['Entrate', formatMoney(report.incCents, 'full')], ['Uscite', formatMoney(report.outCents, 'full')]]), el('p', { text: report.note, 'data-sensitive': '' })]))
    return el('div', {}, [el('div', { class: 'card' }, [
      el('div', { class: 'signature', text: 'Monthly Wealth Statement' }), el('label', { text: 'Mese' }, [month]),
      table([['Patrimonio attuale', formatMoney(netWorthCents(s), 'full')], ['Entrate registrate', formatMoney(actual.incomeCents, 'full')], ['Uscite registrate', formatMoney(actual.expenseCents, 'full')]]),
      note, el('button', { type: 'button', onclick: () => saveReport(note.value, month.value) }, 'Salva rendiconto'),
      el('small', { text: 'Il patrimonio è quello attuale al momento del salvataggio, non un saldo storico ricostruito.' })
    ]), cards])
  }
  function backupView() {
    const s = state()
    const file = el('input', { type: 'file', accept: 'application/json,.json' })
    file.addEventListener('change', () => importFile(file))
    return el('div', { class: 'card' }, [el('div', { class: 'stack' }, [
      el('button', { type: 'button', onclick: exportJson }, 'Esporta backup JSON'),
      el('button', { type: 'button', onclick: () => download('movimenti.csv', transactionsToCsv(state().transactions), 'text/csv') }, 'Esporta movimenti CSV'),
      el('label', { text: 'Ripristina backup' }, [file]),
      el('p', { text: `Ultimo export avviato: ${formatWhen(s.meta.lastExportAt)}. È il momento in cui il file è stato generato, non una conferma che il sistema lo abbia conservato.` }),
      el('p', { text: 'I dati restano su questo dispositivo. Un backup esterno va conservato da te: l’app non può cancellarlo.' }),
      el('p', { text: VAULT_STATUS === 'inactive' ? 'Cifratura dei backup: non attiva in questa release. L’export è in chiaro.' : 'Cifratura predisposta, ma l’export resta in chiaro.' }),
      el('button', { type: 'button', onclick: () => { session.mask = !session.mask; draw() } }, session.mask ? 'Mostra importi' : 'Oscura importi su questo schermo'),
      el('small', { text: 'L’oscuramento è solo visivo. Non è una protezione crittografica.' }),
      el('button', { type: 'button', onclick: askPersist }, 'Chiedi archiviazione persistente'),
      el('button', { type: 'button', onclick: doReset }, 'Azzera dati, con possibilità di annullo'),
      controller.reset ? el('button', { type: 'button', onclick: doUndo }, 'Annulla azzeramento') : null,
      recoveryList(),
      el('button', { type: 'button', onclick: doPurge }, 'Cancellazione definitiva')
    ])])
  }
  function altro() {
    const office = el('div', { class: 'card sigtools' }, [el('div', { class: 'signature', text: 'Private Office' })])
    for (const name of ['Laboratorio', 'Identità', 'Rendiconto']) office.append(el('button', { type: 'button', onclick: () => go(name) }, [el('span', {}, [el('b', { text: name }), el('small', { text: DESC[name] })]), '›']))
    const menu = el('div')
    for (const name of ['Debiti', 'Immobile', 'Obiettivi', 'Simulazioni', 'Backup']) menu.append(el('button', { class: 'menuitem', type: 'button', onclick: () => go(name) }, [icon(name), el('span', {}, [el('b', { text: name }), el('small', { text: DESC[name] })]), '›']))
    return el('div', {}, [office, menu])
  }
  function corruptView() {
    const file = el('input', { type: 'file', accept: 'application/json,.json' })
    file.addEventListener('change', () => importFile(file))
    return el('div', { id: 'views' }, [el('div', { class: 'card' }, [
      el('h2', { text: 'Dati non letti' }),
      el('p', { text: 'La copia locale richiede una correzione. Puoi esportarla o ripristinare un backup.' }),
      el('p', { text: controller.detail }),
      el('button', { type: 'button', onclick: repairRaw }, 'Correggi una copia'),
      recoveryList(),
      el('div', { class: 'stack' }, [
        el('button', { type: 'button', onclick: () => download('wealth-os-illeggibile.json', controller.corruptRaw || '', 'application/json') }, 'Scarica la copia illeggibile'),
        el('label', { text: 'Ripristina un backup' }, [file]),
        el('button', { type: 'button', onclick: startFresh }, 'Ricomincia da zero'),
        el('button', { type: 'button', onclick: doPurge }, 'Cancellazione definitiva')
      ])
    ])])
  }
function backup() { return backupView() }
  function panel(title, keys, note) {
    return el('div', { class: 'card' }, [
      el('div', { class: 'sectionrow' }, [el('h3', { text: title }), el('button', { class: 'quiet', type: 'button', onclick: () => editFields(keys) }, 'Modifica')]),
      table(keys.map(key => [FIELD_LABELS[key], displayField(key)])),
      note ? el('small', { text: note }) : null
    ])
  }
  function displayField(key) {
    return displayValue(key, state()[key])
  }
  function displayValue(key, value) {
    const kind = fieldKind(key)
    if (kind === 'money') return formatMoney(value)
    if (kind === 'rate') return formatPercent(value)
    if (kind === 'months') return formatCount(value, 'mese', 'mesi')
    return String(value)
  }
  function table(rows) {
    const node = el('table')
    for (const [label, value] of rows) node.append(el('tr', {}, [el('td', { text: label }), el('td', { text: value })]))
    return node
  }
  function metricCard(label, value) { return el('div', { class: 'card' }, [el('small', { text: label }), el('div', { class: 'metric', text: value })]) }
  function tile(label, value, target) {
    return el('button', { class: 'card dashtile', type: 'button', onclick: () => go(target) }, [el('span', { class: 'dashlabel' }, [icon(target), el('span', { text: label })]), el('span', { class: 'metric', text: formatMoney(value) })])
  }
  function monthPicker() {
    return el('div', { class: 'monthnav' }, [
      el('button', { type: 'button', 'aria-label': 'Mese precedente', onclick: () => { session.selectedMonth = shiftYearMonth(session.selectedMonth, -1) ?? session.selectedMonth; draw() } }, '‹'),
      el('span', { text: monthLabel(session.selectedMonth) }),
      el('button', { type: 'button', 'aria-label': 'Mese successivo', onclick: () => { session.selectedMonth = shiftYearMonth(session.selectedMonth, 1) ?? session.selectedMonth; draw() } }, '›')
    ])
  }
  function mirrorCard() {
    if (!state().signature.mirror) return el('div')
    const quote = state().income < plannedCents(state()) ? 'Un piano sostenibile vale più di un obiettivo irrealistico.' : state().loan > 0 && state().loanRate > 500 ? 'Ogni interesse che paghi è capitale che lavora per qualcun altro.' : state().invest >= 10000000 ? 'Il capitale cresce attraverso decisioni ripetute nel tempo.' : 'Non misurare soltanto la tua ricchezza. Misura la distanza dalla vita che desideri.'
    return el('div', { class: 'card' }, [el('div', { class: 'signature', text: 'Wealth Mirror' }), el('div', { class: 'mirror', text: `“${quote}”` })])
  }
  function amortCard(title, result, baseline) {
    const principal = title.includes('mutuo') ? state().mortgage : state().loan
    const payment = title.includes('mutuo') ? state().mortgagePay : state().loanPay + state().repay
    const saved = baseline && result.feasible && baseline.feasible ? baseline.interestCents - result.interestCents : null
    const lines = [
      ['Capitale residuo', formatMoney(principal, 'full')],
      ['Rata considerata', formatMoney(payment, 'full')],
      ['Durata residua stimata', result.feasible ? formatMonths(result.months) : 'Non calcolabile'],
      ['Interessi stimati', result.feasible ? formatMoney(result.interestCents, 'full') : '—'],
      ['Costo futuro stimato', result.feasible ? formatMoney(result.totalPaidCents, 'full') : '—']
    ]
    if (saved != null) lines.push(['Interessi evitati dal rimborso extra', formatMoney(saved, 'full')])
    const reason = result.reason === 'overflow' ? 'Risultato fuori intervallo.' : !result.ok ? 'Dati non validi.' : result.reason === 'payment' ? 'La rata non copre gli interessi: la proiezione non è calcolabile.' : result.reason === 'horizon' ? 'Oltre 1.200 mesi: proiezione non mostrata.' : ''
    return el('div', { class: 'card hero' }, [
      el('small', { text: title }),
      el('div', { class: 'metric', text: result.feasible ? formatMonths(result.months) : 'Non calcolabile' }),
      table(lines),
      reason ? el('p', { class: 'warn', text: reason }) : null,
      el('small', { text: 'Proiezione a tasso costante, TAN nominale diviso 12, senza commissioni. Se il tasso è variabile, si assume che resti quello inserito.' })
    ])
  }
  function editFields(keys) {
    openSheet('Modifica valori', (body, close) => {
      const inputs = {}
      for (const key of keys) {
        const kind = fieldKind(key)
        const input = el('input', { type: 'number', min: '0', step: kind === 'months' ? '1' : '0.01', inputmode: 'decimal' })
        input.value = kind === 'money' ? moneyToInput(state()[key]) : kind === 'rate' ? rateToInput(state()[key]) : String(state()[key])
        inputs[key] = input
        body.append(el('label', { text: FIELD_LABELS[key] }, [input]))
      }
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const next = { ...state() }
        for (const key of keys) {
          if (fieldKind(key) === 'months') {
            const n = inputs[key].value === '' ? NaN : Number(inputs[key].value)
            if (!Number.isInteger(n) || n < 0 || n > 12) return fail('Valore non valido')
            next[key] = n
          } else {
            const n = parseDecimalInput(inputs[key].value, 2)
            if (n == null || (fieldKind(key) === 'rate' && n > rateLimit(key))) return fail('Valore non valido')
            next[key] = n
          }
        }
        if ((await save(next)).ok) close()
      } }, 'Salva'))
    })
  }
  function fail(message) {
    session.notice = message
    const target = dialog?.open ? dialog.querySelector('.sheetbody') : root.querySelector('#views')
    if (target) {
      let notice = target.querySelector('[data-error]')
      if (!notice) {
        notice = el('div', { class: 'notice', role: 'alert', 'data-error': '' })
        target.prepend(notice)
      }
      notice.textContent = message
    }
    refreshStatus()
  }
  function editLimits() {
    openSheet('Limiti mensili', (body, close) => {
      const names = [...new Set([...CATS, ...Object.keys(state().categoryLimits)])]
      const inputs = names.map(name => {
        const input = el('input', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: state().categoryLimits[name] ? moneyToInput(state().categoryLimits[name]) : '' })
        body.append(el('label', { text: name }, [input]))
        return [name, input]
      })
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const categoryLimits = Object.create(null)
        for (const [name, input] of inputs) {
          if (!String(input.value).trim()) continue
          const n = parseDecimalInput(input.value, 2)
          if (n == null) return fail('Valore non valido')
          if (n > 0) categoryLimits[name] = n
        }
        if ((await save({ ...state(), categoryLimits })).ok) close()
      } }, 'Salva'))
    })
  }
  function customGoal(index) {
    const current = index >= 0 ? state().customGoals[index] : { name: '', valueCents: 0, targetCents: 0 }
    openSheet('Obiettivo', (body, close) => {
      const name = el('input', { value: current?.name || '' })
      const value = el('input', { type: 'number', min: '0', step: '0.01', value: moneyToInput(current?.valueCents || 0) })
      const target = el('input', { type: 'number', min: '0.01', step: '0.01', value: current?.targetCents ? moneyToInput(current.targetCents) : '' })
      body.append(el('label', { text: 'Nome' }, [name]), el('label', { text: 'Accumulato' }, [value]), el('label', { text: 'Traguardo' }, [target]))
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const valueCents = parseDecimalInput(value.value, 2)
        const targetCents = parseDecimalInput(target.value, 2)
        if (!name.value.trim() || valueCents == null || targetCents == null || targetCents <= 0) return fail('Controlla i valori')
        const customGoals = [...state().customGoals]
        const goal = { name: name.value.trim().slice(0, 80), valueCents, targetCents }
        if (index < 0) customGoals.push(goal)
        else customGoals[index] = goal
        if ((await save({ ...state(), customGoals })).ok) close()
      } }, 'Salva'))
    })
  }
  function clockSettings() {
    openSheet('Obiettivo autonomia', (body, close) => {
      const input = el('input', { type: 'number', min: '1', max: '3650', value: String(state().signature.goal) })
      body.append(el('label', { text: 'Giorni' }, [input]))
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const goal = Number(input.value)
        if (!Number.isInteger(goal) || goal < 1 || goal > 3650) return fail('Valore non valido')
        if ((await save({ ...state(), signature: { ...state().signature, goal } })).ok) close()
      } }, 'Salva'))
    })
  }
  function cycleUnit() {
    const units = ['giorni', 'mesi', 'anni']
    const unit = units[(units.indexOf(state().signature.unit) + 1) % 3]
    save({ ...state(), signature: { ...state().signature, unit } })
  }
  function addMovement(event, amount, type, cat, date, note) {
    event.preventDefault()
    const amountCents = parseDecimalInput(amount.value, 2)
    if (amountCents == null || amountCents <= 0 || !isIsoDate(date.value)) { fail('Controlla importo e data'); return }
    const tx = { id: crypto.randomUUID(), date: date.value, type: type.value, cat: cat.value, amountCents, note: note.value.slice(0, 500) }
    const next = addTransaction(state(), tx)
    if (next.cash !== state().cash) return
    session.selectedMonth = date.value.slice(0, 7)
    save(next)
  }
  function removeMovement(id) { if (confirm('Eliminare movimento?')) save(removeTransaction(state(), id)) }
  function saveReport(note, month) {
    if (!isYearMonth(month) || month !== session.selectedMonth) return fail('Seleziona un mese valido.')
    const exists = state().signature.reports.some(item => item.month === session.selectedMonth)
    if (exists && !confirm('Sostituire il rendiconto del mese?')) return
    const actual = monthActual(state().transactions, session.selectedMonth)
    const reports = state().signature.reports.filter(item => item.month !== session.selectedMonth)
    reports.push({ month: session.selectedMonth, netCents: netWorthCents(state()), cashCents: state().cash, incCents: actual.incomeCents, outCents: actual.expenseCents, note: note.slice(0, 2000) })
    save({ ...state(), signature: { ...state().signature, reports } })
  }
  function rangeField(label, model, key, min, max, step, result) {
    const number = el('input', { type: 'number', min: '0', step: 'any', value: key === 'rate' ? rateToInput(model.rate) : key === 'years' ? String(model.years) : moneyToInput(model[key]) })
    const range = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label, value: String(model[key]) })
    const sync = fromRange => {
      if (fromRange) {
        model[key] = Number(range.value)
        number.value = key === 'rate' ? rateToInput(model.rate) : key === 'years' ? String(model.years) : moneyToInput(model[key])
      } else if (key === 'years') {
        model.years = Math.min(50, Math.max(1, Math.floor(Number(number.value) || 1)))
        range.value = String(model.years)
      } else {
        const parsed = parseDecimalInput(number.value, 2)
        if (parsed == null) return
        model[key] = Math.min(max, Math.max(min, parsed))
        range.value = String(model[key])
      }
      paintProjection(result, model)
    }
    number.addEventListener('input', () => sync(false))
    range.addEventListener('input', () => sync(true))
    return el('label', { class: 'rangefield' }, [el('span', { text: label }), number, range])
  }
  function paintProjection(result, model) {
    const growth = projectGrowth({ initialCents: model.initial, monthlyCents: model.monthly, annualPercentHundredths: model.rate, years: model.years })
    if (growth.reason) { result.replaceChildren(el('p', { class: 'warn', text: 'Proiezione fuori intervallo. Riduci importi o durata.' })); return }
    result.replaceChildren(metricCard('Capitale finale potenziale', formatMoney(growth.finalCents)), lineChart([['Oggi', model.initial], ...growth.points.map(point => [`${point.year} anni`, point.cents])]), table([['Capitale versato', formatMoney(growth.contributedCents)], ['Crescita ipotetica', formatMoney(growth.growthCents)]]))
  }
  function exportJson() {
    if (controller.stale) return fail(messages.stale)
    const prepared = prepareExport(state(), new Date().toISOString())
    download('wealth-backup.json', prepared.text, 'application/json')
    if (controller.mode !== 'readonly') save(prepared.state)
  }
  async function importFile(input) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try { showPreview(await file.text()) }
    catch { fail('File non letto.') }
  }
  function showPreview(raw) {
    const expected = controller.revisionToken
    let preview
    try { preview = previewBackup(raw, state()) }
    catch (error) { fail('Backup non valido. Nessun dato è stato modificato. ' + error.message); return }
    openSheet('Anteprima ripristino', (body, close) => {
      body.append(el('p', { text: 'Conteggi attuali → backup' }))
      body.append(table(preview.counts.map(([label, before, after]) => [label, before + ' → ' + after])))
      body.append(el('p', { text: 'Record aggiunti, modificati e rimossi dal dataset attivo' }))
      body.append(table(preview.compared.map(([label, added, modified, removed]) => [
        label, '+' + added + ' · ~' + modified + ' · −' + removed
      ])))
      if (preview.changes.length) {
        body.append(el('h3', { text: 'Valori modificati' }))
        body.append(table(preview.changes.map(([key, before, after]) => [
          FIELD_LABELS[key], (before == null ? '—' : displayValue(key, before)) + ' → ' + displayValue(key, after)
        ])))
      }
      if (preview.warnings.length) body.append(el('ul', {}, preview.warnings.map(text => el('li', { text }))))
      body.append(el('p', { text: 'Il ripristino sostituisce i dati attuali e li conserva tra le copie di sicurezza.' }))
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        if ((await action(controller.replace(preview.state, raw, expected))).ok) close()
      } }, 'Conferma sostituzione'))
    })
  }
  function recoveryList() {
    if (!controller.copies.length || controller.stale) return null
    return el('div', { class: 'stack' }, [
      el('h3', { text: 'Copie di sicurezza' }),
      ...controller.copies.map((copy, i) => el('div', { class: 'sectionrow' }, [
        el('span', { text: 'Copia ' + (i + 1) + ' · ' + formatWhen(copy.savedAt) }),
        el('button', { type: 'button', onclick: () => showPreview(copy.raw) }, 'Ripristina'),
        el('button', { type: 'button', onclick: () => download('wealth-recovery.json', copy.raw, 'application/json') }, 'Scarica')
      ]))
    ])
  }
  function doReset() {
    if (confirm('Azzerare i dati e conservare una copia per il recupero?')) action(controller.resetState())
  }
  async function doUndo() {
    const result = await controller.undo()
    if (result.reason === 'undo' && controller.reset) showPreview(controller.reset.raw)
    else await action(result)
  }
  function doPurge() {
    const expected = controller.deletionContext()
    openSheet('Cancellazione definitiva', (body, close) => {
      const input = el('input', { autocomplete: 'off', placeholder: 'ELIMINA' })
      body.append(el('p', { text: 'Scrivi ELIMINA per cancellare le copie finanziarie gestite da Wealth OS su questo browser. I backup scaricati restano disponibili fuori dall’app.' }))
      body.append(el('label', { text: 'Conferma' }, [input]))
      body.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (input.value !== 'ELIMINA') return fail('Conferma non valida')
        if ((await action(controller.purge(expected))).ok) close()
      } }, 'Cancella definitivamente'))
    })
  }
  function repairRaw() {
    let source = controller.corruptRaw ?? ''
    try {
      const parsed = JSON.parse(source)
      if (typeof parsed.state === 'string' && parsed.version === 1) source = parsed.state
      source = JSON.stringify(JSON.parse(source), null, 2)
    } catch { /* conserva il testo originale nell’editor */ }
    openSheet('Correggi una copia', body => {
      const input = el('textarea', { 'data-sensitive': '' })
      input.value = source
      body.append(el('p', { text: 'Correggi le anomalie indicate nella copia JSON. L’originale sarà mantenuto tra le copie di sicurezza.' }))
      body.append(el('label', { text: 'JSON da correggere' }, [input]))
      body.append(el('button', { class: 'primary', type: 'button', onclick: () => showPreview(input.value) }, 'Verifica e mostra anteprima'))
    })
  }
  async function startFresh() {
    if (!confirm('Conservare la copia illeggibile nel recupero e iniziare con dati precedenti vuoti?')) return
    await action(controller.replace(createDefaultState()))
  }
  async function askPersist() {
    if (!navigator.storage?.persist) { fail('Questo browser non espone l’archiviazione persistente.'); return }
    let granted = false
    try { granted = await navigator.storage.persist() } catch { granted = false }
    let persisted = false
    try { persisted = await navigator.storage.persisted() } catch { persisted = false }
    let extra = ''
    if (navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate()
      extra = ` Uso stimato ${estimate.usage ?? 0} byte su ${estimate.quota ?? 0}.`
    }
    session.notice = `${granted || persisted ? 'Archiviazione persistente concessa.' : 'Il browser non ha concesso l’archiviazione persistente.'}${extra} Non è una garanzia del sistema operativo.`
    draw()
  }
  function spentByCat(rows) {
    const cats = Object.create(null)
    for (const tx of rows) if (tx.type === 'Spesa') cats[tx.cat] = (cats[tx.cat] || 0) + tx.amountCents
    return cats
  }
  function openSheet(title, build) {
    if (!dialog) {
      dialog = el('dialog')
      document.body.append(dialog)
      dialog.addEventListener('click', event => { if (event.target === dialog) closeSheet() })
      dialog.addEventListener('cancel', event => { event.preventDefault(); closeSheet() })
    }
    const body = el('div', { class: 'sheetbody' })
    body.append(el('div', { class: 'sectionrow' }, [el('h3', { text: title }), el('button', { class: 'quiet', type: 'button', 'aria-label': 'Chiudi', onclick: closeSheet }, '×')]))
    dialog.replaceChildren(body)
    build(body, closeSheet)
    if (!dialog.open) dialog.showModal()
  }
  function closeSheet() {
    if (!dialog?.open) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { dialog.close(); return }
    dialog.classList.add('closing')
    setTimeout(() => { dialog.close(); dialog.classList.remove('closing') }, 140)
  }
  controller.subscribe(() => { session.notice = ''; draw(); refreshLegacy() })
  refreshLegacy()
  draw()
  try { intro() } catch { /* l’archiviazione di sessione può essere disabilitata */ }
  function clearPurgedView() {
    if (dialog?.open) dialog.close()
    dialog?.replaceChildren()
    session.notice = ''
    draw()
  }
  return {
    refreshStatus,
    clearPurgedView,
    refreshLegacy,
    hasDraft: () => controller.pending || hasDraft(),
    offerUpdate(activate, label) { update = activate; updateLabel = label; refreshStatus() },
    updateNotice: fail
  }
}

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Buongiorno.'
  if (hour < 18) return 'Buon pomeriggio.'
  return 'Buonasera.'
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
function intro() {
  if (sessionStorage.getItem('signature-intro')) return
  sessionStorage.setItem('signature-intro', '1')
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const mark = svg('svg', { viewBox: '0 0 100 85', width: '75', 'aria-hidden': 'true' })
  mark.append(svg('path', { d: 'M8 15 L29 69 L50 31 L71 69 L92 15', fill: 'none', stroke: '#c6b28a', 'stroke-width': '1.5' }))
  const node = el('div', { class: 'intro' }, [mark, el('div', { class: 'signature', text: 'WEALTH OS · SIGNATURE EDITION' }), el('p', {}, ['Build wealth. Own your time.', el('br'), 'Define your future.'])])
  node.addEventListener('click', () => node.remove())
  document.body.append(node)
  setTimeout(() => node.remove(), 1400)
}
