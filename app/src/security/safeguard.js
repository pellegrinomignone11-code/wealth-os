// Phase 07 M4 (D147) — the engine as the app uses it: before the FIRST use of a new capability the book is archived.
// The rule is applied where it is certain: the planner of this build says, inside the write transaction, which
// capabilities a command needs. If one is new to the book the transaction is aborted (nothing written), the safety
// archive is made and verified, and the same command is sent again on the same revision. The engine is not modified.
import { saveSafetyArchive } from './archives.js'

const fail = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra })

// D148: a book written by a newer release is refused as a whole, before anything is written.
export function refuseNewerBook(book, extension) {
  if ((book?.capabilities ?? []).some(name => !extension?.capabilities.includes(name))) throw fail('BOOK_FROM_NEWER_RELEASE')
}

// A verified copy of the active book, or a refusal that says why: a book that cannot be read back is never «archived».
export async function verifiedCopy(engine) {
  let copy, reason
  try { copy = await engine.prepareBackup(); reason = copy.reason } catch (error) {
    if (!/^(KERNEL_|ARCHIVE_|INVALID_|REPLAY_)/.test(error?.code ?? '')) throw error
    reason = error.code
  }
  if (copy?.kind !== 'backup') throw fail('SAFETY_ARCHIVE_FAILED', { reason })
  return copy
}

export function safeguard(extension) {
  const known = new Map() // bookId → capabilities read from the book
  const sent = new Map() // command id → context it is sent on
  // V2-02: command id → context archived for it. One command only: a later one looks at the archive on the device again.
  const granted = new Map()
  const covered = (context, name, id) => known.get(context.activeBookId)?.has(name) ||
    (granted.get(id)?.activeBookId === context.activeBookId && granted.get(id).revision === context.revision)

  const guarded = extension && { ...extension, planner: async (meta, command, clock, reader, live) => {
    const change = await extension.planner(meta, command, clock, reader, live)
    const context = sent.get(command.id)
    // Only live writes sent through the app (the replay has no `scoped`); the protection of a book never waits.
    if (context && reader.scoped !== undefined && command.action !== 'book.protect') {
      const fresh = (change.capabilities ?? []).filter(name => !covered(context, name, command.id))
      if (fresh.length) throw fail('SAFETY_ARCHIVE_REQUIRED', { capabilities: fresh })
    }
    return change
  } }

  function protect(engine, port, build) {
    const read = context => port.transaction(['books'], 'readonly', tx => tx.get('books', context.activeBookId))
    // Read before the write, and still exact inside it: a capability is added only by a commit, which changes the
    // revision this command is bound to (STALE_CONTEXT). Another tab on a newer build is therefore covered too.
    const known_ = async context => { if (context?.activeBookId) refuseNewerBook(await read(context), extension) }
    async function archive(context, names, id = null) {
      if (typeof indexedDB === 'undefined') { granted.set(id, context); return } // a book in memory (Node tests): nothing durable to protect
      const book = await read(context)
      known.set(context.activeBookId, new Set(book?.capabilities ?? []))
      const fresh = names.filter(name => !covered(context, name, id))
      if (!fresh.length) return
      const copy = await verifiedCopy(engine)
      if (copy.context.bookId !== context.activeBookId || copy.context.revision !== context.revision) throw fail('STALE_CONTEXT')
      await saveSafetyArchive({ copy, reason: 'capacità', detail: fresh, build })
      granted.set(id, context)
    }
    return { ...engine,
      dispatch: async (input, expected, token) => {
        await known_(expected)
        if (!extension || !expected) return engine.dispatch(input, expected, token)
        sent.set(input.id, expected)
        try {
          try { return await engine.dispatch(input, expected, token) } catch (error) {
            if (error.code !== 'SAFETY_ARCHIVE_REQUIRED') throw error
            await archive(expected, error.capabilities, input.id)
            return await engine.dispatch(input, expected, token)
          }
        } finally { sent.delete(input.id); granted.delete(input.id) }
      },
      // The first atomic plan (D36) changes what an earlier release can read too.
      dispatchPlan: async (steps, expected, token) => {
        await known_(expected)
        if (expected?.activeBookId && !known.get(expected.activeBookId)?.has('d36-plans')) {
          const book = await read(expected)
          const plans = book?.capabilities?.includes('d36-plans') || await port.transaction(['audit'], 'readonly', async tx => (await tx.list('audit', [expected.activeBookId])).some(row => row.plan !== undefined))
          if (plans) known.set(expected.activeBookId, new Set([...(known.get(expected.activeBookId) ?? []), 'd36-plans']))
          else await archive(expected, ['d36-plans'])
        }
        return engine.dispatchPlan(steps, expected, token)
      }
    }
  }
  return { extension: guarded, protect }
}
