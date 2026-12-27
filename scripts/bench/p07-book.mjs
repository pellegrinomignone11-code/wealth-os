// Phase 07 M5 — synthetic books of about N movements for the benchmarks and the equivalence test: the Phase 06 demo book
// of the corpus (planning, wealth, reconciliations, …) preceded by years of ordinary history on accounts of its own, in
// chronological order. Every command is replayed by the real planner when the book is restored. Deterministic.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { compileSnapshot, encodeBackup } from '../../engine/application/snapshot.js'
import { reconciliationEvidence } from '../../engine/accounts/commands.js'
import { PHASE06 } from '../../engine/phase06/index.js'

const demo = () => JSON.parse(readFileSync(fileURLToPath(new URL('../../engine/compat/corpus/p07/demo-phase06.archive.json', import.meta.url)), 'utf8')).payload
export const TODAY = '2026-06-15'
const START = Date.parse('2017-01-01T00:00:00Z'), DAYS = 3310 // up to 2026-01-24, before the demo opens
const PLACES = [['groceries', 'Mercato'], ['bar', 'Bar'], ['transport', 'Metro'], ['restaurants', 'Osteria'], ['home', 'Bolletta'], ['shopping', 'Negozio'], ['health', 'Farmacia'], ['leisure', 'Cinema']]

export function syntheticSnapshot(movements) {
  const p = demo(), log = p.audit.map(({ command, clock, plan }) => ({ command, clock, ...(plan ? { plan } : {}) }))
  // The demo book starts as a Phase 01 book with an aggregate balance: it stays first, dated at the start of the history.
  const early = value => JSON.parse(JSON.stringify(value).replaceAll('2026-01-26', '2017-01-01'))
  for (const entry of log.slice(0, 3)) entry.command = early(entry.command)
  const setup = log.filter(({ command: c }, i) => i < 3 || c.action === 'account' && c.account.openingDate === '2000-01-01')
  const rest = log.filter(entry => !setup.includes(entry))
  const clock = date => ({ today: date, timestamp: date + 'T10:00:00.000Z' })
  const first = '2017-01-01', history = []
  const open = (id, label, type, openingMinor) => history.push({ clock: clock(first), command: { id: 'open-' + id, action: 'account.open', equityId: 'equity', type, terms: {}, openingMinor,
    account: { id, label, class: 'asset', monetary: true, openingDate: first, currency: 'EUR' } } })
  open('storico', 'Conto storico', 'current', '5000000'); open('storico-contanti', 'Contanti storici', 'cash', '100000')
  const extra = Math.max(0, movements - p.events.length)
  for (let i = 0; i < extra; i++) {
    const date = new Date(START + Math.floor(i * DAYS / extra) * 86400000).toISOString().slice(0, 10), r = i % 20
    const [categoryId, place] = PLACES[i * 7 % PLACES.length]
    const movement = r === 0 ? { type: 'income', date, minor: String(30000 + i % 900), accountId: 'storico', categoryId: 'salary', reason: 'Stipendio' }
      : r === 1 ? { type: 'transfer', date, minor: '2000', accountId: 'storico', to: 'storico-contanti', reason: 'Prelievo' }
        : { type: 'expense', date, minor: String(150 + i * 37 % 4000), accountId: r % 6 === 5 ? 'storico-contanti' : 'storico', categoryId, reason: place + ' ' + (i % 40) }
    history.push({ clock: clock(date), command: { id: 'h' + i, action: 'money.record', movement } })
  }
  return { datasetVersion: p.datasetVersion, metricsVersion: 1, lineageId: p.lineageId, timezone: p.timezone, archive: p.archive, capabilities: p.capabilities, log: [...setup, ...history, ...rest] }
}
// A balance check stores the evidence of the book as it was: taken again here, because more history comes before it.
export async function syntheticBook(movements) {
  const snapshot = syntheticSnapshot(movements)
  const compiled = await compileSnapshot(snapshot, { ...PHASE06, planner: async (meta, command, clock, reader, managed) => {
    if (command.action === 'reconcile.record') command.evidence = await reconciliationEvidence(meta, command.observation, reader, clock.today)
    return PHASE06.planner(meta, command, clock, reader, managed)
  } })
  return { raw: await encodeBackup(snapshot, undefined, PHASE06), events: compiled.events.length, commands: snapshot.log.length }
}
