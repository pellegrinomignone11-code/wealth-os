// In-memory drafts. These commands produce no ledger entries or persisted scenario records.
import { requireThat } from '../domain/money.js'
import { validDate } from '../phase04/dates.js'
import { event, project } from './project.js'

export const sameScope = (a, b) => ['bookId', 'generation', 'revision', 'date'].every(key => a[key] === b[key])

export function compare(snapshot, base, drafts, months, options) {
  requireThat(drafts.length <= 2 && new Set(drafts.map(draft => draft.id)).size === drafts.length, 'FORECAST_SCENARIO_LIMIT')
  const result = [{ id: 'base', name: 'Scenario Base', ...project(snapshot, base, months, options) }]
  for (const draft of drafts) {
    requireThat(draft.id !== 'base' && sameScope(snapshot, draft.scope), 'STALE_FORECAST_SCENARIO')
    const edits = draft.edits ?? []
    requireThat(edits.every(edit => validDate(edit.from) && validDate(edit.to) && edit.from <= edit.to &&
      typeof edit.source === 'string' && typeof edit.delta === 'bigint'), 'INVALID_FORECAST_EDIT')
    const adjustedById = new Map()
    const revised = base.map(entry => {
      const applicable = edits.filter(edit => edit.source === entry.source && (!edit.essentialOnly || entry.essential) && entry.date >= edit.from && entry.date <= edit.to)
      if (!applicable.length || entry.minor === null) return entry
      requireThat(['income', 'expense', 'investment', 'valuation', 'credit'].includes(entry.type), 'FORECAST_TERMS_REQUIRE_APPROVED_ADAPTER')
      const adjusted = applicable.reduce((minor, edit) => minor + edit.delta, entry.minor)
      const minor = entry.type === 'valuation' || adjusted > 0n ? adjusted : 0n
      adjustedById.set(entry.id, minor)
      return event({ ...entry, minor })
    })
    const scheduled = revised.map(entry => adjustedById.has(entry.linkedCharge) ? event({ ...entry, minor: adjustedById.get(entry.linkedCharge) }) : entry)
    result.push({ id: draft.id, name: draft.name, ...project(snapshot, [...scheduled, ...(draft.events ?? [])], months, options) })
  }
  return result
}
