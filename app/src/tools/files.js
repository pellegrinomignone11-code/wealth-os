// M5 · a small PDF of text and figures (A4, standard Helvetica, no library) and the calendar file of a deadline. Made on
// the device from what is on the page; nothing is sent.
const CP = { '€': '\x80', '’': '\x92', '‘': '\x91', '“': '\x93', '”': '\x94', '•': '\x95', '–': '\x96', '—': '\x97', '…': '\x85', '−': '-', '→': '>' }
const latin = text => [...String(text).replace(/[\u00a0\u202f]/g, ' ')].map(c => CP[c] ?? (c.codePointAt(0) < 256 && c >= ' ' ? c : '?')).join('')
const quote = text => latin(text).replace(/[\\()]/g, '\\$&')
// Widths of Helvetica for the characters of a figure: enough to align amounts on the right.
const WIDTH = { ' ': 278, '.': 278, ',': 278, '-': 333, '+': 584, '%': 889, '/': 278, '\x80': 556 }
const width = (text, size) => [...latin(text)].reduce((t, c) => t + (WIDTH[c] ?? (/[0-9]/.test(c) ? 556 : /[A-Z]/.test(c) ? 680 : 520)), 0) * size / 1000
export function pdf(title, subtitle, sections, footer) {
  const pages = []
  let ops, y
  const put = (text, x, size, bold = false, grey = 0.1) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${grey} g ${x.toFixed(1)} ${y.toFixed(1)} Td (${quote(text)}) Tj ET`)
  const fresh = () => { ops = []; pages.push(ops); y = 790 }
  const room = n => { if (y - n < 60) fresh() }
  fresh()
  put(title, 50, 20, true); y -= 18; put(subtitle, 50, 10, false, 0.4); y -= 26
  for (const s of sections) {
    room(48); put(s.title, 50, 13, true); y -= 6; ops.push(`0.75 G 0.5 w 50 ${y.toFixed(1)} m 545 ${y.toFixed(1)} l S`); y -= 15
    if (s.head) { put(s.head[1], 400 - width(s.head[1], 9), 9, false, 0.4); put(s.head[2], 545 - width(s.head[2], 9), 9, false, 0.4); y -= 14 }
    for (const [a, b = '', c = ''] of s.rows) {
      room(15); const lines = String(a).match(/.{1,92}(\s|$)|.{1,92}/g) ?? ['']
      if (b === '' && c === '') for (const line of lines) { room(14); put(line.trim(), 50, 10); y -= 14 }
      else { put(String(a).slice(0, 48), 50, 10); if (b !== '') put(b, (c === '' ? 545 : 400) - width(b, 10), 10); if (c !== '') put(c, 545 - width(c, 10), 10, false, 0.4); y -= 15 }
    }
    y -= 12
  }
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']
  pages.forEach((list, i) => {
    const body = [...list, `BT /F1 8 Tf 0.5 g 50 34 Td (${quote(`${footer} · ${i + 1} di ${pages.length}`)}) Tj ET`].join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n }), start = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  return Uint8Array.from(out, c => c.charCodeAt(0))
}
const ics = text => String(text).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
const next = date => new Date(Date.parse(date + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10).replace(/-/g, '')
// The phone's calendar rings the reminder: the app cannot notify while it is closed, and does not claim to.
export const calendar = d => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wealth OS//Scadenze//IT', 'BEGIN:VEVENT', `UID:${d.id}@wealth-os.local`, `DTSTAMP:${d.stamp}`, `DTSTART;VALUE=DATE:${d.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${next(d.date)}`,
  ...(d.every ? [`RRULE:FREQ=MONTHLY;INTERVAL=${d.every}`] : []), `SUMMARY:${ics(d.label)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${ics(d.label)}`, `TRIGGER:-P${d.notice}D`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
