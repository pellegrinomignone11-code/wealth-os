// Phase 03 · shared economic projection (D69, D71, D72; gate «Proiezione economica condivisa»). Pure: one policy for
// Movimenti, Home and CSV, and the input contract for Budget and Spending Intelligence.
//
// Policy, per event (effect = − Σ postings on income/expense categories, as the ledger):
//   ordinary        counted in the month of its date (expenses, income, refunds, ordinary reversals);
//   historical      an adjustment fixed at registration as referring to a closed period (claim historical-adjustment:
//                   D71 reversals, D72 reclassifications and their reversals). Never ordinary consumption of the month
//                   it is recorded in: reported apart, with its reference period;
//   reclassification zero in every total; in the «updated analysis» its category effects move to the reference period.
// Transfers and technical balance corrections have no economic effect (only a transfer fee, an expense, counts).
// Each movement counts once: tags never multiply it, combined filters deduplicate on the movement id.

const ECONOMIC = new Set(['income', 'expense'])

export function projectMonth(movements, month, classOf, { view = 'historical' } = {}) {
  let income = 0n, expenses = 0n, count = 0
  const historical = { income: 0n, expenses: 0n, count: 0, periods: new Set() }
  const byCategory = new Map()
  const add = (id, minor) => byCategory.set(id, (byCategory.get(id) ?? 0n) + minor)
  for (const m of movements) {
    const own = m.date.startsWith(month)
    const reference = m.historical?.period ?? null
    if (own && reference) {
      historical.count++
      historical.periods.add(reference)
      for (const c of m.categories) {
        if (classOf(c.id) === 'income') historical.income += c.minor
        else if (classOf(c.id) === 'expense') historical.expenses -= c.minor
      }
    } else if (own) {
      count++
      for (const c of m.categories) {
        if (!ECONOMIC.has(classOf(c.id))) continue
        if (classOf(c.id) === 'income') income += c.minor
        else { expenses -= c.minor; add(c.id, -c.minor) }
      }
    }
    // Updated analysis (D72): reclassifications that refer to this month move its categories, totals unchanged.
    if (view === 'updated' && reference === month && (m.kind === 'reclassification' || m.reclassifies)) {
      for (const c of m.categories) if (classOf(c.id) === 'expense') add(c.id, -c.minor)
    }
  }
  return { month, income, expenses, net: income - expenses, count, byCategory,
    historical: { ...historical, periods: [...historical.periods].sort() } }
}

// Budget / Spending Intelligence input contract (D69): per month, per category, consumption only, one figure per
// movement and category; tags as a deduplicated set per movement; historical adjustments excluded and listed apart.
export function spendingInput(movements, month, classOf, tagsOf = () => [], { view = 'historical' } = {}) {
  const p = projectMonth(movements, month, classOf, { view })
  const byTag = new Map()
  for (const m of movements) {
    if (!m.date.startsWith(month) || m.historical) continue
    const spent = m.categories.reduce((sum, c) => classOf(c.id) === 'expense' ? sum - c.minor : sum, 0n)
    for (const tag of new Set(tagsOf(m))) byTag.set(tag, (byTag.get(tag) ?? 0n) + spent)
  }
  return { month, view, expenses: p.expenses, income: p.income, byCategory: p.byCategory, byTag, historical: p.historical }
}
