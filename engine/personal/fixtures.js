// Test fixture only (never in a bundle): the copy a build before R5 (718cefe) could write, with a malformed key record.
// The same command goes through the same planner with `live` off for that command alone, as that build judged it.
import { createEngine } from '../application/engine.js'
import { memoryStore } from '../persistence/memory.js'
import { PHASE06M } from './index.js'
import '../compat/rules-m4.js'

export async function withoutSealedCheck(raw, value) {
  const earlier = { ...PHASE06M, planner: (meta, command, clock, reader, live) => PHASE06M.planner(meta, command, clock, reader, command.kind === 'iban-key' ? false : live) }
  const engine = createEngine(memoryStore({ extraStores: earlier.stores }), { accountsEnabled: true, phase03: earlier, clock: () => ({ today: '2026-12-31', timestamp: '2026-12-31T10:00:00.000Z' }) })
  const p = await engine.previewRestore(raw), s = await engine.stageRestore({ bookId: 'b', raw, expected: p.expected, confirmation: p.confirmation })
  await engine.activate('b', p.expected, s.checksum)
  const c = await engine.context()
  await engine.dispatch({ id: 'before-r5', action: 'personal.put', kind: 'iban-key', key: 'book', expectedVersion: 0, value, scope: { activeBookId: c.activeBookId, generation: c.generation } }, c)
  return (await engine.prepareBackup()).raw
}
