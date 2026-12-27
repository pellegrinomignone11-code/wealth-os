// Phase 07 M3 (D146) — Content Security Policy of the built page. No third-party resource, no network but this origin.
// Scripts: this origin plus the exact inline scripts of the build (SHA-256): no 'unsafe-inline', no 'unsafe-eval'.
// Styles keep 'unsafe-inline': the screens set widths of bars inline and Conti mounts its style sheet in a Shadow DOM.
import { createHash } from 'node:crypto'

export function policy(html) {
  const scripts = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`)
  return ["default-src 'none'", `script-src 'self' ${scripts.join(' ')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'",
    "connect-src 'self' blob:", "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"].join('; ')
}
// In the page itself, so that it holds wherever the files are served from and offline. Always recomputed.
export const withPolicy = html => {
  const page = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '')
  return page.replace('<meta charset="utf-8">\n', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy(page)}">\n`)
}
