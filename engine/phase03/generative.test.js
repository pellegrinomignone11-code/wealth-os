// Phase 03 — generative tests with reproducible seeds (gate «Certificabilità»). Random sequences of splits, refunds
// (proportional and explicit, sometimes with a stale confirmation), refund reversals, reclassifications and their
// reversals, typed corrections, metadata and closures. After every step: claims within capacity at every prefix,
// totals neutral for reclassifications, full verification (replay = stored state); at the end: backup round trip.
// Seeds are fixed (P03_SEEDS overrides): a failure names its seed and step and replays identically.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { canonical } from '../application/canonical.js'
import { memoryStore } from '../persistence/memory.js'
import { command, seed, send } from '../accounts/fixtures.js'
import { allocateRefund, explicitRefund, effectiveParts, residuals, text } from './allocation.js'
import { PHASE03 } from './index.js'
import { bound } from './qa/bound.js'

const SEEDS = (process.env.P03_SEEDS ?? '1,7,42,2026').split(',').map(Number)
const STEPS = Number(process.env.P03_STEPS ?? 120)
const CATEGORIES = ['food', 'home', 'fun', 'car']

function rng(seed) { // mulberry32
  let a = seed >>> 0
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

async function run(seedValue) {
  const random = rng(seedValue)
  const pick = list => list[Math.floor(random() * list.length)]
  const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1))
  const port = memoryStore({ extraStores: PHASE03.stores })
  const days = ['2026-06-02', '2026-07-02', '2026-08-03', '2026-09-02']
  let dayIndex = 0
  const clock = () => ({ today: days[dayIndex], timestamp: days[dayIndex] + 'T10:00:00.000Z' })
  const e = bound(createEngine(port, { accountsEnabled: true, clock, phase03: PHASE03 }), port)
  await seed(e, 'gen', '100000000')
  for (const id of CATEGORIES) await send(e, command('cat-' + id, 'account', { account: { id, class: 'expense', label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  const read = (store, type) => port.transaction(['control', store], 'readonly', async tx => tx.list(store, [(await tx.get('control', 'active')).activeBookId, ...(type ? [type] : [])]))
  const event = id => port.transaction(['control', 'journal'], 'readonly', async tx => tx.get('journal', [(await tx.get('control', 'active')).activeBookId, id], 'eventId'))
  const claim = async (type, key) => (await read('claims', type)).find(c => c.key === key)?.value
  const classOf = id => CATEGORIES.includes(id) || id === 'expense' ? 'expense' : 'asset'
  const live = []         // expenses that may be refunded / reclassified / corrected
  const refunds = []      // live refunds
  const reclasses = []    // live reclassifications
  const outcomes = {}
  let n = 0
  const id = prefix => `${prefix}-${seedValue}-${n}`
  for (n = 0; n < STEPS; n++) {
    const today = days[dayIndex]
    const op = pick(['split', 'split', 'refund', 'refund', 'stale', 'reverse-refund', 'reclass', 'reverse-reclass', 'correct', 'meta', 'advance'])
    const before = canonical((await e.query()).totals)
    let cmd = null
    let neutral = false
    try {
      if (op === 'split') {
        const k = int(1, 3), cats = [...CATEGORIES].sort(() => random() - 0.5).slice(0, k)
        const parts = cats.map(c => ({ categoryId: c, minor: String(int(1, 5000)) }))
        const total = parts.reduce((s, p) => s + BigInt(p.minor), 0n)
        cmd = command(id('x'), 'money.record', { movement: { type: 'expense', date: today, minor: String(total), accountId: 'bank',
          ...(k === 1 ? { categoryId: cats[0] } : { split: parts }) } })
        await send(e, cmd); live.push(cmd.id)
      } else if ((op === 'refund' || op === 'stale') && live.length) {
        const target = pick(live), original = await event(target)
        const reclass = await claim('reclassification', target)
        const list = residuals(effectiveParts(original, classOf, reclass), await claim('refund-total', target) ?? {})
        const R = list.reduce((s, p) => s + p.minor, 0n)
        if (R === 0n) continue
        const A = BigInt(int(1, Number(R)))
        const explicit = random() < 0.4
        let parts
        if (explicit) {
          let left = A
          const chosen = list.filter(p => p.minor > 0n).map(p => { const v = left < p.minor ? left : p.minor; left -= v; return { categoryId: p.categoryId, minor: v } }).filter(p => p.minor > 0n)
          parts = explicitRefund(A, list, chosen)
        } else parts = allocateRefund(A, list).filter(p => p.minor > 0n)
        const confirmed = { version: reclass?.version ?? 0, residuals: text(list), parts: text(parts) }
        if (op === 'stale') confirmed.residuals = text(list.map((p, i) => i === 0 ? { ...p, minor: p.minor + 1n } : p))
        cmd = command(id('r'), 'money.record', { movement: { type: 'refund', date: today, minor: String(A), reason: 'r', originalId: target,
          ...(explicit ? { allocation: { mode: 'explicit', parts: text(parts) } } : {}), confirmed } })
        await send(e, cmd); refunds.push(cmd.id)
      } else if (op === 'reverse-refund' && refunds.length) {
        const target = refunds.splice(Math.floor(random() * refunds.length), 1)[0]
        const r = await event(target)
        const last = (await e.catalog()).books.find(b => b.status === 'active').meta.closed.at(-1)
        const closed = last && r.date.slice(0, 7) <= last
        cmd = command(id('v'), 'money.reverse', { originalId: target, date: today, reason: 'errore', ...(closed ? { adjustment: { period: r.date.slice(0, 7) } } : {}) })
        await send(e, cmd)
      } else if (op === 'reclass' && live.length) {
        const target = pick(live), original = await event(target)
        const last = (await e.catalog()).books.find(b => b.status === 'active').meta.closed.at(-1)
        const reclass = await claim('reclassification', target)
        const avail = residuals(effectiveParts(original, classOf, reclass), await claim('refund-total', target) ?? {})
        const from = avail.find(p => p.minor > 0n)
        if (!from || !(last && original.date.slice(0, 7) <= last)) continue
        const to = pick(CATEGORIES.filter(c => c !== from.categoryId))
        cmd = command(id('e'), 'money.reclassify', { originalId: target, reason: 'riclassifica', moves: [{ from: from.categoryId, to, minor: String(int(1, Number(from.minor))) }],
          confirmed: { version: reclass?.version ?? 0, available: text(avail) } })
        neutral = true
        await send(e, cmd); reclasses.push(cmd.id)
      } else if (op === 'reverse-reclass' && reclasses.length) {
        const target = reclasses[reclasses.length - 1]
        cmd = command(id('u'), 'money.reverse', { originalId: target, date: today, reason: 'annulla' })
        neutral = true
        await send(e, cmd); reclasses.pop()
      } else if (op === 'correct' && live.length) {
        const target = pick(live), original = await event(target)
        const total = original.postings.find(l => l.accountId === 'bank').minor.replace('-', '')
        const a = BigInt(int(1, Math.max(1, Number(total) - 1)))
        const split = BigInt(total) > 1n ? [{ categoryId: 'food', minor: String(a) }, { categoryId: 'car', minor: String(BigInt(total) - a) }] : null
        cmd = command(id('c'), 'money.correct', { originalId: target, reason: 'ripartizione', movement: { type: 'expense', date: original.date, minor: total,
          accountId: 'bank', ...(split && BigInt(split[1].minor) > 0n ? { split } : { categoryId: 'home' }) } })
        await send(e, cmd); live.splice(live.indexOf(target), 1); live.push(cmd.id + '.n')
      } else if (op === 'meta' && live.length) {
        const target = pick(live)
        const version = (await read('records')).find(r => r.id === 'movement:' + target)?.version ?? 0
        cmd = command(id('m'), 'meta.put', { kind: 'movement', key: target, expectedVersion: version, value: { note: 'n' + n, tags: ['t' + int(1, 3)], merchantId: null } })
        await send(e, cmd)
      } else if (op === 'advance' && dayIndex < days.length - 1) {
        dayIndex++
        const month = days[dayIndex - 1].slice(0, 7)
        cmd = command(id('close'), 'close', { month, anomalies: [], reason: '' })
        await send(e, cmd)
      }
      if (cmd) outcomes[op + ':OK'] = (outcomes[op + ':OK'] ?? 0) + 1
    } catch (error) {
      outcomes[op + ':' + error.code] = (outcomes[op + ':' + error.code] ?? 0) + 1
      const expected = { stale: ['REFUND_RESIDUALS_CHANGED'], correct: ['ORIGINAL_HAS_REFUNDS', 'ORIGINAL_HAS_RECLASSIFICATIONS', 'CLOSED_ORIGINAL', 'ALREADY_REVERSED', 'SPLIT_CORRECTION_INVALID'],
        'reverse-reclass': ['RECLASSIFICATION_REVERSAL_BLOCKED'], 'reverse-refund': ['ALREADY_REVERSED'], refund: ['INVALID_REFUND_ORIGINAL'],
        reclass: ['RECLASSIFICATION_INVALID'], meta: ['META_TARGET_NOT_FOUND'], split: [] }[op] ?? []
      assert.ok(expected.includes(error.code), `seed ${seedValue} step ${n} ${op}: unexpected ${error.code}`)
    }
    // Invariants at every prefix.
    for (const row of await read('claims', 'refund-total')) {
      const original = await event(row.key)
      const parts = effectiveParts(original, classOf, await claim('reclassification', row.key))
      for (const [category, value] of Object.entries(row.value)) {
        const part = parts.find(p => p.categoryId === category)?.minor ?? 0n
        assert.ok(BigInt(value) > 0n && BigInt(value) <= part, `seed ${seedValue} step ${n}: 0 < net ≤ effective (${row.key} ${category})`)
      }
    }
    if (neutral) assert.equal(canonical((await e.query()).totals), before, `seed ${seedValue} step ${n}: reclassification neutral`)
    if (n % 20 === 19) await e.verify()
  }
  await e.verify()
  const raw = await e.exportBackup()
  const copy = createEngine(memoryStore({ extraStores: PHASE03.stores }), { accountsEnabled: true, clock, phase03: PHASE03 })
  const p = await copy.previewRestore(raw)
  const staged = await copy.stageRestore({ raw, bookId: 'copy', expected: p.expected, confirmation: p.confirmation })
  await copy.activate('copy', p.expected, staged.checksum)
  assert.equal(await copy.exportBackup(), raw, `seed ${seedValue}: replay of the backup gives the same bytes`)
  return outcomes
}

for (const value of SEEDS) {
  test(`P03 generativo, seed ${value}: invarianti a ogni prefisso, verifica completa, round trip del backup`, { timeout: 300000 }, async t => {
    const outcomes = await run(value)
    t.diagnostic(JSON.stringify(outcomes))
    assert.ok(Object.keys(outcomes).some(k => k.startsWith('refund:OK')))
  })
}
