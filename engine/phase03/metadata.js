// C1 — merchant names and aliases (P03-C1-METADATA.md, normalisation). Pure helpers shared by engine and app.
// Normalised form: upper case, accents removed, punctuation removed, trailing numeric tokens removed (store numbers,
// terminal ids), single spaces. Matching: exact alias first, then the longest prefix alias; a tie goes to the lowest id.
export function normalizeMerchant(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(?: \d+)+$/, '').trim()
}

// `records`: the active merchant records ({ id, key, value: { aliases } }). Returns the merchant key or null; retired
// merchants and their aliases never match, but stay readable for the movements that point at them.
export function matchMerchant(description, records) {
  const text = normalizeMerchant(description)
  if (!text) return null
  let best = null
  for (const row of records) {
    if (row.kind !== 'merchant' || row.state !== 'active') continue
    for (const alias of row.value.aliases) {
      const score = alias.match === 'exact' ? (text === alias.pattern ? Infinity : -1)
        : text === alias.pattern || text.startsWith(alias.pattern + ' ') ? alias.pattern.length : -1
      if (score < 0) continue
      if (!best || score > best.score || (score === best.score && row.key < best.key)) best = { score, key: row.key }
    }
  }
  return best?.key ?? null
}
