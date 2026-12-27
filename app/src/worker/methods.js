// Phase 07 M5 (EB-05, EB-06) — the operations that read or rebuild the whole book, with what the person reads meanwhile.
// write: the operation writes; it runs inside the app's write lock, like every other write (security/update.js).
export const METHODS = Object.freeze({
  verify: { label: 'Verifico il libro' },
  prepareBackup: { label: 'Preparo la copia e la rileggo' },
  exportArchive: { label: 'Preparo la copia e la rileggo' },
  exportBackup: { label: 'Preparo la copia' },
  previewRestore: { label: 'Controllo la copia' },
  stageRestore: { label: 'Preparo il ripristino', write: true },
  stagePromotion: { label: 'Preparo la copia compatibile', write: true },
  activate: { label: 'Attivo la copia', write: true },
  clearVerification: { label: 'Verifico il libro', write: true }
})
