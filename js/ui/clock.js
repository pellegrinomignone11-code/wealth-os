import { displayRunway } from '../finance/freedom.js'
import { el, svg } from './dom.js'
import { formatMoney } from '../format/format.js'

export function freedomClock({ runway, unit, goal, cashCents, onCycle, onSettings }) {
  const days = runway.totalDays
  const progress = days == null ? 0 : Math.min(1, days / goal)
  const card = el('div', { class: 'card clock' })
  card.append(el('div', { class: 'sectionrow' }, [
    el('div', { class: 'signature', text: 'Freedom Clock' }),
    el('button', { class: 'quiet', type: 'button', 'aria-label': 'Impostazioni obiettivo', onclick: onSettings }, '···')
  ]))
  const button = el('button', { class: 'dial', type: 'button', 'aria-label': 'Cambia unità', onclick: onCycle })
  const face = svg('svg', { viewBox: '0 0 240 240' })
  face.append(svg('circle', { cx: '120', cy: '120', r: '105', fill: 'none', stroke: '#bba47a', 'stroke-width': '.45', opacity: '.35' }))
  face.append(svg('circle', { cx: '120', cy: '120', r: '96', fill: 'none', stroke: '#bba47a', 'stroke-width': '.5', opacity: '.2' }))
  face.append(svg('circle', {
    class: 'clockarc', cx: '120', cy: '120', r: '96', fill: 'none', stroke: '#c6b28a', 'stroke-width': '.9',
    pathLength: '100', 'stroke-dasharray': `${progress * 100} 100`, transform: 'rotate(-90 120 120)'
  }))
  for (let i = 0; i < 60; i++) {
    const angle = i * Math.PI / 30
    const inner = i % 5 === 0 ? 79 : 84
    face.append(svg('line', {
      class: 'ticks',
      x1: 120 + 87 * Math.sin(angle),
      y1: 120 - 87 * Math.cos(angle),
      x2: 120 + inner * Math.sin(angle),
      y2: 120 - inner * Math.cos(angle),
      stroke: '#bba47a',
      'stroke-width': i % 5 === 0 ? .8 : .4,
      opacity: i % 5 === 0 ? .8 : .35
    }))
  }
  const kicker = svg('text', { x: '120', y: '91', 'text-anchor': 'middle', 'font-size': '7', 'letter-spacing': '1.5' })
  kicker.textContent = 'AUTONOMIA FINANZIARIA'
  const value = svg('text', { class: 'days', x: '120', y: '137', 'text-anchor': 'middle' })
  value.textContent = displayRunway(days, unit)
  const unitText = svg('text', { x: '120', y: '157', 'text-anchor': 'middle', 'font-size': '8', 'letter-spacing': '4' })
  unitText.textContent = unit.toUpperCase()
  face.append(kicker, value, unitText)
  button.append(face)
  const months = days == null ? null : (days * 12 / 365.2425).toFixed(1)
  card.append(button)
  card.append(el('h3', { 'data-sensitive': '', text: days == null ? 'Inserisci le spese mensili' : `${months} mesi di autonomia` }))
  card.append(el('small', { 'data-sensitive': '', text: days != null && days >= goal ? '✓ Obiettivo raggiunto' : `Obiettivo: ${goal} giorni` }))
  const stats = el('div', { class: 'grid clockstats' })
  stats.append(metric('Riserva disponibile', formatMoney(cashCents)))
  stats.append(metric('Obiettivo', `${goal} giorni`))
  card.append(stats)
  card.append(el('p', { class: 'quote', text: 'Non accumulare soltanto denaro. Accumula tempo.' }))
  card.append(el('small', { text: 'Tocca il quadrante per cambiare unità. Stima su liquidità totale e spese correnti, esclusi rimborsi extra e accantonamenti. Gli obiettivi non vengono sottratti: la Free Financial Runway non è ancora calcolata.' }))
  return card
}

function metric(label, value) {
  return el('div', { class: 'card' }, [el('small', { text: label }), el('div', { class: 'metric', text: value })])
}
