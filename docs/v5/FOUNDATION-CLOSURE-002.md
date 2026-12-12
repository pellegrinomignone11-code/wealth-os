# Wealth OS · Foundation Targeted Closure · certificazione 002

Branch candidato: `claude/foundation-closure-candidate`, isolato dalla produzione. Nessun merge in `main`, nessun deploy, Phase 03 non iniziata.

La certificazione 002 non era disponibile nella sessione: né sulla PR #16 né nei branch né negli allegati. Le correzioni seguono la descrizione dei finding data dal Founder. I probe di F002-3 (reindirizzamenti 308 di Cloudflare Pages) sono riprodotti in `qa-package.test.mjs`. Da confrontare con i probe originali di Codex alla certificazione.

## Composizione

| Parte | Branch | SHA |
|---|---|---|
| Candidato certificato | `claude/final-foundation-candidate` (PR #16) | `498f75b97c9bf3e1ebd439b5418eaabef77b4bbf` |
| F002-1 identità atomica dei piani D36 (Claude Code) | `claude/d36b-plan-identity` | `32f69bfb2473b9ae8959c5611b6c4ca6ec39569b` (CI verde) |
| F002-2, F002-3, F002-4 (Claude) | `claude/foundation-closure-002` | `3180b5f` |

Entrambe le correzioni partono da `498f75b`. Nell'unione l'unico conflitto era `dist/index.html`, file generato e ricostruito dai sorgenti uniti; il manifesto dei moduli resta coerente.

## Correzioni

| Finding | Correzione | Prova |
|---|---|---|
| F002-1 | Identità atomica dei piani D36 (Claude Code, integrata senza modifiche) | `d36-identity.test.js` (8), suite D36 |
| F002-2 | Un archivio di una versione precedente sull'origine (record Signature pre-D35 in localStorage, altri database IndexedDB di Wealth OS) viene **conservato intatto**, mai letto né migrato, e segnalato con un avviso esplicito finché non viene confermato. Le cifre non vengono mai sostituite in silenzio. Il collaudo va su una **nuova origine** Cloudflare QA (`QA-EXPERIENCE.md`). | `experience.test.mjs` F002-2 (record byte per byte invariato) |
| F002-3 | Service worker del pacchetto QA: precache solo di URL canonici (mai `index.html`, a cui Pages risponde 308), scaricati senza cache HTTP; una risposta non riuscita fa fallire l'installazione; risposte reindirizzate salvate come copia pulita; navigazioni servite con `./`; verifica che il worker che controlla la pagina sia della stessa build; il nuovo worker attende e subentra solo senza fogli aperti, quindi le bozze sono protette | `qa-package.test.mjs` su server con 308; fallisce con il generatore di `498f75b` |
| F002-4 | Icona incorporata (nessuna richiesta `/favicon.ico`); test del watchdog deterministico: `register()` viene rilasciato solo dopo il timeout osservato, con un'asserzione in più | nessuna risposta 4xx nei test Signature e QA; watchdog stabile su 3 esecuzioni |

Signature è invariato: Home, Quick Entry ed Entrata sono identiche al pixel rispetto a `404640f` con orologio fisso. Nessuna nuova funzionalità.

## Suite complete sul candidato unito `cadbd5c` (Node 22, Chromium)

| Suite | Esito |
|---|---|
| Regressioni V4.2 | 66 PASS |
| Motore V5 (con D36 e F002-1) | 75 PASS |
| Integrazione | 9 PASS |
| Compatibilità storica | 25 PASS |
| Prototipi | 39 PASS |
| IndexedDB nativo | 13 PASS, 1 SKIP dichiarato (quota fisica) |
| Signature (pacchetto esatto + pacchetto QA) | 11 PASS |
| Browser V4.2 | 7 PASS |
| Browser V5 QA | 13 PASS |

## Pacchetto QA definitivo

Generato con `--release` dal commit del candidato (albero pulito), con:
- `BUILD.json` (commit completo e SHA-256 di ogni file);
- checksum `.sha256` dello ZIP;
- verifica con `verify-qa-package.mjs`: checksum, file e ricostruzione dallo stesso commit con file identici.

Commit, SHA-256 ed esito della verifica sono riportati nella PR del candidato.

## Rischi residui

1. **Durabilità `strict`** dell'adattatore IndexedDB: non affrontata in questo ciclo.
2. **Quota fisica**: provata solo per iniezione; saturazione reale BLOCKED.
3. **Safari/iPhone**: tutte le prove browser sono su Chromium. Da verificare nel collaudo fisico, in particolare:
   - service worker in modalità standalone;
   - reindirizzamenti reali di Pages;
   - IndexedDB e rimozione dei dati dei siti dopo inattività;
   - Web Locks e BroadcastChannel.
4. **Migrazione V4.2 → V5.0 dei dati reali**: separata e non iniziata. Questo candidato non legge e non modifica dati legacy.
