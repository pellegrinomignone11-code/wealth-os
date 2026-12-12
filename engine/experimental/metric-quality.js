// Metric quality and provenance — EXPERIMENTAL (Mandate 001, D25). Reusable by every later phase.
// No arbitrary confidence percentages: each figure carries one of a few named qualities, the sources it comes from
// and, when relevant, the gap that keeps it from being complete.
export const QUALITY = Object.freeze({
  verified: { label: 'Verificato', meaning: 'Calcolato dal libro contabile, che quadra.' },
  recorded: { label: 'Registrato', meaning: 'Completo rispetto a ciò che hai registrato; non collegato alla banca.' },
  incomplete: { label: 'Incompleto', meaning: 'Ci sono differenze ancora da classificare: l’importo è indicato.' },
  estimate: { label: 'Stima', meaning: 'Dipende da abbinamenti suggeriti e non ancora confermati.' },
  unavailable: { label: 'N/D', meaning: 'Non calcolabile in modo attendibile con i dati attuali.' },
  demo: { label: 'Dimostrativo', meaning: 'Dato di esempio: la funzione non è ancora disponibile.' }
})

export function metric({ id, label, value = null, quality, sources = [], gap = null, limitation = null }) {
  if (!QUALITY[quality]) throw Object.assign(new Error('INVALID_METRIC_QUALITY'), { code: 'INVALID_METRIC_QUALITY' })
  if (quality === 'unavailable' && value !== null) throw Object.assign(new Error('UNAVAILABLE_WITH_VALUE'), { code: 'UNAVAILABLE_WITH_VALUE' })
  if (quality === 'incomplete' && gap === null) throw Object.assign(new Error('INCOMPLETE_WITHOUT_GAP'), { code: 'INCOMPLETE_WITHOUT_GAP' })
  if (quality === 'unavailable' && !limitation) throw Object.assign(new Error('UNAVAILABLE_WITHOUT_REASON'), { code: 'UNAVAILABLE_WITHOUT_REASON' })
  return Object.freeze({ id, label, value, quality, qualityLabel: QUALITY[quality].label, sources, gap, limitation })
}

// The month as D25 requires: recorded flows stay visible with their gap; derived figures become N/D when a gap exists.
export function monthFigures({ income, expenses, unexplained, fullMonths = 0 }) {
  const gap = BigInt(unexplained) === 0n ? null : unexplained
  const flows = quality => quality === 'incomplete' ? { quality, gap } : { quality }
  const base = gap ? 'incomplete' : 'recorded'
  const sources = ['Movimenti registrati nel mese', 'Riconciliazioni del mese']
  const savingsReason = gap ? 'Differenze da classificare nel mese' : BigInt(income) <= 0n ? 'Nessuna entrata registrata nel mese' : null
  return {
    income: metric({ id: 'month-income', label: 'Entrate del mese', value: income, sources, ...flows(base) }),
    expenses: metric({ id: 'month-expenses', label: 'Uscite del mese', value: expenses, sources, ...flows(base) }),
    savingsRate: savingsReason
      ? metric({ id: 'savings-rate', label: 'Tasso di risparmio', quality: 'unavailable', sources, limitation: savingsReason })
      : metric({ id: 'savings-rate', label: 'Tasso di risparmio', quality: 'recorded', sources,
        value: (Number((BigInt(income) - BigInt(expenses)) * 1000n / BigInt(income)) / 10).toFixed(1) }),
    freedomClock: metric({ id: 'freedom-clock', label: 'Freedom Clock', quality: 'unavailable', sources: [],
      limitation: fullMonths < 3 ? `Servono almeno 3 mesi completi di uscite (ora ${fullMonths}) e il patrimonio investito (Phase 05)`
        : 'Richiede il patrimonio investito e i rendimenti (Phase 05)' })
  }
}
