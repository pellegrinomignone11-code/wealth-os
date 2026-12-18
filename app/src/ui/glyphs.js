// Glyphs: the approved Signature set (engine/accounts/qa/signature.js) plus the few new ones the two screens need,
// drawn on the same 24px grid with the same 1.45 stroke.
const PATHS = {
  // approved
  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  accounts: 'M3 7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18m-14 5h4',
  plus: 'M12 5v14M5 12h14',
  wealth: 'M3 21h18M6 17v-6m6 6V7m6 10V3',
  more: 'M5 12h.01m6.99 0h.01m6.99 0h.01',
  chevron: 'm9 6 6 6-6 6',
  bank: 'm3 8 9-5 9 5M3 9h18M5 10v8m5-8v8m4-8v8m5-8v8M3 21h18m-18-3h18',
  cash: 'M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM14.4 12.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 4v-5m0-3h.01',
  // new, same construction
  coins: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3ZM4 6v4c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 10v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4M4 14v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6zM8.6 12.2l2.4 2.4 4.5-4.6',
  scale: 'M12 4v16M8 20h8M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zm10 0-3 7a3 3 0 0 0 6 0zM12 4.5a1 1 0 1 0 0-.01',
  bed: 'M3 18V7m0 7h18v4m0-4v-2a3 3 0 0 0-3-3h-8v5M6.5 11.5a1.5 1.5 0 1 0 0-.01',
  percent: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM15 9l-6 6m.5-5.5h.01m5 5h.01',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7.5V12l3 2',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zm12.3 0a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6 6 18',
  down: 'm6 9.5 6 6 6-6',
  back: 'M14 4H8.5L3 12l5.5 8H14m7-12-6 8m0-8 6 8',
  repeat: 'M4 11V9a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 13v2a3 3 0 0 1-3 3H5m3 3-3-3 3-3',
  calendar: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8.5 3v4m7-4v4M8 14h.01m4 0h.01m4 0h.01M8 17h.01m4 0h.01',
  alert: 'M12 4 2.8 19.5h18.4zM12 10v4.5m0 2.7v.3',
  // categories
  bar: 'M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zm12 1h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.7.8-.7 1.7 0 2.5m4-2.5c-.7.8-.7 1.7 0 2.5',
  restaurants: 'M7 3v8m-2.5-8v5a2.5 2.5 0 0 0 5 0V3M7 11v10m10-18c-2 1.5-3 4-3 7v3h3v8',
  groceries: 'M3.5 4h2l2 11h10.5l2-8H7m3.5 12.5a1 1 0 1 0 0-.01m7 0a1 1 0 1 0 0-.01',
  shopping: 'M6 8h12l1 13H5zM9 8V6a3 3 0 0 1 6 0v2',
  transport: 'M6 4h12a2 2 0 0 1 2 2v10H4V6a2 2 0 0 1 2-2zm-2 7h16M7.5 19.5V16m9 3.5V16M8 13.5h.01m8 0h.01',
  fuel: 'M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3.5 21h13M5 10h10m0-3 3 3v7a1.5 1.5 0 0 0 3 0V9l-3-3',
  home_bill: 'M5 10v10h14V10M3 11.5 12 4l9 7.5M10 20v-5h4v5',
  subscriptions: 'M4 5h16v11H4zm4 15h8M10 8.5v4l3.5-2z',
  health: 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z',
  leisure: 'M4 8a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v8a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2zm6 0v8m4-8v8',
  // income categories (same 24 grid, same stroke)
  salary: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  refund: 'M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3',
  sale: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01',
  income_other: 'M12 3v14m-5-5 5 5 5-5M5 21h14'
}
// A category created in Conti e Carte (any id) falls back to a neutral glyph.
export const CATEGORY_GLYPH = new Proxy({ bar: 'bar', restaurants: 'restaurants', groceries: 'groceries', shopping: 'shopping',
  transport: 'transport', fuel: 'fuel', home: 'home_bill', subscriptions: 'subscriptions', health: 'health', leisure: 'leisure',
  salary: 'salary', refund: 'refund', sale: 'sale', 'other-income': 'income_other', fees: 'percent' }, { get: (glyphs, id) => chosen[id] ?? glyphs[id] ?? 'shopping' })
// P03-T2: the icon a person chose for a category (Phase 03 build; empty otherwise, so nothing changes).
let chosen = {}
export const setCategoryIcons = icons => { chosen = icons ?? {} }

export const glyph = (name, size = 22, extra = '') =>
  `<svg class="glyph ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATHS[name]}"/></svg>`

// The approved monogram (engine/accounts/qa/index.html), unchanged.
export const MONOGRAM = '<svg class="monogram" viewBox="0 0 100 90" aria-hidden="true"><path d="M8 16 L28 73 L50 31 L72 73 L92 16" stroke="#C4A875" stroke-width="3" fill="none"/></svg>'
