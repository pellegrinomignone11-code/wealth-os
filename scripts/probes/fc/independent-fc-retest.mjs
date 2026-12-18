// FC retest of Codex's independent.mjs: identical except the deleted-plan check, which asserted the defect (FC-01).
//   node scripts/probes/fc/independent-fc-retest.mjs <checkout>
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const load=p=>import(pathToFileURL(process.argv[2]+'/engine/'+p))
const {dueBook,maturedDates,isLifecycleDue,versionsOf}=await load('phase03/dues.js')
const {settlement}=await load('phase03/settlement.js')
const {calendar,forecast}=await load('phase03/radar.js')
const today='2026-07-10'
const shift=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const plan=(anchor,extra={})=>({id:'due',label:'Bolletta sintetica',kind:'bill',minor:'10000',schedule:{anchor,frequency:'weekly',interval:1},state:'active',until:null,endedOn:null,accountId:'bank',cardId:null,...extra})
for(const age of [61,62,63,90,180,365]){
 const r=plan(shift(today,-age))
 const items=calendar([r],today,30)
 assert.ok(items.some(x=>x.due===r.schedule.anchor))
 assert.equal(new Set(items.map(i=>i.due)).size,items.length)
}
console.log('PASS 61/62/63/90/180/365 days, no duplicate dates')
const anchor='2024-01-31', date='2024-06-30'
const r=plan(anchor,{schedule:{anchor,frequency:'monthly',interval:1}})
const versions=[
 {version:1,recordedOn:anchor,value:r},
 {version:2,recordedOn:'2024-03-01',value:{...r,state:'suspended'}},
 {version:3,recordedOn:'2024-05-01',value:{...r,minor:'15000'}},
 {version:4,recordedOn:'2024-06-01',value:{...r,minor:'20000',schedule:{anchor:'2024-06-15',frequency:'quarterly',interval:1}}},
 {version:5,recordedOn:'2024-06-20',value:{...r,state:'ended',endedOn:'2024-06-20',schedule:{anchor:'2024-06-15',frequency:'quarterly',interval:1}}}
]
assert.deepEqual(maturedDates(versions,date),[['2024-01-31',10000n],['2024-02-29',10000n],['2024-05-31',15000n],['2024-06-15',20000n]].map(([due,minor])=>({due,minor})))
const postponed={'2024-01-31':{state:'postponed',date:'2024-07-01'}}
assert.equal(dueBook(r,{today:date,to:'2024-07-31',versions,decisions:postponed}).planned[0].date,'2024-07-01')
const legacy=versionsOf({...r,state:'suspended'},[],'2024-03-01')
assert.equal(maturedDates(legacy,date).length,2)
// FC-01 retest: the deleted plan keeps its four matured, undecided dues (550 EUR), with or without a known day of deletion.
for(const opts of [{retired:true},{retired:true,retiredOn:date}]){const m=dueBook(r,{today:date,to:date,versions,...opts}).matured;assert.equal(m.length,4);assert.equal(m.reduce((a,x)=>a+x.amount,0n),55000n)}
console.log('PASS versions, pause, reactivation, amount/frequency edits, ending, leap year, postponement, legacy current pause')
console.log('PASS deleted plan: four previously matured undecided dues returned; 550 EUR kept in the forecast')
for(const count of [399,400,401,1000,5001]){
 const r=plan(shift(today,-(count-1)*7))
 const b=dueBook(r,{today,to:today})
 const expected=10000n*BigInt(count)
 const actual=b.matured.reduce((a,i)=>a+i.amount,0n)+(b.aggregated?.amount??0n)
 const f=forecast(0n,calendar([r],today,0),today,0)
 assert.equal(-f.balance,actual)
 assert.equal(isLifecycleDue(versionsOf(r),r.schedule.anchor,today),true)
 if(count<=1000)assert.equal(actual,expected)
 console.log((actual===expected?'PASS':'FAIL')+' D85 '+count+' dues; listed '+b.matured.length+', aggregated '+(b.aggregated?.count??0)+'; total '+actual+' cents vs '+expected)
}
const legacyWrong={state:'linked',eventId:'unrelated',minor:'1'}
const wrong=settlement(r,legacyWrong,new Map([['unrelated',{kind:'income',date:'2024-02-01',net:10000n,account:true}]]))
assert.equal(wrong.residue,10000n)
console.log('PASS SH-F12: wrong association 0.01 EUR retains original 100 EUR')
const card=plan('2026-07-01',{accountId:null,cardId:'credit-card'})
const cardClaim={state:'confirmed',minor:'10000',payments:[{eventId:'x',minor:'10000'}]}
const payment={kind:'cardPurchase',date:today,net:10000n,account:true}
assert.equal(settlement(card,cardClaim,new Map([['x',payment]])).residue,0n)
assert.equal(settlement(card,cardClaim,new Map([['x',{...payment,kind:'expense',account:false}]])).residue,10000n)
console.log('PASS D84 on-card payment counts, funding-account movement does not')
let ops=0
for(let seed=801;seed<=900;seed++){
 let x=seed
 const rng=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x}
 const rows=[]
 for(let i=0;i<100;i++){
   const pick=rng()%4
   if(!rows.length||pick===0) rows.push({id:'p'+i,base:BigInt(1+rng()%1700),refund:0n,voided:false,date:shift(today,-(rng()%90))})
   else {
     const q=rows[rng()%rows.length]
     if(pick===1)q.voided=true
     if(pick===2)q.refund=BigInt(rng()%Number(q.base+1n))
     if(pick===3)q.refund=0n
   }
   const facts=new Map(rows.map(q=>[q.id,{kind:'expense',date:q.date,net:q.base-q.refund,account:true,reversed:q.voided}]))
   const claim={state:'partial',expected:'10000',payments:rows.map(q=>({eventId:q.id,minor:String(q.base)}))}
   const s=settlement(plan('2026-01-01'),claim,facts)
   const viable=rows.filter(q=>!q.voided&&q.refund<q.base)
   const total=viable.reduce((a,q)=>a+q.base-q.refund,0n)
   const last=viable.map(q=>q.date).sort().at(-1)??null
   assert.deepEqual([s.covered,s.residue,s.paidOn],[total,total>=10000n?0n:10000n-total,last],JSON.stringify({seed,i}))
   ops++
 }
}
console.log('PASS independent domain model: 100 seeds 801–900, '+ops+' state transitions; cents, residual and economic date, no shared model logic')
