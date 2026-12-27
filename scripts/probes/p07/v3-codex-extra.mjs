// The checks 14–17 of the independent verification V2 by Codex (v2-extra.mjs), with its assertions unchanged: only the
// imports point to the sources instead of the names of one bundle. Checks 18–21 (safety archive, guided recovery) run
// on native IndexedDB in app/p07.v2.test.mjs, where the two findings V2-01 and V2-02 are reproduced.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash, pbkdf2Sync, createDecipheriv, createCipheriv, randomBytes } from 'node:crypto'
import { createEngine } from '../../../engine/application/engine.js'
import { STORES as CORE } from '../../../engine/persistence/schema.js'
import { ACCOUNT_STORES as ACC } from '../../../engine/accounts/schema.js'
import { PHASE06 } from '../../../engine/phase06/index.js'
import { memoryStore } from '../../../engine/persistence/memory.js'
import * as vaultModule from '../../../engine/compat/vault.js'
import { exportForRelease } from '../../../engine/compat/legacy-export.js'
import '../../../engine/compat/rules-p06.js'
const vault = { seal: vaultModule.sealBackup, open: vaultModule.openVault, isVault: vaultModule.isVault }
const dir=new URL('../../../engine/compat/corpus/p07/', import.meta.url).pathname
const manifest=JSON.parse(readFileSync(dir+'manifest.json','utf8'))
const sha=x=>createHash('sha256').update(x).digest('hex')
const raw=name=>{const f=readFileSync(dir+name+'.archive.json','utf8');assert.equal(sha(f),manifest.members.find(m=>m.name===name).archive);return f}
const budget=raw('cap-p04-planning'),demo=raw('demo-phase06'),p06=raw('cap-p06-scenario')
const all=[...new Set([...Object.keys(CORE),...Object.keys(ACC),...Object.keys(PHASE06.stores)])]
const clock=()=>({today:'2026-12-27',timestamp:'2026-12-27T10:00:00.000Z'})
const memory=()=>memoryStore({extraStores:PHASE06.stores})
const engine=(port=memory(),ext=PHASE06)=>createEngine(port,{accountsEnabled:true,phase03:ext,clock})
const code=async f=>{try{return {code:'OK',r:await f()}}catch(e){return {code:e.code??e.message}}}
const dump=port=>port.transaction(all,'readonly',async x=>JSON.stringify(await Promise.all(all.map(async k=>[k,await x.list(k)]))))
async function stage(e,raw,id='book'){let p=await e.previewRestore(raw);return {p,s:await e.stageRestore({bookId:id,raw,expected:p.expected,confirmation:p.confirmation})}}
async function restore(e,raw,id='book'){let {p,s}=await stage(e,raw,id);await e.activate(id,p.expected,s.checksum);return p}
const budgetWrite=async(e,id='new-budget')=>{let c=await e.context();return e.dispatch({id,action:'plan.budget',month:'2027-01',expectedVersion:0,value:{total:'12345',lines:[],origin:'manual'},scope:{activeBookId:c.activeBookId,generation:c.generation}},c)}
const fail=(code,extra={})=>Object.assign(new Error(code),{code,...extra})
const stricter={...PHASE06,planner:async(meta,c,...rest)=>{if(c.action==='plan.budget' && c.id==='b5')throw fail('RULE_CHANGED');return PHASE06.planner(meta,c,...rest)}}
let pass=0,failures=0
async function test(label,fn){try{await fn();console.log('PASS',label);pass++}catch(e){console.log('FAIL',label,e.stack??e);failures++}}
await test('14 direct activation of candidate staged by previous engine: barrier, positive replay then permitted',async()=>{
 const p=memory(), first=engine(p); const {s}=await stage(first,budget);
 const later=engine(p,stricter); await later.activate('book',await later.context(),s.checksum)
 assert.equal((await code(()=>budgetWrite(later))).code,'BOOK_UNVERIFIED')
 assert.equal((await code(async()=>later.clearVerification(await later.context()))).code,'BOOK_VERIFICATION_REQUIRED')
 assert.equal(await later.exportArchive(),budget)
 const current=engine(p);await current.verify();await current.clearVerification(await current.context());assert.equal((await code(()=>budgetWrite(current))).code,'OK')
})
const password='Sole sintetico - città - 27'
const aad=header=>Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(header).sort().map(k=>[k,header[k]]))))
const split=sealed=>{const {data,...header}=JSON.parse(sealed);let bytes=Buffer.from(data,'base64');return {header,body:bytes.subarray(0,-16),tag:bytes.subarray(-16)}}
await test('15 official vault output decrypts with independent Node crypto, fresh salt and IV',async()=>{
 const [v,v2]=await Promise.all([vault.seal(demo,password),vault.seal(demo,password)])
 assert.ok(vault.isVault(v));assert.ok(!v.includes(password));assert.ok(!v.includes(JSON.parse(demo).payload.lineageId))
 const {header,body,tag}=split(v),h2=split(v2).header
 assert.equal(header.iterations,600000);assert.equal(header.cipher,'AES-GCM-256');assert.equal(header.kdf,'PBKDF2-SHA-256')
 assert.notEqual(header.salt,h2.salt);assert.notEqual(header.iv,h2.iv)
 const salt=Buffer.from(header.salt,'base64'),iv=Buffer.from(header.iv,'base64')
 assert.equal(salt.length,16);assert.equal(iv.length,12);assert.equal(tag.length,16)
 const key=pbkdf2Sync(password.normalize('NFC'),salt,header.iterations,32,'sha256')
 const decipher=createDecipheriv('aes-256-gcm',key,iv,{authTagLength:16});decipher.setAAD(aad(header));decipher.setAuthTag(tag)
 assert.equal(Buffer.concat([decipher.update(body),decipher.final()]).toString('utf8'),demo)
 const opened=await vault.open(v,password.normalize('NFD'));assert.equal(opened,demo)
 const target=engine();await restore(target,opened);assert.equal(await target.exportArchive(),demo)
})
await test('16 independently generated authenticated ciphertext opens; wrong password and tampering refused before restore',async()=>{
 const salt=randomBytes(16),iv=randomBytes(12),header={cipher:'AES-GCM-256',format:'wealth-os.encrypted-backup',formatVersion:1,iterations:600000,iv:iv.toString('base64'),kdf:'PBKDF2-SHA-256',salt:salt.toString('base64')}
 const key=pbkdf2Sync(password.normalize('NFC'),salt,header.iterations,32,'sha256')
 const cipher=createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});cipher.setAAD(aad(header))
 const data=Buffer.concat([cipher.update(Buffer.from(budget)),cipher.final(),cipher.getAuthTag()]).toString('base64')
 const {cipher:kind,...rest}=header, sealed=JSON.stringify({cipher:kind,data,...rest})
 assert.equal(await vault.open(sealed,password),budget)
 const targetPort=memory(),target=engine(targetPort);await restore(target,demo);const before=await dump(targetPort)
 const cases=[{data:(data[0]==='A'?'B':'A')+data.slice(1)},{iterations:600001},{iterations:1},{iterations:5000001},{formatVersion:2},{iv:randomBytes(12).toString('base64')},{salt:randomBytes(16).toString('base64')},{data:data.slice(0,-8)}]
 for(const change of cases){assert.notEqual((await code(async()=>target.previewRestore(await vault.open(JSON.stringify({...JSON.parse(sealed),...change}),password)))).code,'OK');assert.equal(await dump(targetPort),before)}
 assert.equal((await code(()=>vault.open(sealed,password+'!'))).code,'VAULT_OPEN_FAILED')
 assert.equal((await code(()=>vault.seal(budget,'short'))).code,'PASSPHRASE_TOO_SHORT')
 assert.equal((await code(()=>target.previewRestore(sealed))).code==='OK',false)
 assert.equal(await dump(targetPort),before)
})
await test('17 legacy export full or explicit refusal, roundtrip exact',async()=>{
 for(const r of [budget,p06,demo]){
  const file=await exportForRelease(r,'r83571c1');const e=engine();await restore(e,file);assert.equal(await e.exportArchive(),r)
  const old=await code(()=>exportForRelease(r,'r245bf7e'));assert.equal(old.code,'LEGACY_EXPORT_LOSSY')
 }
})
console.log(JSON.stringify({pass,failures}));if(failures)process.exitCode=1
