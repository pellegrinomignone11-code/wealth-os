// Adapted for Phase 03 Structural Hardening: the only change to the original probe is the bound() wrapper,
// which adds the recurrence lifecycle contract and the D68 conditions the app shows (engine/phase03/qa/bound.js).
// Expectations are unchanged unless a line below says otherwise (// SH adapted: …).
const { bound } = await import(new URL('../../../engine/phase03/qa/bound.js', import.meta.url))
// Phase 03 · FG-01–FG-04 probes (reconstructed from the PO mandate «Consolidated Certification Closure», 17/12/2026,
// because the Codex report and probes were not available in the session). Each probe prints the behaviour that the
// finding describes; run it on the baseline (58d9a41) and on the candidate. Synthetic data only.
import { createEngine } from '../../../engine/application/engine.js'
import { memoryStore } from '../../../engine/persistence/memory.js'
import { command, seed, send } from '../../../engine/accounts/fixtures.js'
import { PHASE03 } from '../../../engine/phase03/index.js'
import * as I from '../../../engine/phase03/insights.js'
import { forecast, calendar } from '../../../engine/phase03/radar.js'

const out = []
const log = (id, ok, detail) => out.push(`${ok ? 'OK  ' : 'FAIL'} ${id} · ${detail}`)
const day = today => ({ today, timestamp: today + 'T10:00:00.000Z' })
const cov = (spec, today) => I.coverage ? { coverage: I.coverage(spec(today)) } : {}

// ---------- FG-01 · coverage ----------
{
  let n = 0
  const mov = (date, cat, minor, kind = 'expense') => ({ id: 'm' + (++n), kind, date, reason: 'X', historical: null, reversedBy: null, originalId: null,
    categories: [{ id: cat, minor: kind === 'income' ? minor : -minor }] })
  const CLS = id => (id === 'salary' ? 'income' : 'expense')
  // Movements in Jan, Apr, May, Jun 2026 only; nothing in Feb–Mar (coverage never shown); today 2026-07-15.
  const ms = ['2026-01-10', '2026-04-10', '2026-05-10', '2026-06-10'].flatMap(d => [mov(d, 'food', 30000n), mov(d.slice(0, 8) + '01', 'salary', 200000n, 'income')])
  const all = I.lines(ms, CLS)
  const today = '2026-07-15'
  const opts = I.coverage ? { coverage: I.coverage({ today, firstData: '2026-01-01', declaration: null, closed: [], incomplete: new Map() }) } : {}
  const t = I.trends(all, today, opts)
  log('FG-01a', t.average === null, `media mensile senza copertura dimostrata dei mesi intermedi: ${t.average}`)
  const feb = I.overview(all, { kind: 'month', value: '2026-02' }, today, opts)
  log('FG-01b', feb.saving === null && feb.rateBp === null, `febbraio senza movimenti né copertura: risparmio ${feb.saving}, tasso ${feb.rateBp}`)
  const future = I.overview(all, { kind: 'month', value: '2026-09' }, today, opts)
  log('FG-01c', future.saving === null && future.coverage?.status === 'future', `periodo futuro: risparmio ${future.saving}, copertura ${future.coverage?.status}`)
  const before = I.overview(all, { kind: 'month', value: '2025-11' }, today, opts)
  log('FG-01d', before.saving === null && before.coverage?.status === 'none', `prima dei dati: risparmio ${before.saving}, copertura ${before.coverage?.status}`)
  const may = I.overview(all, { kind: 'month', value: '2026-05' }, today, opts)
  log('FG-01e', may.change === null, `confronto maggio/aprile senza copertura confermata: ${may.change ? 'mostrato' : 'N/D'}`)
  const y = I.projection(all, today, opts)
  log('FG-01f', !y.sufficient || y.forecast === undefined, `proiezione annuale senza copertura: ${y.sufficient ? 'calcolata ' + y.forecast : 'N/D'}`)
}

// ---------- FG-03 · initial liquidity ----------
{
  const f = forecast(-5000n, [], '2026-12-10', 30)
  log('FG-03a', !!f.deficit && f.deficit.date === '2026-12-10', `disponibilità iniziale −50 € senza scadenze: deficit ${f.deficit ? f.deficit.date : 'nessuno («nessun deficit previsto»)'}`)
  const g = forecast(-5000n, [{ date: '2026-12-20', amount: 200000n, sign: 1n, status: 'due', confirmed: false, label: 'Stipendio', estimated: false }], '2026-12-10', 30)
  log('FG-03b', g.deficit?.current === true && g.recovery?.date === '2026-12-20', `deficit iniziale e recupero il 20/12: deficit ${g.deficit?.date ?? 'nessuno'}, recupero ${g.recovery?.date ?? 'non indicato'}`)
}

// ---------- FG-02 / FG-04 · associations and dates (engine) ----------
{
  const time = { now: day('2026-12-10') }
  const port = memoryStore({ extraStores: PHASE03.stores })
  const e = bound(createEngine(port, { accountsEnabled: true, clock: () => time.now, phase03: PHASE03 }), port)
  await seed(e, 'fg', '500000')
  for (const [id, cls] of [['subs', 'expense'], ['salary', 'income']])
    await send(e, command('cat-' + id, 'account', { account: { id, class: cls, label: id, currency: 'EUR', openingDate: '2000-01-01', monetary: false } }))
  const rec = (key, value) => send(e, command('rec-' + key, 'meta.put', { kind: 'recurrence', key, expectedVersion: 0, value: { label: key, kind: 'subscription', minor: '3900', estimate: false,
    schedule: { anchor: '2026-12-05', frequency: 'monthly', interval: 1 }, accountId: 'bank', cardId: null, categoryId: 'subs', until: null, state: 'active', endedOn: null, ...value } }))
  for (const k of ['gym1', 'gym2', 'gym3']) await rec(k, {})
  await send(e, command('inc', 'money.record', { movement: { type: 'income', date: '2026-12-05', minor: '3900', accountId: 'bank', categoryId: 'salary', reason: 'Entrata' } }))
  await send(e, command('tr', 'money.record', { movement: { type: 'transfer', date: '2026-12-05', minor: '3900', accountId: 'bank', to: 'saving' } }))
  await send(e, command('low', 'money.record', { movement: { type: 'expense', date: '2026-12-05', minor: '1000', accountId: 'bank', categoryId: 'subs', reason: 'Palestra' } }))
  const tryLink = async (id, eventId, extra = {}) => { try { await send(e, command(id, 'plan.occurrence', { contract: 'd77', recurrenceId: { l1: 'gym1', l2: 'gym2', l3: 'gym3' }[id], due: '2026-12-05', decision: 'link', eventId, minor: '3900', ...extra })); return 'ACCETTATO' } catch (error) { return error.code } }
  const a = await tryLink('l1', 'inc'); log('FG-02a', a !== 'ACCETTATO', `scadenza di spesa associata a un'entrata: ${a}`)
  const b = await tryLink('l2', 'tr'); log('FG-02b', b !== 'ACCETTATO', `scadenza associata a un giroconto: ${b}`)
  const c = await tryLink('l3', 'low')
  const claim = await port.transaction(['control', 'claims'], 'readonly', async tx => tx.get('claims', [(await tx.get('control', 'active')).activeBookId, 'occurrence', 'gym3:2026-12-05']))
  log('FG-02c', c !== 'ACCETTATO' ? true : claim?.value.minor === '1000' && claim?.value.state !== 'linked', `importo dichiarato dall'interfaccia 39,00 € per un movimento di 10,00 €: ${c}, importo registrato ${claim?.value.minor ?? '—'}`)
  // FG-04: early payment of a future due; the claim keeps the due identity, the payment keeps its own date.
  await rec('net', { schedule: { anchor: '2027-01-03', frequency: 'monthly', interval: 1 }, minor: '1299' })
  try { await send(e, command('o1', 'plan.occurrence', { contract: 'd77', recurrenceId: 'net', due: '2027-01-03', decision: 'confirm', movement: { type: 'expense', date: '2026-12-10', minor: '1299', accountId: 'bank', categoryId: 'subs', reason: 'net' } })) } catch {}
  const net = await port.transaction(['control', 'claims'], 'readonly', async tx => tx.get('claims', [(await tx.get('control', 'active')).activeBookId, 'occurrence', 'net:2027-01-03']))
  const items = calendar([{ id: 'net', label: 'net', kind: 'subscription', minor: '1299', estimate: false, schedule: { anchor: '2027-01-03', frequency: 'monthly', interval: 1 }, state: 'active' }],
    '2026-12-10', 30, { net: { '2027-01-03': net?.value } })
  log('FG-04a', items[0]?.paidOn === '2026-12-10' && items[0]?.due === '2027-01-03', `scadenza 3/1/2027 pagata il 10/12/2026: calendario data ${items[0]?.date}, pagata il ${items[0]?.paidOn ?? 'non indicato'}`)
}
console.log(out.join('\n'))
