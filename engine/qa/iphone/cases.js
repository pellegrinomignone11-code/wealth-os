import { openIndexedDB } from '../engine/persistence/indexed-db.js'
import { createEngine } from '../engine/application/engine.js'
import { encodeBackup } from '../engine/application/snapshot.js'
import { previewMigration } from '../engine/application/migration.js'
import * as f from '../engine/qa/fixtures.js'

export const PASS = value => ({ status: 'PASS', value })
export const BLOCKED = value => ({ status: 'BLOCKED', value })
const pending = value => ({ status: 'NOT RUN', value })
export const identify = () => 'qa-' + crypto.randomUUID()
export const sha = async value => Array.from(new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
), n => n.toString(16).padStart(2, '0')).join('')

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
async function rejected(action, code) {
  try { await action() }
  catch (error) {
    assert(error.code === code, 'Atteso ' + code + ', ottenuto ' + (error.code ?? error.message))
    return error.code
  }
  throw new Error('Il comando è stato accettato. Atteso ' + code)
}

async function database(ui, name, action, prepare = false, options = {}) {
  const port = await openIndexedDB({ name: ui.databaseName(name) })
  try {
    const engine = prepare ? await f.freshEngine(port, options) : createEngine(port, { clock: f.fixed, ...options })
    return await action(engine, port)
  } finally { port.close() }
}
async function savedSnapshot(engine) {
  return JSON.stringify({ catalog: await engine.catalog(), book: await engine.verify() })
}
async function stage(engine, raw, bookId) {
  const preview = await engine.previewRestore(raw)
  const candidate = await engine.stageRestore({ raw, bookId, expected: preview.expected, confirmation: preview.confirmation })
  return { preview, candidate }
}
async function faultTrial(engine, port, { code, point, inject }) {
  const before = await savedSnapshot(engine)
  const fault = { transaction: (names, mode, action) => port.transaction(names, mode, tx => action({
    ...tx, add: async (name, value) => {
      await tx.add(name, value)
      if (name === point) await inject(tx, name, value)
    }
  })) }
  const broken = createEngine(fault, { clock: f.fixed })
  if (point === 'postings') await rejected(() => f.send(broken, f.expense('abort')), code)
  else {
    const raw = await engine.exportBackup()
    await rejected(() => stage(broken, raw, 'faulted'), code)
  }
  assert(await savedSnapshot(engine) === before, 'Stato mutato dopo abort')
  return code + ' · libro, catalogo e replay invariati'
}

const simple = (title, description, expected, run, extra = {}) => ({ title, description, expected, run, ...extra })
const fresh = action => ui => database(ui, identify(), action, true)
function reopen(ui, key, verifyHint, requireConfirmation = false) {
  const state = ui.read(key)
  if (!state) return database(ui, identify(), async engine => {
    await f.send(engine, f.expense('sentinel'))
    const marker = { page: ui.page, name: ui.currentDatabase(), snapshot: await savedSnapshot(engine) }
    ui.write(key, marker)
    return pending(verifyHint)
  }, true)
  if (state.page === ui.page) return pending(verifyHint)
  if (requireConfirmation && !window.confirm('Hai riavviato fisicamente l’iPhone dopo la preparazione?')) {
    return BLOCKED('Riavvio fisico non attestato. Il campione rimane disponibile.')
  }
  return database(ui, state.name, async engine => {
    assert(await savedSnapshot(engine) === state.snapshot, 'Libro riaperto diverso dal campione')
    ui.write(key, null)
    return PASS('Campione identico dopo riapertura' + (requireConfirmation ? ' · riavvio attestato dall’operatore' : ''))
  })
}

export const cases = {
  QA01: simple('Apertura IndexedDB', 'Apre lo storage nella partizione corrente e legge il controllo.', 'Controllo leggibile e nessun libro attivo.', ui =>
    database(ui, identify(), async engine => {
      const current = await engine.context()
      assert(current.activeBookId === null, 'Database sintetico già popolato')
      return PASS(current)
    })),
  QA02: simple('Libro contabile sintetico', 'Inizializza conti e aperture.', 'Liquidità 10.000 centesimi, debiti 2.000 e patrimonio 8.000.', fresh(async engine => {
    const { totals } = await engine.verify()
    assert(totals.cash === '10000' && totals.liabilities === '2000' && totals.netWorth === '8000', 'Aperture divergenti')
    return PASS(totals)
  })),
  QA03: simple('Quadratura del giornale', 'Esegue una scrittura bilanciata e ne tenta una diversa di un centesimo.', 'UNBALANCED e libro invariato dopo il rifiuto.', fresh(async engine => {
    await f.send(engine, f.expense('ok'))
    const before = await savedSnapshot(engine)
    const code = await rejected(() => f.send(engine, f.post('off-cent', 'expense',
      [f.line('cash', -2), f.line('expense', 3)])), 'UNBALANCED')
    assert(before === await savedSnapshot(engine), 'L’evento respinto ha modificato il libro')
    return PASS(code)
  })),
  QA04: simple('Trasferimento, carta e prestito', 'Esegue un trasferimento, un acquisto con carta, il saldo carta e un rimborso capitale.', 'Per ciascuna operazione variano soltanto i valori previsti.', fresh(async engine => {
    const commands = [
      ['transfer', 'transfer', [f.line('cash', -500), f.line('bank', 500)], ['10000', '2000', '8000', '0']],
      ['purchase', 'cardPurchase', [f.line('expense', 300), f.line('credit', -300)], ['10000', '2300', '7700', '300']],
      ['settlement', 'cardSettlement', [f.line('cash', -300), f.line('credit', 300)], ['9700', '2000', '7700', '300']],
      ['principal', 'debtPayment', [f.line('cash', -1000), f.line('loan', 1000)], ['8700', '1000', '7700', '300']]
    ]
    const observed = {}
    for (const [id, kind, lines, expected] of commands) {
      await f.send(engine, f.post(id, kind, lines))
      const { cash, liabilities, netWorth, expenses } = (await engine.verify()).totals
      assert(JSON.stringify([cash, liabilities, netWorth, expenses]) === JSON.stringify(expected), 'Totali errati: ' + id)
      observed[id] = { cash, liabilities, netWorth, expenses }
    }
    return PASS(observed)
  })),
  QA05: simple('Persistenza dopo riapertura', 'Usa lo stesso libro in due caricamenti della stessa modalità.', 'Campione e replay identici.', ui =>
    reopen(ui, 'reopen', 'Chiudi questa scheda o l’app QA, riaprila nella stessa modalità e ripeti QA05.')),
  QA06: simple('Installazione dalla Home', 'Rileva la modalità del contesto aperto.', 'Standalone rilevato aprendo V5 CORE QA dalla schermata Home.', ui =>
    ui.standalone ? PASS('Modalità standalone rilevata.') : BLOCKED('Da Safari usa Condividi → Aggiungi alla schermata Home. Apri V5 CORE QA dalla Home e ripeti.')),
  QA07: simple('Avvio e scrittura offline', 'Prepara un libro online, poi riapre e contabilizza offline.', 'Worker attivo, motore avviabile e saldo 9.750 centesimi.', async ui => {
    const state = ui.read('offline')
    if (!state) {
      if (!navigator.onLine || !navigator.serviceWorker?.controller) {
        return BLOCKED('Apri online e attendi la conferma del service worker.')
      }
      return database(ui, identify(), async () => {
        ui.write('offline', { name: ui.currentDatabase(), page: ui.page })
        return pending('Disattiva Wi-Fi e dati mobili, chiudi e riapri dalla stessa modalità, poi ripeti.')
      }, true)
    }
    if (navigator.onLine || state.page === ui.page) return pending('Apri in un nuovo caricamento senza Wi-Fi o dati mobili.')
    return database(ui, state.name, async engine => {
      assert(navigator.serviceWorker?.controller, 'Service worker senza controllo offline')
      await f.send(engine, f.expense('offline-once'))
      const actual = (await engine.verify()).totals.cash
      assert(actual === '9750', 'Saldo offline errato')
      ui.write('offline', null)
      return PASS('Avvio offline e scrittura confermata · saldo ' + actual)
    })
  }),
  QA08: simple('Concorrenza tra due finestre', 'Prepara in A, scrive in B e riprova il comando originario in A.', 'B confermato, A respinto come STALE_CONTEXT.', async (ui, step) => {
    if (step === 'prepare') return database(ui, identify(), async engine => {
      ui.write('race', { page: ui.page, name: ui.currentDatabase(), expected: await engine.context() })
      return pending('Lascia aperta la scheda A. Apri una seconda scheda Safari sullo stesso URL e scegli «Scrivi in B».')
    }, true)
    const state = ui.read('race')
    if (!state) return BLOCKED('Prepara A nella stessa partizione Safari.')
    if (step === 'write') {
      if (state.page === ui.page) return BLOCKED('Usa un’altra scheda Safari.')
      return database(ui, state.name, async engine => {
        await engine.dispatch(f.expense('tab-B'), state.expected)
        ui.write('race', { ...state, written: true })
        return pending('Scrittura B confermata. Torna nella scheda A e scegli «Verifica A».')
      })
    }
    if (state.page !== ui.page || !state.written) return BLOCKED('Torna nella scheda originale A dopo la scrittura da B.')
    return database(ui, state.name, async engine => {
      const code = await rejected(() => engine.dispatch(f.expense('tab-A'), state.expected), 'STALE_CONTEXT')
      assert((await engine.verify()).totals.cash === '9750', 'B non è rimasta l’unica spesa')
      ui.write('race', null)
      return PASS(code + ' · saldo di B conservato')
    })
  }, { controls: [['Prepara A', 'prepare'], ['Scrivi in B', 'write'], ['Verifica A', 'verify']] }),
  QA09: simple('Idempotenza e retry', 'Reinvia lo stesso comando, poi riusa l’identificativo con un payload differente.', 'Il retry non duplica e la collisione viene respinta.', fresh(async engine => {
    const context = await engine.context()
    await engine.dispatch(f.expense('retry'), context)
    const retry = await engine.dispatch(f.expense('retry'), context)
    const collision = await rejected(() => engine.dispatch(f.expense('retry', 251), context), 'COMMAND_PAYLOAD_MISMATCH')
    const { totals, events } = await engine.verify()
    assert(retry.retry && events === 3 && totals.cash === '9750', 'Retry duplicato')
    return PASS({ retry: retry.retry, collision, events })
  })),
  QA10: simple('Abort nativo', 'Forza una collisione nel mezzo della transazione IndexedDB.', 'DUPLICATE_KEY e stato senza righe parziali.', fresh(async (engine, port) => PASS(await faultTrial(engine, port, {
    code: 'DUPLICATE_KEY', point: 'postings', inject: (tx, name, value) => tx.add(name, value)
  })))),
  QA11: simple('Migrazione sintetica V4.2 → V5', 'Usa una fixture in memoria e non legge dati V4.2 sul dispositivo.', 'Patrimonio 47.500 centesimi, zero movimenti legacy contabilizzati.', async ui => {
    const fixture = f.migrationFixture()
    return database(ui, identify(), async engine => {
      const { snapshot, checksum, preview } = await previewMigration(fixture.readLegacy(), fixture.plan)
      const expected = await engine.context()
      const candidate = await engine.stageMigration({ bookId: 'native-migration', snapshot, expected, confirmedChecksum: checksum })
      const activated = await engine.activate(candidate.bookId, expected, candidate.checksum)
      const actual = await engine.verify()
      assert(activated.compatible && actual.totals.netWorth === '47500' &&
        preview.after.netWorth === actual.totals.netWorth && preview.counts.legacyPosted === 0, 'Migrazione incoerente')
      return PASS({ before: preview.before, after: actual.totals, legacyPosted: preview.counts.legacyPosted })
    }, false, { legacyReader: fixture.readLegacy })
  }),
  QA12: simple('Files, backup e ripristino', 'Salva il backup sintetico generato e seleziona lo stesso file da Files.', 'Checksum riconosciuto, anteprima e restore esplicito, copia precedente conservata.', async (ui, step) => {
    if (step === 'download') return database(ui, identify(), async engine => {
      const raw = await engine.exportBackup()
      ui.write('backup-sha', await sha(raw))
      ui.download('Backup-sintetico-V5.json', raw)
      return pending('Scarica il file dal link qui sotto e selezionalo da Files.')
    }, true)
    const file = ui.file()
    if (!file || file.size > 200_000) return BLOCKED('Seleziona il piccolo JSON generato qui.')
    const raw = await file.text()
    if (await sha(raw) !== ui.read('backup-sha')) return BLOCKED('File ignorato: non è il backup sintetico generato in questa modalità.')
    return database(ui, identify(), async engine => {
      const preview = await engine.previewRestore(raw)
      const label = 'Anteprima: ' + preview.counts.events + ' eventi, patrimonio ' + preview.totals.netWorth + ' centesimi.'
      if (!window.confirm(label + ' Ripristinare il libro QA e conservare la copia precedente?')) return pending(label + ' Ripristino annullato.')
      const candidate = await engine.stageRestore({ raw, bookId: 'restored', expected: preview.expected, confirmation: preview.confirmation })
      await engine.activate(candidate.bookId, preview.expected, candidate.checksum)
      const catalog = await engine.catalog()
      assert(catalog.books.some(book => book.status === 'retained') && (await engine.verify()).totals.netWorth === '8000', 'Restore o copia precedente mancanti')
      return PASS(label + ' Libro precedente conservato.')
    }, true)
  }, { controls: [['Genera backup', 'download'], ['Anteprima e ripristina', 'restore']], file: true }),
  QA13: simple('Rifiuto backup incompatibili', 'Prova un file troncato, un checksum errato e una versione futura.', 'Tre rifiuti con stato persistente invariato.', fresh(async engine => {
    const before = await savedSnapshot(engine)
    const raw = await engine.exportBackup()
    const envelope = JSON.parse(raw)
    const samples = [raw.slice(0, -1), JSON.stringify({ ...envelope, checksum: '0'.repeat(64) }),
      JSON.stringify({ ...envelope, backupVersion: 999 })]
    const expected = ['INVALID_JSON', 'CHECKSUM_MISMATCH', 'INCOMPATIBLE_BACKUP']
    const errors = []
    for (const [index, sample] of samples.entries()) {
      errors.push(await rejected(() => engine.previewRestore(sample), expected[index]))
    }
    assert(before === await savedSnapshot(engine), 'Stato alterato durante la validazione del backup')
    return PASS(errors)
  })),
  QA14: simple('Interruzione e ripresa recovery', 'Prepara un candidato poi chiude la connessione. Riprende da un altro caricamento.', 'Vecchio libro attivo prima della conferma, candidato attivabile dopo riapertura.', async ui => {
    const state = ui.read('recover')
    if (!state) return database(ui, identify(), async engine => {
      const { preview, candidate } = await stage(engine, await engine.exportBackup(), 'recovery-book')
      ui.write('recover', { name: ui.currentDatabase(), page: ui.page, preview, candidate })
      return pending('Chiudi la scheda o l’app, riaprila e ripeti QA14.')
    }, true)
    if (ui.page === state.page) return pending('Chiudi e riapri il contesto prima della seconda prova.')
    return database(ui, state.name, async engine => {
      const before = await engine.catalog()
      assert(before.control.activeBookId === state.preview.expected.activeBookId &&
        before.books.some(book => book.status === 'candidate'), 'Staging incompleto oppure già attivo')
      await engine.activate(state.candidate.bookId, state.preview.expected, state.candidate.checksum)
      assert((await engine.catalog()).control.activeBookId === state.candidate.bookId &&
        (await engine.verify()).events === 2, 'Ripresa fallita')
      ui.write('recover', null)
      return PASS('Candidato inattivo dopo riapertura. Attivato esplicitamente con replay integro.')
    })
  }),
  QA15: simple('Purge sintetico e sessione obsoleta', 'Interrompe il purge dopo la tombstone e lo riprende da una nuova connessione.', 'Il vecchio contesto è rifiutato, non resta alcun libro.', async ui => {
    const name = identify()
    const { stale, tombstone } = await database(ui, name, async engine => {
      const stale = await engine.context()
      const tombstone = await engine.beginPurge(stale, 'PURGE', 'qa-purge')
      return { stale, tombstone }
    }, true)
    return database(ui, name, async engine => {
      const code = await rejected(() => engine.dispatch(f.expense('stale'), stale), 'STALE_CONTEXT')
      while (!(await engine.continuePurge('qa-purge', tombstone.generation)).complete) { /* task is resumable */ }
      const final = await engine.catalog()
      assert(!final.control.activeBookId && !final.control.purge && final.books.length === 0, 'Residui dopo purge')
      return PASS(code + ' · purge ripreso e catalogo vuoto')
    })
  }),
  QA16: simple('Benchmark progressivo', 'Esegui prima 1.000, poi 10.000. Usa 50.000 solo dopo aver verificato margine e stabilità.', 'Libro integro e tempi registrati per preview, staging, attivazione, replay e purge.', async ui => {
    const count = ui.size()
    if (count > 1000) {
      const space = await navigator.storage?.estimate?.()
      if (!space || !Number.isFinite(space.quota - space.usage) || space.quota - space.usage < count * 5000) return BLOCKED('Margine stimato insufficiente o non disponibile.')
      if (!window.confirm('Eseguire ' + count.toLocaleString('it-IT') + ' eventi sintetici su questo dispositivo?')) return pending('Benchmark annullato.')
    }
    const name = identify()
    try {
      return await database(ui, name, async engine => {
        const times = {}
        const timed = async (label, run) => {
          ui.progress(label)
          const start = performance.now()
          const value = await run()
          times[label] = Math.round(performance.now() - start)
          return value
        }
        const raw = await timed('Backup generato', () => encodeBackup(f.generatedSnapshot(count)))
        const preview = await timed('Anteprima', () => engine.previewRestore(raw))
        const candidate = await timed('Staging', () => engine.stageRestore({
          raw, bookId: 'benchmark', expected: preview.expected, confirmation: preview.confirmation
        }))
        await timed('Attivazione', () => engine.activate(candidate.bookId, preview.expected, candidate.checksum))
        const actual = await timed('Replay', () => engine.verify())
        assert(actual.events === count, 'Conteggio replay errato')
        const storage = await navigator.storage?.estimate?.()
        await timed('Purge', async () => {
          const tombstone = await engine.beginPurge(await engine.context(), 'PURGE', 'qa-bench')
          while (!(await engine.continuePurge('qa-bench', tombstone.generation)).complete) { /* purge in batches */ }
        })
        return PASS({ events: count, backupBytes: new TextEncoder().encode(raw).length, ms: times, originStorage: storage })
      })
    } finally { await ui.deleteDatabase(name) }
  }, { size: true }),
  QA17: simple('Persistenza dopo riavvio iPhone', 'Conserva un campione e chiede conferma manuale del riavvio.', 'Campione identico, riavvio attestato dal collaudatore.', ui =>
    reopen(ui, 'reboot', 'Riavvia fisicamente l’iPhone, riapri nella stessa modalità e ripeti QA17.', true)),
  QA18: simple('Quota e rollback', 'Inietta un errore in transazione. La pressione reale è separata, facoltativa e limitata.', 'Il guasto simulato conserva i dati. Un errore reale richiede evidenza separata.', async (ui, step) => {
    if (step === 'fault') return fresh(async (engine, port) => PASS({
      rollback: await faultTrial(engine, port, { code: 'QUOTA', point: 'journal',
        inject: () => { throw new DOMException('Errore sintetico', 'QuotaExceededError') }
      }), quotaReale: 'NON ESEGUITA'
    }))(ui)
    if (!window.confirm('Avvia una prova limitata a 2 MiB sul solo database sintetico? Puoi interromperla.')) {
      return pending('Prova reale annullata.')
    }
    const name = identify()
    ui.allowCancel(true)
    try {
      return await database(ui, name, async (_engine, port) => {
        for (let i = 0; i < 32; i++) {
          if (ui.cancelled()) return BLOCKED('Interrotta su richiesta.')
          const estimate = await navigator.storage?.estimate?.()
          if (!estimate || !Number.isFinite(estimate.quota - estimate.usage) || estimate.quota - estimate.usage < 4 * 1024 * 1024) return BLOCKED('Margine insufficiente per continuare in sicurezza.')
          ui.progress('Blocco ' + (i + 1) + '/32')
          try {
            await port.transaction(['archives'], 'readwrite', tx => tx.add('archives', {
              bookId: 'bounded', id: 'chunk-' + i, value: crypto.getRandomValues(new Uint8Array(65_536))
            }))
          } catch (error) {
            if (error.code === 'QUOTA') return PASS('Quota reale rilevata entro il limite. Prova svolta nel database temporaneo.')
            throw error
          }
          await new Promise(resolve => setTimeout(resolve, 40))
        }
        return BLOCKED('Nessun errore di quota reale entro 2 MiB. Limite di sicurezza rispettato.')
      })
    } finally { ui.allowCancel(false); await ui.deleteDatabase(name) }
  }, { controls: [['Prova rollback con guasto simulato', 'fault'], ['Prova quota reale limitata', 'pressure']], cancel: true })
}
