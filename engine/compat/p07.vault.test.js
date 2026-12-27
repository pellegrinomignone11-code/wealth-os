// Phase 07 M3 (D145) — encrypted backup: identical round trip, wrong passphrase and tampering refused without a write.
// Synthetic books only (corpus of M1).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { PHASE06 } from '../phase06/index.js'
import { isVault, MIN_PASSPHRASE, openVault, sealBackup } from './vault.js'
import './rules-p06.js'

const corpus = name => readFileSync(new URL('./corpus/p07/' + name + '.archive.json', import.meta.url), 'utf8')
const PASS = 'quattro parole a caso però'
const code = async action => { try { await action(); return 'OK' } catch (error) { return error.code ?? error.message } }
const open = () => { const port = memoryStore({ extraStores: PHASE06.stores }); return { port, engine: createEngine(port, { accountsEnabled: true, phase03: PHASE06, clock: () => ({ today: '2026-12-27', timestamp: '2026-12-27T10:00:00.000Z' }) }) } }

test('P07-V1 · giro completo identico byte per byte, stesso lettore del ripristino, stesso libro', async () => {
  for (const name of ['dataset-1', 'dataset-2', 'demo-phase06']) {
    const raw = corpus(name)
    const sealed = await sealBackup(raw, PASS)
    assert.equal(isVault(sealed), true)
    assert.equal(isVault(raw), false)
    const opened = await openVault(sealed, PASS)
    assert.equal(opened, raw, name)
    const { engine } = open()
    const p = await engine.previewRestore(opened)
    const s = await engine.stageRestore({ bookId: 'b', raw: opened, expected: p.expected, confirmation: p.confirmation })
    await engine.activate('b', p.expected, s.checksum)
    assert.equal((await engine.prepareBackup()).raw, raw, name)
  }
})

test('P07-V2 · parametri dichiarati nel file; sale e IV nuovi ogni volta; niente passphrase o contenuto in chiaro', async () => {
  const raw = corpus('demo-phase06')
  const [a, b] = [await sealBackup(raw, PASS), await sealBackup(raw, PASS)]
  const [x, y] = [JSON.parse(a), JSON.parse(b)]
  assert.deepEqual([x.cipher, x.kdf, x.iterations, x.format, x.formatVersion], ['AES-GCM-256', 'PBKDF2-SHA-256', 600000, 'wealth-os.encrypted-backup', 1])
  assert.deepEqual([atob(x.salt).length, atob(x.iv).length], [16, 12])
  assert.notEqual(x.salt, y.salt); assert.notEqual(x.iv, y.iv); assert.notEqual(x.data, y.data)
  const inside = JSON.parse(raw).payload
  for (const secret of [PASS, inside.lineageId, inside.accounts[0].label]) assert.equal(a.includes(secret), false)
})

test('P07-V3 · passphrase errata, assente o corta: rifiuto; accenti composti e scomposti equivalenti', async () => {
  const sealed = await sealBackup(corpus('dataset-2'), PASS)
  assert.equal(await code(() => openVault(sealed, PASS + ' ')), 'VAULT_OPEN_FAILED')
  assert.equal(await code(() => openVault(sealed, '')), 'PASSPHRASE_REQUIRED')
  assert.equal(await code(() => openVault(sealed, PASS.normalize('NFD'))), 'OK')
  assert.equal(await code(() => sealBackup('{}', 'x'.repeat(MIN_PASSPHRASE - 1))), 'PASSPHRASE_TOO_SHORT')
})

test('P07-V4 · ogni campo manomesso è rifiutato; un file cifrato non è mai accettato come copia in chiaro; nessuna scrittura', async () => {
  const sealed = await sealBackup(corpus('dataset-2'), PASS)
  const file = JSON.parse(sealed)
  const flip = text => (text[0] === 'A' ? 'B' : 'A') + text.slice(1)
  const changed = change => JSON.stringify({ ...file, ...change })
  const cases = { data: [{ data: flip(file.data) }, 'VAULT_OPEN_FAILED'], end: [{ data: file.data.slice(0, -8) }, 'VAULT_OPEN_FAILED'], salt: [{ salt: flip(file.salt) }, 'VAULT_OPEN_FAILED'],
    iv: [{ iv: flip(file.iv) }, 'VAULT_OPEN_FAILED'], iterations: [{ iterations: 600001 }, 'VAULT_OPEN_FAILED'], weaker: [{ iterations: 1000 }, 'INVALID_VAULT'],
    exhausting: [{ iterations: 1e12 }, 'INVALID_VAULT'], cipher: [{ cipher: 'AES-CBC' }, 'INVALID_VAULT'], kdf: [{ kdf: 'none' }, 'INVALID_VAULT'],
    newer: [{ formatVersion: 2 }, 'BACKUP_FROM_NEWER_RELEASE'], base64: [{ data: '%%%%' }, 'INVALID_VAULT'], extra: [{ note: 'x' }, 'INVALID_VAULT'] }
  for (const [name, [change, expected]] of Object.entries(cases)) assert.equal(await code(() => openVault(changed(change), PASS)), expected, name)
  assert.equal(await code(() => openVault(sealed.slice(0, -5), PASS)), 'INVALID_JSON')
  const t = open()
  assert.notEqual(await code(() => t.engine.previewRestore(sealed)), 'OK')
  assert.equal((await t.engine.catalog()).books.length, 0)
})

test('P07-V5 · copia di un libro grande (20 MB): si cifra e si riapre identica; il base64 non canonico resta rifiutato', async () => {
  const raw = '0123456789abcdefghij'.repeat(2 ** 20)
  assert.equal(await openVault(await sealBackup(raw, PASS), PASS), raw)
  const file = JSON.parse(await sealBackup('{}', PASS))
  for (const data of ['A', 'AAA', 'A===', '=AAA', 'AA=A', 'AAAA=', 'AAAA====', 'AAA\n', 'AA A', 'AA-_', '====']) assert.equal(await code(() => openVault(JSON.stringify({ ...file, data }), PASS)), 'INVALID_VAULT', data)
})
