// Home view (Signature Experience proposal). Pure presentation of the data returned by app/data.js homeData().
import { brand, escape, listRow, money, plain, sectionHeader, sparkline, tile, unavailable } from './components.js'
import { glyph } from './glyphs.js'

const longDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDate = iso => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'Europe/Rome' })
const percent = value => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'

export function homeView(d, { privacy, open, holdLabel }) {
  const change = BigInt(d.change.minor)
  const trend = change > 0n ? 'up' : change < 0n ? 'down' : 'flat'
  const f = d.figures
  const tasks = [
    ...d.differences.map(r => listRow({ icon: 'scale', label: 'Differenza da classificare', detail: d.accountLabel(r.accountId),
      trailing: money(r.evidence.delta.replace('-', '')), action: 'difference', id: r.id })),
    ...d.duplicates.map(x => listRow({ icon: 'accounts', label: `${holdLabel(x.holdId)} · Preautorizzazione`, detail: 'Forse già pagata',
      trailing: money(d.view.holds.find(h => h.id === x.holdId).remaining), action: 'hold', id: x.holdId })),
    ...d.view.holds.filter(h => ['open', 'partial'].includes(h.effectiveState) && !d.duplicates.some(x => x.holdId === h.id))
      .map(h => listRow({ icon: 'bed', label: `${holdLabel(h.id)} · In scadenza`, detail: `${plain(h.remaining)} impegnati`,
        trailing: `<span class="row-date">${escape(shortDate(h.expiresAt))}</span>` }))
  ]
  const income = BigInt(f.income.value), expenses = BigInt(f.expenses.value)
  const top = income > expenses ? income : expenses
  const bar = (value, cls) => `<span class="meter"><span class="${cls}" style="width:${top === 0n ? 0 : Number(value * 1000n / top) / 10}%"></span></span>`
  const monthGap = f.income.quality === 'incomplete' ? `<span class="month-flag">Incompleto · ${plain(f.income.gap)}</span>` : ''
  return `<main class="home ${privacy ? 'private' : ''}">
    <div class="texture" aria-hidden="true"></div>
    <header class="masthead">${brand()}<button class="icon-button" data-action="privacy" aria-label="${privacy ? 'Mostra gli importi' : 'Nascondi gli importi'}">${glyph('eye', 22)}</button></header>
    <p class="eyebrow">${escape(longDate(d.t.date))}</p>
    <h1 class="title">Oggi</h1>
    <section class="worth">
      <div class="worth-text">
        <p class="label">Patrimonio netto</p>
        <p class="hero-amount">${money(d.netWorth.value)}</p>
        <p class="trend ${trend}">${d.change.percent === null ? '' : `${percent(d.change.percent)} · `}${money(d.change.minor, { sign: true })} <span>(30 gg)</span></p>
      </div>
      <div class="worth-chart" role="img" aria-label="Andamento del patrimonio negli ultimi 30 giorni">${sparkline(d.series)}</div>
    </section>
    <div class="tiles">${tile({ icon: 'coins', label: 'Liquidità', value: money(d.cash), action: 'cash' })}${tile({ icon: 'accounts', label: 'Debiti', value: money(d.debts), action: 'debts' })}</div>
    <button class="prudent ${open ? 'open' : ''}" data-action="prudent" aria-expanded="${open}">
      ${glyph('shield', 30, 'prudent-icon')}<span class="prudent-text"><span class="label">Disponibilità prudenziale</span>${money(d.prudent, { cls: 'prudent-amount' })}</span>${glyph('chevron', 15, 'prudent-chevron')}
    </button>
    ${open ? `<div class="prudent-detail">
      <p>Saldo dei conti disponibili meno ${plain(d.committed)} di preautorizzazioni aperte. Il conto deposito vincolato è escluso.</p>
      ${d.estimated ? `<p class="line"><span>Dopo gli abbinamenti suggeriti <span class="note">stima, da confermare</span></span>${money(d.estimated)}</p>` : ''}
      <p class="line"><span>Fido utilizzabile <span class="note">debito, non patrimonio</span></span>${money(d.overdraft, { cls: 'dim' })}</p>
      <p class="line"><span>Credito carte <span class="note">debito, non patrimonio</span></span>${money(d.cardCredit, { cls: 'dim' })}</p>
    </div>` : ''}
    ${tasks.length ? `<section>${sectionHeader('Da verificare', `<span class="count">${tasks.length}</span>`)}<div class="panel list">${tasks.join('')}</div></section>` : ''}
    <section>${sectionHeader('Il mese', monthGap)}
      <div class="panel month">
        <div class="flows">
          <div><p class="label">Entrate</p><p class="amount">${money(f.income.value)}</p>${bar(income, 'in')}</div>
          <div><p class="label">Uscite</p><p class="amount">${money(f.expenses.value)}</p>${bar(expenses, 'out')}</div>
        </div>
        <div class="stats">${f.savingsRate.value === null ? unavailable({ icon: 'percent', label: f.savingsRate.label, reason: f.savingsRate.limitation })
          : `<div class="stat">${glyph('percent', 21, 'row-icon')}<span><span class="stat-label">${f.savingsRate.label}</span><span class="stat-value">${escape(f.savingsRate.value.replace('.', ','))}%</span></span></div>`}
          ${unavailable({ icon: 'clock', label: f.freedomClock.label, reason: f.freedomClock.limitation })}</div>
      </div>
    </section>
    <p class="footnote">Prototipo con dati sintetici · patrimonio, liquidità e debiti verificati dal libro contabile</p>
  </main>`
}
