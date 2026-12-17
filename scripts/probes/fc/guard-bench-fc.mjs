// FC copy of Codex's guard-bench.mjs: the benchmark confirmation carries the D87 scope when the engine has it.
import {pathToFileURL} from 'node:url'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,sep,join} from 'node:path'
import {cpus} from 'node:os'
const root=resolve(process.argv[2])
const load=p=>import(pathToFileURL(root+'/engine/'+p))
const {encodeBackup}=await load('application/snapshot.js')
const {createEngine}=await load('application/engine.js')
const {memoryStore}=await load('persistence/memory.js')
const {PHASE03}=await load('phase03/index.js')
const {seed,send,command}=await load('accounts/fixtures.js')
const {chromium}=await import(pathToFileURL(join(root,'node_modules/playwright/index.mjs')))
const SCOPED=(await import('node:fs')).readFileSync(root+'/engine/application/engine.js','utf8').includes("'BOOK_CHANGED'")
const t='2026-07-10', clock=()=>({today:t,timestamp:t+'T10:00:00.000Z'})
const e=createEngine(memoryStore({extraStores:PHASE03.stores}),{accountsEnabled:true,phase03:PHASE03,clock})
await seed(e,'bench','1000000000')
const sendS=async c=>{const x=await e.context();return e.dispatch({...c,...(SCOPED?{scope:{activeBookId:x.activeBookId,generation:x.generation}}:{})},x)}
await sendS(command('bench-category','account',{account:{id:'food',class:'expense',currency:'EUR',label:'Food',openingDate:'2000-01-01',monetary:false}}))
await sendS(command('bench-rec','meta.put',{kind:'recurrence',contract:'lifecycle',key:'dues',expectedVersion:0,value:{label:'Bill',kind:'bill',minor:'10000',schedule:{anchor:t,frequency:'monthly',interval:1},state:'active',until:null,endedOn:null,accountId:'bank',cardId:null,categoryId:'food',estimate:false}}))
await sendS(command('bench-due','plan.occurrence',{recurrenceId:'dues',due:t,decision:'confirm',contract:'d77',confirmed:{obligation:'10000',covered:'0',version:1},movement:{type:'expense',date:t,minor:'10000',accountId:'bank',categoryId:'food',reason:'Synthetic benchmark'}}))
const base=JSON.parse(await e.exportBackup()).payload
let backup
const s=createServer(async(req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname
 if(p==='/')return res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><title>QA benchmark</title>')
 if(p==='/backup')return res.end(backup)
 const file=resolve(root,'.'+p)
 if(!file.startsWith(root+sep)||!p.endsWith('.js'))return res.writeHead(404).end()
 try{const data=await readFile(file);res.writeHead(200,{'content-type':'text/javascript'}).end(data)}catch{res.writeHead(404).end()}
})
await new Promise(r=>s.listen(0,'127.0.0.1',r))
let browser
try {
 browser=await chromium.launch()
 console.log(JSON.stringify({node:process.version,browser:browser.version(),cpu:cpus()[0]?.model,platform:process.platform,metric:'guardBook native IndexedDB after reopening, 5 samples'}))
 const page=await browser.newPage()
 await page.goto('http://127.0.0.1:'+s.address().port)
 for(const n of [100,1000,10000]){
   const log=[...base.log]
   for(let i=0;i<n;i++)log.push({command:command('expense-'+i,'money.record',{movement:{type:'expense',date:t,minor:'1250',accountId:'bank',categoryId:'food',reason:'Synthetic benchmark'}}),clock:clock()})
   backup=await encodeBackup({...base,log},undefined,PHASE03)
   const result=await page.evaluate(async n=>{
     const {openPhase03IndexedDB}=await import('/engine/persistence/indexed-db.js')
     const {createEngine}=await import('/engine/application/engine.js')
     const {PHASE03}=await import('/engine/phase03/index.js')
     const {guardBook}=await import('/engine/phase03/guard.js')
     const raw=await fetch('/backup').then(r=>r.text())
     const name='guard-'+n
     const make=port=>createEngine(port,{accountsEnabled:true,phase03:PHASE03})
     let p=await openPhase03IndexedDB({name},PHASE03), e=make(p)
     const preview=await e.previewRestore(raw)
     const stage=await e.stageRestore({raw,bookId:'benchmark',expected:preview.expected,confirmation:preview.confirmation})
     await e.activate(stage.bookId,preview.expected,stage.checksum)
     p.close()
     const ms=[]
     for(let i=0;i<5;i++){
       p=await openPhase03IndexedDB({name},PHASE03)
       const t=performance.now()
       const status=await guardBook(make(p),p)
       ms.push(+(performance.now()-t).toFixed(1))
       if(!status.verified)throw Error(JSON.stringify(status))
       p.close()
     }
     return {n,bytes:raw.length,ms}
   },n)
   console.log(JSON.stringify(result))
 }
} finally {await browser?.close();s.closeAllConnections();await new Promise(r=>s.close(r))}
