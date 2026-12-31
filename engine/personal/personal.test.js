// The personal layer: what it accepts, what it refuses, and the proof that the ledger does not move. Synthetic books only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { PHASE06 } from '../phase06/index.js'
import { PERSONAL, PERSONAL_KINDS, PHASE06M } from './index.js'
import '../compat/rules-m4.js'

const corpus = name => readFileSync(new URL('../compat/corpus/p07/' + name + '.archive.json', import.meta.url), 'utf8')
const code = async f => { try { await f(); return 'OK' } catch (e) { return e.code ?? e.message } }
const AT = { today: '2026-12-31', timestamp: '2026-12-31T10:00:00.000Z' }
const open = (ext = PHASE06M) => { const port = memoryStore({ extraStores: ext.stores }); return { port, engine: createEngine(port, { accountsEnabled: true, phase03: ext, clock: () => AT }) } }
async function restored(ext = PHASE06M, raw = corpus('demo-phase06'), id = 'b') {
  const t = open(ext), p = await t.engine.previewRestore(raw), s = await t.engine.stageRestore({ bookId: id, raw, expected: p.expected, confirmation: p.confirmation })
  await t.engine.activate(id, p.expected, s.checksum)
  let n = 0
  const send = async (command, scoped = true) => { const c = await t.engine.context(); return t.engine.dispatch({ id: 'per-' + ++n, ...command, ...(scoped ? { scope: { activeBookId: c.activeBookId, generation: c.generation } } : {}) }, c) }
  const put = (kind, key, value, expectedVersion = 0) => send({ action: 'personal.put', kind, key, expectedVersion, value })
  return { ...t, send, put, retire: (kind, key, expectedVersion) => send({ action: 'personal.retire', kind, key, expectedVersion }) }
}
const payload = raw => JSON.parse(raw).payload
const deadline = (over = {}) => ({ type: 'inspection', label: 'Revisione auto', date: '2027-05-31', every: 24, notice: 30, note: '', recurrenceId: null, doneOn: null, ...over })
const none = { target: 'account', annualFee: null, withdrawalFee: null, paymentFee: null, foreignFee: null, cashbackCap: null, cashbackMinimum: null, withdrawalBps: null, paymentBps: null, foreignBps: null, fxBps: null,
  cashbackBps: null, creditBps: null, promoBps: null, promoUntil: null, cashbackUntil: null, source: '', verifiedOn: null }

test('PER-1 · il libro contabile resta identico: cambiano solo la riga personale, il registro e la capacità dichiarata', async () => {
  const t = await restored(), before = payload((await t.engine.prepareBackup()).raw)
  await t.put('deadline', 'd1', deadline()); await t.put('deadline', 'd1', deadline({ notice: 7 }), 1); await t.put('preference', 'wish-priority:x', { value: 'alta' }); await t.retire('preference', 'wish-priority:x', 1)
  const after = payload((await t.engine.prepareBackup()).raw)
  for (const part of ['events', 'accounts', 'totals']) assert.deepEqual(after[part], before[part], part)
  assert.deepEqual(after.claims.filter(c => !(c.type === 'command' && c.key.startsWith('per-'))), before.claims, 'claims: solo l’indice del registro')
  assert.deepEqual({ ...after.meta, entries: 0 }, { ...before.meta, entries: 0 }); assert.equal(after.meta.entries, before.meta.entries + 4)
  for (const store of Object.keys(before.extras)) if (store !== 'records') assert.deepEqual(after.extras[store], before.extras[store], store)
  const own = after.extras.records.filter(r => r.kind.startsWith('m4-')); assert.deepEqual(own.map(r => [r.id, r.version, r.state]), [['m4-deadline:d1', 2, 'active'], ['m4-preference:wish-priority:x', 2, 'retired']])
  assert.deepEqual(after.extras.records.filter(r => !r.kind.startsWith('m4-')), before.extras.records); assert.deepEqual(after.capabilities, [...before.capabilities, PERSONAL])
})
test('PER-2 · un libro che non usa dati personali produce la stessa copia di prima, byte per byte', async () => {
  const raw = corpus('demo-phase06'), t = await restored(); assert.equal((await t.engine.prepareBackup()).raw, raw)
})
test('PER-3 · copia e ripristino conservano i dati personali; una build precedente rifiuta la copia senza scrivere', async () => {
  const t = await restored(); await t.put('deadline', 'd1', deadline())
  const raw = (await t.engine.prepareBackup()).raw, again = await restored(PHASE06M, raw, 'c')
  assert.equal((await again.engine.prepareBackup()).raw, raw)
  const old = open(PHASE06); assert.equal(await code(() => old.engine.previewRestore(raw)), 'BACKUP_FROM_NEWER_RELEASE'); assert.equal((await old.engine.catalog()).books.length, 0)
})
test('PER-4 · D87 e versioni: senza ambito, con versione vecchia o ripetendo il comando nulla viene riscritto', async () => {
  const t = await restored(), command = { id: 'same', action: 'personal.put', kind: 'deadline', key: 'd1', expectedVersion: 0, value: deadline() }
  assert.equal(await code(() => t.send({ ...command, id: 'no-scope' }, false)), 'CONFIRMATION_SCOPE_REQUIRED')
  await t.send(command); const entries = payload((await t.engine.prepareBackup()).raw).meta.entries
  await t.send(command); assert.equal(payload((await t.engine.prepareBackup()).raw).meta.entries, entries)
  assert.equal(await code(() => t.put('deadline', 'd1', deadline())), 'PERSONAL_VERSION_CONFLICT'); assert.equal(await code(() => t.retire('deadline', 'zz', 0)), 'PERSONAL_NOT_FOUND')
})
test('PER-5 · D83: un libro protetto non accetta nemmeno dati personali', async () => {
  const t = await restored(); await t.send({ action: 'book.protect', rule: 'D83', reason: 'prova' })
  assert.equal(await code(() => t.put('deadline', 'd1', deadline())), 'BOOK_PROTECTED')
})
test('PER-6 · elenco chiuso di tipi e valori: tutto il resto è rifiutato', async () => {
  const t = await restored(); let n = 0
  const no = async (kind, value, key = 'k' + ++n) => assert.notEqual(await code(() => t.put(kind, key, value)), 'OK', JSON.stringify([kind, value]))
  await no('altro', {}); await no('constructor', {}); await no('deadline', deadline({ type: 'x' })); await no('deadline', deadline({ date: '2027-02-30' })); await no('deadline', deadline({ minor: '100' })); await no('deadline', deadline({ notice: 366 }))
  await no('deadline', deadline({ label: '' })); await no('deadline', deadline({ recurrenceId: 'non-esiste', date: null, every: null })); await no('deadline', deadline({ recurrenceId: 'non-esiste' }))
  await no('terms', none); await no('property-cost', { type: 'condo' }); await no('preference', { value: 'x'.repeat(41) })
  const account = payload(corpus('demo-phase06')).accounts.find(a => a.monetary).id
  await no('terms', { ...none, cashbackBps: 10001 }, account); await no('terms', { ...none, annualFee: '-1' }, account); await no('terms', { ...none, target: 'card' }, account)
  await t.put('terms', account, { ...none, annualFee: '3600', creditBps: 200 })
})
test('PER-7 · la rubrica accetta solo testo cifrato, e solo dopo la chiave', async () => {
  const t = await restored(), b = n => Buffer.alloc(n, 7).toString('base64'), key = { cipher: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 600000, salt: b(16), iv: b(12), data: b(48) }, row = { iv: b(12), data: b(90) }
  assert.equal(await code(() => t.put('iban', 'i1', row)), 'PERSONAL_TARGET_NOT_FOUND')
  assert.equal(await code(() => t.put('iban-key', 'book', { ...key, iterations: 1000 })), 'PERSONAL_INVALID'); assert.equal(await code(() => t.put('iban-key', 'altra', key)), 'PERSONAL_INVALID')
  await t.put('iban-key', 'book', key); await t.put('iban', 'i1', row)
  assert.notEqual(await code(() => t.put('iban', 'i2', { ...row, name: 'Mario' })), 'OK'); assert.equal(await code(() => t.put('iban', 'i3', { ...row, data: 'IBAN in chiaro, non cifrato' })), 'PERSONAL_INVALID')
  assert.equal(PERSONAL_KINDS.length, 6)
})
