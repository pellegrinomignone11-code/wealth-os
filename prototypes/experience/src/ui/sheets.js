// Secondary sheets reached from the Home (verification flows) and the approved bottom navigation.
// They keep the shared tokens; their full Signature redesign waits for the approval of Home and Quick Entry.
import { escape, money, plain } from './components.js'
import { glyph } from './glyphs.js'

export function nav(tab) {
  const item = (id, icon, label) => `<button class="${id === tab ? 'on' : ''}" data-tab="${id}" ${id === tab ? 'aria-current="page"' : ''}>${glyph(icon, 23)}<span>${label}</span></button>`
  return `<nav class="signature-nav">${item('home', 'home', 'Home')}${item('accounts', 'accounts', 'Conti')}
    <button class="new" data-action="quick" aria-label="Nuovo movimento">${glyph('plus', 22)}<span>Nuovo</span></button>
    ${item('wealth', 'wealth', 'Patrimonio')}${item('more', 'more', 'Altro')}</nav>`
}

const shortDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const top = title => `<div class="texture quiet" aria-hidden="true"></div><button class="grabber" data-action="close" aria-label="Chiudi">${glyph('down', 26)}</button><h1 class="quick-title">${escape(title)}</h1>`

export function differenceView(s, categories) {
  const delta = BigInt(s.row.evidence.delta), abs = (delta < 0n ? -delta : delta).toString()
  return `<div class="quick flow" role="dialog" aria-modal="true" aria-label="Differenza da classificare">${top('Verifica saldo')}
    <p class="entry-amount">${money(abs)}</p>
    <p class="done-detail">In banca risultano ${delta < 0n ? 'meno' : 'più'} soldi che nel libro, all’estratto del ${shortDate(s.row.date)}. Il saldo è già allineato; resta da capire perché.</p>
    ${delta < 0n ? `<p class="label">Era una spesa dimenticata?</p><div class="options grid">${categories.ids.map(id => `<button class="option ${s.categoryId === id ? 'on' : ''}" data-action="category" data-id="${id}"><span><span>${escape(categories.label(id))}</span></span></button>`).join('')}</div>
      <button class="register" data-action="classify" data-choice="missing-expense" ${s.categoryId && !s.busy ? '' : 'disabled'}>${glyph('check', 20)}<span>Registra come spesa</span></button>` : ''}
    <button class="soft wide" data-action="classify" data-choice="opening" ${s.busy ? 'disabled' : ''}>Il saldo iniziale era sbagliato</button>
    <button class="text-button" data-action="close">Non lo so ancora</button>
    <p class="done-meta">La rettifica già registrata viene stornata e sostituita: la liquidità non cambia di nuovo e lo storico resta completo.</p></div>`
}

export function holdView(s, label) {
  return `<div class="quick flow" role="dialog" aria-modal="true" aria-label="Preautorizzazione">${top('Preautorizzazione')}
    <p class="entry-amount">${money(s.hold.remaining)}</p>
    <p class="done-detail">${escape(label)} · carta di debito. Hai già registrato ${escape(s.paid?.merchant ?? '')} ${s.paid ? plain(s.paid.minor) : ''}${s.paid ? ' il ' + shortDate(s.paid.date) : ''}: probabilmente è la stessa operazione.</p>
    <p class="done-meta">Liberare l’importo non registra una nuova spesa: toglie solo la somma impegnata. Nulla viene liberato senza la tua conferma.</p>
    <button class="register" data-action="release" ${s.busy ? 'disabled' : ''}>${glyph('check', 20)}<span>Sì, è la stessa: libera ${plain(s.hold.remaining)}</span></button>
    <button class="soft wide" data-action="keep-hold">No, sono operazioni diverse</button></div>`
}

// Placeholder tabs: outside the scope of this redesign. Conti stays the approved screen and is not reproduced here.
export function placeholder(tab, timings) {
  const median = timings.length ? [...timings].sort((a, b) => a - b)[Math.floor(timings.length / 2)] : null
  const text = {
    accounts: ['Conti', 'La schermata Conti approvata resta il riferimento e non è modificata da questo prototipo.'],
    wealth: ['Patrimonio', 'Investimenti, immobili e mutui arrivano con la Phase 05.'],
    more: ['Altro', `Quick Entry: ${timings.length} registrazioni misurate, tempo mediano ${median === null ? 'N/D' : (median / 1000).toFixed(1).replace('.', ',') + ' s'}. Obiettivo indicativo: 3 secondi.`]
  }[tab]
  return `<main class="home"><div class="texture" aria-hidden="true"></div><h1 class="title spaced">${text[0]}</h1><p class="done-meta left">${escape(text[1])}</p>
    ${tab === 'more' ? '<button class="soft wide" data-action="reset">Ricrea i dati dimostrativi</button>' : ''}</main>`
}
