// QA helper (tests and probes only): an engine whose live Phase 03 commands carry what the app adds before sending —
// the lifecycle contract of a plan, and the D68 conditions of a due read from the store at that moment
// (engine/phase03/read.js, the app's own read path). A command that already carries them is sent unchanged, so the
// tests of concurrency pass stale conditions explicitly.
import { canonical } from '../../application/canonical.js'
import { conditionsFor } from '../read.js'

export async function bindCommand(port, bookId, command) {
  if (command?.action === 'meta.put' && command.kind === 'recurrence' && command.contract === undefined) return { ...command, contract: 'lifecycle' }
  if (command?.action === 'plan.occurrence' && command.contract === 'd77' && command.confirmed === undefined)
    return { ...command, confirmed: await conditionsFor(port, bookId, command.recurrenceId, command.due) }
  if (command?.action === 'import.batch' && command.contract === 'd77' && Array.isArray(command.rows)) {
    const rows = []
    for (const row of command.rows) rows.push(row?.occurrence && row.occurrence.confirmed === undefined
      ? { ...row, occurrence: { ...row.occurrence, confirmed: await conditionsFor(port, bookId, row.occurrence.recurrenceId, row.occurrence.due) } } : row)
    return { ...command, rows }
  }
  return command
}
// A resend of the same command (a retry, an idempotency check) carries the conditions bound the first time, as the app's
// sheet keeps its command across retries.
export function bound(engine, port) {
  const sent = new Map()
  const bind = async (command, context) => {
    const key = canonical([context.activeBookId, command])
    if (!sent.has(key)) sent.set(key, await bindCommand(port, context.activeBookId, command))
    return sent.get(key)
  }
  // D87: as the app does, the command carries the scope (book, generation) of the context it is sent with.
  const scope = context => ({ activeBookId: context.activeBookId, generation: context.generation })
  return { ...engine, dispatch: async (command, context, ...rest) => engine.dispatch({ ...await bind(command, context), scope: scope(context) }, context, ...rest) }
}
