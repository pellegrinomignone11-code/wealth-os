// «Sicurezza dei dati» and the guided recovery: presentation only, Signature components.
// No text promises that data cannot be lost: what is said is how to export, how a copy is checked, the known limits.
import { escape, ICON, ICON_LARGE, listRow, plain, sectionHead } from '../ui/components.js'
import { glyph } from '../ui/glyphs.js'
import { QA_BUILD } from '../app/data.js'

const day = iso => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Rome' })
const moment = iso => day(iso) + ', ' + new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })
const size = bytes => bytes == null ? 'N/D' : bytes < 104858 ? 'meno di 0,1 MB' : (bytes / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB'
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`
const line = (label, value, detail = '') => `<p class="line"><span>${escape(label)}${detail ? `<span class="caption">${escape(detail)}</span>` : ''}</span><span>${escape(value)}</span></p>`
const link = ({ href, name }, label) => `<a class="secondary" href="${escape(href)}" download="${escape(name)}">${escape(label)}</a>`
const RELEASE = { r83571c1: 'la versione precedente (Phase 06)', r245bf7e: 'Foundation (Phase 02)' }
const REASON = { 'capacità': 'Prima di usare una funzione nuova', migrazione: 'Prima di aggiornare l’archivio', promozione: 'Prima di preparare la copia compatibile' }

// D146: shown on Home only when due.
export function reminderRow(b) {
  if (!b?.due) return ''
  return `<section class="block" data-reminder><div class="rows">${listRow({ icon: 'shield', label: 'È il momento di salvare una copia', detail: since(b), action: 'backup' })}</div></section>`
}
const since = b => b.kind === null ? 'Nessuna copia registrata su questo dispositivo'
  : `${b.kind === 'export' ? 'Ultima copia' : 'Libro aperto'} ${b.days <= 0 ? 'oggi' : b.days === 1 ? 'ieri' : count(b.days, 'giorno fa', 'giorni fa')} · ${count(b.moves, 'movimento', 'movimenti')} da allora`

export function securityView({ backup: b, storage, safety, aside, retained, safari, protectedBook, legacy, state }) {
  const copyOf = id => state.copy?.id !== id ? '' : state.copy.kind === 'empty' ? '<p class="caption">Non contiene un libro.</p>'
    : `${state.copy.kind === 'backup' ? '' : '<p class="caption" role="alert">Questa copia non è un backup: non può essere ripristinata.</p>'}${link(state.copy.link, state.copy.kind === 'backup' ? 'Scarica la copia' : 'Scarica copia diagnostica')}`
  const strict = storage.durability?.observed
  return `<main class="home security"><div class="texture" aria-hidden="true"></div>
    <section class="hero"><h1 class="title">Sicurezza dei dati</h1></section>
    <section class="block">${sectionHead('Copia del libro', b.due ? '<span class="flag">Da fare</span>' : '')}
      <div class="details" data-backup-status>${line('Ultima copia scaricata', b.kind === 'export' ? moment(b.at) : 'Nessuna', b.kind === 'export' && b.encrypted ? 'Cifrata' : '')}
        ${line(b.kind === 'export' ? 'Movimenti da allora' : 'Movimenti senza copia', b.kind === null ? 'N/D' : String(b.moves))}
        <p class="caption">Il promemoria arriva dopo 14 giorni o 200 movimenti. Conta il download, non dove finisce il file: salvalo fuori da questo dispositivo, per esempio in un disco esterno o in uno spazio tuo. Wealth OS non lo invia a nessuno.</p>
        <p class="caption">Prima di consegnarla, Wealth OS rilegge ogni copia come in un ripristino. Una copia diagnostica non conta come backup.</p></div>
      <div class="rows">${listRow({ icon: 'shield', label: 'Backup e ripristino', detail: 'Prepara o ripristina una copia', action: 'backup' })}</div></section>
    <section class="block">${sectionHead('Questo dispositivo')}
      <div class="details">${line('Spazio usato', size(storage.capacity?.usage), storage.capacity?.quota ? 'Disponibile per il browser: ' + size(storage.capacity.quota) : '')}
        ${line('Conservazione protetta', storage.persisted === true ? 'Concessa' : storage.persisted === false ? 'Non concessa' : 'Non verificabile', storage.persisted === true ? 'Il browser non libera questo spazio da solo' : 'Il browser potrebbe rimuovere i dati se manca spazio')}
        ${line('Scrittura rigorosa', strict === 'strict' ? 'Attiva' : strict ? 'Non garantita' : 'Non ancora osservata', strict && strict !== 'strict' ? 'Questo browser non conferma la scrittura su disco' : '')}</div></section>
    <section class="block" data-limits>${sectionHead('Limiti noti')}
      ${safari ? `<p class="body-muted" role="note">Stai usando Safari: può rimuovere i dati di un sito non usato per qualche settimana. Aggiungi Wealth OS alla schermata Home (Condividi, poi «Aggiungi alla schermata Home») e fai prima una copia: l’app installata ha un archivio separato.</p>` : ''}
      <ul class="plain-list"><li>Il libro esiste solo su questo dispositivo e in questo browser. Se cancelli i dati del sito o perdi il dispositivo, resta solo ciò che hai salvato altrove.</li>
        <li>Un’interruzione improvvisa può colpire l’ultima operazione. È registrata solo quando vedi la conferma.</li>
        <li>In Safari i dati di un sito non installato possono essere rimossi dopo un periodo senza uso.</li></ul></section>
    ${safety.length ? `<section class="block" data-safety>${sectionHead('Archivi di sicurezza')}
      <p class="caption">Creati da soli prima di un cambiamento che una versione precedente non saprebbe leggere. Restano su questo dispositivo: non sostituiscono la copia da salvare altrove.</p>
      ${safety.map(row => `<div class="details" data-archive="${escape(row.id)}">${line(moment(row.at), size(row.size), `${REASON[row.reason] ?? row.reason}${row.events === null ? '' : ' · ' + count(row.events, 'movimento', 'movimenti')}${row.kind === 'backup' ? '' : ' · solo diagnostica'}`)}
        ${state.removing === row.id ? `<p class="body-muted">Eliminare questo archivio? Il libro non cambia, ma non potrai più tornare a quel momento.</p><button class="secondary" data-action="security-remove-confirm" data-id="${escape(row.id)}">Elimina archivio</button><button class="text-button" data-action="security-keep">Conserva</button>`
    : `${row.kind === 'backup' ? `<button class="secondary" data-action="security-restore" data-id="${escape(row.id)}">Anteprima del ripristino</button>` : ''}
        <button class="text-button" data-action="security-download" data-id="${escape(row.id)}">Prepara il file</button><button class="text-button" data-action="security-remove" data-id="${escape(row.id)}">Elimina…</button>`}${copyOf(row.id)}</div>`).join('')}</section>` : ''}
    ${retained.length ? `<section class="block" data-retained>${sectionHead('Libri conservati')}
      <p class="caption">Libri non attivi: restano dopo un ripristino o un nuovo libro. Puoi salvarne una copia.</p>
      ${retained.map(b => `<div class="details">${line(b.lastDate ? 'Fino al ' + day(b.lastDate + 'T12:00:00Z') : 'Senza movimenti', b.events === null ? '' : count(b.events, 'movimento', 'movimenti'))}<button class="secondary" data-action="security-retained" data-id="${escape(b.id)}" ${state.busy ? 'disabled' : ''}>Prepara una copia</button>${copyOf(b.id)}</div>`).join('')}</section>` : ''}
    ${aside.length ? `<section class="block" data-aside>${sectionHead('Archivi messi da parte')}
      <p class="caption">Archivi che non si aprivano quando hai recuperato il libro. Sono conservati così com’erano.</p>
      ${aside.map(name => `<div class="details"><button class="secondary" data-action="security-aside" data-id="${escape(name)}" ${state.busy ? 'disabled' : ''}>Prepara una copia di ${escape(name)}</button>${copyOf(name)}</div>`).join('')}</section>` : ''}
    ${legacy ? `<section class="block" data-rollback>${sectionHead('Tornare a una versione precedente')}<div class="details">
      <p class="body-muted">Se un aggiornamento crea un problema, la strada giusta è di solito l’aggiornamento successivo: riapre questo libro così com’è. Una versione precedente che non conosce il libro lo rifiuta senza modificarlo.</p>
      <p class="body-muted">Puoi anche preparare una copia leggibile da una versione precedente. Se qualcosa andrebbe perso, la copia non viene creata e vedi che cosa.</p>
      ${Object.entries(RELEASE).map(([id, label]) => `<button class="secondary" data-action="security-legacy" data-id="${id}" ${state.busy || protectedBook ? 'disabled' : ''}>Copia per ${escape(label)}</button>
        ${state.legacy?.release !== id ? '' : state.legacy.link ? `<div class="details" data-legacy="ok"><p class="caption">Copia completa: riletta con le regole di quella versione, identica.</p>${link(state.legacy.link, 'Scarica la copia')}</div>`
    : `<div class="details" data-legacy="refused" role="alert"><p class="body-muted">Copia non creata: quella versione non può contenere tutto il libro.</p><ul class="plain-list">${state.legacy.differences.map(d => `<li>${escape(d)}</li>`).join('')}</ul><p class="caption">Codice: ${escape(state.legacy.refused)}. Il libro non è stato modificato.</p></div>`}`).join('')}</div></section>` : ''}
  </main>`
}

export function failureView(s) {
  const p = s.preview
  return `<div class="quick flow" role="alertdialog" aria-modal="true" aria-label="Recupero del libro"><div class="texture quiet" aria-hidden="true"></div>
    <header class="sheet-head"><span></span><h1>${s.newer ? 'Serve una versione più recente' : s.promotion ? 'Libro di un formato precedente' : 'Il libro non si apre'}</h1><span></span></header>
    ${glyph('alert', ICON_LARGE, 'accent')}
    <p class="body-muted" id="boot">${escape(s.text ?? 'L’archivio di questo dispositivo non è leggibile.')}</p>
    <p class="body-muted">Nulla è stato scritto o cancellato. ${s.newer ? 'Il libro è stato usato con una versione più recente di Wealth OS: aggiorna o riapri l’app per ritrovarlo com’è.' : s.promotion ? 'Prima viene creato e verificato un archivio di sicurezza. Il libro originale resta conservato su questo dispositivo.' : 'Puoi riprovare oppure recuperare il libro da una copia.'}</p>
    <p class="caption">Codice: ${escape(s.code)}</p>
    ${s.promotion ? `<button class="primary" data-action="recovery-promote" ${s.busy ? 'disabled' : ''}>${glyph('check', ICON)}<span>Prepara e apri la copia compatibile</span></button>` : ''}
    <button class="${s.promotion || p ? 'secondary' : 'primary'}" data-action="recovery-retry" ${s.busy ? 'disabled' : ''}>${glyph('repeat', ICON)}<span>Riprova</span></button>
    ${s.newer || s.promotion ? '' : p ? `<div class="details" data-recovery="preview"><p class="line"><span>Patrimonio nella copia</span><span>${plain(p.totals.netWorth)}</span></p>
        <p class="line"><span>Movimenti nella copia</span><span>${p.counts.events}</span></p>
        <p class="body-muted">La copia si apre in un archivio nuovo. Quello che non si apre resta sul dispositivo, non modificato: ciò che hai registrato dopo questa copia resta solo lì.${p.rules === 'historical' ? ' Questa copia si consulta in sola lettura.' : ''}</p>
        <button class="primary" data-action="recovery-confirm" ${s.busy ? 'disabled' : ''}>${glyph('check', ICON)}<span>Recupera da questa copia</span></button>
        <button class="text-button" data-action="recovery-cancel">Annulla</button></div>`
    : `<div class="details" data-recovery="choose"><label class="field"><span class="label">Copia da cui recuperare${QA_BUILD ? ' (solo dati inventati)' : ''}</span><input type="file" data-field="recovery-file" accept=".json,application/json"></label>
        ${s.passphrase ? '<label class="field"><span class="label">Passphrase della copia</span><input type="password" data-field="recovery-passphrase" autocomplete="current-password"></label>' : ''}
        <button class="secondary" data-action="recovery-preview" ${s.busy ? 'disabled' : ''}>Controlla la copia</button>
        ${s.safety.map(row => `<button class="secondary" data-action="recovery-safety" data-id="${escape(row.id)}">Archivio di sicurezza del ${escape(moment(row.at))}</button>`).join('')}</div>`}
    ${s.message ? `<p class="body-muted" role="alert" data-recovery="message">${escape(s.message)}</p>` : ''}
    <div class="details"><button class="text-button" data-action="recovery-dump">Prepara copia diagnostica</button>
      ${s.dump ? `<p class="caption" role="alert">Questa copia non è un backup: non può essere ripristinata. Contiene i dati così come sono e serve solo per l’assistenza.</p>${link(s.dump, 'Scarica copia diagnostica')}` : ''}</div></div>`
}
