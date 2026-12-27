// Home view (Signature, visual refinement). Pure presentation of app/data.js homeData().
// Four sections, one dominant element each: net worth · prudential availability · items to check · the month.
import { chartText, brand, disclosure, escape, figurePair, ICON, ICON_LARGE, listRow, money, plain, sectionHead, sparkline } from './components.js'
import { glyph } from './glyphs.js'
import { QA_BUILD } from '../app/data.js'
import { reminderRow } from '../security/view.js'

const longDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const monthName = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { month: 'long', timeZone: 'UTC' }).replace(/^./, c => c.toUpperCase())
const shortDate = iso => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'Europe/Rome' })
const percent = value => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'
export const TASKS_SHOWN = 2

export function homeView(d, { privacy, open, holdLabel, radar = null }) {
  const change = BigInt(d.change.minor)
  const f = d.figures
  const tasks = [
    ...d.differences.map(r => listRow({ icon: 'scale', label: 'Differenza da classificare', detail: d.accountLabel(r.accountId),
      trailing: money(r.evidence.delta.replace('-', '')), action: 'difference', id: r.id })),
    ...d.duplicates.map(x => listRow({ icon: 'accounts', label: `${holdLabel(x.holdId)} · preautorizzazione`, detail: `Forse già pagata · scade il ${shortDate(d.view.holds.find(h => h.id === x.holdId).expiresAt)}`,
      trailing: money(d.view.holds.find(h => h.id === x.holdId).remaining), action: 'hold', id: x.holdId })),
    ...d.view.holds.filter(h => ['open', 'partial'].includes(h.effectiveState) && !d.duplicates.some(x => x.holdId === h.id))
      .map(h => listRow({ icon: 'bed', label: `${holdLabel(h.id)} · in scadenza`, detail: `Scade il ${shortDate(h.expiresAt)}`, trailing: money(h.remaining) }))
  ]
  const shown = open.tasks ? tasks : tasks.slice(0, TASKS_SHOWN)
  const income = BigInt(f.income.value), expenses = BigInt(f.expenses.value)
  const top = income > expenses ? income : expenses
  const meter = (value, cls) => `<span class="meter"><span class="${cls}" style="width:${top === 0n ? 0 : Number(value * 1000n / top) / 10}%"></span></span>`
  const stat = (icon, m) => `<div class="stat">${glyph(icon, ICON, 'accent')}<span><span class="label">${m.label}</span><span class="stat-value">${m.value === null ? 'N/D' : escape(m.value.replace('.', ',')) + '%'}</span></span></div>`
  const reasons = [f.savingsRate, f.freedomClock].filter(m => m.value === null)
  return `<main class="home ${privacy ? 'private' : ''}">
    <div class="texture" aria-hidden="true"></div>
    <header class="masthead">${brand()}<button class="icon-button" data-action="privacy" aria-label="${privacy ? 'Mostra gli importi' : 'Nascondi gli importi'}">${glyph('eye', ICON_LARGE)}</button></header>

    <section class="hero">
      <h1 class="eyebrow">${escape(longDate(d.t.date))}</h1>
      <div class="worth">
        <div>
          <p class="label">Patrimonio netto</p>
          <p class="display">${money(d.netWorth.value)}</p>
          <p class="trend ${change > 0n ? 'up' : ''}">${d.change.percent === null ? '' : `${percent(d.change.percent)} · `}${money(d.change.minor, { sign: true })} <span>in 30 giorni</span></p>
        </div>
        <div class="worth-chart" role="img" aria-label="${privacy ? 'Andamento del patrimonio negli ultimi 30 giorni (importi nascosti)' : escape(chartText('Andamento del patrimonio negli ultimi 30 giorni', d.series))}">${sparkline(d.series)}</div>
      </div>
      ${figurePair([{ icon: 'coins', label: 'Liquidità', value: money(d.cash) }, { icon: 'accounts', label: 'Debiti', value: money(d.debts) }])}
    </section>

    ${reminderRow(d.backup)}
    <section class="block">
      <div class="dominant">
        <div class="dominant-head">${glyph('shield', ICON_LARGE, 'accent')}<p class="label">Disponibilità prudenziale</p></div>
        <p class="dominant-value">${d.prudent === null ? '<span class="money">N/D</span>' : money(d.prudent)}</p>
        ${disclosure({ action: 'prudent', open: open.prudent, label: open.prudent ? 'Nascondi i dettagli' : 'Come è calcolata' })}
        ${open.prudent ? `<div class="details">
          <p class="caption">Saldo dei conti disponibili meno ${plain(d.committed)} di preautorizzazioni aperte. Il conto deposito vincolato è escluso.</p>
          ${d.unknownAccess.length ? `<p class="caption">Esclusi perché la disponibilità non è nota: ${escape(d.unknownAccess.join(', '))}.</p>` : ''}
          ${d.estimated ? `<p class="line"><span>Dopo gli abbinamenti suggeriti<span class="caption">Stima, da confermare</span></span>${money(d.estimated)}</p>` : ''}
          <p class="line"><span>Fido utilizzabile<span class="caption">Debito, non patrimonio</span></span>${money(d.overdraft, { cls: 'dim' })}</p>
          <p class="line"><span>Credito carte<span class="caption">Debito, non patrimonio</span></span>${money(d.cardCredit, { cls: 'dim' })}</p>
        </div>` : ''}
      </div>
    </section>

    ${tasks.length ? `<section class="block">
      ${sectionHead('Da verificare', `<span class="count" aria-label="${tasks.length} elementi">${tasks.length}</span>`)}
      <div class="rows">${shown.join('')}</div>
      ${tasks.length > TASKS_SHOWN ? disclosure({ action: 'tasks', open: open.tasks, label: open.tasks ? 'Mostra meno' : `Mostra tutti (${tasks.length})` }) : ''}
    </section>` : ''}

    <section class="block">
      ${sectionHead(monthName(d.t.date), f.income.quality === 'incomplete' ? `<span class="flag">Incompleto · ${plain(f.income.gap)}</span>` : '')}
      <div class="flows">
        <div><p class="label">Entrate</p><p class="value">${money(f.income.value)}</p>${meter(income, 'in')}</div>
        <div><p class="label">Uscite</p><p class="value">${money(f.expenses.value)}</p>${meter(expenses, 'out')}</div>
      </div>
      <div class="stats">${stat('percent', f.savingsRate)}${stat('clock', f.freedomClock)}</div>
      ${reasons.length ? disclosure({ action: 'why', open: open.why, label: 'Perché N/D' }) : ''}
      ${open.why ? `<div class="details">${reasons.map(m => `<p class="line"><span>${m.label}<span class="caption">${escape(m.limitation)}</span></span></p>`).join('')}</div>` : ''}
      ${typeof __PHASE03__ !== 'undefined' && __PHASE03__ ? `<div class="rows home-links">${listRow({ icon: 'calendar', label: 'Movimenti', detail: 'Cronologia, ricerca, filtri ed esportazione', action: 'movements' })}${radar ?? ''}</div>` : ''}
    </section>

    <p class="footnote">${QA_BUILD ? 'Prototipo con dati sintetici · ' : ''}patrimonio, liquidità e debiti verificati dal libro contabile</p>
  </main>`
}
