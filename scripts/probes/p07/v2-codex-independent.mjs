// Codex's independent V1 retest (27/12/2026), assertions and scenarios unchanged. Only the imports point to this tree
// instead of the hashed chunks of the V1 package. Expected: 13 PASS (8 and 9 were FAIL on a6029a6).
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createEngine} from '../../../engine/application/engine.js'
import {STORES as CORE} from '../../../engine/persistence/schema.js'
import {ACCOUNT_STORES as ACC} from '../../../engine/accounts/schema.js'
import {PHASE06} from '../../../engine/phase06/index.js'
import {openPhase03IndexedDB} from '../../../engine/persistence/indexed-db.js'
import '../../../engine/compat/rules-p06.js'
import {memoryStore} from '../../../engine/persistence/memory.js'
const all=[...new Set([...Object.keys(CORE),...Object.keys(ACC),...Object.keys(PHASE06.stores)])]
const dir=new URL('../../../engine/compat/corpus/p07/',import.meta.url).pathname
const manifest=JSON.parse(readFileSync(dir+'manifest.json','utf8'))
const sha=x=>createHash('sha256').update(x).digest('hex')
const raw=name=>{const f=readFileSync(dir+name,'utf8');const [key,ext]=name.split(/\.(archive|envelope)\.json/);const m=manifest.members.find(m=>m.name===key);assert.equal(sha(f),m[ext],name);return f}
const demo=raw('demo-phase06.archive.json'), env=raw('demo-phase06.envelope.json'), budget=raw('cap-p04-planning.archive.json')
const clock=()=>({today:'2026-12-27',timestamp:'2026-12-27T10:00:00.000Z'})
const make=(phase03=PHASE06,port=memoryStore({extraStores:PHASE06.stores}),opts={})=>({port,e:createEngine(port,{accountsEnabled:true,phase03,clock,...opts})})
const fail=(code)=>Object.assign(new Error(code),{code})
const code=async f=>{try{const r=await f();return {code:'OK',r}}catch(e){return {code:e.code??e.message}}}
const dump=t=>t.port.transaction(all,'readonly',async x=>JSON.stringify(await Promise.all(all.map(async k=>[k,await x.list(k)]))))
const stage=async(t,r,id)=>{let p=await t.e.previewRestore(r);let s=await t.e.stageRestore({bookId:id,raw:r,expected:p.expected,confirmation:p.confirmation});return {p,s}}
const restore=async(t,r,id='book')=>{let {p,s}=await stage(t,r,id);await t.e.activate(id,p.expected,s.checksum);return p}
const strict=(action,id=null)=>({...PHASE06,planner:async(meta,c,...rest)=>{if(c.action===action&&(!id||c.id===id))throw fail('RULE_CHANGED');return PHASE06.planner(meta,c,...rest)}})
const write=async(t,id='new-budget')=>{const c=await t.e.context();return t.e.dispatch({id,action:'plan.budget',month:'2027-01',expectedVersion:0,value:{total:'12345',lines:[],origin:'manual'},scope:{activeBookId:c.activeBookId,generation:c.generation}},c)}
let pass=0,failures=0
async function test(label,fn){try{let r=await fn();console.log('PASS',label,r??'');pass++}catch(e){console.log('FAIL',label,e.stack??e);failures++}}
await test('1 valid archive and envelope: same output, economics, no write on export',async()=>{
 const a=make(),b=make();await restore(a,demo);await restore(b,env);
 assert.deepEqual((await a.e.query()).totals,(await b.e.query()).totals)
 assert.deepEqual((await a.e.accountsView()).cash,(await b.e.accountsView()).cash)
 const before=await dump(a);let c=await a.e.prepareBackup();
 assert.deepEqual([c.kind,c.rules,c.raw],['backup','current',demo]);assert.equal(await dump(a),before);
 assert.equal(await b.e.exportArchive(),demo);assert.equal(await a.e.exportBackup(),env)
})
await test('2 changed historical occurrence claim: only diagnostic, no writes, refusal before staging',async()=>{
 const a=make(),dest=make();await restore(a,demo);await restore(dest,budget,'host');
 await a.port.transaction(['claims'],'readwrite',async tx=>{let c=(await tx.list('claims',['book'])).find(c=>c.type==='occurrence');assert.ok(c);await tx.put('claims',{...c,value:{...c.value,minor:'1'}})})
 const before=await dump(a),other=await dump(dest),c=await a.e.prepareBackup();
 assert.deepEqual([c.kind,c.reason],['diagnostic','ARCHIVE_PARITY_MISMATCH']);assert.equal((await code(()=>a.e.exportArchive())).code,'BACKUP_NOT_RECOVERABLE')
 assert.equal((await code(()=>dest.e.previewRestore(c.raw))).code,'ARCHIVE_PARITY_MISMATCH');
 assert.equal((await code(async()=>dest.e.stageRestore({raw:c.raw,bookId:'bad',expected:await dest.e.context(),confirmation:'0'.repeat(64)}))).code,'ARCHIVE_PARITY_MISMATCH')
 assert.equal(await dump(a),before);assert.equal(await dump(dest),other)
})
await test('3 prior D83 and reserve/refused archive fixtures reject atomically',async()=>{
 const t=make();await restore(t,budget);const before=await dump(t)
 for (const [file,expected] of [['refused-book_contract_incompatible','BOOK_CONTRACT_INCOMPATIBLE'],['refused-reserve_use_exceeds_expense','RESERVE_USE_EXCEEDS_EXPENSE'],['refused-archive_parity_mismatch','ARCHIVE_PARITY_MISMATCH']]){
   const c=await code(()=>t.e.previewRestore(raw(file+'.archive.json')));assert.equal(c.code,expected,file)
 }
 assert.equal(await dump(t),before)
})
await test('4 future stricter rule on existing demo: historical restore, unchanged bytes, barrier + guard',async()=>{
 const p=strict('wealth.income'),t=make(p);const r=await restore(t,demo)
 assert.equal(r.rules,'historical');assert.deepEqual((await t.e.context()).unverified,['book'])
 assert.equal(await t.e.exportArchive(),demo)
 assert.equal((await code(()=>write(t))).code,'BOOK_UNVERIFIED')
 assert.equal((await code(async()=>t.e.clearVerification(await t.e.context()))).code,'BOOK_VERIFICATION_REQUIRED')
 assert.equal((await p.guard(t.e,t.port)).state,'protected')
 assert.equal((await code(()=>write(t))).code,'BOOK_PROTECTED')
 let c=await t.e.prepareBackup();assert.equal(c.kind,'backup');assert.equal(c.rules,'historical')
})
await test('5 stricter rule, old envelope: historical recovery and same economic data',async()=>{
 const t=make(strict('wealth.income'));let r=await restore(t,env);assert.equal(r.rules,'historical');assert.equal(await t.e.exportArchive(),demo);
})
await test('6 scope D87 after switching books rejects old confirmation, no mutation',async()=>{
 const t=make();await restore(t,budget,'first');const old=await t.e.context()
 await restore(t,raw('cap-p06-scenario.archive.json'),'second')
 const before=await dump(t),c=await t.e.context()
 const r=await code(()=>t.e.dispatch({id:'stale',action:'plan.budget',month:'2027-01',expectedVersion:0,value:{total:'12345',lines:[],origin:'manual'},scope:{activeBookId:old.activeBookId,generation:old.generation}},c))
 assert.notEqual(r.code,'OK');assert.equal(await dump(t),before);return r.code
})
await test('7 strict requested, rejected option never falls back (synthetic IDB)',async()=>{
 let calls=[];const db={objectStoreNames:{contains:()=>true},close(){},transaction(stores,mode,options){calls.push({mode,options});throw new TypeError('Strict unavailable')}}
 const factory={open(){let req={};queueMicrotask(()=>{req.result=db;req.onsuccess()});return req}}
 const port=await openPhase03IndexedDB({factory,range:{},name:'fake',storage:null},PHASE06)
 await assert.rejects(port.transaction(['control'],'readwrite',()=>assert.fail('write executed')))
 assert.deepEqual(calls,[{mode:'readwrite',options:{durability:'strict'}}])
})
await test('8 historical p04-only book: clearing barrier without verified replay must not authorize write',async()=>{
 const later=strict('plan.budget','b5'),t=make(later);const r=await restore(t,budget)
 assert.equal(r.rules,'historical');assert.deepEqual((await t.e.context()).unverified,['book'])
 assert.equal((await code(()=>write(t))).code,'BOOK_UNVERIFIED')
 const failedVerify=await code(()=>t.e.verify('book'));assert.notEqual(failedVerify.code,'OK')
 const cleared=await code(async()=>t.e.clearVerification(await t.e.context()))
 const before=await dump(t),written=await code(()=>write(t))
 console.log('  Historical p04-only:',JSON.stringify({failedVerify:failedVerify.code,clear:cleared,write:written.code,mutated:before!==await dump(t),context:await t.e.context()}))
 assert.notEqual(written.code,'OK','unverified historical book was written before guard')
})
await test('9 a candidate staged under current rules, then resumed after a stricter rule: must still enter read-only',async()=>{
 const storage=memoryStore({extraStores:PHASE06.stores}),original=make(PHASE06,storage)
 const first=await stage(original,demo,'pre-existing')
 assert.equal(first.p.rules,'current')
 const later=make(strict('wealth.income'),storage)
 const second=await stage(later,demo,'pre-existing');assert.equal(second.p.rules,'historical');assert.equal(second.s.resumed,true)
 await later.e.activate('pre-existing',second.p.expected,second.s.checksum)
 const before=await dump(later),r=await code(()=>write(later))
 console.log('  Resume:',JSON.stringify({write:r.code,mutated:before!==await dump(later),context:await later.e.context()}))
 assert.notEqual(r.code,'OK','staged historical book writable before guard')
})
await test('10 normal guard on historical p04-only book still protects it',async()=>{
 const later=strict('plan.budget','b5'),t=make(later);await restore(t,budget)
 assert.equal((await later.guard(t.e,t.port)).state,'protected')
 const before=await dump(t);assert.equal((await code(()=>write(t))).code,'BOOK_PROTECTED')
 assert.equal(await dump(t),before)
})
await test('11 normal guard also protects resumed historical staging',async()=>{
 const storage=memoryStore({extraStores:PHASE06.stores}),original=make(PHASE06,storage)
 await stage(original,demo,'pre-existing');const p=strict('wealth.income'),later=make(p,storage)
 const {p:preview,s}=await stage(later,demo,'pre-existing');assert.equal(preview.rules,'historical')
 await later.e.activate('pre-existing',preview.expected,s.checksum)
 assert.equal((await p.guard(later.e,later.port)).state,'protected')
 const before=await dump(later);assert.equal((await code(()=>write(later))).code,'BOOK_PROTECTED')
 assert.equal(await dump(later),before)
})
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x)
await test('12 hostile archives with recomputed checksum refused atomically',async()=>{
 const t=make();await restore(t,budget,'active')
 const before=await dump(t)
 for(const [label,mutate] of [
  ['foreign-capability',env=>{env.payload.capabilities.push('unknown-cap-X')}],
  ['forged-claim',env=>{env.payload.claims.find(c=>c.type==='occurrence').value.minor='1'}],
  ['forged-totals',env=>{const k=Object.keys(env.payload.totals)[0];env.payload.totals[k]=(BigInt(env.payload.totals[k])+1n).toString()}]
 ]){
  const env=JSON.parse(demo);mutate(env);env.checksum=sha(canonical(env.payload));const r=await code(()=>t.e.previewRestore(canonical(env)))
  assert.notEqual(r.code,'OK',label);console.log('  '+label+': '+r.code);assert.equal(await dump(t),before)
 }
 assert.notEqual((await code(()=>t.e.previewRestore(demo.slice(0,-10)))).code,'OK')
 assert.equal(await dump(t),before)
})
await test('13 valid backup must not be delivered for a changed revision',async()=>{
 const storage=memoryStore({extraStores:PHASE06.stores})
 const other=make(PHASE06,storage);await restore(other,demo)
 let injected=false
 const t=make(PHASE06,storage,{digest:async x=>{if(!injected){injected=true;await write(other,'concurrent-budget')}return sha(x)}})
 assert.equal((await code(()=>t.e.prepareBackup())).code,'STALE_CONTEXT')
 assert.equal(injected,true)
 assert.equal((await other.e.context()).revision,2)
 const ready=await other.e.prepareBackup();assert.equal(ready.kind,'backup')
})
console.log(JSON.stringify({pass,failures})); if(failures)process.exitCode=1
