// M4–M5 · one stack of pages (deadlines, costs, subscriptions, property, IBAN, report), opened from Altro and wired in
// Phase 06 builds only. Every write is bound to the book the page was opened on (D87) and follows an explicit tap.
import * as data from '../app/data.js'
import { scaled } from '../ui/scale.js'
import { say as sayM34 } from '../m34/controller.js'
import { plain } from '../ui/components.js'
import * as E from '../p03/editorial.js'
import { parseEuro } from '../p04/controller.js'
import { parseDecimal } from '../p05/controller.js'
import { insights, invalidateInsights } from '../wi/source.js'
import * as S from './source.js'
import * as R from './rules.js'
import * as B from './iban.js'
import { sealed } from '../../../engine/personal/sealed.js'
import { calendar, pdf } from './files.js'
import * as V from './view.js'

let hooks, vault = null, timer = null
const tl = { stack: [], from: 'home', notice: null, sure: null, copied: null }
const top = () => tl.stack.at(-1)
const MESSAGES = { PERSONAL_VERSION_CONFLICT: 'Il dato è cambiato nel frattempo: riapri e riprova.', PERSONAL_INVALID: 'Controlla i campi: un valore non è valido.', PERSONAL_TARGET_NOT_FOUND: 'L’elemento collegato non c’è più.', PERSONAL_NOT_FOUND: 'Già eliminato.', PERSONAL_CHANGED: 'Il dato è cambiato nel frattempo e nulla è stato modificato: controlla e conferma di nuovo.',
  PASSPHRASE_TOO_SHORT: 'Servono almeno 12 caratteri.', VAULT_OPEN_FAILED: 'Passphrase errata, oppure dati alterati.', WEALTH_LINK_EXISTS: 'Questo movimento è già collegato a un bene.', WEALTH_LINK_INVALID: 'Questo movimento non si può collegare.' }
const say = e => MESSAGES[e?.code] ?? sayM34(e)
const LOCK_MS = 180000
export function lockVault() { vault = null; clearTimeout(timer); for (const p of tl.stack) if (p.form) for (const k of ['pass', 'again', 'iban']) if (k in p.form) p.form[k] = ''; tl.stack = tl.stack.filter(p => !p.name.startsWith('iban-')) }
const locks = () => { lockVault(); if (top()?.name === 'iban' && hooks.ui.tab === 'tools') hooks.draw() }
const alive = () => { clearTimeout(timer); if (vault) timer = setTimeout(locks, LOCK_MS) }
export const toolsReset = () => { tl.stack = []; tl.notice = null; tl.sure = null; lockVault() }
const FORMS = ['deadline-edit', 'terms', 'compare', 'link', 'iban', 'iban-edit']
export const toolsIdle = () => hooks?.ui.tab !== 'tools' || !FORMS.includes(top()?.name)
// R7 (D68, D87) — an action belongs to what was on screen when it was prepared. Every page that can change or delete
// something keeps in `p.seen` what it is showing: { fact, … }, `fact` being the identity, the versions and the data the
// person reads. The version seen is the one sent; if the fact is no longer true nothing is written (S.put / S.retire).
const factOf = value => JSON.stringify(value, (k, v) => typeof v === 'bigint' ? String(v) : v)
const deadlineSeen = d => ({ ...d, fact: factOf([d.id, d.version, d.recurrenceId, d.date, d.amount, d.estimated]) })
const linkSeen = l => ({ ...l, fact: factOf([l.id, l.assetId, l.version, l.role, l.typeVersion, l.type]) })
const vaultSeen = t => { const rows = S.personal(t.records, 'iban').map(r => [r.key, r.version]).sort(), key = S.version(t.records, 'iban-key', 'book'); return { key, rows, fact: factOf([key, Boolean(keyRecord(t)), rows]) } }
const still = { deadline: seen => t => { const d = t.deadlines.find(x => x.id === seen.id); return Boolean(d) && deadlineSeen(d).fact === seen.fact },
  link: seen => t => { const r = t.records.find(x => x.id === 'p5-link:' + seen.id); return r?.state === 'active' && r.version === seen.version && r.value.positionId === seen.assetId && r.value.role === seen.role },
  version: (kind, key, version) => t => S.version(t.records, kind, key) === version }
// What the page shows now. A deletion waiting for its second tap survives only if it was prepared on the same data.
function shows(p, seen) {
  p.seen = seen
  if (tl.sure?.page !== p) return
  if (tl.sure.seen.fact === seen.fact) tl.sure.drawn = true
  else { tl.sure = null; tl.notice = MESSAGES.PERSONAL_CHANGED }
}
const push = async p => { tl.stack.push({ form: {}, error: null, ...p, bound: (await S.toolsBase()).scope }); tl.notice = null; tl.sure = null; tl.copied = null; scrollTo?.(0, 0) }
const back = () => { tl.stack.pop(); tl.sure = null; tl.copied = null; if (!tl.stack.length) { hooks.ui.tab = tl.from; lockVault() } scrollTo?.(0, 0) }
const italian = text => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text ?? '').trim()); if (!m) return null; const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, t = new Date(d + 'T12:00:00Z'); return !isNaN(t) && t.toISOString().slice(0, 10) === d ? d : null }
const dateText = d => d ? d.split('-').reverse().join('/') : ''
const euroText = v => v === null || v === undefined ? '' : `${BigInt(v) / 100n},${String(BigInt(v) % 100n).padStart(2, '0')}`
const bpText = v => v === null || v === undefined ? '' : String(v / 100).replace('.', ',')
const blank = t => String(t ?? '').trim() === ''
const zero = t => /^0+([.,]0{1,2})?$/.test(String(t).trim())
const newId = prefix => S.nextId(prefix).slice(0, 40)
async function write(p, f) {
  if (p.busy) return false
  p.busy = true; p.error = null
  try { await f(); invalidateInsights(); return true } catch (e) { p.error = say(e); return false } finally { p.busy = false }
}
// First tap: prepares the deletion of what is shown. Second tap, once the request has been drawn: → what was shown then.
const twice = p => { const s = tl.sure; if (s?.page === p && s.drawn) { tl.sure = null; return s.seen } tl.sure = p.seen ? { page: p, seen: p.seen, drawn: false } : null; return null }
const refused = p => p.error === MESSAGES.PERSONAL_VERSION_CONFLICT ? MESSAGES.PERSONAL_CHANGED : p.error
function download(content, name, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
async function entries(t) {
  const rows = S.personal(t.records, 'iban'), out = []
  for (const r of rows) out.push({ id: r.key, version: r.version, ...await B.openEntry(vault.key, r.key, r.value).catch(() => ({ unreadable: true, kind: 'other', name: 'Voce non leggibile', iban: '', description: '', note: '' })) })
  return out.sort((a, b) => a.name.localeCompare(b.name, 'it'))
}
const keyRecord = t => S.personal(t.records, 'iban-key')[0] ?? null
// The open key serves only the address book it opened: same book and activation, same key record.
const opened = t => vault !== null && data.sameScope(vault.scope, t.scope) && keyRecord(t)?.version === vault.version

export async function drawTools() {
  const t = await S.toolsBase(), p = top(), st = { today: t.today, get notice() { return tl.notice }, get sure() { return Boolean(tl.sure) }, copied: tl.copied }
  const gone = () => { tl.stack.pop(); tl.sure = null; return tl.stack.length ? drawTools() : V.deadlinesView(st, t.deadlines) }
  switch (p?.name) {
    case 'deadlines': return V.deadlinesView(st, t.deadlines)
    case 'deadline': { const d = t.deadlines.find(x => x.id === p.id); if (!d) return gone(); shows(p, deadlineSeen(d)); return V.deadlineView(st, d) }
    case 'deadline-edit': return V.deadlineForm(st, p)
    case 'costs': { const c = await S.conditions(t); return V.costsView({ ...st, interestCategory: c.interestCategory }, c.list.map(o => ({ ...o, yield: o.card || o.balance === null ? null : R.remuneration(o.balance, o.terms, t.today) }))) }
    case 'terms': return V.termsForm(st, p)
    case 'compare': return V.compareView(st, p)
    case 'subs': { const own = S.subscriptions(t); p.seen = new Map(own.map(s => [s.id, { unused: s.unused, version: S.version(t.records, 'preference', 'unused-subscription:' + s.id) }]))
      const list = own.map(s => ({ ...s, days: s.next ? Math.round((Date.parse(s.next) - Date.parse(t.today)) / 86400000) : null })); return V.subsView(st, list, p.chosen, R.cancelling(list, p.chosen)) }
    case 'properties': return V.propertiesView(st, await S.properties(t))
    case 'property': { const a = (await S.properties(t)).find(x => x.id === p.id); return a ? V.propertyView(st, a) : gone() }
    case 'link': return V.linkView(st, p, await S.candidates(t, p.role === 'income' ? 'income' : 'cost', p.form.query ?? ''))
    case 'linked': { const l = (await S.properties(t)).flatMap(a => a.links).find(x => x.id === p.id); if (!l) return gone(); p.seen = linkSeen(l); return V.linkedView(st, l, p) }
    case 'iban': shows(p, vaultSeen(t)); return !keyRecord(t) ? V.ibanSetup(st, p) : !opened(t) ? V.ibanLocked(st, p, !sealed('iban-key', keyRecord(t).value)) : V.ibanList(st, await entries(t))
    case 'iban-entry': { const x = opened(t) && (await entries(t)).find(e => e.id === p.id); if (!x) return gone(); shows(p, { id: x.id, version: x.version, fact: factOf([x.id, x.version, vault.version]) }); return V.ibanEntry(st, x) }
    case 'iban-edit': return opened(t) ? V.ibanForm(st, p) : gone()
    case 'report': { const r = await reportOf(t, p); return V.reportView(st, p, r.periods, r) }
  }
  return V.deadlinesView(st, t.deadlines)
}
async function reportOf(t, p) {
  const first = t.base.h.movements.at(-1)?.date ?? t.today, periods = R.reportPeriods(first, t.today, p.kind)
  if (!periods.includes(p.value)) p.value = p.kind === 'month' && periods.length > 1 ? periods[1] : periods[0]
  return { periods, ...await S.report(t, p.kind, p.value, plain, E.percent, E.day, E.monthLabel, await insights()) }
}
// R4: the PDF and the CSV are the same document: same period, dates and warnings.
const documentOf = (t, p, r) => ({ title: 'Wealth OS · Report', subtitle: `${p.kind === 'year' ? 'Anno ' + p.value : E.monthLabel(p.value)} · creato il ${E.day(t.today)}${r.partial.length ? ' · dati parziali' : ''}`, warnings: r.partial, sections: [r.dates, ...r.sections] })
const reportName = (p, ext) => `Wealth-OS-Report-${p.value}.${ext}`

export function installTools(h) {
  hooks = h; globalThis.wealthTools = V.menuRows
  const style = document.createElement('style'); style.textContent = scaled(V.TOOLS_CSS); document.head.append(style)
  h.app.addEventListener('input', async event => {
    const name = event.target.dataset?.field, p = top()
    if (!name?.startsWith('tl-') || !p?.form) return
    p.form[name.slice(3)] = event.target.value; alive()
    if (p.name === 'link' && name === 'tl-query') {
      const wanted = event.target.value, list = await S.candidates(await S.toolsBase(), p.role === 'income' ? 'income' : 'cost', wanted), slot = h.app.querySelector('[data-slot=links]')
      if (slot && top() === p && p.form.query === wanted) slot.innerHTML = h.cover(V.linkRows(list))
    }
  })
  document.addEventListener('visibilitychange', () => { if (document.hidden && vault) locks() })
  addEventListener('pagehide', lockVault)
}

export const toolsActions = {
  'tl-open': async (s, el) => { if (hooks.ui.tab !== 'tools') tl.from = hooks.ui.tab; hooks.ui.tab = 'tools'; hooks.ui.sheet = null; tl.stack = []
    const id = el.dataset.id; await push({ name: id, ...(id === 'subs' ? { chosen: new Set() } : id === 'report' ? { kind: 'month', value: null } : {}) }) },
  'tl-back': back,
  // Deadlines
  'tl-deadline': (s, el) => push({ name: 'deadline', id: el.dataset.id }),
  'tl-deadline-new': () => push({ name: 'deadline-edit', id: null, version: 0, type: 'other', every: '', notice: '7', linked: false, form: { label: '', date: '', amount: '', note: '' } }),
  'tl-deadline-edit': async (s, el) => { const d = (await S.toolsBase()).deadlines.find(x => x.id === el.dataset.id)
    await push({ name: 'deadline-edit', id: d.id, version: d.version, type: d.type, every: d.every === null ? '' : String(d.every), notice: String(d.notice), linked: d.recurrenceId, doneOn: d.doneOn, form: { label: d.label, date: d.linked ? '' : dateText(d.recurrenceId ? null : d.date), amount: '', note: d.note } }) },
  'tl-type': (s, el) => { top().type = el.dataset.id }, 'tl-every': (s, el) => { top().every = el.dataset.id }, 'tl-notice': (s, el) => { top().notice = el.dataset.id },
  'tl-deadline-save': async () => {
    const p = top(), { label, date, amount, note } = p.form, on = italian(date), minor = blank(amount) ? null : parseEuro(amount)
    p.error = !label.trim() ? 'Dai un nome.' : !p.linked && !on ? 'Scrivi una data valida (gg/mm/aaaa).' : !blank(amount) && !minor ? 'Importo non valido.' : minor && on < data.now().date ? 'Con un importo la data deve essere da oggi in poi.' : null
    if (p.error) return
    p.key ??= p.id ?? newId('sca'); p.rec ??= 'sca-' + newId('r')
    const value = { type: p.type, label: label.trim(), date: p.linked || minor ? null : on, every: p.linked || minor || !p.every ? null : Number(p.every), notice: Number(p.notice), note: note.trim(), recurrenceId: p.linked || (minor ? p.rec : null), doneOn: null }
    const ok = await write(p, async () => {
      // With an amount the due is one recurrence of the Radar: the single place where it is counted.
      if (minor && !p.saved) { const every = Number(p.every || 0), freq = { 1: 'monthly', 3: 'quarterly', 6: 'semiannual', 12: 'annual' }[every]
        await S.saveRecurrence(p.rec, 0, { label: value.label, kind: p.type === 'insurance' ? 'insurance' : p.type === 'subscription' ? 'subscription' : 'bill', minor: minor.toString(), estimate: false, schedule: { anchor: on, frequency: freq ?? (every ? 'custom-months' : 'annual'), interval: freq || !every ? 1 : every },
          accountId: null, cardId: null, categoryId: null, until: every ? null : on, state: 'active', endedOn: null }, p.bound); p.saved = true }
      await S.put('deadline', p.key, p.version, value, p.bound)
    })
    if (ok) { tl.stack.pop(); tl.notice = 'Scadenza salvata.' }
  },
  'tl-deadline-done': async () => { const p = top(), d = p.seen, next = R.completed(d.value, data.now().date)
    if (await write(p, () => S.put('deadline', d.id, d.version, next, p.bound, still.deadline(d)))) tl.notice = next.every ? `Fatta. La prossima è il ${E.day(next.date)}.` : 'Fatta.'; else tl.notice = refused(p) },
  'tl-deadline-delete': async () => { const p = top(), d = twice(p); if (!d) return
    if (await write(p, () => S.retire('deadline', d.id, d.version, p.bound, still.deadline(d)))) { tl.stack.pop(); tl.notice = 'Scadenza eliminata.' } else tl.notice = refused(p) },
  'tl-calendar': async (s, el) => { const d = (await S.toolsBase()).deadlines.find(x => x.id === el.dataset.id)
    download(calendar({ ...d, stamp: new Date().toISOString().replace(/[-:]|\.\d{3}/g, '') }), 'Scadenza.ics', 'text/calendar;charset=utf-8'); tl.notice = 'Apri il file per aggiungerla al calendario.' },
  'tl-radar': async (s, el) => { await hooks.actions.radar(null, { dataset: {} }); await hooks.actions['m34-open'](null, { dataset: { id: 'recurrence|' + el.dataset.id } }) },
  // Accounts and cards
  'tl-go': (s, el) => push({ name: el.dataset.id, operation: 'payment', result: null, form: { amount: '' } }),
  'tl-operation': (s, el) => { Object.assign(top(), { operation: el.dataset.id, result: null }) },
  'tl-compare-run': async () => { const p = top(), minor = parseEuro(p.form.amount); p.error = minor ? null : 'Scrivi l’importo.'; p.result = null; if (!minor) return
    p.result = R.compareOperation(p.operation, minor, (await S.conditions(await S.toolsBase())).list, data.now().date) },
  'tl-terms': async (s, el) => { const o = (await S.conditions(await S.toolsBase())).list.find(x => x.id === el.dataset.id), v = o.terms, form = { source: v.source, verifiedOn: dateText(v.verifiedOn), promoUntil: dateText(v.promoUntil), cashbackUntil: dateText(v.cashbackUntil) }
    for (const k of ['annualFee', 'withdrawalFee', 'paymentFee', 'foreignFee', 'cashbackCap', 'cashbackMinimum']) form[k] = euroText(v[k])
    for (const k of ['withdrawalBps', 'paymentBps', 'foreignBps', 'fxBps', 'cashbackBps', 'creditBps', 'promoBps']) form[k] = bpText(v[k])
    await push({ name: 'terms', id: o.id, card: o.card, label: o.label, version: o.version, form }) },
  'tl-terms-save': async () => {
    const p = top(), v = { target: p.card ? 'card' : 'account', source: p.form.source.trim() }, bad = []
    for (const k of ['annualFee', 'withdrawalFee', 'paymentFee', 'foreignFee', 'cashbackCap', 'cashbackMinimum']) { const t = p.form[k], n = blank(t) ? null : zero(t) ? 0n : parseEuro(t); if (n === null && !blank(t)) bad.push(k); v[k] = n === null ? null : n.toString() }
    for (const k of ['withdrawalBps', 'paymentBps', 'foreignBps', 'fxBps', 'cashbackBps', 'creditBps', 'promoBps']) { const t = p.form[k], d = blank(t) ? null : parseDecimal(t, { allowZero: true }), n = d === null ? null : Math.round(Number(d) * 100); if (!blank(t) && (n === null || n > 10000)) bad.push(k); v[k] = n }
    for (const k of ['promoUntil', 'cashbackUntil', 'verifiedOn']) { const t = p.form[k]; v[k] = blank(t) ? null : italian(t); if (!blank(t) && !v[k]) bad.push(k) }
    if (bad.length) { p.error = 'Controlla importi, percentuali e date.'; return }
    if (await write(p, () => S.put('terms', p.id, p.version, v, p.bound))) { tl.stack.pop(); if (top()?.name === 'compare') top().result = null; tl.notice = 'Condizioni salvate.' }
  },
  // Subscriptions
  'tl-sub-choose': (s, el) => { const c = top().chosen, id = el.dataset.id; if (!c.delete(id)) c.add(id) },
  'tl-sub-unused': async (s, el) => { const p = top(), key = 'unused-subscription:' + el.dataset.id, seen = p.seen.get(el.dataset.id)
    await write(p, () => S.put('preference', key, seen.version, { value: seen.unused ? 'no' : 'yes' }, p.bound)); tl.notice = refused(p) },
  'tl-radar-suggest': async () => { await hooks.actions.radar(null, { dataset: {} }); await hooks.actions['m34-go'](null, { dataset: { id: 'suggestions' } }); await hooks.actions['radar-analyze'](null, { dataset: {} }) },
  // Property
  'tl-property': async (s, el) => { if (hooks.ui.tab !== 'tools') { tl.from = hooks.ui.tab; hooks.ui.tab = 'tools'; tl.stack = [] } await push({ name: 'property', id: el.dataset.id }) },
  'tl-assets': async () => { await hooks.actions['p5-open'](null, { dataset: {} }); await hooks.actions['p5-go'](null, { dataset: { id: 'assets' } }) },
  'tl-link': (s, el) => push({ name: 'link', id: el.dataset.id, role: 'income', form: { query: '' } }), 'tl-role': (s, el) => { top().role = el.dataset.id },
  'tl-link-save': async (s, el) => { const p = top(), id = el.dataset.id, role = p.role === 'income' ? 'income' : 'cost'
    if (await write(p, async () => { await S.send(S.linkCommand(p.id, id, role), p.bound); if (role === 'cost') await S.put('property-cost', id, S.version((await S.toolsBase()).records, 'property-cost', id), { type: p.role }, p.bound) })) { tl.stack.pop(); tl.notice = 'Movimento collegato.' } },
  'tl-linked': (s, el) => push({ name: 'linked', id: el.dataset.id }),
  'tl-cost-type': async (s, el) => { const p = top(), l = p.seen; if (!await write(p, () => S.put('property-cost', l.id, l.typeVersion, { type: el.dataset.id }, p.bound, still.link(l)))) p.error = refused(p) },
  'tl-unlink': async (s, el) => { const p = top(), l = p.seen
    if (await write(p, () => S.send(S.linkCommand(l.assetId, l.id, l.role, true), p.bound, still.link(l)))) { tl.stack.pop(); tl.notice = 'Movimento scollegato.' } else p.error = refused(p) },
  // IBAN
  'tl-iban-create': async () => { const p = top(), { pass = '', again = '' } = p.form; p.error = [...pass.normalize('NFC')].length < B.MIN_PASSPHRASE ? 'Servono almeno 12 caratteri.' : pass !== again ? 'Le due passphrase sono diverse.' : null; if (p.error) return
    if (await write(p, async () => { const { key, record } = await B.createKey(pass), at = p.seen.key; await S.put('iban-key', 'book', at, record, p.bound); vault = { key, scope: p.bound, version: at + 1 } })) { p.form = {}; alive() } },
  'tl-iban-open': async () => { const p = top(), t = await S.toolsBase(); const k = keyRecord(t); if (k && await write(p, async () => { vault = { key: await B.openKey(k.value, p.form.pass ?? ''), scope: t.scope, version: k.version } })) { p.bound = t.scope; alive() } p.form = {} },
  'tl-iban-lock': () => lockVault(),
  // The whole address book, as it was when asked: one entry added or changed since, and nothing (more) is deleted.
  'tl-iban-erase': async () => { const p = top(), seen = twice(p); if (!seen) return
    if (await write(p, async () => { const left = seen.rows.slice(), same = t => vaultSeen(t).fact === factOf([seen.key, true, left])
      for (const [key, version] of seen.rows) { await S.retire('iban', key, version, p.bound, same); left.shift() }
      await S.retire('iban-key', 'book', seen.key, p.bound, same) })) tl.notice = 'Rubrica eliminata: puoi crearne una nuova.'; else p.error = refused(p) },
  'tl-iban-entry': (s, el) => { alive(); return push({ name: 'iban-entry', id: el.dataset.id }) },
  'tl-iban-new': () => push({ name: 'iban-edit', id: null, version: 0, kind: 'other', form: { name: '', iban: '', description: '', note: '' } }),
  'tl-iban-edit': async (s, el) => { const x = (await entries(await S.toolsBase())).find(e => e.id === el.dataset.id); await push({ name: 'iban-edit', id: x.id, version: x.version, kind: x.kind, form: { name: x.name, iban: B.grouped(x.iban), description: x.description, note: x.note } }) },
  'tl-iban-kind': (s, el) => { top().kind = el.dataset.id },
  'tl-iban-save': async () => { const p = top(), { name, iban, description, note } = p.form; p.error = !name.trim() ? 'Dai un nome.' : B.ibanProblem(iban); if (p.error) return
    if (!vault) { p.error = 'La rubrica si è chiusa: riaprila.'; return }
    p.key ??= p.id ?? newId('iba')
    if (await write(p, async () => S.put('iban', p.key, p.version, await B.sealEntry(vault.key, p.key, { kind: p.kind, name: name.trim(), iban: B.clean(iban), description: description.trim(), note: note.trim() }), p.bound, still.version('iban-key', 'book', vault.version)))) { tl.stack.pop(); tl.notice = 'IBAN salvato.'; alive() } },
  // Read from the page, with no wait before the copy: Safari allows it only inside the tap.
  'tl-iban-copy': async (s, el) => { const text = B.clean(hooks.app.querySelector('[data-iban]')?.textContent); try { await navigator.clipboard.writeText(text); tl.copied = el.dataset.id } catch { tl.notice = 'Copia non consentita qui: tieni premuto sull’IBAN per copiarlo.' } alive() },
  'tl-iban-delete': async (s, el) => { const p = top(), x = twice(p); if (!x) return; if (await write(p, () => S.retire('iban', x.id, x.version, p.bound))) { tl.stack.pop(); tl.notice = 'IBAN eliminato.' } else tl.notice = refused(p) },
  // Report
  'tl-report-kind': (s, el) => { Object.assign(top(), { kind: el.dataset.id, value: null }) }, 'tl-report-period': (s, el) => { top().value = el.dataset.id },
  'tl-report-pdf': async () => { const t = await S.toolsBase(), p = top(), doc = documentOf(t, p, await reportOf(t, p))
    download(pdf(doc.title, doc.subtitle, [...(doc.warnings.length ? [{ title: 'Avvertenze', rows: doc.warnings.map(x => [x]) }] : []), ...doc.sections], 'Dati del libro personale. Non è una consulenza finanziaria.'), reportName(p, 'pdf'), 'application/pdf') },
  'tl-report-csv': async () => { const t = await S.toolsBase(), p = top(), doc = documentOf(t, p, await reportOf(t, p)); download(R.reportCsv(doc.sections, doc), reportName(p, 'csv'), 'text/csv;charset=utf-8') }
}
