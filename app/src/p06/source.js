import * as data from '../app/data.js'
import { planningBase } from '../p04/source.js'
import { readRows } from '../../../engine/phase05/read.js'
import { forecastInput } from '../../../engine/phase06/input.js'
import { sameScope } from '../../../engine/phase06/scenarios.js'

export const scope = async () => {
  const c = await data.store.engine.context()
  return { bookId: c.activeBookId, generation: c.generation, revision: c.revision, date: data.now().date }
}

export async function readForecast() {
  const before = await scope()
  if (data.protectedBook() || !before.bookId) throw new Error('Il libro non è disponibile per una previsione verificata.')
  await data.store.engine.verify(before.bookId)
  const [rows, planning] = await Promise.all([readRows(data.store.port), planningBase()])
  const view = await data.store.engine.accountsView({ through: before.date })
  if (!sameScope(before, await scope()) || rows.bookId !== before.bookId || planning.today !== before.date) throw new Error('Il libro è cambiato durante la lettura. Riprova.')
  return forecastInput({ rows, view, reserves: planning.reserves, essentialOf: planning.essentialOf, date: before.date,
    context: { ...before, activeBookId: before.bookId } })
}

export async function saveScenario(command, basis) {
  return data.commit(command, { activeBookId: basis.bookId, generation: basis.generation }, async context => {
    if (!sameScope(basis, { ...context, bookId: context.activeBookId, date: data.now().date })) {
      throw new Error('Lo scenario è obsoleto. Aggiorna il libro prima di salvare.')
    }
  })
}
