import { openAccountsIndexedDB } from '../../engine/persistence/indexed-db.js'
import { createEngine } from '../../engine/application/engine.js'
import { canonical, sha256 } from '../../engine/application/canonical.js'
import { decodeBackup, encodeBackup } from '../../engine/application/snapshot.js'
import { reconciliationToken } from '../../engine/accounts/commands.js'
import { accountsDataset, clock, command, credit, date, instrument, movement, openAccount, seed } from '../../engine/accounts/fixtures.js'

const all = ['quick', 'full', 'stress']
const full = ['full', 'stress']
const stress = ['stress']
const expense = (id, minor, fields = {}) => movement(id, 'expense', { accountId:'bank', categoryId:'expense', minor, ...fields })
const pay = (id, minor) => movement(id, 'settlement', { contractId:'credit', minor })
const reverse = (id, originalId) => command(id, 'money.reverse', { originalId, date, reason:'Storno sintetico' })
const close = command('close-card', 'card.contractState', { contractId:'credit', state:'closed' })
const cash = async e => (await e.query()).totals.cash
const contract = async e => (await e.accountsView()).contracts.find(row => row.id === 'credit')
const send = async (q, e, cmd) => { q.tick(); return e.dispatch(cmd, await e.context()) }
const engine = (q, port, time = clock) => createEngine({
  transaction(stores, mode, action) {
    q.tick()
    return port.transaction(stores, mode, async tx => {
      q.tick()
      const value = await action(tx)
      q.tick()
      return value
    })
  }
}, { accountsEnabled: true, clock:time })
const fresh = async (q, callback, openingMinor) => {
  const name = q.database()
  const port = await openAccountsIndexedDB({ name })
  try {
    const e = engine(q,port)
    await seed(e,'sample-accounts',openingMinor)
    return await callback(e,name,port)
  } finally { port.close() }
}
async function replay(q,e) {
  q.equal('Proiezione uguale al replay', (await e.query()).totals, (await e.verify()).totals)
}
async function restore(e, raw, bookId) {
  const p = await e.previewRestore(raw)
  const staged = await e.stageRestore({ raw, bookId, expected:p.expected, confirmation:p.confirmation })
  await e.activate(bookId,p.expected,staged.checksum)
  return staged
}
function workerRequest(controller, data) {
  return new Promise((resolve,reject) => {
    const pipe = new MessageChannel()
    const timer = setTimeout(() => { pipe.port1.close(); reject(new Error('QA_WORKER_RESPONSE_TIMEOUT')) }, 3000)
    pipe.port1.onmessage = event => {
      clearTimeout(timer)
      pipe.port1.close()
      resolve(event.data)
    }
    controller.postMessage(data,[pipe.port2])
  })
}
async function buildCheck(q, { info, controller, mode, commit }) {
  q.equal('Commit in worker e shell', info.commit, commit)
  q.equal('Worker controllante attivo', navigator.serviceWorker.controller === controller && controller.state === 'activated', true)
  q.equal('Identificativo build', info.buildId, commit + '/' + info.serviceWorker)
  q.equal('Modalità rilevata', mode, navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser')
  const files = await workerRequest(controller, 'qa-asset-manifest')
  q.equal('SHA-256 del manifest', await sha256(canonical(files)), info.assetManifestSha256)
  q.equal('Cache dichiarata presente', (await caches.keys()).includes(info.serviceWorker), true)
  const cache = await caches.open(info.serviceWorker)
  for (const [path, expected] of Object.entries(files)) {
    q.tick()
    const cached = await cache.match(path)
    q.equal('Asset locale ' + path, Boolean(cached?.ok && !cached.redirected), true)
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await cached.arrayBuffer()))]
      .map(value => value.toString(16).padStart(2,'0')).join('')
    q.equal('Fingerprint ' + path, hash, expected)
  }
  const install = await (await cache.match(new URL('manifest.webmanifest',location.href))).json()
  q.equal('Manifest installabile', [install.scope, install.start_url, install.display], ['./','./','standalone'])
  const font = await document.fonts.load('300 16px Manrope')
  q.equal('Font locale caricato', font.some(face => face.status === 'loaded'), true)
  q.equal('Texture incluse', Object.keys(files).filter(path => path.endsWith('.webp')).length, 3)
  return { files: Object.keys(files).length, airplaneMode: 'NOT RUN' }
}
const accounts = q => fresh(q, async e => {
  q.equal('Saldo apertura', await cash(e),'10000')
  await send(q,e,movement('income','income',{ accountId:'bank', categoryId:'income', minor:'2001' }))
  await send(q,e,expense('expense','1001'))
  await send(q,e,movement('transfer','transfer',{ accountId:'bank', to:'saving', minor:'1200', feeMinor:'21', feeAccountId:'expense' }))
  await send(q,e,openAccount('wallet','cash','0'))
  await send(q,e,command('archive','account.state',{ accountId:'wallet', state:'archived' }))
  await q.rejects('Conto archiviato', () => send(q,e,expense('blocked','1',{ accountId:'wallet' })),'ACCOUNT_NOT_AVAILABLE')
  q.equal('Cassa dopo entrata, spesa e commissione', await cash(e),'10979')
  q.equal('Trasferimento non duplica liquidità', (await e.accountsView()).cash.find(row => row.id === 'saving').booked,'1200')
  await replay(q,e)
})
const cards = q => fresh(q, async e => {
  for (const [id,funding] of [['debit','bank'],['prepaid','prepaid']]) {
    await send(q,e,command('contract-' + id,'card.contract',{ contract:{ id, label:id, type:id, funding, liability:null,
      limitMinor:null }, openingMinor:'0' }))
    await send(q,e,command('card-' + id,'card.add',{ instrument:instrument(id + '-card',id) }))
  }
  await credit(e)
  await send(q,e,movement('topup','transfer',{ accountId:'bank', to:'prepaid', minor:'1000' }))
  await send(q,e,expense('debit-expense','300',{ cardId:'debit-card' }))
  await send(q,e,expense('prepaid-expense','400',{ cardId:'prepaid-card' }))
  await send(q,e,expense('credit-expense','2000',{ cardId:'credit-card' }))
  await send(q,e,pay('pay1','500'))
  await send(q,e,pay('pay2','1500'))
  await send(q,e,movement('refund','refund',{ originalId:'credit-expense', minor:'300',categoryId:'expense' }))
  await send(q,e,reverse('undo-debit','debit-expense'))
  const totals = (await e.query()).totals
  q.equal('Credito carta separato dalla cassa', [(await contract(e)).credit,totals.cash],['300','7600'])
  q.equal('Prepagata con un solo saldo', (await e.accountsView()).cash.find(row => row.id === 'prepaid').booked,'600')
  q.equal('Spesa e rimborsi non duplicati', totals.expenses,'2100')
  await replay(q,e)
})
const holds = q => fresh(q, async (e,name,port) => {
  await credit(e)
  await send(q,e,command('pending','hold.create',{
    cardId:'credit-card', minor:'700', expiresAt:'2026-06-02T11:00:00.000Z'
  }))
  q.equal('Preautorizzazione senza spesa',[(await contract(e)).committed,(await e.query()).totals.expenses],['700','0'])
  await send(q,e,expense('capture','300',{ cardId:'credit-card',holdId:'pending' }))
  q.equal('Cattura parziale',[(await contract(e)).committed,(await contract(e)).due],['400','300'])
  const late = engine(q,port,() => ({ ...clock(),timestamp:'2026-06-02T11:00:00.000Z' }))
  q.equal('Scadenza esatta della riserva', (await late.accountsView()).holds[0].effectiveState,'expired')
  await q.rejects('Cattura tardiva richiede conferma', () => send(q,late,
    expense('late','200',{ cardId:'credit-card',holdId:'pending' })),'HOLD_CONFIRMATION_REQUIRED')
  await send(q,late,command('release','hold.release',{ holdId:'pending' }))
  await send(q,late,command('replace','card.replace',{ cardId:'credit-card',instrument:instrument('new-card','credit','physical') }))
  q.equal('Carta precedente e sostitutiva',(await late.accountsView()).cards.map(card => card.state).sort(),['active','replaced'])
  await send(q,late,command('switch','card.funding',{ contractId:'credit',funding:'saving' }))
  q.equal('Conto nuovo e debito storico invariato',[(await contract(late)).funding,(await contract(late)).due],['saving','300'])
  await replay(q,late)
})
const lifecycle = q => fresh(q, async e => {
  await send(q,e,command('terms','account.terms',{
    accountId:'bank',terms:{ access:'available',overdraftMinor:'2000',fee:'0',verifiedOn:date,source:'Scheda sintetica' }
  }))
  await send(q,e,expense('overdrawn','11000'))
  let bank = (await e.accountsView()).cash.find(row => row.id === 'bank')
  q.equal('Fido distinto da saldo proprio',[bank.booked,bank.estimatedAvailable,bank.accessibleOwn],['-1000','1000','0'])
  q.equal('Zero distinto da dato mancante',[bank.profile.terms.fee,bank.profile.terms.transferFee ?? null],['0',null])
  await send(q,e,command('save-archive','account.state',{ accountId:'saving',state:'archived' }))
  await send(q,e,command('save-reopen','account.state',{ accountId:'saving',state:'active' }))
  bank = (await e.accountsView()).cash.find(row => row.id === 'saving')
  q.equal('Conto riattivato',bank.profile.state,'active')
  await q.rejects('Identificativo bancario troppo lungo', () => send(q,e,{ ...openAccount('invalid'),lastFour:'12345' }),
    'INVALID_PARTIAL_IDENTIFIER')
  await q.rejects('Metadato riservato', () => send(q,e,expense('sensitive','1',{ reason:'CVV: test' })),'SENSITIVE_TEXT')
})
const cardRecovery = (q,options) => fresh(q, async e => {
  q.equal('Apertura dello scenario con 500 €', await cash(e),'50000')
  await credit(e)
  await send(q,e,expense('purchase','2000',{ cardId:'credit-card' }))
  await send(q,e,pay('paid','2000'))
  await send(q,e,close)
  await send(q,e,reverse('reversed','paid'))
  const restored = await contract(e)
  q.equal('Contratto chiuso e da regolarizzare', [restored.due,restored.state,restored.operationalState],['2000','closed','closed-unsettled'])
  await q.rejects('Acquisto vietato', () => send(q,e,expense('forbidden','1',{ cardId:'credit-card' })),'CARD_NOT_AVAILABLE')
  await q.rejects('Preautorizzazione vietata', () => send(q,e,command('hold','hold.create',{
    cardId:'credit-card', minor:'100', expiresAt:'2026-06-03T10:00:00.000Z' })),'CARD_NOT_AVAILABLE')
  await send(q,e,pay('part1','700'))
  q.equal('Debito residuo 13 €', (await contract(e)).due,'1300')
  await send(q,e,pay('part2','1300'))
  q.equal('Debito azzerato e saldo finale 480 €', [(await contract(e)).due,await cash(e)],['0','48000'])
  await replay(q,e)
  if (options.profile !== 'quick') {
    const backup = await e.exportBackup()
    await restore(e,backup,'recovered-card')
    q.equal('Backup dopo ripristino', (await e.exportBackup()) === backup,true)
    await replay(q,e)
  }
}, '50000')
const reconciliation = q => fresh(q, async e => {
  const observe = () => e.previewReconciliation({ accountId:'bank', date, minor:'9000', source:'Estratto sintetico', kind:'statement-eod' })
  const decision = (id,p) => command(id,'reconcile.record',{ observation:p.observation,evidence:p.evidence,decision:'adjusted',
    effectiveDate:date,equityId:'equity',reason:'Verifica sintetica' })
  const confirm = (id,p) => {
    q.tick()
    const cmd = decision(id,p)
    return e.dispatch(cmd,p.expected,reconciliationToken(p.expected,cmd))
  }
  const first = await observe()
  q.equal('Discrepanza iniziale',first.evidence.delta,'-1000')
  await confirm('first',first)
  await send(q,e,command('undo','reconcile.reverse',{ reconciliationId:'first', date, reason:'Verifica ripetuta' }))
  const second = await observe()
  q.equal('Discrepanza ricalcolata alla stessa data',[second.evidence.delta,second.evidence.throughDate],['-1000',date])
  await q.rejects('Anteprima obsoleta',() => confirm('obsolete',first),'STALE_CONTEXT')
  q.equal('Nuova versione', (await confirm('second',second)).observationVersion,2)
  q.equal('Retry', (await confirm('second',second)).retry,true)
  const history = (await e.accountsView()).reconciliations
  q.equal('Rettifica, storno, nuova rettifica',history.map(r => r.decision),['adjusted','reversed','adjusted'])
  q.equal('Rettifica patrimoniale, spese invariate',[(await e.query()).totals.expenses, await cash(e)],['0','9000'])
  await replay(q,e)
})
const financial = q => fresh(q, async e => {
  const e0 = await e.context()
  await q.rejects('Centesimi canonici',() => send(q,e,expense('bad','1.01')),'INVALID_INTEGER')
  q.equal('Nessuna variazione al rifiuto',await e.context(),e0)
  await send(q,e,{ ...expense('later','101'),movement:{ ...expense('later','101').movement,date:'2026-06-02' } })
  const verified = await decodeBackup(await e.exportBackup())
  const ids = new Set(verified.compiled.accounts.map(row => row.id))
  for (const row of verified.compiled.events) {
    q.equal('Quadratura ' + row.id, row.postings.reduce((sum,p) => sum + BigInt(p.minor),0n).toString(),'0')
    q.equal('Riferimenti ' + row.id,row.postings.every(p => ids.has(p.accountId)),true)
  }
  q.equal('Saldo storico', (await e.accountsView({ through:date })).cash.find(row => row.id === 'bank').booked,'10000')
  q.equal('Saldo corrente', await cash(e),'9899')
  await replay(q,e)
})
const reopen = q => fresh(q, async (e,name,port) => {
  await send(q,e,expense('persist','123'))
  const before = await e.context()
  port.close()
  const other = await openAccountsIndexedDB({ name })
  try {
    const second = engine(q,other)
    q.equal('Contesto dopo riapertura IndexedDB',await second.context(),before)
    q.equal('Persistenza in connessione nuova',await cash(second),'9877')
    await replay(q,second)
  } finally { other.close() }
})
const native = q => fresh(q, async (e,name,port) => {
  const another = await openAccountsIndexedDB({ name })
  try {
    const other = engine(q,another)
    const before = await e.context()
    const cmds = [expense('a','200'),expense('b','200')]
    const attempts = await Promise.allSettled([e.dispatch(cmds[0],before),other.dispatch(cmds[1],before)])
    const accepted = attempts.findIndex(result => result.status === 'fulfilled')
    q.equal('Due connessioni, una scrittura', attempts.map(row => row.status).sort(),['fulfilled','rejected'])
    q.equal('Scrittura obsoleta',attempts[1-accepted].reason.code,'STALE_CONTEXT')
    q.equal('Retry su seconda connessione',(await other.dispatch(cmds[accepted],before)).retry,true)
    for (const [name,code] of [['AbortError','ABORTED'],['QuotaExceededError','QUOTA']]) {
      const faulty = createEngine({ transaction: (names,mode,action) => port.transaction(names,mode,tx => action({
        ...tx, put:async (...args) => {
          await tx.put(...args)
          if (args[0] === 'control') throw new DOMException('Synthetic fault',name)
        }
      })) }, { accountsEnabled:true, clock })
      const ctx = await e.context()
      await q.rejects('Fault injection ' + name, () => faulty.dispatch(expense('fault','100'),ctx),code)
      q.equal('Abort non modifica la revisione',await other.context(),ctx)
      q.equal('Abort non modifica cassa',await cash(other),'9800')
    }
    const raw = await e.exportBackup()
    const stale = await e.context()
    await restore(other,raw,'new-generation')
    await q.rejects('Cambio generazione',() => e.dispatch(expense('stale','1'),stale),'STALE_CONTEXT')
    await replay(q,e)
  } finally { another.close() }
})
const recovery = q => fresh(q, async (e,name,port) => {
  const raw = await e.exportBackup()
  const envelope = JSON.parse(raw)
  await q.rejects('JSON troncato',() => e.previewRestore(raw.slice(0,-5)),'INVALID_JSON')
  await q.rejects('Checksum errato', () => e.previewRestore(canonical({ ...envelope,checksum:'0'.repeat(64) })),'CHECKSUM_MISMATCH')
  await q.rejects('Versione incompatibile', () => e.previewRestore(canonical({ ...envelope,backupVersion:999 })),'INCOMPATIBLE_BACKUP')
  const invalid = structuredClone(envelope.payload)
  invalid.log.push(invalid.log[0])
  const semantic = await encodeBackup(invalid)
  await q.rejects('Checksum valido, comando duplicato', () => e.previewRestore(semantic),'DUPLICATE_COMMAND')
  const before = await e.context()
  const p = await e.previewRestore(raw)
  q.equal('Anteprima senza scritture',await e.context(),before)
  const faulty = createEngine({ transaction:(names,mode,action) => port.transaction(names,mode,tx => action({
    ...tx, add:async (...args) => {
      await tx.add(...args)
      if (args[0] === 'books') throw new DOMException('Synthetic restore abort','AbortError')
    }
  })) },{ accountsEnabled:true,clock })
  await q.rejects('Abort staging',() => faulty.stageRestore({ raw, bookId:'aborted', expected:p.expected, confirmation:p.confirmation }),'ABORTED')
  q.equal('Nessun candidato parziale',(await e.catalog()).books.length,1)
  await restore(e,raw,'restored')
  q.equal('Due libri conservati',(await e.catalog()).books.length,2)
  q.equal('Backup ricostruito', (await e.exportBackup()) === raw,true)
  await replay(q,e)
  const purge = await e.beginPurge(await e.context(),'PURGE','synthetic-purge')
  await e.continuePurge(purge.purge,purge.generation)
  port.close()
  const reopened = await openAccountsIndexedDB({ name })
  try {
    const other = engine(q,reopened)
    q.equal('Cancellazione incompleta rilevata',(await other.context()).purge,purge.purge)
    while (!(await other.continuePurge(purge.purge,purge.generation)).complete) q.tick()
    q.equal('Cancellazione ripresa e completata',(await other.catalog()).books.length,0)
  } finally { reopened.close() }
})
const adversarial = async q => {
  for (const seedValue of [7,42,1709,65537]) await fresh(q, async e => {
    let seed = seedValue
    let expected = 10000n
    const trace = []
    const next = max => {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      return (seed >>> 0) % max
    }
    try {
      await credit(e)
      await send(q,e,expense('card-charge','2000',{ cardId:'credit-card' }))
      await send(q,e,pay('card-pay','2000'))
      expected -= 2000n
      await send(q,e,close)
      await send(q,e,reverse('card-storno','card-pay'))
      expected += 2000n
      await send(q,e,movement('refund','refund',{ originalId:'card-charge', categoryId:'expense',minor:'100' }))
      for (let step=0; step<80; step++) {
        q.tick()
        const amount = BigInt(1 + next(99))
        const type = next(5)
        const id = 'random-' + step
        let draft
        if (type === 0) draft = expense(id,String(amount))
        else if (type === 1) draft = movement(id,'income',{ accountId:'bank',categoryId:'income',minor:String(amount) })
        else if (type === 2) draft = movement(id,'transfer',{ accountId:'bank',to:'saving',minor:String(amount) })
        else if (type === 3) draft = expense(id,'1.01')
        else draft = command(id,'hold.create',{ cardId:'credit-card', minor:'1', expiresAt:'2026-06-03T10:00:00.000Z' })
        trace.push(draft)
        const context = await e.context()
        if (type >= 3) {
          await q.rejects('Input respinto ' + id, () => e.dispatch(draft,context),type === 3 ? 'INVALID_INTEGER' : 'CARD_NOT_AVAILABLE')
          q.equal('Revisione intatta ' + id, (await e.context()).revision,context.revision)
        } else {
          await e.dispatch(draft,context)
          expected += type === 0 ? -amount : type === 1 ? amount : 0n
          q.equal('Retry ' + id,(await e.dispatch(draft,context)).retry,true)
        }
        q.equal('Modello di cassa indipendente ' + id,await cash(e),String(expected))
      }
      const p = await e.previewReconciliation({ accountId:'bank', date, minor:'0',kind:'statement-eod',source:'Estratto sintetico' })
      const cmd = command('review','reconcile.record',{ observation:p.observation,evidence:p.evidence,decision:'review',effectiveDate:date,equityId:'equity',reason:'' })
      await e.dispatch(cmd,p.expected,reconciliationToken(p.expected,cmd))
      q.equal('Verifica aperta non altera la cassa',await cash(e),String(expected))
      await replay(q,e)
    } catch (error) {
      q.evidence({ seed:seedValue, steps:trace, setup:'Carta chiusa: spesa, pagamento, storno, rimborso; seed fisso' })
      throw error
    }
  })
}
async function benchmark(q, { size, repetitions }) {
  const samples = []
  const longTasks = []
  const monitor = globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')
    ? new PerformanceObserver(list => { for (const entry of list.getEntries()) longTasks.push(entry.duration) }) : null
  monitor?.observe({entryTypes:['longtask']})
  try {
    for (let index=0; index<repetitions; index++) {
      const port = await openAccountsIndexedDB({ name:q.database() })
      const time = () => ({ today:'2037-01-02',timestamp:'2037-01-02T10:00:00.000Z' })
      const e = engine(q,port,time)
      const row = {}
      const timed = async (label, action) => {
        q.tick()
        q.progress(`${index+1}/${repetitions} · ${label}`)
        const start = performance.now()
        const result = await action()
        row[label] = Math.round(performance.now()-start)
        return result
      }
      const usage = async () => {
        try { return (await navigator.storage?.estimate?.())?.usage ?? null } catch { return null }
      }
      try {
        const before = await usage()
        const raw = await timed('encodeMs', () => encodeBackup(accountsDataset(size)))
        await timed('verifyBackupMs',() => decodeBackup(raw))
        const p = await timed('previewMs', () => e.previewRestore(raw))
        const staged = await timed('stageMs', () => e.stageRestore({ raw,bookId:'bench', expected:p.expected,confirmation:p.confirmation }))
        await timed('activateMs',() => e.activate('bench',p.expected,staged.checksum))
        await timed('asOfMs',() => e.accountsView({ through:'2035-01-01' }))
        await timed('commitMs',() => send(q,e,movement('last','expense',{
          accountId:'bank-0',categoryId:'expense',minor:'1',date:time().today
        })))
        const verified = await timed('replayMs',() => e.verify())
        q.equal('Numero di eventi dopo replay',verified.events,size+1)
        await timed('backupMs',() => e.exportBackup())
        const stagedUsage = await usage()
        row.estimatedBytes = before === null || stagedUsage === null ? null : stagedUsage - before
        await timed('purgeMs', async () => {
          const purge = await e.beginPurge(await e.context(),'PURGE','bench-purge')
          while (!(await e.continuePurge(purge.purge,purge.generation)).complete) q.tick()
        })
        samples.push(row)
        q.evidence({ size, repetitions:samples.length, samples })
      } finally { port.close() }
    }
  } finally { monitor?.disconnect() }
  return { size, repetitions:samples.length, samples,
    longTaskCount:monitor ? longTasks.length : null, maxLongTaskMs:monitor ? Math.max(0,...longTasks) : null }
}
export function suite(env) {
  const entries = [
    ['A-J01',1,'Build, cache, manifest, Manrope e texture','browser-asset',all,(q) => buildCheck(q,env)],
    ['A02',1,'Schema IndexedDB e formato backup','native-indexeddb',all,q => fresh(q,async (e,name) => {
      q.equal('Dataset aperto', (await e.context()).datasetVersion,env.info.dataset)
      q.equal('Versione del backup',JSON.parse(await e.exportBackup()).backupVersion,env.info.backup)
      const version = await new Promise((resolve,reject) => {
        const request = indexedDB.open(name)
        request.onsuccess = () => { const db = request.result; resolve(db.version); db.close() }
        request.onerror = () => reject(new Error('QA_SCHEMA_UNREADABLE'))
      })
      q.equal('Versione nativa IndexedDB',version,env.info.database)
    })],
    ['B01',3,'Conti, trasferimenti e commissioni','native-indexeddb',all,accounts],
    ['B02',3,'Fido, condizioni, riattivazione e metadati','native-indexeddb',full,lifecycle],
    ['C01',4,'Debito, credito e prepagata','native-indexeddb',full,cards],
    ['C02',4,'Riserva carta, cattura parziale, scadenza e sostituzione','native-indexeddb',full,holds],
    ['D16',7,'Regolarizzazione della carta chiusa','native-indexeddb',all,cardRecovery],
    ['D17',8,'Riapertura della verifica saldo','native-indexeddb',all,reconciliation],
    ['F01',5,'Quadratura, riferimenti, precisione e saldi storici','native-indexeddb',all,financial],
    ['G01',2,'Persistenza dopo riapertura IndexedDB','native-indexeddb',all,reopen],
    ['G02',11,'Connessioni indipendenti, abort, quota iniettata e generazione','native-indexeddb',full,native],
    ['H01',9,'Backup, restore interrotto e ripresa del purge','native-indexeddb',full,recovery],
    ['I01',6,'320 passi generativi a seed fisso','native-indexeddb',stress,adversarial,180000],
    ['K01',12,'Performance progressiva','native-indexeddb',stress,benchmark,900000,options => options.size > 0]
  ]
  return entries.map(([id,section,title,source,profiles,run,timeout,enabled]) =>
    ({ id,section,title,source,profiles,run,timeout,enabled }))
}
