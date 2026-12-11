import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixed, freshEngine, migrationFixture } from '../fixtures.js'
import { memoryStore } from '../../persistence/memory.js'
import { previewMigration } from '../../application/migration.js'
import { encodeBackup } from '../../application/snapshot.js'

const out = process.argv[2]
if (!out) throw new Error('usage: node engine/qa/iphone/fixtures.mjs OUTPUT_DIRECTORY')
await mkdir(out, { recursive: true })
const sample = migrationFixture()
const migrated = await previewMigration(sample.readLegacy(), sample.plan)
const engine = await freshEngine(memoryStore(), { clock: fixed })
const backup = await engine.exportBackup()
const files = {
  'V42-sorgente-sintetica.json': JSON.stringify(sample.state, null, 2),
  'V42-mapping-sintetico.json': JSON.stringify(sample.plan, null, 2),
  'V5-backup-sintetico.json': backup,
  'V5-backup-corrotto.json': backup.slice(0, -1),
  'V5-backup-incompatibile.json': JSON.stringify({ ...JSON.parse(backup), backupVersion: 999 }),
  'V5-backup-migrazione-sintetica.json': await encodeBackup(migrated.snapshot)
}
await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(out, name), text)))
