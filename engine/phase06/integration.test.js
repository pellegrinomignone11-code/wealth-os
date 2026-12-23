import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoryStore } from '../persistence/memory.js'
import { createEngine } from '../application/engine.js'
import { seed, clock } from '../accounts/fixtures.js'
import { PHASE05 } from '../phase05/index.js'
import { PHASE06 } from './index.js'
import { forecastInput, normalize } from './input.js'
import { project } from './project.js'
import { readRows } from '../phase05/read.js'

async function open(phase = PHASE06) {
  const port = memoryStore({ extraStores: phase.stores })
  return { port, engine: createEngine(port, { accountsEnabled: true, phase03: phase, clock }) }
}

test('P06-Q02/S04 · canonical scenario receipt, version, ledger invariance, restore and non-downgrade', async () => {
  const { port, engine } = await open()
  await seed(engine, 'forecast-book', '100000')
  const before = await engine.accountsView()
  const ctx = await engine.context()
  const draft = { id: 'scenario-first', action: 'forecast.scenario', key: 'stress', expectedVersion: 0,
    value: { name: 'Stress', months: 3, basis: { bookId: ctx.activeBookId, revision: ctx.revision, generation: ctx.generation, date: clock().today },
      inputs: { from: '2026-06-02', to: '2026-09-02', income: '-20', funding: 'bank', flat: 'yes', essentialOnly: 'no' } } }
  const scope = { activeBookId: ctx.activeBookId, generation: ctx.generation }
  await assert.rejects(engine.dispatch(draft, ctx), { code: 'CONFIRMATION_SCOPE_REQUIRED' })
  const r = await engine.dispatch({ ...draft, scope }, ctx)
  assert.equal(r.version, 1)
  assert.equal((await engine.dispatch({ ...draft, scope }, ctx)).retry, true)
  await assert.rejects(engine.dispatch({ ...draft, id: 'version-clash', scope }, await engine.context()), { code: 'PLAN_VERSION_CONFLICT' })
  assert.deepEqual((await engine.accountsView()).cash, before.cash)
  assert.equal((await readRows(port)).events.length, before.throughSequence)
  const raw = await engine.exportBackup()
  const other = (await open()).engine
  const p = await other.previewRestore(raw)
  const candidate = await other.stageRestore({ raw, bookId: 'forecast-restored', expected: p.expected, confirmation: p.confirmation })
  await other.activate(candidate.bookId, p.expected, candidate.checksum)
  await other.verify()
  assert.equal(await other.exportBackup(), raw)
  await assert.rejects((await open(PHASE05)).engine.previewRestore(raw), { code: 'BACKUP_FROM_NEWER_RELEASE' })
})

test('P06-F04/F09 · recorded loan enters the projection once at its contractual date after Radar moves', async () => {
  const { engine, port } = await open()
  await seed(engine, 'forecast-loan', '1000000')
  const send = async cmd => {
    const ctx = await engine.context()
    return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx)
  }
  await send({ id:'synthetic-loan', action:'wealth.financing', financingId:'loan', expectedVersion:0,
    value:{ nature:'loan', label:'Prestito sintetico', assets:[] }, open:{ date:'2026-06-01', balance:'100000', equityId:'equity' },
    terms:{ from:'2026-06-01', firstDue:'2026-07-01', m:12, n:4, rate:'0', rateType:'fixed', payment:'25000', cost:'0' } })
  await send({ id:'synthetic-radar',action:'meta.put',kind:'recurrence',key:'rata',expectedVersion:0,contract:'lifecycle',
    value:{label:'Rata sintetica',kind:'bill',minor:'25000',estimate:false,schedule:{anchor:'2026-07-01',frequency:'monthly',interval:1},
      accountId:'bank',cardId:null,categoryId:null,state:'active',until:null,endedOn:null} })
  await send({id:'binding',action:'wealth.bind',financingId:'loan',expectedVersion:1,recurrenceId:'rata',from:'2026-07-01'})
  await send({id:'postponed',action:'plan.occurrence',recurrenceId:'rata',due:'2026-07-01',decision:'postpone',date:'2026-07-29',contract:'d77',
    confirmed:{obligation:'25000',covered:'0',version:1}})
  const raw = await engine.exportBackup()
  const input = forecastInput({ rows:await readRows(port),view:await engine.accountsView(),reserves:[],context:await engine.context(),date:clock().today })
  const { snapshot, events } = normalize(input,{ funding:'bank',flat:true })
  const forecast = project(snapshot,events,3)
  assert.deepEqual(forecast.days.map(d=>[d.date,d.entries.length]),[['2026-07-01',1],['2026-08-01',1],['2026-09-01',1]])
  assert.equal(forecast.closing.cash,925000n)
  assert.equal(forecast.closing.debt,25000n)
  assert.equal(forecast.opening.pn,forecast.closing.pn)
  assert.equal(await engine.exportBackup(),raw)
})

test('P06-F08 · two reserves cover a single commitment, with no second deduction or credit for future income', () => {
  const opening = { bookId:'reserves', generation:1, revision:1, date:'2026-06-02',
    accounts:[{id:'bank',cash:9000n}], assets:0n, debt:0n, reserved:10000n }
  const input = {
    opening, loans:new Map(), missing:[], accountIds:new Set(['bank']),
    reserveRows:['a','b'].map(id=>({id,accumulated:5000n,def:{recurrenceId:'bill'}})),
    pending:[{id:'bill',key:'bill|2026-07-01',recurrenceId:'bill',date:'2026-07-01',type:'expense',minor:6000n,account:'bank',label:'Scadenza'},
      {id:'salary',date:'2026-07-02',type:'income',minor:10000n,account:'bank',label:'Stipendio'}],
  }
  const { snapshot, events } = normalize(input,{ flat:true })
  const r = project(snapshot,events,3)
  assert.equal(r.opening.cash,9000n)
  assert.equal(r.opening.free,-1000n)
  const [pay] = r.days
  assert.deepEqual([pay.cash,pay.reserved,pay.free,pay.pn],[3000n,4000n,-1000n,3000n])
})

test('P06-F05/S02 · recalculated quarterly installments obey calendar and an explicit rate cap', () => {
  const opening = { date:'2026-06-02', accounts:[{id:'bank',cash:200000n}], assets:0n, debt:100000n,reserved:0n }
  const terms = { from:'2026-01-01', rate:0n, cap: 4000000n, floor: 0n }
  const dates = ['2026-07-01','2026-10-01','2027-01-01','2027-04-01']
  const pending = dates.map(date => ({ id:date,date,contractualDate:date,financing:'loan',
    account:'bank',type:'installment',minor:25000n,principal:25000n,interest:0n,cost:0n,label:'Rata' }))
  const input = { opening,pending,missing:[],reserveRows:[],accountIds:new Set(['bank']), loans:new Map([['loan',{
    balance:100000n, firstDue:dates[0], n:4, m:4, payment:25000n, versions:[terms],
  }]]) }
  const shock = rate => normalize(input,{flat:true,change:{id:'loan',date:'2026-06-30',rate,variable:true,principal:0n}})
  const high = shock(17000000n), capped = shock(4000000n)
  assert.deepEqual(high.events,capped.events)
  assert.deepEqual(high.events.map(e=>e.date),dates)
  assert.equal(high.events[0].interest,1000n)
  assert.equal(project(high.snapshot,high.events,12).closing.debt,0n)
})

test('P06-F03/F09 · the C4 net refund is one open obligation in the integrated calendar', async () => {
  const { engine, port } = await open()
  await seed(engine, 'forecast-leasing', '1000000')
  const send = async cmd => {
    const ctx = await engine.context()
    return engine.dispatch({ ...cmd, scope: { activeBookId: ctx.activeBookId, generation: ctx.generation } }, ctx)
  }
  await send({id:'interest-account',action:'wealth.setup',role:'interest',accountId:'p5-interest',label:'Interessi',openingDate:'2026-01-01'})
  await send({id:'lease',action:'wealth.financing',financingId:'lease',expectedVersion:0,value:{nature:'leasing',label:'Leasing',assets:[]},
    terms:{from:'2026-06-01',firstDue:'2026-06-01',m:12,n:4,rate:'0',rateType:'fixed',payment:'25000',cost:'0'}})
  await send({id:'lease-plan',action:'meta.put',kind:'recurrence',key:'lease-plan',expectedVersion:0,contract:'lifecycle',
    value:{label:'Canone',kind:'bill',minor:'25000',estimate:false,schedule:{anchor:'2026-06-01',frequency:'monthly',interval:1},
      accountId:'bank',cardId:null,categoryId:null,state:'active',until:null,endedOn:null}})
  await send({id:'lease-bind',action:'wealth.bind',financingId:'lease',expectedVersion:1,recurrenceId:'lease-plan',from:'2026-06-01'})
  await send({id:'lease-pay',action:'wealth.installment',financingId:'lease',expectedVersion:2,dueKey:'2026-06-01',date:'2026-06-01',
    principal:'0',interest:'25000',cost:'0',settlementId:'bank',occurrence:{confirmed:{obligation:'25000',covered:'0',version:1}}})
  await send({id:'lease-refund',action:'money.record',movement:{type:'refund',date:'2026-06-02',originalId:'lease-pay',accountId:'bank',categoryId:'p5-interest',minor:'5000',reason:'Rimborso'}})
  const raw = await engine.exportBackup()
  const input = forecastInput({rows:await readRows(port),view:await engine.accountsView(),reserves:[],context:await engine.context(),date:clock().today})
  const {snapshot,events} = normalize(input,{funding:'bank',flat:true})
  const r = project(snapshot,events,3)
  assert.equal(r.opening.cash,980000n)
  assert.deepEqual(r.days[0].entries.map(e=>[e.contractualDate,e.cash]),[['2026-06-01',-5000n]])
  assert.equal(r.days[0].cash,975000n)
  assert.equal(await engine.exportBackup(),raw)
})
