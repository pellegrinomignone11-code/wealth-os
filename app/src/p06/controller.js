import { scaled } from '../ui/scale.js'
import { addMonthsToDate, monthEndDate, validDate } from '../../../engine/phase04/dates.js'
import { decimal, decimalText } from '../../../engine/phase05/decimal.js'
import { compare, sameScope } from '../../../engine/phase06/scenarios.js'
import { monthEvents, normalize } from '../../../engine/phase06/input.js'
import { event, project, targetCapital } from '../../../engine/phase06/project.js'
import { readForecast, saveScenario, scope } from './source.js'
import { css, draw, unavailable } from './view.js'

const minor = (value, { signed = false, optional = false } = {}) => {
  const match = /^(-?)(0|[1-9]\d{0,8})(?:[,.](\d{1,2}))?$/.exec(value.trim())
  if (optional && !value.trim()) return null
  if (!match || (!signed && match[1])) throw new Error('Indica un importo valido in euro.')
  return (BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'))) * (match[1] ? -1n : 1n)
}
const defaults = { income: '0', expense: '0', investment: '0', from: '', to: '', incomeEnd: '', essentialOnly: 'no',
  purchase: '', purchaseDate: '', debt: '', debtDate: '', debtCost: '', financing: '', rateShock: '' }
const initial = () => ({ ...defaults, annual: '', rate: '', investable: '', contribution: '', funding: '', flat: 'no',
  'base-income': '', 'base-expense': '', 'base-investment': '' })
const baseKeys = ['funding', 'flat', 'base-income', 'base-expense', 'base-investment']
const next = { forecast: ['cash', 'wealth', 'debt', 'assumptions', 'calendar', 'scenarios', 'stress', 'goal', 'income', 'independence'],
  cash: ['calendar'], scenarios: ['edit'], stress: ['edit'] }

export function installForecast(app, ui, actions) {
  const st = { path: [], months: 12, calendar: 0, fields: initial(), confirmed: initial(), stress: null, custom: null, capital: null,
    contribution: null, keepInvestment: false, error: '', editTarget: 'custom', input: null }
  const go = id => { st.path.push(id); st.error = '' }
  const snapshot = () => st.input.opening
  const dateSet = () => {
    const date = snapshot().date
    return { ...defaults, from: date, to: addMonthsToDate(date, st.months) }
  }
  const baseOptions = fields => {
    const funding = fields.funding || null
    const values = Object.fromEntries(['income', 'expense', 'investment'].map(key => [key, minor(fields['base-' + key], { optional: true })]))
    return { funding, flat: fields.flat === 'yes', manual: monthEvents(snapshot().date, values, funding) }
  }
  const draftFrom = (id, fields) => {
    const { from, to, incomeEnd } = fields
    if (!validDate(from) || !validDate(to) || from < snapshot().date || from > to) throw new Error('Indica un intervallo valido.')
    if (incomeEnd && (!validDate(incomeEnd) || incomeEnd < from || incomeEnd > to)) throw new Error('La fine della variazione del reddito deve rientrare nell’intervallo.')
    const annualRate = fields.rateShock.trim().replace(',', '.')
    const rateUnits = annualRate ? decimal(annualRate) : null
    if (rateUnits !== null && rateUnits % 100n !== 0n) throw new Error('Indica al massimo sei decimali per la variazione del tasso.')
    const rate = rateUnits === null ? null : rateUnits / 100n
    const principal = minor(fields.debt, { optional: true }) ?? 0n
    const date = fields.debtDate || from
    if ((rate !== null || principal > 0n) && (!fields.financing || !validDate(date) || date <= snapshot().date)) {
      throw new Error('Per ricalcolare il piano indica finanziamento e data futura.')
    }
    const purchase = minor(fields.purchase, { optional: true })
    if (purchase !== null && (!validDate(fields.purchaseDate) || fields.purchaseDate <= snapshot().date)) throw new Error('Indica una data futura per l’acquisto.')
    const funding = fields.funding || null, extra = []
    if ((purchase !== null || principal > 0n) && !st.input.accountIds.has(funding)) throw new Error('Conferma nel Base il conto per l’acquisto o il rimborso.')
    if (rate !== null && date > to) throw new Error('La variazione di tasso deve iniziare entro la fine dello scenario.')
    if (purchase !== null) extra.push({ id: 'scenario:purchase', date: fields.purchaseDate, type: 'expense', minor: purchase, label: 'Acquisto ipotetico (consumo)' })
    if (principal > 0n) extra.push({ id: 'scenario:principal', date, type: 'installment', minor: principal, principal, interest: 0n,
      cost: minor(fields.debtCost, { optional: true }) ?? 0n, label: 'Rimborso extra ipotetico' })
    const financing = st.input.loans.get(fields.financing)
    const change = rate !== null || principal > 0n ? {
      id: fields.financing, date, rate, to, principal, variable: financing?.variable,
    } : null
    const revised = normalize(st.input, { ...baseOptions(fields), funding, extra, change })
    const edits = ['income', 'expense', 'investment'].map(source => ({
      source, from, to: source === 'income' && incomeEnd ? incomeEnd : to,
      essentialOnly: source === 'expense' && fields.essentialOnly === 'yes', delta: minor(fields[source], { signed: true }),
    }))
    return { id, name: id === 'stress' ? 'Stress personalizzato' : 'Scenario personalizzato', scope: snapshot(), edits, events: revised.events,
      missing: revised.snapshot.missing, fields: { ...fields } }
  }
  const results = () => {
    const b = normalize(st.input, baseOptions(st.confirmed))
    const [base] = compare(b.snapshot, b.events, [], st.months)
    const variant = draft => draft ? compare({ ...b.snapshot, missing: draft.missing }, draft.events, [{ ...draft, events: [] }], st.months)[1] : null
    const goalRow = st.input.reserveRows.find(r => r.id === st.goalId)
    const goal = goalRow && st.contribution !== null ? project(b.snapshot, [
      ...b.events, ...Array.from({ length: 60 }, (_, i) => {
        const date = monthEndDate(addMonthsToDate(snapshot().date, i + 1).slice(0, 7))
        return event({ id: 'goal:' + date, date, type: 'reserve', label: 'Accantonamento', minor: st.contribution, source: 'goal' })
      }),
    ], st.months) : null
    const without = b.events.filter(e => e.type !== 'income' && (st.keepInvestment || e.type !== 'investment'))
    return [base, variant(st.stress), variant(st.custom), goal, project(b.snapshot, without, st.months)]
  }
  const run = fn => async (...args) => {
    try { st.error = ''; await fn(...args) } catch (error) { st.error = error.message || 'Operazione non disponibile.' }
  }
  const fresh = async () => {
    st.input = await readForecast()
    st.fields = { ...initial(), ...dateSet() }
    st.notice = ''
    st.calendar = 0
    st.confirmed = { ...st.fields }
    st.stress = st.custom = st.capital = null
    st.contribution = null
    st.goalId = st.input.reserveRows.find(r => r.def.kind === 'goal')?.id ?? ''
  }
  Object.assign(actions, {
    'p06-open': run(async () => { st.returnTo = ui.tab; st.path = ['forecast']; ui.tab = 'forecast'; await fresh() }),
    'p06-refresh': run(fresh),
    'p06-back': () => { st.error = ''; if (st.path.length > 1) st.path.pop(); else ui.tab = st.returnTo },
    'p06-go': (_, el) => {
      const view = st.path.at(-1), id = el.dataset.id
      if (!next[view]?.includes(id)) return
      if (id === 'edit') {
        st.editTarget = view === 'stress' ? 'stress' : 'custom'
        Object.assign(st.fields, dateSet(), st[st.editTarget]?.fields, Object.fromEntries(baseKeys.map(key => [key, st.confirmed[key]])))
      }
      go(id)
    },
    'p06-horizon': (_, el) => { st.months = Number(el.dataset.id); st.calendar = 0 },
    'p06-month': (_, el) => { st.calendar = Math.max(0, Math.min(st.months, st.calendar + Number(el.dataset.id))) },
    'p06-toggle-investment': () => { st.keepInvestment = !st.keepInvestment },
    'p06-goal': run(() => { st.contribution = minor(st.fields.contribution) }),
    'p06-capital': run(() => {
      const rateText = st.fields.rate.trim().replace(',', '.')
      const scaled = rateText ? decimal(rateText, { positive: true }) : null
      if (scaled !== null && scaled % 100n !== 0n) throw new Error('Indica al massimo sei decimali per la percentuale.')
      st.capital = targetCapital(minor(st.fields.annual, { optional: true }), scaled === null ? null : decimalText(scaled / 100n),
        minor(st.fields.investable, { optional: true }))
    }),
    'p06-base': run(() => {
      const fields = { ...st.confirmed, ...Object.fromEntries(baseKeys.map(key => [key, st.fields[key]])) }
      baseOptions(fields)
      st.confirmed = fields
      st.stress = st.custom = null
      st.path.pop()
    }),
    'p06-recalculate': run(() => {
      const draft = draftFrom(st.editTarget, st.fields)
      compare(snapshot(), draft.events, [{ ...draft, events: [] }], 60)
      st[st.editTarget] = draft
      st.path.pop()
    }),
    'p06-reset': () => { st[st.editTarget] = null; st.path.pop() },
    'p06-save': run(async (_, el) => {
      const draft = st[el.dataset.id]
      if (!draft) return
      const basis = { bookId: snapshot().bookId, generation: snapshot().generation, revision: snapshot().revision, date: snapshot().date }
      const key = draft.id
      const old = st.input.saved.find(r => r.key === key)
      const inputs = Object.fromEntries([...Object.keys(defaults), ...baseKeys].map(name => [name, draft.fields[name]]))
      const command = draft.saveCommand ??= { id: 'p06-save-' + crypto.randomUUID(), action: 'forecast.scenario', key, expectedVersion: old?.version ?? 0,
        value: { name: draft.name, months: st.months, basis, inputs } }
      await saveScenario(command, basis)
      await fresh()
      st.notice = 'Ipotesi salvate. Nessun movimento registrato.'
    }),
    'p06-load': run((_, el) => {
      const r = st.input.saved.find(row => row.key === el.dataset.id)
      if (!r) return
      const basis = r.value.basis
      if (!sameScope(snapshot(), { ...basis, revision: basis.revision + 1 })) throw new Error('Scenario obsoleto o di un’altra attivazione del libro.')
      const fields = { ...initial(), ...r.value.inputs }
      const draft = draftFrom(r.key, fields)
      const stableBase = { ...st.confirmed, ...Object.fromEntries(baseKeys.map(key => [key, fields[key]])) }
      baseOptions(stableBase)
      st.confirmed = stableBase
      st.stress = st.custom = null
      st[r.key] = draft
      st.months = r.value.months
    }),
  })
  app.addEventListener('input', ({ target }) => {
    if (ui.tab !== 'forecast' || !target.dataset.field?.startsWith('p06-')) return
    const key = target.dataset.field.slice(4)
    if (key === 'goalId') { st.goalId = target.value; st.contribution = null; return }
    if (Object.hasOwn(st.fields, key)) {
      st.fields[key] = target.value
      if (['annual', 'rate', 'investable'].includes(key)) st.capital = null
    }
  })
  const style = document.createElement('style')
  style.textContent = scaled(css.replace(/(\d*\.?\d+)rem/g, 'calc($1 * 16 * var(--u))'))
  document.head.append(style)
  return async () => {
    if (!st.input || !sameScope(snapshot(), await scope())) return unavailable(st.error)
    try { return draw({ ...st, view: st.path.at(-1), privacy: ui.privacy }, results()) }
    catch (error) { return unavailable(error.message) }
  }
}
