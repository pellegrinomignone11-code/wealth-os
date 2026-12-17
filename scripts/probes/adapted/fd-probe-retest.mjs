import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
// Adapted for Phase 03 Structural Hardening: the only change to the original probe is the bound() wrapper,
// which adds the recurrence lifecycle contract and the D68 conditions the app shows (engine/phase03/qa/bound.js).
// Expectations are unchanged unless a line below says otherwise (// SH adapted: …).
const { bound } = await import(new URL('../../../engine/phase03/qa/bound.js', import.meta.url))
const root = process.argv[2]
const I = await import(pathToFileURL(root + '/engine/phase03/insights.js'))
const R = await import(pathToFileURL(root + '/engine/phase03/radar.js'))
const line = (date, minor) => ({id:date, rootId:date, date, month:date.slice(0,7), minor, class:'expense', groupId:'spesa', categoryId:'spesa'})
const today='2026-07-10'
const past={kind:'month',value:'2026-04'}
const cov=declaration=>({coverage:I.coverage({today,firstData:'2026-04-15',declaration})})
const fixture=[line('2026-04-15',2500n)]
assert.equal(I.overview([],past,today).saving,null)
assert.equal(I.overview(fixture,past,today).coverage.complete,false)
assert.equal(I.overview([],{kind:'month',value:'2026-05'},today,cov({since:'2026-04-01',until:null,gaps:[]})).saving,0n)
assert.equal(I.projection(fixture,today).sufficient,false)
const exclusions=I.coverage({today,declaration:{since:'2026-01-01',until:null,gaps:[{from:'2026-04-10',to:'2026-04-12'}]}})
assert.equal(exclusions.month('2026-04').confirmedDays,27)
const closed=I.coverage({today,closed:['2026-04'],incomplete:new Map([['2026-04',1240n]])})
assert.equal(closed.month('2026-04').status,'incomplete')
assert.equal(R.forecast(null, [], '2026-02-01', 30).status,'unknown')
assert.equal(R.forecast(-1000n, [], '2026-02-01', 30).status,'current')
const recovered=R.forecast(-1000n,[{date:'2026-02-02',sign:1n,amount:1500n}], '2026-02-01',30)
assert.equal(recovered.recovery.date,'2026-02-02')
assert.equal(R.forecast(1000n,[{date:'2026-02-02',sign:-1n,amount:1500n}], '2026-02-01',30).status,'future')
console.log('PASS FG-01 / FG-03: assenza, zero confermato, esclusione, differenza aperta; ignoto, iniziale, futuro, recupero')
const mod = file => import(pathToFileURL(root + '/engine/' + file))
const { createEngine } = await mod('application/engine.js')
const { memoryStore } = await mod('persistence/memory.js')
const { command, seed, send } = await mod('accounts/fixtures.js')
const { PHASE03 } = await mod('phase03/index.js')
const port = memoryStore({extraStores:PHASE03.stores})
const e = bound(createEngine(port,{accountsEnabled:true,phase03:PHASE03,clock:()=>({today:'2026-07-10', timestamp:'2026-07-10T10:00:00.000Z'})}), port)
await seed(e,'independent','50000')
for (const [id,cls] of [['subs','expense'],['salary','income']]) await send(e,command('cat-'+id,'account',{account:{id,class:cls,label:id,currency:'EUR',openingDate:'2000-01-01',monetary:false}}))
await send(e,command('rec-a','meta.put',{kind:'recurrence',key:'netflix',expectedVersion:0,value:{label:'Netflix',kind:'subscription',minor:'1299',estimate:false,schedule:{anchor:'2026-01-31',frequency:'monthly',interval:1},accountId:'bank',cardId:null,categoryId:'subs',until:null,state:'active',endedOn:null}}))
await send(e,command('salary-event','money.record',{movement:{type:'income',date:'2026-07-03',minor:'30000',accountId:'bank',categoryId:'salary',reason:'Stipendio sintetico'}}))

const exec=(id,fields)=>send(e,command(id,'plan.occurrence',{contract:'d77',recurrenceId:'netflix',...fields}))
await assert.rejects(exec('bad-link',{due:'2026-07-31',decision:'link',eventId:'salary-event'}),{code:'OCCURRENCE_LINK_DIRECTION'})
await exec('early',{due:'2026-08-31',decision:'confirm',difference:'final',movement:{type:'expense',date:'2026-07-07',minor:'1599',accountId:'bank',categoryId:'subs',reason:'Pagamento sintetico anticipato'}})
const early = await port.transaction(['control','claims','journal'],'readonly',async tx => {
  const b = (await tx.get('control','active')).activeBookId
  return { claim:(await tx.get('claims',[b,'occurrence','netflix:2026-08-31'])).value, ledger:await tx.get('journal',[b,'early'],'eventId') }
})
assert.equal(early.ledger.date,'2026-07-07')
const r={id:'netflix',kind:'subscription',minor:'1299',state:'active',schedule:{anchor:'2026-01-31',frequency:'monthly',interval:1}}
const view=R.occurrenceView(r,'2026-08-31',today,{'2026-08-31':early.claim})
assert.equal(view.date,'2026-08-31')
assert.equal(view.paidOn,'2026-07-07')
console.log('PASS FG-02 / FG-04 originali: link direzione rifiutato, scadenza agosto e pagamento luglio distinti')
// --- Final Differential retest: the same scenarios as Codex's probe-retest.mjs, with the corrected expectations ---
const wrong={state:'linked',eventId:'salary-event',minor:'1'}
const integrity=R.associationState(r,wrong,new Map([['salary-event',{kind:'income',date:'2026-03-15',net:0n,account:true}]]))
const decisions={netflix:{'2026-03-31':{...wrong,integrity},'2026-06-30':{...wrong,integrity}}}
assert.equal(R.calendar([r],today,30,decisions).some(i=>i.due==='2026-06-30'&&i.amount===1299n),true)
assert.equal(R.calendar([r],today,30,decisions).some(i=>i.due==='2026-03-31'&&i.amount===1299n),true)
const suspended={...r,state:'suspended'}
assert.equal(R.calendar([suspended],today,30,decisions).some(i=>i.due==='2026-06-30'),true)
assert.equal(R.calendar([{...r,state:'ended',endedOn:'2026-07-01'}],today,30,decisions).some(i=>i.due==='2026-03-31'),true)
console.log('PASS D77: scadenze da verificare restano nel forecast oltre 62 giorni, con ricorrenza sospesa o terminata')
const overlap={since:'2026-04-01',until:null,gaps:[{from:'2026-04-10',to:'2026-04-15'},{from:'2026-04-12',to:'2026-04-14'}]}
await send(e,command('coverage-overlap','meta.put',{kind:'coverage',key:'book',expectedVersion:0,value:overlap}))
assert.equal(I.coverage({today,declaration:overlap}).month('2026-04').confirmedDays,24)
await e.verify()
console.log('PASS D76: esclusioni sovrapposte unite; aprile 24 giorni coperti; replay della dichiarazione esistente invariato')
const {liquidityBreakdown}=await mod('experimental/card-matching.js')
const cash=[{id:'bank',booked:'-5000',committed:'0',profile:{terms:{access:'available'}},overdraft:null}]
const source=liquidityBreakdown({cash,contracts:[],holds:[]})
assert.equal(source.availablePrudential,'0')
const start=R.startingLiquidity(source.availablePrudential,cash)
assert.equal(start,'-5000')
assert.equal(R.forecast(BigInt(start),[],today,30).status,'current')
console.log('PASS D78 composition Radar/Home: conto a −50 €, Home prudenziale 0 invariata, Radar parte da −50 € → deficit attuale')
await exec('p1',{due:'2026-07-31',decision:'confirm',difference:'partial',movement:{type:'expense',date:'2026-07-07',minor:'500',accountId:'bank',categoryId:'subs',reason:'Parte sintetica'}})
await exec('p2',{due:'2026-07-31',decision:'confirm',difference:'partial',movement:{type:'expense',date:'2026-07-08',minor:'300',accountId:'bank',categoryId:'subs',reason:'Parte sintetica'}})
await send(e,command('rp1','money.reverse',{originalId:'p1',date:'2026-07-10',reason:'Storno sintetico'}))
const completing={due:'2026-07-31',decision:'confirm',movement:{type:'expense',date:'2026-07-10',minor:'999',accountId:'bank',categoryId:'subs',reason:'Saldo sintetico'}}
let previous=await e.exportBackup()
await assert.rejects(exec('p4',{...completing,movement:{...completing.movement,minor:'499'}}),{code:'OCCURRENCE_AMOUNT_DIFFERS'})
assert.equal(await e.exportBackup(),previous)
await exec('p3',completing)
await exec('p3',completing)
const done=await port.transaction(['control','claims'],'readonly',async tx=>(await tx.get('claims',[(await tx.get('control','active')).activeBookId,'occurrence','netflix:2026-07-31'])).value)
assert.deepEqual([done.state,done.minor],['confirmed','1299'])
await e.verify()
console.log('PASS D77 dopo storno di uno fra più parziali: netto ricalcolato nella transazione; 4,99 € rifiutato senza mutazioni, 9,99 € accettato, retry idempotente, replay verificato')
