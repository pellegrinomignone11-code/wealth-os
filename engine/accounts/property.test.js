import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { clock, credit, movement, seed } from './fixtures.js'

const seeds = [7, 42, 1709, 65003, 65537, 20261211, 0xdeadbeef, 0x9e3779b9]

for (const initialSeed of seeds) test('Modello indipendente seed ' + initialSeed, async () => {
  let random = initialSeed
  const next = max => {
    random ^= random << 13
    random ^= random >>> 17
    random ^= random << 5
    return (random >>> 0) % max
  }
  const engine = createEngine(memoryStore(), { accountsEnabled: true, clock })
  await seed(engine)
  await credit(engine)
  const expected = { bank: 10000n, saving: 0n, debt: 0n, expenses: 0n, income: 0n }
  const originals = []
  const trace = []
  const steps = 160 + seeds.indexOf(initialSeed) * 30
  for (let step = 0; step < steps; step++) {
    const id = 'generated-' + step
    const amount = BigInt(1 + next(99))
    const minor = String(amount)
    const update = {}
    let cmd
    let invalid
    switch (next(8)) {
      case 0:
        cmd = movement(id,'income',{ accountId:'bank', categoryId:'income', minor })
        Object.assign(update, { bank: amount, income: amount })
        break
      case 1:
        cmd = movement(id,'expense',{ accountId:'bank', categoryId:'expense',minor })
        Object.assign(update, { bank: -amount, expenses: amount })
        break
      case 2:
        cmd = movement(id,'transfer',{ accountId:'bank', to:'saving', minor })
        Object.assign(update, { bank: -amount, saving: amount })
        break
      case 3:
        cmd = movement(id,'expense',{ cardId:'credit-card', categoryId:'expense',minor })
        originals.push({ id, available: amount })
        Object.assign(update, { debt:amount, expenses:amount })
        break
      case 4:
        cmd = movement(id,'settlement',{ contractId:'credit',minor })
        if (amount > expected.debt) invalid = 'EXCESS_SETTLEMENT'
        else Object.assign(update, { bank:-amount, debt:-amount })
        break
      case 5: {
        const original = originals.at(-1)
        if (!original) continue
        cmd = movement(id,'refund',{ originalId:original.id, categoryId:'expense',minor })
        if (amount > original.available) invalid = 'REFUND_EXCEEDS_ORIGINAL'
        else {
          original.available -= amount
          Object.assign(update, { debt:-amount, expenses:-amount })
        }
        break
      }
      case 6:
        cmd = movement(id,'expense',{ accountId:'bank',categoryId:'expense',minor:'1.01' })
        invalid = true
        break
      default:
        cmd = movement(id,'income',{ accountId:'saving',categoryId:'income',minor })
        Object.assign(update, { saving:amount, income:amount })
    }
    const before = await engine.context()
    trace.push(cmd)
    try {
      if (invalid) {
        await assert.rejects(engine.dispatch(cmd,before), invalid === true ? undefined : { code:invalid })
        assert.deepEqual(await engine.context(),before)
      } else {
        await engine.dispatch(cmd,before)
        for (const [key, value] of Object.entries(update)) expected[key] += value
        if (step % 11 === 0) {
          const after = await engine.context()
          assert.equal((await engine.dispatch(cmd,before)).retry,true)
          assert.deepEqual(await engine.context(),after)
        }
      }
      const view = await engine.accountsView()
      const totals = (await engine.query()).totals
      assert.equal(view.contracts[0].due,String(expected.debt > 0n ? expected.debt : 0n))
      assert.equal(view.contracts[0].credit,String(expected.debt < 0n ? -expected.debt : 0n))
      assert.equal(totals.cash,String(expected.bank + expected.saving))
      assert.equal(totals.expenses,String(expected.expenses))
      assert.equal(totals.income,String(expected.income))
      if (step % 37 === 0 || step === steps - 1) {
        const verification = await engine.verify()
        assert.deepEqual(verification.totals, totals)
      }
    } catch (error) {
      console.error(JSON.stringify({ initialSeed, step, initialCash:'10000', trace }))
      throw error
    }
  }
})
