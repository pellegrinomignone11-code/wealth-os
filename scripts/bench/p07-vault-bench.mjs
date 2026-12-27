// Phase 07 M5 (EB-36) — cost of the encrypted copy on large books, in Node: node scripts/bench/p07-vault-bench.mjs 10000
import { openVault, sealBackup } from '../../engine/compat/vault.js'
import { syntheticBook } from './p07-book.mjs'

const movements = Number(process.argv[2] ?? 10000), { raw } = await syntheticBook(movements)
const timed = async work => { const t = performance.now(), value = await work(); return [Math.round(performance.now() - t), value] }
const [sealMs, sealed] = await timed(() => sealBackup(raw, 'Frase sintetica di prova 27'))
const [openMs, opened] = await timed(() => openVault(sealed, 'Frase sintetica di prova 27'))
console.log(JSON.stringify({ movements, copyMB: +(raw.length / 2 ** 20).toFixed(1), sealedMB: +(sealed.length / 2 ** 20).toFixed(1), sealMs, openMs, identical: opened === raw, node: process.version }))
