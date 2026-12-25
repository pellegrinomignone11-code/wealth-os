// Phase 07 M1 — the full synthetic demo book (Phase 03–06 capabilities) built in Node through the real engine,
// as the QA build seeds it (app/src/app/data.js seedDurably). Synthetic data only.
import { memoryStore } from '../../../engine/persistence/memory.js'
import { createEngine } from '../../../engine/application/engine.js'
import { clockIn } from '../../../engine/domain/calendar.js'
import { PHASE06 } from '../../../engine/phase06/index.js'
import '../../../engine/compat/rules-p06.js'
import { seedBook } from '../../../app/src/seed.js'
import { seedPlanning } from '../../../app/src/p04/seed.js'
import { legacyBook, seedWealth } from '../../../app/src/p05/seed.js'

export async function demoBook({ today = '2026-06-15', extension = PHASE06, days = 140 } = {}) {
  let instant = null
  const fixed = new Date(today + 'T12:00:00Z')
  const port = memoryStore({ extraStores: extension.stores })
  const clock = z => clockIn(z)(instant ?? fixed)
  const engine = createEngine(port, { accountsEnabled: true, phase03: extension, clock })
  const at = moment => { instant = moment ? new Date(moment) : null }
  const legacy = legacyBook(port, engine, clock)
  const seeded = await seedBook({ engine, port }, today, () => {}, at, { days, legacy })
  await seedPlanning(engine, today, seeded.start, at)
  await seedWealth(engine, today, seeded.start)
  return { port, engine, clock, today }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { engine } = await demoBook()
  const raw = await engine.exportBackup()
  const env = JSON.parse(raw)
  console.log(env.backupVersion, env.payload.capabilities, env.payload.log.length, raw.length)
}
