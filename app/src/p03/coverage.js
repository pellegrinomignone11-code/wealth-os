// Phase 03 · D76 — the app's reading of the shared coverage contract (engine/phase03/coverage.js): the person's
// declaration (record «coverage/book»), the closed periods, the reconciliation differences still open, the first
// recorded economic movement. The same object feeds Analisi, Revisione mensile, Movimenti and the Home link, so they
// state coverage alike. Writes only through engine commands (data.commit).
import * as data from '../app/data.js'
import { coverage } from '../../../engine/phase03/coverage.js'

export async function readCoverage() {
  const ctx = await data.store.engine.context()
  const [record, book] = await data.store.port.transaction(['records', 'books'], 'readonly', async tx =>
    [await tx.get('records', [ctx.activeBookId, 'coverage:book']), await tx.get('books', ctx.activeBookId)])
  return { declaration: record?.state === 'active' ? record.value : null, version: record?.version ?? 0, closed: book?.meta.closed ?? [] }
}
export async function coverageFor(firstData, today = data.now().date) {
  const [{ declaration, closed }, incomplete] = await Promise.all([readCoverage(), data.incompleteMonths()])
  return coverage({ today, firstData, declaration, closed, incomplete })
}
export async function saveCoverage(version, value, scope) {
  return data.commit({ id: `p03-cov-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, action: 'meta.put', kind: 'coverage', key: 'book', expectedVersion: version, value }, scope)
}
// Labels shared by every screen (Design System § 9 vocabulary).
export const COVERAGE_LABEL = { confirmed: 'Copertura confermata', partial: 'Copertura parziale', unknown: 'Copertura non confermata', none: 'Nessun dato',
  future: 'Periodo futuro', incomplete: 'Incompleto' }
