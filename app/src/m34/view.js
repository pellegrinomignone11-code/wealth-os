// Phase 03 · M3 Financial Radar and M4 Smart Import — screens and sheets with the approved Signature components only
// (sheet head, rows, history fields, chips, lines, primary/secondary/text buttons). No new colours, fonts or icons.
import { escape, ICON, ICON_LARGE, listRow, money, plain, sectionHead } from '../ui/components.js'
import { glyph } from '../ui/glyphs.js'

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
export const day = date => { const [y, m, d] = date.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}` }
const head = (title, back, aside = '<span></span>') => `<div class="texture quiet" aria-hidden="true"></div><header class="sheet-head">
  <button class="icon-button" data-action="${back}" aria-label="Indietro">${glyph('chevron', ICON_LARGE, 'flip')}</button><h1>${escape(title)}</h1>${aside}</header>`
const chips = (action, list, on, key = '') => `<div class="history-toggles">${list.map(([id, label]) =>
  `<button class="history-chip ${on(id) ? 'on' : ''}" data-action="${action}" data-id="${escape(id)}" ${key ? `data-key="${key}"` : ''} aria-pressed="${on(id)}">${escape(label)}</button>`).join('')}</div>`
const field = (label, name, value, extra = '') => `<label class="history-field"><span class="label">${escape(label)}</span><input data-field="${name}" value="${escape(value ?? '')}" autocomplete="off" ${extra}></label>`
const line = (label, value) => `<p class="line"><span class="label">${escape(label)}</span><span class="caption-money">${value}</span></p>`
export const KIND_LABEL = { income: 'Entrata', salary: 'Stipendio', pension: 'Pensione', mortgage: 'Mutuo', loan: 'Prestito', leasing: 'Leasing',
  insurance: 'Assicurazione', subscription: 'Abbonamento', bill: 'Bolletta', expense: 'Uscita', other: 'Altra scadenza', card: 'Carta' }
const FREQ_LABEL = { weekly: 'Settimanale', monthly: 'Mensile', quarterly: 'Trimestrale', semiannual: 'Semestrale', annual: 'Annuale', 'custom-days': 'Ogni N giorni', 'custom-months': 'Ogni N mesi' }
export const STATUS = { confirmed: 'Registrato', linked: 'Associato', skipped: 'Saltato', due: 'Previsto', today: 'Oggi', overdue: 'Scaduto, da confermare', verify: 'Da verificare' }
const signed = i => money(i.sign * i.amount, { sign: true, cls: i.sign > 0n ? 'positive' : '' })

// ---------- Home: one row, inside the Phase 03 links (Home sections unchanged, D63) ----------
export function radarRow(summary) {
  const f = summary?.forecast
  const detail = !f?.available ? 'Scadenze, ricorrenze e liquidità prevista · N/D'
    : f.deficit ? `Deficit previsto il ${day(f.deficit.date)}: ${plain(f.deficit.amount)}`
    : `Saldo previsto a ${summary.days} giorni: ${plain(f.balance)}${f.nextIncome ? ` · entrata il ${day(f.nextIncome.date)}` : ''}`
  return listRow({ icon: 'clock', label: 'Financial Radar', detail, action: 'radar' })
}

// ---------- Radar ----------
export function radarView(st) {
  const { summary: s, plans, subs, suggestions, reminders } = st
  const f = s.forecast
  const groups = []
  for (const i of s.items) { const last = groups.at(-1); if (last?.date === i.date) last.items.push(i); else groups.push({ date: i.date, items: [i] }) }
  return `<main class="home history radar">${head('Financial Radar', 'radar-back', `<button class="text-button history-head-action" data-action="radar-new">Nuova</button>`)}
    ${st.notice ? `<p class="flag history-notice" role="status">${escape(st.notice)}</p>` : ''}
    ${reminders.length ? `<section class="block">${sectionHead('Promemoria', `<span class="count">${reminders.length}</span>`)}
      <div class="rows">${reminders.map(r => listRow({ icon: 'alert', label: r.label, detail: r.detail, action: r.action, id: r.id })).join('')}</div>
      <p class="caption">Promemoria interni: visibili all’apertura dell’app. Nessuna notifica in background garantita su iPhone.</p></section>` : ''}
    <section class="history-month">
      ${chips('radar-horizon', [['7', '7 giorni'], ['30', '30 giorni'], ['90', '90 giorni']], id => Number(id) === s.days)}
      <div class="history-figures">
        <div><p class="label">Disponibilità effettiva</p><p class="value">${f.available ? money(f.effective) : 'N/D'}</p></div>
        <div><p class="label">Saldo previsto</p><p class="value">${f.available ? money(f.balance) : 'N/D'}</p></div>
        <div><p class="label">Fino all’entrata</p><p class="value">${f.available && f.untilIncome !== null ? money(f.untilIncome) : 'N/D'}</p></div>
      </div>
      <p class="caption">${f.available ? (f.deficit ? `Deficit previsto il ${day(f.deficit.date)}: ${plain(f.deficit.amount)}. Cause principali: ${escape(f.deficit.causes.map(c => c.label).join(', '))}.`
        : 'Nessun deficit previsto nel periodo.') + (f.nextIncome ? ` Prossima entrata: ${escape(f.nextIncome.label)}, ${day(f.nextIncome.date)}.` : ' Nessuna entrata prevista nel periodo.') : 'Liquidità effettiva non disponibile: previsione N/D.'}
        ${f.estimated ? ' Include importi stimati.' : ''} Valori previsti: non sono movimenti registrati.</p>
    </section>
    <section class="block">${sectionHead('Calendario')}
      ${groups.length ? groups.map(g => `<p class="label">${day(g.date)}</p><div class="rows">${g.items.map(i => listRow({ icon: i.sign > 0n ? 'salary' : i.kind === 'subscription' ? 'subscriptions' : 'calendar',
        label: i.label, detail: [KIND_LABEL[i.kind] ?? '', STATUS[i.status] ?? i.status, i.estimated ? 'importo stimato' : i.confirmed ? 'importo confermato' : 'importo previsto'].filter(Boolean).join(' · '),
        trailing: signed(i), action: i.status === 'verify' ? '' : 'radar-occurrence', id: i.recurrenceId + '|' + i.due })).join('')}</div>`).join('')
        : '<p class="caption">Nessuna scadenza nel periodo. Aggiungi una ricorrenza o analizza la cronologia.</p>'}
    </section>
    <section class="block">${sectionHead('Abbonamenti')}
      ${subs.length ? `<div class="rows">${subs.map(x => listRow({ icon: 'subscriptions', label: x.label,
        detail: `${plain(x.monthly)} al mese · ${plain(x.annual)} all’anno · ${x.state === 'active' ? 'attivo' : x.state === 'suspended' ? 'sospeso' : 'terminato'}${x.next ? ' · prossimo ' + day(x.next) : ''}${x.increases.length ? ` · aumento osservato da ${plain(x.increases.at(-1).from)} a ${plain(x.increases.at(-1).to)}` : ''}${x.estimated ? ' · importo stimato' : ''}`,
        action: 'radar-edit', id: x.id })).join('')}</div>` : '<p class="caption">Nessun abbonamento registrato.</p>'}
    </section>
    <section class="block">${sectionHead('Ricorrenze')}
      ${plans.recurrences.filter(r => r.kind !== 'subscription').length ? `<div class="rows">${plans.recurrences.filter(r => r.kind !== 'subscription').map(r => listRow({ icon: INCOME.has(r.kind) ? 'salary' : 'repeat',
        label: r.label, detail: `${KIND_LABEL[r.kind]} · ${FREQ_LABEL[r.schedule.frequency]}${r.schedule.interval > 1 ? ' ×' + r.schedule.interval : ''} · ${plain(BigInt(r.minor))}${r.state !== 'active' ? ' · ' + (r.state === 'suspended' ? 'sospesa' : 'terminata') : ''}`,
        action: 'radar-edit', id: r.id })).join('')}</div>` : '<p class="caption">Nessuna ricorrenza.</p>'}
    </section>
    <section class="block">${sectionHead('Suggerimenti')}
      ${suggestions === null ? `<button class="secondary" data-action="radar-analyze">Analizza la cronologia</button><p class="caption">L’analisi avviene sul dispositivo, con regole spiegate. Nulla viene registrato senza conferma.</p>`
        : suggestions.length ? suggestions.map((x, i) => `<div class="rows">${listRow({ icon: 'info', label: x.label, detail: x.reason, trailing: money(x.kind === 'income' ? x.minor : -x.minor, { sign: true }) })}</div>
          <div class="history-pair"><button class="secondary" data-action="radar-accept" data-id="${i}">Crea ricorrenza</button><button class="text-button" data-action="radar-dismiss" data-id="${i}">Ignora</button></div>`).join('')
        : '<p class="caption">Nessuna periodicità riconoscibile non ancora registrata.</p>'}
    </section>
  </main>`
}
const INCOME = new Set(['income', 'salary', 'pension'])

export function occurrenceView(s, names) {
  const i = s.item
  return `<div class="quick flow radar-occurrence" role="dialog" aria-modal="true" aria-label="Scadenza">${head(i.label, 'radar-close')}
    <p class="entry">${signed(i)}</p>
    <p class="body-muted center">${KIND_LABEL[i.kind] ?? ''} · ${day(i.date)} · ${STATUS[i.status]}${i.estimated ? ' · importo stimato' : ''}</p>
    ${i.confirmed ? `<p class="caption center">${i.status === 'confirmed' ? 'Registrato' : 'Associato'} al movimento ${escape(i.eventId ?? '')}.</p>` : `
    ${field('Importo €', 'radar-amount', s.text, 'inputmode="decimal"')}
    ${field('Data del movimento (gg/mm/aaaa)', 'radar-date', s.dateText, 'inputmode="numeric"')}
    ${s.candidates.length ? `<p class="label">Associa a un movimento già registrato</p>${chips('radar-link-pick', s.candidates.map(c => [c.id, `${day(c.date)} · ${c.reason} · ${plain(c.amount)}`]), id => s.link === id)}` : ''}
    <p class="flag history-refund-state" role="status">${escape(s.error ?? '')}</p>
    <button class="primary" data-action="radar-confirm" ${s.busy || !s.valid ? 'disabled' : ''}>${glyph('check', ICON)}<span>${s.link ? 'Associa' : 'Conferma e registra'}</span></button>
    <div class="history-pair"><button class="secondary" data-action="radar-postpone">Rinvia alla data</button><button class="text-button" data-action="radar-skip">Salta questa</button></div>`}
    <button class="text-button" data-action="radar-close">Chiudi</button></div>`
}

export function recurrenceView(s, names) {
  const v = s.value
  return `<div class="quick flow radar-recurrence" role="dialog" aria-modal="true" aria-label="Ricorrenza">${head(s.key ? 'Ricorrenza' : 'Nuova ricorrenza', 'radar-close')}
    ${field('Nome', 'radar-label', v.label, 'maxlength="80"')}
    <p class="label">Tipo</p>${chips('radar-pick', Object.entries(KIND_LABEL).filter(([k]) => k !== 'card'), id => v.kind === id, 'kind')}
    ${field('Importo €', 'radar-amount', s.text, 'inputmode="decimal"')}
    ${chips('radar-pick', [['fixed', 'Importo fisso'], ['estimate', 'Importo stimato']], id => (id === 'estimate') === v.estimate, 'estimate')}
    <p class="label">Frequenza</p>${chips('radar-pick', Object.entries(FREQ_LABEL), id => v.schedule.frequency === id, 'frequency')}
    ${v.schedule.frequency.startsWith('custom') ? field('Ogni', 'radar-interval', String(v.schedule.interval), 'inputmode="numeric"') : ''}
    ${field('Prima scadenza (gg/mm/aaaa)', 'radar-anchor', s.anchorText, 'inputmode="numeric"')}
    <p class="label">Conto o carta</p>${chips('radar-pick', s.methods, id => (v.accountId ?? v.cardId) === id, 'method')}
    <p class="label">Categoria</p>${chips('radar-pick', s.categories.map(id => [id, names.category(id)]), id => v.categoryId === id, 'category')}
    ${field('Fine (facoltativa, gg/mm/aaaa)', 'radar-until', s.untilText, 'inputmode="numeric"')}
    <p class="flag history-refund-state" role="status">${escape(s.error ?? '')}</p>
    <button class="primary" data-action="radar-save" ${s.busy || !s.valid ? 'disabled' : ''}>${glyph('check', ICON)}<span>Salva</span></button>
    ${s.key ? `<div class="history-pair">${v.state === 'active' ? '<button class="secondary" data-action="radar-state" data-id="suspended">Sospendi</button>'
      : v.state === 'suspended' ? '<button class="secondary" data-action="radar-state" data-id="active">Riprendi</button>' : '<span></span>'}
      ${v.state !== 'ended' ? '<button class="text-button" data-action="radar-state" data-id="ended">Termina oggi</button>' : ''}</div>
      <p class="caption center">Modifiche, sospensione e termine valgono per il futuro: i movimenti già registrati non cambiano.</p>` : ''}
    <button class="text-button" data-action="radar-close">Annulla</button></div>`
}

// ---------- Import ----------
const ST = { new: 'Nuovo', duplicate: 'Duplicato certo', 'possible-duplicate': 'Possibile duplicato', manual: 'Già registrato', recurrence: 'Ricorrenza prevista',
  transfer: 'Giroconto', error: 'Errore' }
const DEC = { create: 'Crea', link: 'Associa', skip: 'Salta', review: 'Da verificare' }
export function importView(st, names) {
  const step = st.step
  let body = ''
  if (step === 'file') {
    body = `<section class="block">${sectionHead('File CSV')}
      <label class="history-field"><span class="label">Scegli l’estratto conto (CSV)</span><input type="file" accept=".csv,text/csv,text/plain" data-field="import-file"></label>
      <p class="caption">Il file viene letto sul dispositivo e non viene conservato. Nessun PDF, OCR o collegamento bancario.</p></section>
      <section class="block">${sectionHead('Importazioni precedenti')}
      ${st.imports.length ? `<div class="rows">${st.imports.map(r => listRow({ icon: 'repeat', label: r.value.label,
        detail: `${day(r.value.date)} · ${r.value.counts.rows} righe · ${r.value.counts.created} creati · ${r.value.counts.linked} associati · ${r.value.counts.duplicates} duplicati · ${r.value.counts.errors} errori · ${r.state === 'active' ? 'attiva' : 'annullata'}`,
        action: r.state === 'active' ? 'import-undo' : '', id: r.key })).join('')}</div>` : '<p class="caption">Nessuna importazione.</p>'}</section>`
  } else if (step === 'target') {
    body = `<section class="block">${sectionHead('Conto o carta')}<p class="caption">${escape(st.file.encoding)} · separatore «${st.file.separator === '\t' ? 'tab' : escape(st.file.separator)}» · ${st.file.table.length - 1} righe</p>
      ${chips('import-target', st.targets, id => st.targetId === id)}
      <button class="primary" data-action="import-next" ${st.targetId ? '' : 'disabled'}>Continua</button></section>`
  } else if (step === 'map') {
    const cols = [['', 'Nessuna'], ...st.file.header.map((h, i) => [String(i), h || 'Colonna ' + (i + 1)])]
    const f = st.file
    body = `<section class="block">${sectionHead('Colonne')}${st.profile ? `<p class="caption">Profilo riconosciuto: ${escape(st.profile.value.name)}</p>` : ''}
      ${[['date', 'Data'], ['amount', 'Importo con segno'], ['debit', 'Uscite (dare)'], ['credit', 'Entrate (avere)'], ['description', 'Descrizione'], ['merchant', 'Esercente'], ['externalId', 'Identificativo']]
        .map(([k, label]) => `<p class="label">${label}</p>${chips('import-map', cols, id => (f.mapping[k] === undefined ? '' : String(f.mapping[k])) === id, k)}`).join('')}
      <p class="label">Separatore decimale</p>${chips('import-decimal', [['comma', 'Virgola (1.234,56)'], ['dot', 'Punto (1,234.56)']], id => f.decimal === id)}
      <p class="label">Formato data</p>${chips('import-dateformat', (f.dateCandidates.length ? f.dateCandidates : ['DD/MM/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD.MM.YYYY']).map(x => [x, x]), id => f.dateFormat === id)}
      ${!f.dateFormat ? '<p class="flag">Formato data ambiguo: sceglilo, non viene dedotto in silenzio.</p>' : ''}${!f.decimal ? '<p class="flag">Separatore decimale non deducibile: sceglilo.</p>' : ''}
      <p class="flag history-refund-state" role="status">${escape(st.error ?? '')}</p>
      <button class="primary" data-action="import-analyze" ${st.mapReady && !st.busy ? '' : 'disabled'}>Anteprima</button></section>`
  } else if (step === 'preview') {
    const s = st.summary
    const shown = st.rows.map((r, i) => [r, i]).filter(([r]) => st.filter === 'all' || (st.filter === 'review' ? r.decision === 'review' || (r.decision === 'create' && !r.categoryId && r.status !== 'transfer') : r.status === st.filter))
    body = `<section class="history-month"><div class="history-figures">
        <div><p class="label">Entrate</p><p class="value">${money(s.income)}</p></div>
        <div><p class="label">Uscite</p><p class="value">${money(s.expenses)}</p></div>
        <div><p class="label">Effetto previsto</p><p class="value">${money(s.income - s.expenses, { sign: true })}</p></div></div>
      <p class="caption">${s.rows} righe · ${s.created} da creare · ${s.linked} da associare · ${s.transfers} giroconti · ${s.duplicates} duplicati · ${s.possible} possibili duplicati · ${s.errors} errori · ${s.review} da verificare. Anteprima: nulla è ancora registrato.</p>
      ${chips('import-filter', [['all', 'Tutte'], ['review', 'Da verificare'], ['new', 'Nuove'], ['possible-duplicate', 'Possibili duplicati'], ['duplicate', 'Duplicati'], ['manual', 'Già registrate'], ['transfer', 'Giroconti'], ['recurrence', 'Ricorrenze'], ['error', 'Errori']]
        .filter(([f]) => f === 'all' || f === st.filter || (f === 'review' ? s.review > 0 : st.rows.some(r => r.status === f))), id => st.filter === id)}
      <p class="label">Categoria per le righe selezionate${st.selected.size ? ` (${st.selected.size})` : ' (o per tutte quelle senza categoria)'}</p>${chips('import-bulk', st.categories.map(id => [id, names.category(id)]), () => false)}
    </section>
    <section class="block"><div class="rows">${shown.slice(0, st.limit).map(([r, i]) => `<div class="import-row ${st.selected.has(i) ? 'on' : ''}">
      ${listRow({ icon: r.minor > 0n ? 'salary' : 'cash', label: r.merchant || r.description || '—', detail: [r.date ? day(r.date) : '—', ST[r.status], ...r.reasons, r.categoryId ? names.category(r.categoryId) + (r.categoryReason ? ` (${r.categoryReason})` : '') : r.status === 'transfer' ? '' : 'categoria da scegliere'].filter(Boolean).join(' · '),
        trailing: r.minor === null ? '—' : money(r.minor, { sign: true, cls: r.minor > 0n ? 'positive' : '' }), action: 'import-row', id: String(i) })}
      ${r.status === 'error' || r.status === 'duplicate' ? '' : chips('import-decide', Object.entries(DEC).filter(([d]) => d !== 'review' && (d !== 'link' || r.candidates.some(c => c.type === 'movement'))).map(([d, l]) => [i + ':' + d, l]), id => id === i + ':' + r.decision)}
      ${r.candidates.length > 1 || (r.status === 'transfer' && r.decision === 'create') ? chips('import-candidate', r.candidates.map(c => [i + ':' + c.id, `${day(c.date)} · ${c.label}`]), id => id === i + ':' + (r.linkTo ?? r.transferFromId)) : ''}
      </div>`).join('')}</div>
      ${shown.length > st.limit ? '<button class="text-button" data-action="import-more">Mostra altre</button>' : ''}</section>
    <section class="block"><p class="flag history-refund-state" role="status">${escape(st.error ?? '')}</p>
      ${field('Nome dell’importazione', 'import-label', st.label, 'maxlength="80"')}
      <button class="primary" data-action="import-confirm" ${st.busy || s.created + s.linked === 0 ? 'disabled' : ''}>${glyph('check', ICON)}<span>Importa ${s.created + s.linked} righe</span></button>
      <p class="caption">Un’unica operazione: tutte le righe o nessuna. Al massimo 1.000 righe per importazione.</p></section>`
  } else {
    const r = st.result
    body = `<section class="block">${sectionHead('Importazione completata')}<p class="entry">${r.created} creati · ${r.linked} associati</p>
      <p class="caption">Puoi annullarla da «Importazioni precedenti»: i movimenti vengono stornati, nulla viene cancellato.</p>
      <button class="primary" data-action="import-back">Fine</button></section>`
  }
  return `<main class="home history import">${head('Importa movimenti', 'import-back')}${st.notice ? `<p class="flag history-notice" role="status">${escape(st.notice)}</p>` : ''}${body}</main>`
}
export const M34_CSS = `.import-row.on .row { outline: 1px solid var(--gold-line); border-radius: var(--radius-small); }
.radar .history-figures div:nth-child(3) .value { font-size: inherit; }`
