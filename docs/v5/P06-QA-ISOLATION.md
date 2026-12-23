# Phase 06 · Preparazione dell'ambiente QA

Il confronto di isolamento usa la Phase 05 certificata `7205af6ef77606890bc981420cfe67f6df9a3938`. Il probe `scripts/probes/p07/qa-isolation.mjs` accetta P05_VERSION per identificare la cache di confronto.

| Risorsa | Identità Phase 06 |
|---|---|
| Percorso e scope del service worker | `/wealth-os/app-p06-qa/` |
| Manifest | `Wealth OS · Phase 06 QA` |
| Database e canale tra schede | `wealth-os-p06-qa` |
| Cache | `wealth-os-app-p06-qa-<versione>` |
| Build info | `phase06: true` |

L'origine QA HTTPS dedicata è necessaria anche per separare preferenze dell'interfaccia e sessioni QA, che sono salvate nello storage dell'origine. Usare soltanto dati sintetici.

Da un checkout pulito, con le dipendenze del repository già installate:

```sh
node app/qa-package.mjs /percorso/wealth-os-p06-qa.zip --phase06 --release
node app/verify-qa-package.mjs /percorso/wealth-os-p06-qa.zip
```

Per una compilazione locale, passare sia `--qa` sia `--phase06` ad `app/build.mjs`. Il manifest BUILD del pacchetto pilota la ricostruzione della stessa variante.

L'isolamento è indipendente dai calcoli di forecast, rate e simulazioni. Completare l'integrazione dopo la verifica della chiusura F05-01–F05-04 e l'autorizzazione del Product Owner. La Master Specification, la tavola e il testo approvato delle decisioni D131–D140 sono necessari per la matrice di accettazione e per le dodici viste.
