// M4 · Smart Import — pure, deterministic functions: decoding, CSV parsing, column mapping, values, classification
// (duplicates, transfers, recurrences, categories). Nothing here writes: the confirmed result becomes ONE engine
// command (C3, `import.batch`). Ambiguous values are never interpreted silently: they are reported for a choice.
import { normalizeMerchant, matchMerchant } from './metadata.js'
import { dayDiff } from './radar.js'

export const IMPORT_LIMIT = 1000 // rows per atomic batch (C3 target, tested natively)

// UTF-8 (with or without BOM) first; otherwise Windows-1252, the usual export of Italian banks. Reported, never guessed silently.
export function decode(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(view).replace(/^﻿/, ''), encoding: 'UTF-8' } }
  catch { return { text: new TextDecoder('windows-1252').decode(view), encoding: 'Windows-1252' } }
}

// RFC 4180 with the separator detected among ; , tab | (the one giving the most stable column count).
export function parseCSV(text, separator = null) {
  const sep = separator ?? detectSeparator(text)
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(x => x.trim() !== '')) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some(x => x.trim() !== '')) rows.push(row)
  return { separator: sep, rows: rows.map(r => r.map(x => x.trim())) }
}
function detectSeparator(text) {
  const lines = text.split(/\r?\n/).filter(Boolean).slice(0, 20)
  let best = ';', score = -1
  for (const sep of [';', ',', '\t', '|']) {
    const counts = lines.map(l => l.split(sep).length)
    const width = counts[0]
    const stable = counts.filter(c => c === width).length
    const value = width > 1 ? stable * 10 + width : -1
    if (value > score) { score = value; best = sep }
  }
  return best
}

// ---------- Columns ----------
const HINTS = {
  date: /^(data( operazione| contabile| valuta)?|date|booking date|transaction date|data mov)/i,
  valueDate: /valuta|value date/i,
  amount: /^(importo|amount|ammontare|valore|importo eur|importo \(eur\))$/i,
  debit: /^(addebiti|uscite|dare|debit|addebito|out)/i,
  credit: /^(accrediti|entrate|avere|credit|accredito|in)$/i,
  description: /descrizione|causale|description|dettagli|details|memo|operazione/i,
  merchant: /esercente|beneficiario|merchant|payee|controparte|counterparty/i,
  externalId: /^(id|identificativo|riferimento|reference|transaction id|id operazione|codice)/i
}
export function proposeMapping(header) {
  const mapping = {}
  header.forEach((name, index) => {
    for (const [field, re] of Object.entries(HINTS)) {
      if (mapping[field] !== undefined) continue
      if (field === 'date' && HINTS.valueDate.test(name)) continue
      if (re.test(name)) { mapping[field] = index; break }
    }
  })
  delete mapping.valueDate
  return mapping
}

// ---------- Values ----------
// Decimal style: 'comma' (1.234,56) or 'dot' (1,234.56). Detected from all rows; "1.234" alone is ambiguous.
export function detectDecimal(values) {
  let comma = 0, dot = 0
  for (const v of values) {
    const s = v.replace(/[^\d.,]/g, '')
    if (/,\d{1,2}$/.test(s)) comma++
    else if (/\.\d{1,2}$/.test(s)) dot++
  }
  return comma > dot ? 'comma' : dot > comma ? 'dot' : null
}
export function parseAmount(value, decimal) {
  let s = String(value ?? '').trim().replace(/[€\s ]|EUR/gi, '')
  if (!s) return { minor: null }
  let negative = false
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1) }
  if (s.startsWith('-')) { negative = true; s = s.slice(1) } else if (s.startsWith('+')) s = s.slice(1)
  if (s.endsWith('-')) { negative = true; s = s.slice(0, -1) }
  if (!decimal && /^\d{1,3}([.,]\d{3})+$/.test(s)) return { minor: null, ambiguous: true }
  if (!decimal) decimal = /\.\d{1,2}$/.test(s) ? 'dot' : 'comma'
  const [thousands, point] = decimal === 'dot' ? [',', '.'] : [/\./g, ',']
  s = s.replace(thousands, '')
  if (decimal === 'dot') s = s.replace(/,/g, '')
  const match = new RegExp(`^(\\d+)(?:\\${point}(\\d{1,2}))?$`).exec(s)
  if (!match) return { minor: null }
  const minor = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
  return { minor: negative ? -minor : minor }
}
export const DATE_FORMATS = ['DD/MM/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD.MM.YYYY', 'DD-MM-YYYY', 'DD/MM/YY']
export function parseDate(value, format) {
  const s = String(value ?? '').trim().slice(0, 10)
  const re = { 'DD/MM/YYYY': /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, 'MM/DD/YYYY': /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, 'YYYY-MM-DD': /^(\d{4})-(\d{2})-(\d{2})$/,
    'DD.MM.YYYY': /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, 'DD-MM-YYYY': /^(\d{1,2})-(\d{1,2})-(\d{4})$/, 'DD/MM/YY': /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/ }[format]
  const m = re?.exec(s)
  if (!m) return null
  let [y, mo, d] = format === 'YYYY-MM-DD' ? [m[1], m[2], m[3]] : format === 'MM/DD/YYYY' ? [m[3], m[1], m[2]] : [m[3], m[2], m[1]]
  if (format === 'DD/MM/YY') y = '20' + y
  const [Y, M, D] = [Number(y), Number(mo), Number(d)]
  const leap = Y % 4 === 0 && (Y % 100 !== 0 || Y % 400 === 0)
  const max = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][M - 1]
  if (!max || D < 1 || D > max || Y < 1900) return null
  return `${Y}-${String(M).padStart(2, '0')}-${String(D).padStart(2, '0')}`
}
// Formats that read every value; one candidate → chosen, several → ambiguous (the person chooses), none → error.
export function detectDateFormat(values) {
  const ok = DATE_FORMATS.filter(f => values.length && values.every(v => parseDate(v, f)))
  return { format: ok.length === 1 ? ok[0] : null, candidates: ok }
}

// ---------- Rows ----------
// Raw CSV rows → normalised rows { line, date, minor (signed: + in, − out), description, merchant, externalId, problems }.
export function readRows(table, mapping, { dateFormat, decimal, hasHeader = true }) {
  const body = hasHeader ? table.slice(1) : table
  return body.map((cells, i) => {
    const problems = []
    const date = parseDate(cells[mapping.date], dateFormat)
    if (!date) problems.push('Data non leggibile')
    let minor = null
    if (mapping.amount !== undefined) {
      const a = parseAmount(cells[mapping.amount], decimal)
      if (a.ambiguous) problems.push('Importo ambiguo: scegli il separatore decimale'); else if (a.minor === null) problems.push('Importo non leggibile')
      minor = a.minor
    } else {
      const debit = parseAmount(cells[mapping.debit], decimal), credit = parseAmount(cells[mapping.credit], decimal)
      if (debit.ambiguous || credit.ambiguous) problems.push('Importo ambiguo: scegli il separatore decimale')
      const out = debit.minor === null ? 0n : (debit.minor < 0n ? -debit.minor : debit.minor)
      const inn = credit.minor === null ? 0n : (credit.minor < 0n ? -credit.minor : credit.minor)
      if (debit.minor === null && credit.minor === null) problems.push('Importo non leggibile')
      else if (out && inn) problems.push('Dare e avere entrambi valorizzati')
      minor = inn - out
    }
    if (minor === 0n) problems.push('Importo zero')
    const description = (cells[mapping.description] ?? '').trim()
    return { line: i + (hasHeader ? 2 : 1), date, minor, description, merchant: (cells[mapping.merchant] ?? '').trim(),
      externalId: mapping.externalId !== undefined ? (cells[mapping.externalId] ?? '').trim() || null : null, problems }
  })
}

// Source key of a row: its external identifier when the file has one (certain duplicate across imports), otherwise a
// content key (date, amount, description, ordinal of identical rows): a «possible» duplicate, never a certain one.
export async function sourceKey(row, ordinal, digest) {
  if (row.externalId) return { key: 'id:' + (await digest(row.externalId)).slice(0, 40), certain: true }
  return { key: 'row:' + (await digest([row.date, String(row.minor), row.description, ordinal].join('|'))).slice(0, 40), certain: false }
}

// ---------- Classification ----------
// existing: Phase 03 history movements of the book; target: { accountId } or { cardId, liability };
// sources: Set of source keys already imported (claims); planned: calendar items not confirmed.
export function classify(rows, { existing, target, sources, planned = [], ownAccounts = [], rules = [], merchants = [], historyCategory }) {
  const used = new Set()
  // Movements indexed by day: each row looks at the 7 days around it, not the whole history (EB-09: O(rows × history)
  // made 1.000 rows against 10.000 movements take 8,8 s). Same candidates, same order as a scan of `existing`.
  const byDay = new Map()
  existing.forEach((m, index) => { if (!byDay.has(m.date)) byDay.set(m.date, []); byDay.get(m.date).push([index, m]) })
  const near = date => {
    if (!date) return []
    const list = []
    for (let d = -3; d <= 3; d++) for (const entry of byDay.get(shift(date, d)) ?? []) list.push(entry)
    return list.sort((a, b) => a[0] - b[0]).map(entry => entry[1])
  }
  return rows.map(row => {
    const reasons = []
    let status = 'new', candidates = []
    if (row.problems.length) return { ...row, status: 'error', reasons: row.problems, candidates }
    if (sources.has(row.source.key)) {
      return { ...row, status: row.source.certain ? 'duplicate' : 'possible-duplicate', reasons: [row.source.certain
        ? 'Identificativo già importato su questo conto' : 'Riga identica (data, importo, descrizione) già importata'], candidates }
    }
    const account = target.accountId ?? target.liability
    // Existing movements of the same account, same amount and direction, ±3 days, not already associated.
    const around = near(row.date)
    const same = around.filter(m => !m.reversedBy && !used.has(m.id) && !m.imported &&
      m.money.concat(m.cardId ? [{ id: target.liability, minor: 0n }] : []).some(a => a.id === account || (target.cardId && m.cardId === target.cardId)) &&
      Math.abs(dayDiff(m.date, row.date)) <= 3 && signedOn(m, account, target) === row.minor)
    if (same.length) {
      candidates = same.map(m => ({ type: 'movement', id: m.id, date: m.date, label: m.reason }))
      status = same.length === 1 ? 'manual' : 'possible-duplicate'
      reasons.push(same.length === 1 ? `Movimento già registrato a mano il ${same[0].date}: «${same[0].reason}»` : `${same.length} movimenti simili già registrati: scegli`)
      if (same.length === 1) used.add(same[0].id)
    }
    // A planned occurrence of the Financial Radar (same account, amount within 10 %, ±5 days).
    const occurrence = planned.find(o => !o.confirmed && (o.accountId === target.accountId || (target.cardId && o.cardId === target.cardId)) &&
      Math.abs(dayDiff(o.date, row.date)) <= 5 && o.sign * o.amount !== 0n && within(o.sign * o.amount, row.minor))
    if (occurrence && status === 'new') { status = 'recurrence'; reasons.push(`Previsto da «${occurrence.label}» il ${occurrence.date}`); candidates = [{ type: 'occurrence', ...occurrence }] }
    // Possible own transfer: an opposite movement on another own account, same amount, ±3 days.
    if (status === 'new' && !target.cardId) {
      const mirror = around.filter(m => m.type !== 'transfer' && m.money.some(a => a.id !== account && ownAccounts.includes(a.id) && a.minor === -row.minor) &&
        Math.abs(dayDiff(m.date, row.date)) <= 3)
      if (mirror.length) { status = 'transfer'; reasons.push(mirror.length === 1 ? `Possibile giroconto con «${mirror[0].reason}» (${mirror[0].date})` : 'Più giroconti possibili: scegli'); candidates = mirror.map(m => ({ type: 'transfer', id: m.id, date: m.date, label: m.reason })) }
    }
    const categoryId = categorize(row, { rules, merchants, historyCategory })
    return { ...row, status, reasons, candidates, categoryId: categoryId?.id ?? null, categoryReason: categoryId?.reason ?? null }
  })
}
const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
const within = (a, b) => { const x = a < 0n ? -a : a, y = b < 0n ? -b : b; return (a < 0n) === (b < 0n) && (x > y ? x - y : y - x) * 10n <= x }
function signedOn(m, account, target) {
  if (target.cardId) return m.effect
  return m.money.filter(a => a.id === account).reduce((s, a) => s + a.minor, 0n)
}
// Category: explicit rule (learned from the person's corrections) → merchant alias → history of the same description.
export function categorize(row, { rules, merchants, historyCategory }) {
  const text = normalizeMerchant(row.merchant || row.description)
  const rule = rules.find(r => r.state === 'active' && (text === r.value.pattern || text.startsWith(r.value.pattern + ' ')) && (r.value.direction === (row.minor < 0n ? 'out' : 'in')))
  if (rule) return { id: rule.value.categoryId, reason: 'Regola appresa' }
  const merchant = matchMerchant(row.merchant || row.description, merchants)
  if (merchant) { const m = merchants.find(x => x.key === merchant); if (m?.value.categoryId) return { id: m.value.categoryId, reason: 'Esercente ' + m.value.name } }
  const past = historyCategory?.(text, row.minor < 0n ? 'out' : 'in')
  if (past) return { id: past, reason: 'Come i movimenti precedenti' }
  return null
}
export function summary(rows) {
  const s = { rows: rows.length, income: 0n, expenses: 0n, transfers: 0, duplicates: 0, possible: 0, errors: 0, review: 0, created: 0, linked: 0 }
  for (const r of rows) {
    if (r.status === 'error') { s.errors++; continue }
    if (r.status === 'duplicate') { s.duplicates++; continue }
    if (r.status === 'possible-duplicate') s.possible++
    if (r.status === 'transfer') s.transfers++
    if (r.decision === 'review' || (!r.categoryId && r.decision === 'create' && r.status !== 'transfer')) s.review++
    if (r.decision === 'create') { s.created++; if (r.status !== 'transfer') { if (r.minor > 0n) s.income += r.minor; else s.expenses -= r.minor } }
    if (r.decision === 'link') s.linked++
  }
  return s
}
