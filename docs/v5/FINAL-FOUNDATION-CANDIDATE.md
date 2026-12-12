# Wealth OS · Final Foundation Integration · candidato

Branch `claude/final-foundation-candidate`, isolato dalla produzione. Da sottoporre alla certificazione indipendente di Codex e al collaudo fisico del Founder. Nessun merge in `main`, nessun deploy, Phase 03 non iniziata.

## Composizione (SHA verificati)

| PR | Contenuto | Branch | SHA integrato |
|---|---|---|---|
| #13 | Foundation Consolidation 001 (base) | `claude/consolidation-001` | `4b37ee761bbbc68cb1386bb36e3dbbfeaf81181e` |
| #14 | D36 Atomic Reconciliation (Claude Code) | `claude/d36-atomic-reconciliation` | `e055429891b3ce2b27483211d226d14d25e0ced8` |
| #15 | D35 Durable Financial Operations | `claude/d35-durable-signature` | `f52a43b5dfd95d7769549063e55c19c0ea72441d` |

#14 e #15 partono entrambe da `4b37ee7`. Le unioni sono pulite: `candidate.test.js` e il manifesto si uniscono da soli e il manifesto rigenerato coincide.

Commit propri del candidato:
- `dist/` di Signature ricostruito dai sorgenti integrati. La CI di #14 falliva solo per questo: D36 modifica `reconciliation2.js`, che entra nel bundle;
- test del pacchetto QA (avvio, offline, aggiornamento);
- questo rapporto.

## Contratti e chiamanti

- `reconciliation2.js`: firme esportate identiche alla baseline. D36 cambia solo l'implementazione (piano in un'unica transazione).
- Motore: D36 aggiunge `previewPlan` e `dispatchPlan`; `dispatch` resta per i comandi singoli (Quick Entry, annullamento, rilascio).
- Chiamanti verificati: `data.js` (`classifyUnexplained`, `suspenseDifferences`, `monthMetrics`), `seed.js` (`explainDifference`, `resolveDifference`), `candidate.test.js`.
- Manifesto dei moduli: gate CAND00 verde sul candidato.

## Suite complete sul candidato integrato (Node 22, Chromium)

| Suite | Esito |
|---|---|
| Regressioni V4.2 | 66 PASS |
| Motore V5 (con D36) | 67 PASS |
| Integrazione (baseline + candidato) | 9 PASS |
| Compatibilità storica | 25 PASS |
| Prototipi | 39 PASS |
| IndexedDB nativo (con D36 nativo) | 13 PASS, 1 SKIP dichiarato (quota fisica) |
| Signature (pacchetto esatto + pacchetto QA) | 10 PASS |
| Browser V4.2 | 7 PASS |
| Browser V5 QA | 13 PASS |

## Verifiche richieste

| Area | Evidenza | Esito |
|---|---|---|
| Persistenza delle operazioni | Signature: entrate e uscite dopo ricaricamento e riapertura; IndexedDB unica fonte | PASS |
| Atomicità della riconciliazione | D36-02/03/04 (guasto a ogni scrittura: nessuno stato parziale), CAND01 (guasto nella transazione di commit: backup identico), d36-native su IndexedDB | PASS |
| Concorrenza tra schede | Signature: scheda indietro e due conferme simultanee, ciascuna registrata una volta | PASS |
| Retry e idempotenza | doppio tocco; stesso id; D36-05 piano ripetuto = risultati salvati, piano cambiato rifiutato; D36-07 dopo restore | PASS |
| Backup e restore | compatibilità 25, baseline INT01–06, CAND01 (archivio nativo), D36-07 | PASS |
| Aggiornamento delle metriche | flussi del mese, liquidità e patrimonio dopo registrazione e annullamento | PASS |
| Avvio, aggiornamento, offline | `qa-package.test.mjs`: service worker attivo; avvio e registrazione offline; nuovo deployment attivo alla riapertura, libro conservato, vecchia cache rimossa | PASS |
| Errori di storage | quota iniettata nelle scritture IndexedDB: nessuna conferma, nulla registrato | PASS |
| Integrità del design | Home, Quick Entry, Entrata identiche al pixel rispetto a `404640f` con orologio fisso | PASS |

## Rischi residui

1. **Durabilità `strict`.** L'adattatore IndexedDB usa la durabilità predefinita del browser. In Chromium può essere "relaxed": una transazione completata potrebbe non sopravvivere a un'interruzione di corrente o del sistema subito dopo la conferma. Richiesta aperta a Claude Code (adattatore del motore). Non affrontata qui.
2. **Ripetizione dei piani D36.** Un piano identico restituisce i risultati salvati. Restano però due casi:
   - un piano scritto solo in parte prima di D36 dà `PLAN_PARTIALLY_APPLIED` e richiede una decisione esplicita;
   - un piano rianteprimato dopo altre scritture può produrre un'evidenza diversa ed essere rifiutato come payload diverso, quindi l'utente deve riconfermare.

   Nessun completamento silenzioso, ma il percorso di recupero nell'interfaccia non è ancora progettato.
3. **Quota fisica.** Gli errori di quota sono provati per iniezione. La saturazione reale (T31) non è eseguibile in Chromium headless ed è BLOCKED.
4. **Compatibilità Safari.** Tutte le prove browser sono su Chromium. Restano da provare su iPhone: IndexedDB e service worker di Safari, modalità standalone, rimozione dei dati dei siti dopo inattività, navigazione privata, Web Locks e BroadcastChannel. Questo è lo scopo del pacchetto QA.

## Pacchetto QA

`Wealth-OS-Experience-QA-<commit>.zip`, generato dal commit esatto del candidato (nessuna modifica locale), con la versione visibile in **Altro**. Database IndexedDB `wealth-os-experience`, separato dalla produzione; dati solo sintetici. Installazione: `docs/v5/QA-EXPERIENCE.md`, in un progetto Cloudflare Pages nuovo o con **Create deployment** nel progetto QA esistente.
