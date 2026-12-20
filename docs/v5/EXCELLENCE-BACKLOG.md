# Excellence Backlog

Registro centralizzato delle ottimizzazioni non urgenti, previsto dalla direttiva «Feature-First Development Protocol» del Product Owner (16/12/2026, testo in `PHASE03-DECISIONS.md`). Qui finiscono solo i miglioramenti che **non** bloccano lo sviluppo e l'uso quotidiano. Un problema di integrità finanziaria, sicurezza, perdita di dati, atomicità, compatibilità o architettura non va mai in questo registro: si corregge subito.

**Obiettivo finale:** D15 resta il traguardo prestazionale della fase dedicata. Il suo testo e le sue soglie non sono nel repository né negli allegati di questa sessione: il confronto si farà quando saranno disponibili. I requisiti per proseguire lo sviluppo sono quelli di § 1, non D15.

**Ambiente delle misure:** Chromium headless su PC (Intel Xeon 2,1 GHz, 2 core, 7,8 GB), IndexedDB nativo, libri sintetici. Valori p50 / p95 in ms. **Non attestano le prestazioni su iPhone/Safari.** Script: `scripts/bench/p03-native-bench.mjs`, `scripts/bench/p03-bench.mjs`; dati grezzi in `docs/v5/evidence/`.

## 1. Operazioni quotidiane: verifica di fluidità (Phase 03, 16/12)

| Operazione | 10.000 movimenti | 50.000 movimenti | Esito |
|---|---|---|---|
| Registrare un movimento o un rimborso confermato (motore) | 8,7 / 14,7 | 12,0 / 16,1 | Fluido, costante |
| Salvare nota e tag | 3,6 / 5,1 | 3,0 / 5,3 | Fluido |
| Controllo D68 prima di ogni scrittura (dopo la correzione EB-01) | 1,0 / 1,6 | 1,3 / 1,6 | Fluido |
| Aprire Movimenti, o aggiornarlo dopo una scrittura: lettura completa del libro (solo IO) | 411 / 608 | 2.319 / 2.360 | Usabile; EB-02 |
| Movimento con data anteriore all'ultimo registrato | 386 / 441 | 2.075 / 2.347 | Usabile; EB-03 |
| Filtro e ricerca in Movimenti (dati già letti) | 13 / 28 | 38 / 53 | Fluido |
| Esportazione CSV | 21 / 24 | 81 / 92 | Fluido |

Nessun problema strutturale incompatibile con M3 e M4. Le operazioni lineari nella dimensione del libro (righe EB) restano usabili anche a 50.000 movimenti, cioè decenni di uso personale. Le correzioni non sono urgenti.

Corretto subito, secondo il principio 3: il controllo D68 rileggeva l'intero libro prima di ogni conferma, circa 2,3 s a 50.000 movimenti. Ora legge solo i claim del movimento: 1,3 ms (EB-01).

## 2. Registro

| ID | Stato | Causa | Impatto | Benchmark | Soluzione proposta | Dipendenze |
|---|---|---|---|---|---|---|
| EB-01 | **Risolto** (Phase 03) | Il controllo D68 rileggeva tutta la cronologia prima di ogni scrittura | +2,3 s a ogni conferma a 50.000 movimenti | 2.319 → 1,3 ms | Impronta delle condizioni economiche dai soli claim del movimento; rilettura completa solo per mostrare le condizioni nuove | — |
| EB-02 | Aperto · priorità alta | Movimenti legge l'intero journal all'apertura e dopo ogni scrittura | 0,4 s a 10.000, 2,3 s a 50.000 per apertura e dopo ogni operazione | § 1 | Lettura per finestra di mesi con l'indice `date` del journal più i claim necessari; aggiornamento incrementale del modello dopo una scrittura propria | Proiezione condivisa (D69), M1; vedere M3/M4 prima di fissarla |
| EB-03 | Aperto · priorità alta | Un evento con data anteriore all'ultimo fa rieseguire al nucleo la verifica di tutti i saldi storici (`replay` in `journal.js`, Foundation) | 0,4 s a 10.000, 2,1 s a 50.000 per ogni registrazione retrodatata | § 1 | Verificare solo i conti toccati dall'evento, dalla sua data in avanti (saldi per conto e data con l'indice `accountDate`) | Motore Foundation: modifica del nucleo e regressioni Foundation; candidata a Claude Code |
| EB-04 | Aperto · media | Il ripristino decodifica e ripiega il log due volte (anteprima e staging) e scrive riga per riga | 5,1 s a 10.000, 24,6 s a 50.000 | `p03-bench-indexeddb.json` | Staging dal risultato già piegato nell'anteprima, legato al checksum; scritture a blocchi | Perimetro D66 di staging; Claude Code solo se strutturale |
| EB-05 | Aperto · media | La verifica completa ripiega tutto il log e confronta ogni store | 3,4 s a 10.000, 16,2 s a 50.000 | idem | Esecuzione in worker con avanzamento; in seguito verifica incrementale con punti di controllo (decisione di formato: D66) | D66, F003-1 |
| EB-06 | Aperto · media | L'esportazione passa dalla verifica completa | 3,1 s a 10.000, 17,5 s a 50.000 | idem | Riuso della verifica recente con la stessa revisione; worker | EB-05 |
| EB-07 | Aperto · bassa | Il planner Phase 03 pianifica due volte split, rimborsi ripartiti e correzioni (prova + scrittura) | Piega: ≈ 52 µs per comando (2,6 s su 50.000 in Node) | `p03-bench-memory.json` | Pianificazione in un passo per le forme Phase 03, mantenendo il nucleo come controllo indipendente | Planner Phase 03 (stabilizzare dopo M3/M4) |
| EB-08 | Aperto · bassa (solo test) | L'adattatore in memoria di Node scandisce lo store a ogni controllo di unicità e copia le mappe a ogni transazione | Ripristino in Node quadratico (18,6 s a 10.000); nessun impatto sul prodotto | idem | Indici in memoria per le chiavi uniche | Infrastruttura di test |
| EB-09 | **Risolto** (Phase 03, M4) | La classificazione dell'importazione confrontava ogni riga con l'intera cronologia | 1.000 righe: 8,8 s a 10.000 e 48 s a 50.000 movimenti, anteprima inutilizzabile | `p03-m3m4-bench.json` | Indice per giorno, ±3 giorni attorno alla riga: 0,24 s e 1,85 s (caso peggiore denso) | — |
| EB-10 | Aperto · media | L'import C3 scrive 1.000 righe in una transazione (≈ 4.000 scritture) | 1,97 s in Chromium headless; tempo su iPhone non misurato | `p03-m3m4-bench.json` | Misura su iPhone; se oltre la soglia D15, staging a tranche con candidato inattivo fino all'attivazione atomica | Certificazione fisica; decisione PO se serve staging |
| EB-11 | Aperto · bassa | Suggerimenti del Radar e classificazione dell'import leggono la cronologia completa (stessa causa di EB-02) | 0,4 s a 10.000, 2,3 s a 50.000, solo su richiesta esplicita | § 1 | Lettura per finestra di date (EB-02) | EB-02 |
| EB-12 | **Risolto** (Phase 03, M5) | La revisione mensile cercava le anomalie su tutto lo storico, confrontando ogni acquisto con tutti gli altri | 35 s a 50.000 movimenti: schermata inutilizzabile | `p03-m5-bench.json` | Candidati limitati al mese della revisione; storico per gruppo di categorie indicizzato per data: 0,29 s a 50.000 | — |
| EB-13 | Aperto · bassa | Anomalie a 50.000 movimenti: 0,32 s (pagamento insolito: percentile ricalcolato per ogni primo esercente) | Solo alla prima apertura di Analisi dopo una scrittura (risultato memorizzato per revisione) | `p03-m5-bench.json` | Percentile incrementale (albero ordinato) | — |
| EB-14 | Aperto · media | Analisi legge l'intera cronologia alla prima apertura dopo ogni scrittura (stessa causa di EB-02) | 0,4 s a 10.000, circa 2,3 s a 50.000 (misura M1); i calcoli successivi sono memorizzati | EB-02 | Lettura incrementale per revisione (solo gli eventi nuovi) | EB-02 |
| EB-15 | Aperto · futura (D73) | Operazioni multiple limitate a 16 comandi atomici (piano D36) | Selezioni più ampie vanno divise in più operazioni esplicite; nessuna modifica parziale | `m5.p03.test.mjs` (18 selezionati: rifiuto integrale) | Nuovo contratto atomico sul modello di C3 (fino a 1.000), con anteprima e verifica dedicate | Decisione del PO |
| EB-16 | Aperto · futura (Signature Experience) | Rifiniture estetiche approvate per la fase successiva | — | — | Progressive disclosure nel dettaglio delle scadenze; panoramica di Analisi più compatta; evoluzione dei grafici | Fase Signature Experience |
| EB-17 | Aperto · media (mandato FC, «feature-first») | La guardia D83 all'avvio riesegue il replay completo dei libri con capacità `d77-association` a ogni apertura | Avvio: ≈ 25 ms a 100, ≈ 170 ms a 1.000, ≈ 1,55 s a 10.000 movimenti (Chromium, IndexedDB nativo; invariato dalla barriera FC-04) | `scripts/probes/fc/guard-bench-fc.mjs`, `docs/v5/evidence/fc/guard-bench-fc-*.log` | Verifica una sola volta per revisione (contrassegno di libro verificato legato a revisione e checksum), poi solo dopo un aggiornamento di build; worker con avanzamento | D83, EB-05 |
| EB-18 | Aperto · futura (D84) | Regolarizzazione di una scadenza tramite il conto di addebito della carta | Oggi ammessa solo la carta associata; il pagamento dal conto di addebito non conta per la scadenza | `independent-fc-retest.mjs` (riga D84) | Contratto dedicato: movimento dal conto di addebito legato alla carta, con condizioni D68/D87 | Decisione del PO |
| EB-19 | Aperto · differito (Final Targeted Fix, «Product First — Excellence Later») | FC-01: piano eliminato **senza data di eliminazione nota** (D88: le maturate restano fino a oggi, `FC01-5`) | Codex non ha individuato un libro valido raggiungibile che produca un piano ritirato privo di `updatedAt`; nessun impatto osservato | Nessun benchmark: caso non riprodotto (`fc.test.js` FC01-5, solo funzione pura) | Nessuno sviluppo ulteriore in assenza di nuove evidenze concrete; se un libro reale lo produce, regola dedicata con decisione del PO | Nuove evidenze; decisione del PO |
| EB-23 | Aperto · media (Phase 04) | Pianificazione e Budget leggono la base di Analisi (storico completo) e la cronologia del conto della carta a ogni nuova revisione | Libro dimostrativo, 258 eventi: Piano 37–48 ms, Budget 61–78 ms (Chromium); 10.000 movimenti non misurati | `p04.test.mjs`, misura manuale | Base incrementale condivisa con EB-02/EB-14 | EB-02 |
| EB-24 | Aperto · bassa (Phase 04, F-6) | Gli acquisti dopo l'ultima chiusura sono letti dagli ultimi 100 movimenti della passività della carta | Corretto finché un ciclo ha meno di 100 movimenti | `planning.test.js` F-6 | Indice per data della passività | — |
| EB-25 | Aperto · bassa (Phase 04) | Il ritmo degli obiettivi attribuisce l'effetto di un uso alla data di collegamento, anche se un rimborso lo riduce dopo | Solo il ritmo, mai l'accumulato | `planning.test.js` | Storico degli effetti per data | — |
| EB-26 | Aperto · futura (Signature Experience) | Rifiniture: cifra dominante centrata anche in Riserve, Obiettivi, Autonomia e Dettaglio budget; copertine degli obiettivi scelte dall'utente; pagina radice del Piano senza freccia indietro, elenco lungo di categorie nella modifica del budget, simulazione con mezzo di pagamento | — | — | Signature Experience | Decisione del PO |
| EB-27 | Aperto · media (Phase 05) | Patrimonio rilegge tutte le righe del libro (journal, record) a ogni revisione e ricostruisce lo storico per punto | Libro dimostrativo Phase 05, 302 eventi (Chromium): dal tocco alla pagina pronta 178–267 ms (Patrimonio, Portafoglio, Debiti, Indicatori; include l’attesa di stabilità dei test); 10.000 movimenti NOT RUN | `p05.test.mjs`, misura manuale | Proiezione incrementale dei saldi per data e cache per posizione | EB-23, EB-02 |
| EB-28 | Aperto · bassa (Phase 05) | Soglie di qualità fisse (7 giorni strumenti, 12 mesi beni): storico spesso «stimato» | Libro dimostrativo: quasi tutti i punti «Stimato» per un titolo valutato 26 giorni prima | `p05.test.mjs` | Soglia configurabile per posizione (D10 lo prevede) | — |
| EB-29 | Aperto · futura (Signature Experience) | Rifiniture Patrimonio: modifica di nome e broker di una posizione da interfaccia, scelta del conto di commissione, grafico dell'allocazione nel tempo, copertine dei beni | Funzioni già disponibili nel motore (`wealth.position`) | — | Iterazione grafica dedicata | — |
| EB-30 | Chiuso (Phase 05, Core C2 e C4) | Associazione di un finanziamento a una ricorrenza Radar esistente e allineamento delle rate importate | Attivi: «Collega al Radar» e «Ripartisci» | `core.test.js`, `p05.core.test.mjs` | — | — |
| EB-31 | Aperto · bassa (Phase 05, C3) | La correzione di un'operazione di investimento si fa una alla volta; nessuna correzione di più operazioni in un solo comando | Ogni correzione ricalcola e compensa la catena: più correzioni = più comandi tracciati | `core.test.js` | Correzione multipla con un'anteprima sola | — |
| EB-32 | Aperto · bassa (Phase 05, C4) | Il collegamento finanziamento ↔ ricorrenza non si scioglie da interfaccia; i due calendari possono avere date diverse (vale quello della ricorrenza) | Le rate collegate pagano le scadenze della ricorrenza; nessuna doppia scadenza | `core.test.js` | Scollegamento datato con anteprima | Decisione del PO |
| EB-33 | Aperto · bassa (Phase 05, C5) | La scomposizione crea solo strumenti (non beni) dall'interfaccia; il motore accetta anche beni | — | `core.test.js` | Scelta del tipo di posizione nella vista | — |
| EB-34 | Aperto · bassa (Phase 05, C1) | Un'erogazione registrata con importi errati si corregge annullando e registrando di nuovo (solo prima della prima rata) | Annullamento tracciato, nessuna cancellazione | `core.test.js` | Correzione tipizzata dell'erogazione | — |

## 3. Regole del registro

- Ogni voce ha causa, impatto, benchmark, soluzione e dipendenze. Una voce senza misura non entra.
- Una voce che diventa bloccante per l'uso ordinario esce dal registro e si corregge subito (principio 3).
- Nessuna voce giustifica la riduzione di controlli di integrità, sicurezza o correttezza contabile.
- Le ottimizzazioni di funzionalità ancora in evoluzione aspettano la loro stabilizzazione (principio 7).
- Claude Code si coinvolge solo per criticità strutturali, problemi bloccanti o interventi architetturali indispensabili (principio 8). EB-03 è la candidata più probabile, nella fase dedicata.
