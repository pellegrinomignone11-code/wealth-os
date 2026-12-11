import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'

export const HOME = '/wealth-os/phase02/'
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' }

export async function serveAccountsZip(zipPath) {
  const stage = await mkdtemp(join(tmpdir(), 'wealth-accounts-qa-'))
  let revision = 'original'
  let server
  try {
    if (zipPath) execFileSync('unzip', ['-q', zipPath, '-d', stage])
    else execFileSync('python3', ['engine/qa/iphone/build.py', stage, '--phase02', '--test-directory'])
    server = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost')
      const aliases = { [HOME + 'index.html']: HOME, [HOME.slice(0, -1)]: HOME,
        '/wealth-os/accounts-qa-recovery.html': '/wealth-os/accounts-qa-recovery' }
      if (aliases[url.pathname]) {
        res.writeHead(308, { location: aliases[url.pathname] })
        res.end()
        return
      }
      const pathname = url.pathname.endsWith('/') ? url.pathname + 'index.html' :
        url.pathname === '/wealth-os/accounts-qa-recovery' ? url.pathname + '.html' : url.pathname
      try {
        const path = resolve(stage, '.' + pathname)
        if (!path.startsWith(stage + sep)) throw new Error('Invalid path')
        const bytes = await readFile(path)
        res.setHeader('content-type', mime[extname(pathname)] ?? 'application/octet-stream')
        res.setHeader('cache-control', 'no-store')
        const versioned = [HOME + 'sw.js', '/wealth-os/accounts-qa-recovery.js'].includes(pathname)
        res.end(versioned && revision !== 'original' ?
          Buffer.from(bytes.toString().replace('wealth-v5-accounts-qa-', 'wealth-v5-accounts-qa-' + revision + '-')) : bytes)
      } catch {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) })
    const origin = 'http://127.0.0.1:' + server.address().port
    return { origin, url: origin + HOME, upgrade: () => { revision = 'refresh' }, close: async () => {
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
      await rm(stage, { recursive: true, force: true })
    } }
  } catch (error) {
    server?.close()
    await rm(stage, { recursive: true, force: true })
    throw error
  }
}
