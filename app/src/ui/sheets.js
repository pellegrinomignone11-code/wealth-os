// Approved bottom navigation and the secondary sheets reached from the Home.
// The sheets share the Signature tokens (Design System § 11–12).
import { escape, ICON, ICON_LARGE, listRow, money, plain } from './components.js'
import { CATEGORY_GLYPH, glyph } from './glyphs.js'
import { QA_BUILD, protectedBook } from '../app/data.js'

// Five equal columns; every label on the same baseline; the central action differs only by its gold disc.
export function nav(tab) {
  const item = (id, icon, label, extra = '') => `<button class="${extra} ${id === tab ? 'on' : ''}" ${id === 'new' ? 'data-action="quick" aria-label="Nuovo movimento"' : `data-tab="${id}"`} ${id === tab ? 'aria-current="page"' : ''}>
    <span class="nav-icon">${glyph(icon, ICON_LARGE)}</span><span class="nav-label visually-hidden">${label}</span></button>`
  return `<nav class="signature-nav">${item('home', 'home', 'Home')}${item('accounts', 'accounts', 'Conti')}${item('new', 'plus', 'Nuovo', 'new')}${item('wealth', 'wealth', typeof __PHASE05__ !== 'undefined' && __PHASE05__ ? (globalThis.wealthModeLabel?.() ?? 'Piano') : typeof __PHASE04__ !== 'undefined' && __PHASE04__ ? 'Piano' : 'Patrimonio')}${item('more', 'more', 'Altro')}</nav>`
}

const shortDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const head = title => `<div class="texture quiet" aria-hidden="true"></div><header class="sheet-head"><button class="icon-button" data-action="close" aria-label="Chiudi">${glyph('down', ICON_LARGE)}</button><h1>${escape(title)}</h1><span></span></header>`

export function differenceView(s, categories) {
  const delta = BigInt(s.row.evidence.delta), abs = (delta < 0n ? -delta : delta).toString()
  return `<div class="quick flow" role="dialog" aria-modal="true" aria-label="Differenza da classificare">${head('Verifica saldo')}
    <p class="entry">${money(abs)}</p>
    <p class="body-muted">In banca risultano ${delta < 0n ? 'meno' : 'più'} soldi che nel libro, all’estratto del ${shortDate(s.row.date)}. Il saldo è già allineato; resta da capire perché.</p>
    ${delta < 0n ? `<p class="label">Era una spesa dimenticata? Scegli la categoria</p><div class="options">${categories.ids.map(id => `<button class="option ${s.categoryId === id ? 'on' : ''}" data-action="category" data-id="${id}">${glyph(CATEGORY_GLYPH[id] ?? 'more', ICON, 'accent')}<span class="row-text"><span>${escape(categories.label(id))}</span></span>${s.categoryId === id ? glyph('check', ICON, 'accent') : '<span></span>'}</button>`).join('')}</div>
      <button class="primary" data-action="classify" data-choice="missing-expense" ${s.categoryId && !s.busy ? '' : 'disabled'}>${glyph('check', ICON)}<span>Registra come spesa</span></button>` : ''}
    <button class="secondary" data-action="classify" data-choice="opening" ${s.busy ? 'disabled' : ''}>Il saldo iniziale era sbagliato</button>
    <button class="text-button" data-action="close">Non lo so ancora</button>
    <p class="caption center">La rettifica già registrata viene stornata e sostituita: la liquidità non cambia di nuovo e lo storico resta completo.</p></div>`
}

export function holdView(s, label) {
  return `<div class="quick flow" role="dialog" aria-modal="true" aria-label="Preautorizzazione">${head('Preautorizzazione')}
    <p class="entry">${money(s.hold.remaining)}</p>
    <p class="body-muted">${escape(label)} · scade il ${new Date(s.hold.expiresAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'Europe/Rome' })}. Hai già registrato ${escape(s.paid?.merchant ?? '')} ${s.paid ? plain(s.paid.minor) : ''}${s.paid ? ' il ' + shortDate(s.paid.date) : ''}: probabilmente è la stessa operazione.</p>
    <p class="caption center">Liberare l’importo non registra una nuova spesa: toglie solo la somma impegnata. Nulla viene liberato senza la tua conferma.</p>
    <button class="primary" data-action="release" ${s.busy ? 'disabled' : ''}>${glyph('check', ICON)}<span>Sì, è la stessa: libera ${plain(s.hold.remaining)}</span></button>
    <button class="secondary" data-action="keep-hold">No, sono operazioni diverse</button></div>`
}

// F002-2: an archive of an earlier build was found on this device. Stated explicitly; never replaced silently.
export function legacyView(found) {
  return `<div class="quick flow" role="alertdialog" aria-modal="true" aria-label="Archivio precedente trovato">${head('Archivio precedente')}
    <p class="body-muted">Su questo dispositivo c’è un archivio di una versione precedente di Wealth OS: ${escape(found.join(', '))}.</p>
    <p class="body-muted">È conservato così com’è: non viene letto, modificato né cancellato. ${__QA_BUILD__ ? 'Le cifre mostrate da questa versione sono un nuovo libro dimostrativo con dati sintetici, separato da quell’archivio.' : 'Questa versione usa un nuovo libro, separato da quell’archivio.'}</p>
    <button class="primary" data-action="legacy-ok">${glyph('check', ICON)}<span>Ho capito</span></button></div>`
}

// D83: the active book was written under rules this build cannot replay. It stays readable and untouched; it takes no
// new write. The way out is explicit: a new book (the protected one is kept, never deleted).
export function protectedView(p) {
  return `<div class="quick flow" role="alertdialog" aria-modal="true" aria-label="Libro protetto">${head('Libro protetto')}
    <p class="body-muted">Questo libro è stato scritto da una build precedente con regole che questa versione non può riprodurre${p?.since ? ' (verifica del ' + escape(p.since.split('-').reverse().join('/')) + ')' : ''}. Per proteggerlo non accetta nuove registrazioni.</p>
    ${p?.kind === 'projection' ? `<p class="body-muted" data-protection="projection">${escape(p.reason)} Questa versione calcola la data di pagamento come la più recente tra i pagamenti validi; la build precedente usava l’ultimo pagamento registrato.</p>`
      : p?.kind === 'corruption' ? `<p class="body-muted" data-protection="corruption">L’archivio non corrisponde al registro dei movimenti: non è una differenza di regole.</p>` : ''}
    <p class="body-muted">Resta sul dispositivo così com’è: niente viene cancellato o modificato. ${QA_BUILD ? 'Per continuare, crea un nuovo libro dimostrativo con dati sintetici.' : 'Per continuare, crea un nuovo libro.'}</p>
    <button class="primary" data-action="protected-new" ${p?.busy ? 'disabled' : ''}>${glyph('repeat', ICON)}<span>${QA_BUILD ? 'Crea un nuovo libro dimostrativo' : 'Crea un nuovo libro'}</span></button>
    ${p?.kind === 'corruption' ? '<button class="secondary" data-action="backup">Recupera da una copia</button>' : ''}
    <button class="secondary" data-action="protected-read">Consulta in sola lettura</button></div>`
}

// Placeholder tabs: outside the scope of this work. Conti stays the approved screen and is not reproduced here.
export function placeholder(tab, timings) {
  const median = timings.length ? [...timings].sort((a, b) => a - b)[Math.floor(timings.length / 2)] : null
  const qa = globalThis.WEALTH_QA
  if (tab === 'wealth') return `<main class="home"><div class="texture" aria-hidden="true"></div><section class="hero"><h1 class="title">Patrimonio</h1></section>
    <section class="block empty-state">${glyph('wealth', ICON_LARGE, 'accent')}<p>Investimenti, immobili e mutui</p>
    <p class="caption">Arrivano con la Phase 05. Il patrimonio netto è già in Home.</p></section></main>`
  // Altro: rows like Home's, the measures in one quiet caption at the end.
  const rows = [...(typeof __PHASE03__ !== 'undefined' && __PHASE03__ ? [listRow({ icon: 'repeat', label: 'Importa movimenti', detail: 'Da un estratto conto CSV, con anteprima e annullamento', action: 'import' }),
      listRow({ icon: 'shopping', label: 'Categorie', detail: 'Nomi, icone, sottocategorie e archivio', action: 'catalog', id: 'categories' }),
      listRow({ icon: 'percent', label: 'Esercenti e regole', detail: 'Alias, categoria predefinita, regole apprese', action: 'catalog', id: 'merchants' })] : []),
    ...(typeof __PHASE06__ !== 'undefined' && __PHASE06__ ? [listRow({ icon: 'wealth', label: 'Previsioni', action: 'p06-open' }), ...(globalThis.wealthTools ?? []).map(listRow)] : []),
    listRow({ icon: 'shield', label: 'Backup e ripristino', detail: 'Copia dell’intero libro, ripristino da una copia', action: 'backup' }),
    listRow({ icon: 'eye', label: 'Sicurezza dei dati', detail: 'Ultima copia, archivi di sicurezza, limiti noti', action: 'security' }),
    ...(__QA_BUILD__ ? [listRow({ icon: 'repeat', label: 'Ricrea i dati dimostrativi', detail: 'Solo nella build QA', action: 'reset' })] : []),
    ...(typeof __PHASE03__ !== 'undefined' && __PHASE03__ && protectedBook() ? [listRow({ icon: 'shield', label: 'Libro protetto', detail: 'Sola lettura: crea un nuovo libro per continuare', action: 'protected-open' })] : []),
    ...(globalThis.WEALTH_QA_CENTER ? [listRow({ icon: 'check', label: 'QA Center', detail: 'Test automatici e checkpoint', action: 'qa-center' })] : [])]
  const measure = `Quick Entry: ${timings.length} registrazioni misurate, tempo mediano ${median === null ? 'N/D' : (median / 1000).toFixed(1).replace('.', ',') + ' s'}. Obiettivo indicativo: 3 secondi.`
  const build = qa ? ` Pacchetto QA ${qa.version}, ${qa.built}. Service worker: ${qa.worker?.state ?? 'in verifica'}${qa.worker?.version ? ' (' + qa.worker.version + ')' : ''}.` : ''
  return `<main class="home"><div class="texture" aria-hidden="true"></div><section class="hero"><h1 class="title">Altro</h1></section>
    <section class="block"><div class="rows">${rows.join('')}</div><p class="caption more-measure">${escape(measure + build)}</p></section></main>`
}
