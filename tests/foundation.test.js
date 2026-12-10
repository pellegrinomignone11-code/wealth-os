import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { createDefaultState } from '../js/schema/fields.js'
import { decimalToScaled } from '../js/money/cents.js'
import { formatDays, formatMoney, formatMonths, formatPercent, parseDecimalInput } from '../js/format/format.js'
import { netWorthCents } from '../js/finance/networth.js'
import { fixedCents, marginCents, monthActual, plannedCents, spendingCapCents } from '../js/finance/budget.js'
import { amortize } from '../js/finance/amortization.js'
import { projectGrowth } from '../js/finance/compound.js'
import { essentialCents, financialRunway, totalRunwayDays } from '../js/finance/freedom.js'
import { propertyFlows } from '../js/finance/property.js'
import { formatGoalPercent, fundsExceedCash } from '../js/finance/goals.js'
import { stressLiquidity } from '../js/finance/stress.js'
import { addTransaction, recordSnapshot } from '../js/finance/ledger.js'
import { migrateRaw } from '../js/migrate/migrate.js'
import { boot } from '../js/persist/boot.js'
import { commitImport, parseBackup, prepareExport, purgeAll, resetRecoverable, transactionsToCsv, undoReset } from '../js/persist/backup.js'
import { MANAGED_KEYS } from '../js/persist/keys.js'
import { createMemoryStorage } from '../js/persist/storage.js'
import { createController } from '../js/persist/controller.js'
import { decryptJson, encryptJson, VAULT_STATUS } from '../js/security/vault.js'

test('i default non condividono gli array', () => {
  const a = createDefaultState()
  const b = createDefaultState()
  a.transactions.push({ id: 'x' })
  a.history.push({ date: '2026-01-01' })
  assert.equal(b.transactions.length, 0)
  assert.equal(b.history.length, 0)
  assert.notEqual(a.transactions, b.transactions)
})

test('scala decimale senza il binario di 19,99 e 7,8', () => {
  assert.equal(decimalToScaled(19.99, 2), 1999)
  assert.equal(decimalToScaled(7.8, 2), 780)
  assert.equal(decimalToScaled(0.29, 2), 29)
  assert.equal(decimalToScaled(0.1, 2), 10)
  assert.equal(decimalToScaled(1.005, 2), 101)
  assert.equal(decimalToScaled(12000, 2), 1_200_000)
})

test('formati: euro compatti, movimenti, tassi e mesi', () => {
  assert.equal(formatMoney(3_000_000), '30.000 €')
  assert.equal(formatMoney(3_000_050), '30.000,50 €')
  assert.equal(formatMoney(1250), '12,50 €')
  assert.equal(formatMoney(3_000_000, 'full'), '30.000,00 €')
  assert.equal(formatPercent(780), '7,80%')
  assert.equal(formatPercent(800), '8,00%')
  assert.equal(formatMonths(25), '25 mesi')
  assert.equal(formatMonths(1), '1 mese')
  assert.equal(formatMonths(Infinity), 'Non calcolabile')
  assert.equal(formatDays(1), '1 giorno')
  assert.equal(parseDecimalInput('7,80', 2), 780)
  assert.equal(parseDecimalInput('12,50', 2), 1250)
  assert.equal(parseDecimalInput('-1', 2), null)
})

test('patrimonio netto esclude il leasing', () => {
  const s = createDefaultState()
  s.cash = 100_000
  s.invest = 200_000
  s.house = 300_000
  s.mortgage = 400_000
  s.loan = 50_000
  s.lease = 999_999
  assert.equal(netWorthCents(s), 150_000)
})

test('budget: tetto spese diverso dal piano', () => {
  const s = createDefaultState()
  s.income = 100_000
  s.mortgagePay = 10_000
  s.loanPay = 20_000
  s.leasePay = 5_000
  s.living = 15_000
  s.extra = 5_000
  s.repay = 8_000
  s.carSave = 7_000
  s.pac = 3_000
  assert.equal(fixedCents(s), 35_000)
  assert.equal(plannedCents(s), 73_000)
  assert.equal(marginCents(s), 27_000)
  assert.equal(spendingCapCents(s), 63_000)
})

test('un movimento non modifica la liquidità', () => {
  const s = createDefaultState()
  s.cash = 100_000
  const next = addTransaction(s, { id: '1', date: '2026-04-02', type: 'Spesa', cat: 'Svago', amountCents: 1500, note: '' })
  assert.equal(next.cash, 100_000)
  assert.equal(netWorthCents(next), netWorthCents(s))
  const actual = monthActual(next.transactions, '2026-04')
  assert.equal(actual.expenseCents, 1500)
  const transfer = addTransaction(next, { id: '2', date: '2026-04-03', type: 'Trasferimento', cat: 'Altro', amountCents: 500, note: '' })
  assert.equal(monthActual(transfer.transactions, '2026-04').expenseCents, 1500)
  assert.equal(monthActual(transfer.transactions, '2026-04').incomeCents, 0)
})

test('ammortamento: tasso zero, rata insufficiente, caso noto', () => {
  assert.deepEqual(amortize({ balanceCents: 0, rateHundredths: 500, paymentCents: 100 }), {
    ok: true, feasible: true, reason: 'settled', months: 0, interestCents: 0, totalPaidCents: 0, assumption: 'constant-rate'
  })
  const zero = amortize({ balanceCents: 100_000, rateHundredths: 0, paymentCents: 10_000 })
  assert.equal(zero.months, 10)
  assert.equal(zero.interestCents, 0)
  const blocked = amortize({ balanceCents: 100_000, rateHundredths: 1200, paymentCents: 100 })
  assert.equal(blocked.feasible, false)
  assert.equal(blocked.reason, 'payment')
  const known = amortize({ balanceCents: 100_000, rateHundredths: 1200, paymentCents: 50_000 })
  assert.equal(known.feasible, true)
  assert.equal(known.months, 3)
  assert.equal(known.interestCents, 1525)
  assert.equal(amortize({ balanceCents: -1, rateHundredths: 0, paymentCents: 1 }).ok, false)
})

test('interesse composto 5.000 al 5% per 30 anni', () => {
  const g = projectGrowth({ initialCents: 500_000, monthlyCents: 0, annualPercentHundredths: 500, years: 30 })
  assert.equal(g.finalCents, 2_160_971)
  assert.equal(g.growthCents, g.finalCents - 500_000)
})

test('freedom clock usa tutta la liquidità e non i fondi vincolati', () => {
  const s = createDefaultState()
  s.cash = 365_242
  s.living = 100_000
  s.emergency = 50_000
  const days = totalRunwayDays(s.cash, essentialCents(s))
  const expected = 365242 / 100000 * 365.2425 / 12
  assert.ok(Math.abs(days - expected) < 1e-6)
  const runway = financialRunway(s)
  assert.equal(runway.freeDays, null)
  assert.equal(runway.freeModelReady, false)
  assert.equal(runway.model, 'total-liquidity-v1')
  s.living = 0
  assert.equal(financialRunway(s).totalDays, null)
})

test('immobile e stress non mutano lo stato', () => {
  const s = createDefaultState()
  s.rent = 100_000
  s.vacancy = 1
  s.tax = 2100
  s.propertyCost = 120_000
  s.mortgagePay = 40_000
  s.newHousing = 0
  const flow = propertyFlows(s)
  assert.equal(flow.grossCents, 1_100_000)
  assert.equal(flow.taxCents, 231_000)
  assert.equal(s.rent, 100_000)
  const shock = stressLiquidity(50_000, 80_000, 10_000)
  assert.equal(shock.afterCents, -30_000)
  assert.equal(shock.runwayMonths, 0)
})

test('percentuale obiettivo: 0,5% non diventa 1%', () => {
  assert.equal(formatGoalPercent(500_000, 100_000_000), '0,5%')
  assert.equal(formatGoalPercent(5_000_000, 100_000_000), '5%')
  const s = createDefaultState()
  s.cash = 100
  s.emergency = 80
  s.carFund = 30
  assert.equal(fundsExceedCash(s), true)
})

test('snapshot non riscrive le date già presenti', () => {
  const s = createDefaultState()
  s.history = [{ date: '2024-01-31', netCents: 10 }]
  s.cash = 500
  const next = recordSnapshot(s, '2026-05-02')
  assert.deepEqual(next.history[0], { date: '2024-01-31', netCents: 10 })
  assert.equal(next.history[1].date, '2026-05-02')
  assert.equal(next.history[1].netCents, netWorthCents(s))
})

test('migrazione v0 ripetibile e v1 idempotente', () => {
  const raw = JSON.stringify({
    cash: 19.99,
    loanRate: 7.8,
    tax: 21,
    vacancy: 1,
    light: false,
    transactions: [{ id: 'a', date: '2026-01-15', type: 'Spesa', cat: 'Svago', amount: 12.5, note: '<script>' }],
    history: [{ date: '2025-12-31', net: 10.4 }],
    signature: { goal: 400, unit: 'giorni', letter: 'ciao', mirror: true, journal: [], reports: [] }
  })
  const first = migrateRaw(raw)
  const second = migrateRaw(JSON.stringify(first.state))
  assert.equal(first.state.cash, 1999)
  assert.equal(first.state.loanRate, 780)
  assert.equal(first.state.tax, 2100)
  assert.equal(first.state.transactions[0].amountCents, 1250)
  assert.equal(first.state.transactions[0].date, '2026-01-15')
  assert.equal(first.state.history[0].date, '2025-12-31')
  assert.equal(first.state.history[0].netCents, 1040)
  assert.equal(second.state.cash, 1999)
  assert.equal(second.state.loanRate, 780)
  assert.deepEqual(second.state.transactions, first.state.transactions)
})

test('JSON corrotto e forme invalide non producono uno stato', () => {
  for (const raw of ['not-json', 'null', '[]', '1', '{"transactions":{}}', '{"schemaVersion":1,"cash":"nope"}', '{"schemaVersion":2}']) {
    assert.throws(() => migrateRaw(raw))
  }
})

test('boot non sovrascrive il JSON illeggibile', () => {
  const storage = createMemoryStorage()
  storage.setItem('wealth-os-v1', '{rotto')
  const booted = boot(storage)
  assert.equal(booted.status, 'corrupt')
  assert.equal(storage.getItem('wealth-os-v1'), '{rotto')
})

test('boot migra il legacy e lo conserva', () => {
  const storage = createMemoryStorage()
  const legacy = JSON.stringify({ cash: 10, transactions: [], history: [] })
  storage.setItem('wealth-os', legacy)
  const booted = boot(storage)
  assert.equal(booted.status, 'ready')
  assert.equal(booted.state.cash, 1000)
  assert.equal(storage.getItem('wealth-os'), legacy)
  assert.equal(storage.getItem('wealth-os-premigration'), legacy)
  assert.equal(boot(storage).state.cash, 1000)
})

test('import invalido non scrive; import valido fa snapshot', () => {
  const storage = createMemoryStorage()
  const initial = createDefaultState()
  initial.cash = 5000
  storage.setItem('wealth-os-v1', JSON.stringify(initial))
  assert.throws(() => parseBackup('nope'))
  assert.equal(storage.getItem('wealth-os-safety'), null)
  const incoming = parseBackup(JSON.stringify({ ...createDefaultState(), cash: 8000 }))
  const written = commitImport(storage, storage.getItem('wealth-os-v1'), incoming.state)
  assert.equal(written.ok, true)
  assert.ok(storage.getItem('wealth-os-safety').includes('5000'))
  assert.equal(JSON.parse(storage.getItem('wealth-os-v1')).cash, 8000)
})

test('reset annullabile e purge senza residui', () => {
  const storage = createMemoryStorage()
  const initial = createDefaultState()
  initial.cash = 4242
  const raw = JSON.stringify(initial)
  storage.setItem('wealth-os-v1', raw)
  storage.setItem('wealth-os', '{"cash":1}')
  storage.setItem('wealth-os-premigration', '{"cash":1}')
  const reset = resetRecoverable(storage, raw)
  assert.equal(reset.ok, true)
  assert.equal(JSON.parse(storage.getItem('wealth-os-v1')).cash, createDefaultState().cash)
  const undone = undoReset(storage)
  assert.equal(undone.ok, true)
  assert.equal(undone.state.cash, 4242)
  const purged = purgeAll(storage)
  assert.equal(purged.ok, true)
  for (const key of MANAGED_KEYS) assert.equal(storage.getItem(key), null)
  assert.equal(storage.length, 0)
})

test('quota: il reset non cancella se lo snapshot non entra', () => {
  const sample = JSON.stringify(createDefaultState())
  const storage = createMemoryStorage(sample.length + 20)
  storage.setItem('wealth-os-v1', sample)
  const reset = resetRecoverable(storage, sample)
  assert.equal(reset.ok, false)
  assert.equal(reset.quota, true)
  assert.equal(storage.getItem('wealth-os-v1'), sample)
  assert.equal(storage.getItem('wealth-os-recovery'), null)
})

test('CSV neutro alle formule', () => {
  const csv = transactionsToCsv([{ date: '2026-01-01', type: 'Spesa', cat: 'Altro', amountCents: 100, note: '=cmd' }])
  assert.match(csv, /"'=cmd"/)
})

test('export ricorda l’istante ma non è un secondo archivio', () => {
  const state = createDefaultState()
  const exp = prepareExport(state, '2026-05-01T10:00:00.000Z')
  assert.equal(exp.state.meta.lastExportAt, '2026-05-01T10:00:00.000Z')
  assert.equal(state.meta.lastExportAt, null)
})

test('vault isolato: roundtrip e passphrase errata', async () => {
  assert.equal(VAULT_STATUS, 'inactive')
  const secret = { cash: 1234 }
  const payload = await encryptJson(secret, 'corretta-frase', 1000)
  assert.equal(typeof payload.data, 'string')
  assert.deepEqual(await decryptJson(payload, 'corretta-frase'), secret)
  await assert.rejects(() => decryptJson(payload, 'sbagliata'))
})

test('date locali in fusi diversi', () => {
  const script = new URL('./dates-check.mjs', import.meta.url)
  for (const tz of ['Europe/Rome', 'UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/New_York']) {
    const run = spawnSync(process.execPath, [script.pathname], { env: { ...process.env, TZ: tz }, encoding: 'utf8' })
    assert.equal(run.status, 0, `${tz}\n${run.stdout}\n${run.stderr}`)
  }
})

test('il controller non scrive uno stato invalido', () => {
  const storage = createMemoryStorage()
  const state = createDefaultState()
  const controller = createController(storage, { status: 'ready', state, corruptRaw: null, corruptKey: null })
  const bad = createDefaultState()
  bad.cash = 1.5
  const rejected = controller.save(bad)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.reason, 'invalid')
  assert.equal(storage.getItem('wealth-os-v1'), null)
  assert.equal(controller.state.cash, 0)
  const saved = controller.save({ ...state, cash: 100 })
  assert.equal(saved.ok, true)
  assert.equal(JSON.parse(storage.getItem('wealth-os-v1')).cash, 100)
})
