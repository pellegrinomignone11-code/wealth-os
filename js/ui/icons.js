import { svg } from './dom.js'

const PATHS = {
  Dashboard: '<path d="M3 10 12 3l9 7v11H3z"/><path d="M9 21v-8h6v8"/>',
  Patrimonio: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M15 11h6v5h-6z"/>',
  Movimenti: '<path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/>',
  Budget: '<path d="M4 20V4m0 16h17M9 16v-5m5 5V7m5 9V3"/>',
  Altro: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  Debiti: '<path d="M3 9 12 3l9 6M5 10v8m7-8v8m7-8v8M3 21h18"/>',
  Immobile: '<path d="M3 10 12 3l9 7v11H3z"/>',
  Obiettivi: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  Simulazioni: '<path d="m3 18 6-7 5 4 7-10m-6 0h6v6"/>',
  Backup: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>',
  Spark: '<path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>'
}

export function icon(name) {
  const node = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' })
  node.innerHTML = PATHS[name] || PATHS.Altro
  return node
}
