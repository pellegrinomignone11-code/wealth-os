import { validDate } from '../../../engine/phase04/dates.js'
import { decimal, decimalText } from '../../../engine/phase05/decimal.js'
import { compare } from '../../../engine/phase06/scenarios.js'
import { event, project, targetCapital } from '../../../engine/phase06/project.js'
import { contributions, events, noIncome, snapshot, stress } from './demo.js'
import { css, draw } from './view.js'

const minor = (value, { signed = false, optional = false } = {}) => {
  const match = /^(-?)(0|[1-9]\d{0,8})(?:[,.](\d{1,2}))?$/.exec(value.trim())
  if (optional && !value.trim()) return null
  if (!match || (!signed && match[1])) throw new Error('Indica un importo valido in euro.')
  return (BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'))) * (match[1] ? -1n : 1n)
}
const defaults = { income: '0', expense: '0', investment: '0', from: '2027-01-01', to: '2027-12-31', incomeEnd: '',
  purchase: '', purchaseDate: '', debt: '', debtDate: '' }
const initial = () => ({ ...defaults, annual: '18000', rate: '', investable: '10000', contribution: '250',
  'base-income': '2600', 'base-expense': '1400', 'base-investment': '300' })
const next = { forecast: ['cash', 'wealth', 'debt', 'assumptions', 'calendar', 'scenarios', 'stress', 'goal', 'income', 'independence'],
  cash: ['calendar'], scenarios: ['edit'], stress: ['edit'] }

export function installForecast(app, ui, actions) {
  const st = { path: [], months: 12, calendar: 0, fields: initial(), base: events, stress, custom: null, capital: null,
    contribution: 25000n, keepInvestment: false, error: '', editTarget: 'custom' }
  const go = id => { st.path.push(id); st.error = '' }
  const results = () => {
    const [base, stressResult, custom] = compare(snapshot, st.base, [st.stress, st.custom].filter(Boolean), st.months, { preserve: false })
    const goal = project(snapshot, [...st.base, ...contributions(st.contribution)], st.months)
    const without = { ...noIncome, edits: noIncome.edits.filter(edit => !st.keepInvestment || edit.source !== 'investment').map(edit => {
      const current = st.base.find(entry => entry.source === edit.source)
      return { ...edit, delta: -current.minor }
    }) }
    const [, income] = compare(snapshot, st.base, [without], st.months)
    return [base, stressResult, custom, goal, income]
  }
  const run = fn => () => {
    try { fn(); st.error = '' } catch (error) {
      st.error = /[A-Z]{3,}_/.test(error.message) ? 'Controlla date e importi delle ipotesi. La configurazione non è applicabile al calendario.' : error.message
    }
  }
  const override = () => {
    const { from, to, incomeEnd } = st.fields
    if (!validDate(from) || !validDate(to) || from <= snapshot.date || from > to) throw new Error('Indica un intervallo futuro valido.')
    if (incomeEnd && (!validDate(incomeEnd) || incomeEnd < from || incomeEnd > to)) throw new Error('La fine della variazione del reddito deve rientrare nell’intervallo.')
    const edits = ['income', 'expense', 'investment'].map(source => ({
      source, from, to: source === 'income' && incomeEnd ? incomeEnd : to, delta: minor(st.fields[source], { signed: true }),
    }))
    const extras = []
    for (const [field, type, label] of [['purchase', 'expense', 'Acquisto ipotetico'], ['debt', 'installment', 'Rimborso extra ipotetico']]) {
      const value = minor(st.fields[field], { optional: true })
      const date = st.fields[field + 'Date']
      if (value === null && !date) continue
      if (value === null || !validDate(date) || date <= snapshot.date) throw new Error('Indica importo e data futuri per ' + label.toLowerCase() + '.')
      extras.push(event({ id: field + ':' + date, type, label, date, source: field, minor: value, account: 'demo',
        ...(type === 'installment' ? { principal: value, interest: 0n } : {}) }))
    }
    const isStress = st.editTarget === 'stress'
    const draft = { id: st.editTarget, name: isStress ? 'Stress personalizzato' : 'Scenario personalizzato', scope: snapshot, edits, events: extras }
    compare(snapshot, st.base, [draft], 60) // also validate beyond the currently visible horizon
    st[st.editTarget] = draft
    st[st.editTarget + 'Fields'] = Object.fromEntries(Object.keys(defaults).map(key => [key, st.fields[key]]))
    st.path.pop()
  }
  Object.assign(actions, {
    'p06-open': () => { st.returnTo = ui.tab; st.path = ['forecast']; st.error = ''; ui.tab = 'forecast' },
    'p06-back': () => { st.error = ''; if (st.path.length > 1) st.path.pop(); else ui.tab = st.returnTo },
    'p06-go': (_, el) => {
      const view = st.path.at(-1), id = el.dataset.id
      if (!next[view]?.includes(id)) return
      if (id === 'edit') {
        st.editTarget = view === 'stress' ? 'stress' : 'custom'
        Object.assign(st.fields, st[st.editTarget + 'Fields'] ?? (view === 'stress' ? { ...defaults, income: '-500', expense: '200', incomeEnd: '2027-03-31' } : defaults))
      }
      go(id)
    },
    'p06-horizon': (_, el) => { st.months = Number(el.dataset.id); st.calendar = 0 },
    'p06-month': (_, el) => { st.calendar = Math.max(0, Math.min(st.months - 1, st.calendar + Number(el.dataset.id))) },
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
      const values = Object.fromEntries(['income', 'expense', 'investment'].map(source => [source, minor(st.fields['base-' + source])]))
      st.base = events.map(e => Object.hasOwn(values, e.source) ? event({ ...e, minor: values[e.source] }) : e)
      st.path.pop()
    }),
    'p06-recalculate': run(override),
    'p06-reset': () => { st[st.editTarget] = st.editTarget === 'stress' ? stress : null; delete st[st.editTarget + 'Fields']; st.path.pop() },
  })
  app.addEventListener('input', ({ target }) => {
    if (ui.tab !== 'forecast' || !target.dataset.field?.startsWith('p06-')) return
    const key = target.dataset.field.slice(4)
    if (Object.hasOwn(st.fields, key)) {
      st.fields[key] = target.value
      if (['annual', 'rate', 'investable'].includes(key)) st.capital = null
    }
  })
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  return () => draw({ ...st, view: st.path.at(-1), privacy: ui.privacy }, results())
}
