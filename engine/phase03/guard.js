// D83 — protection of a Phase 03 QA book that the rules of this build cannot replay (Structural Hardening § 4).
// Option A (PO): the D77 rules are the corrected ones; books of earlier QA builds whose log relied on the earlier rules
// are synthetic and are recreated. Such a book, if it is the active one, is protected BEFORE any new write:
//   · the app runs guardBook right after opening the database, before anything else writes (structure, fees, seeding,
//     the screens, another tab: a tab of this build writes only after its own guard);
//   · the protection is a command of the book (book.protect, traceable): from then on the planner refuses every write
//     to it, in the write transaction itself (BOOK_PROTECTED), whoever sends it;
//   · nothing is deleted or changed: the way out is explicit (a new book; the protected one stays, retained).
// Books without decisions under contract d77 cannot be affected and are not replayed here. Production (V4.2) does not
// load this engine at all.

// Errors of the replay that are not about the book's content: they say nothing on its compatibility.
import { classifyReplay, protectionKind, protectionReason } from './reconstruction.js'

const TRANSIENT = new Set(['STALE_CONTEXT', 'PURGE_PENDING', 'BOOK_NOT_AVAILABLE', 'QUOTA_EXCEEDED'])

// → { state: 'none' } (no active book), { state: 'compatible', verified }, { state: 'protected', reason, since }.
// verify: the capabilities whose books are replayed (Phase 03: d77-association; Phase 04 adds p04-planning, D99).
export async function guardBook(engine, port, { verify = ['d77-association'] } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const context = await engine.context()
    if (!context.activeBookId) return { state: 'none' }
    const bookId = context.activeBookId
    const { book, protection } = await port.transaction(['books', 'records'], 'readonly', async tx =>
      ({ book: await tx.get('books', bookId), protection: await tx.get('records', [bookId, 'protection:book']) }))
    // FC-04: the barrier mark (indexed-db.js) is lifted only on the context that was verified or protected.
    const lift = async () => { if ((context.unverified ?? []).includes(bookId)) await engine.clearVerification(context) }
    if (protection?.state === 'active') {
      try { await lift() } catch (error) { if (error.code === 'STALE_CONTEXT') continue; throw error }
      return { state: 'protected', reason: protection.value.reason, kind: protectionKind(protection.value.reason), since: protection.value.since, bookId }
    }
    if (!(book?.capabilities ?? []).some(c => verify.includes(c))) {
      try { await lift() } catch (error) { if (error.code === 'STALE_CONTEXT') continue; throw error }
      return { state: 'compatible', verified: false, bookId }
    }
    let failure = null
    try { await engine.verify(bookId) } catch (error) {
      if (!error?.code || TRANSIENT.has(error.code)) throw error
      failure = classifyReplay(error) // FC-06: economic, derived projection or corruption
    }
    if (failure === null) {
      try { await lift() } catch (error) { if (error.code === 'STALE_CONTEXT') continue; throw error }
      return { state: 'compatible', verified: true, bookId }
    }
    try {
      const result = await engine.dispatch({ id: 'd83-protect', action: 'book.protect', rule: 'D83', reason: protectionReason(failure) }, context)
      void result
    } catch (error) {
      if (error.code === 'STALE_CONTEXT') continue // another book or generation now: guard that one
      if (error.code !== 'BOOK_PROTECTED') throw error // protected meanwhile by another tab: read it again
      continue
    }
  }
  throw Object.assign(new Error('Contesto cambiato durante la verifica'), { code: 'STALE_CONTEXT' })
}
