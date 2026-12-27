# Wealth OS · Phase 07 · Completamento finale e preparazione di M7

Baseline `ea757f418e252f09d0e29aa53c66c5b18a648957`, branch `claude/phase07`, Draft PR #28. Solo dati sintetici.
**Non è una certificazione.** Le prove fisiche sono tutte **NOT RUN**. Produzione e beta NO-GO.

## 1. Chiusure

| Voce | Causa | Correzione | Prova |
|---|---|---|---|
| **V3-M6-01** · contrasto delle carte | Tre testi sotto 4,5:1 nell'aspetto predefinito | Il ritocco già preparato vale per tutti: testo Ivory e velatura scura sotto l'ultima riga | A11Y6: nessun testo sotto soglia. `conti.test.mjs`: fuori dalle due carte 0 pixel diversi dal riferimento Phase 02; con il solo ritocco applicato al riferimento, 0 ovunque |
| **EB-40** · importi nascosti | La modalità sfocava le cifre ma le lasciava a VoiceOver | Su Home, Patrimonio e Previsioni le cifre in euro sono tolte da testo letto, nomi, grafici, campi e annunci, e si sente «importo nascosto». Coperte anche quelle dentro le frasi, prima visibili | `p07.privacy.test.mjs` PV1–PV3 |
| **V3-M5-01** · conferme lunghe | Oltre un secondo nessun segnale | Ogni scrittura e ogni schermata lenta mostrano e annunciano l'avanzamento; il pulsante resta disabilitato e la registrazione è una sola | PC1–PC3 |
| **M0-01** · stima Budget | Le rate pagate contavano come spese variabili e venivano proiettate sul resto del mese | I pagamenti di leasing e finanziamenti non si estrapolano più. Se restano rate da pagare nel mese, la nota lo dice | `p07.budget.test.mjs`: 0/7 prima, 7/7 dopo. Leasing di 100 €: la stima sale di 100,00 € e non più di 172,22 € |

Con «Nascondi importi» i valori non cambiano: libro, copie ed esportazioni sono gli stessi. **Limite:** la modalità copre le tre schermate che già copriva. Movimenti, Conti, Piano, Radar, Analisi e Nuovo movimento mostrano e leggono le cifre come prima; estenderla è una funzione nuova (EB-43). Quantità e percentuali non sono importi e restano leggibili.

## 2. Preparazione di M7

| Richiesta | Dove |
|---|---|
| Installazione e istruzioni passo per passo | `M7-GUIDA-COLLAUDO.md` |
| Esiti, misure, firma | `M7-CHECKLIST.md` e gli stessi esiti nel QA Center, dentro il report JSON |
| Durabilità (P01) | QA Center: venti conferme su un database isolato; dopo la riapertura l'esito è rilevato, non dichiarato |
| Quota (P02) | QA Center: riempie davvero lo spazio e lo libera |
| 10.000 e 50.000 movimenti | Libri sintetici nel pacchetto (`prove-m7/`), verificati con SHA-256; un registratore misura tempi, blocchi e attese senza avanzamento, senza salvare cifre o nomi |
| Recupero | QA Center: danneggia, dopo conferma, il libro dimostrativo di quel telefono |
| Aggiornamento e rollback | Pacchetto V3 (`ea757f4`) come build precedente |

Guida, checklist e QA Center nascono dalla stessa definizione (`app/src/qa/m7-tests.js`); M7-T7 fallisce se divergono. Gli strumenti sono solo nel pacchetto QA, mai nell'app. I libri di prova stanno fuori dall'ambito dell'app e non vengono precaricati.

## 3. Perimetro

File protetti: **nessuno modificato**. E1, E2 ed E3 non usate. Formati, schemi, D83 e D87 invariati. Test esistenti modificati: solo `conti.test.mjs` (riferimento autorizzato) e A11Y6, che registrava la decisione allora aperta.

## 4. Matrice di accettazione

| Requisito | Prova | Ambiente | Esito |
|---|---|---|---|
| V3-M6-01, EB-40, V3-M5-01, M0-01 | § 1 | Chromium | PASS, da verificare in modo indipendente |
| Conferme a 50.000 movimenti | `bench-m7-50k.json` | Chromium, un campione | 1,6 s e, con data passata, 3,1 s: avanzamento mostrato in entrambe; in V3 mancava |
| Blocchi a 10.000 (×4) e 50.000 | `bench-m7-*.json` | Chromium, un campione | Massimo 0,20 s |
| Strumenti M7 | `app/p07.m7.test.mjs` (7) | Chromium | PASS |
| Guida eseguibile come scritta (M7-01, 02, 04, 16) | `m7-guide-walk.mjs` | Chromium, ZIP ufficiali V3 e M7 | PASS |
| Regressione completa | tutte le suite Node, Chromium e V4.2 | Node 24, Chromium | 638 PASS, 0 FAIL, 1 SKIP già previsto (T31) |
| Prove fisiche: tutte le righe di `M7-CHECKLIST.md` | — | due iPhone | **NOT RUN** |

## 5. Limiti

1. In Chromium P02 è provata con un limite simulato, perché il browser non applica una quota ridotta. Lo spazio esaurito reale si vede solo sul telefono e può richiedere molti GB.
2. Gli annunci stanno fuori dalle finestre: su iOS va ascoltato che «Registro l'operazione» si senta davvero (M7-07).
3. Avvio, conferma e Previsioni restano oltre gli obiettivi D149 (EB-37, 38, 39), per decisione del PO.
4. Il registratore misura i blocchi con un timer: Safari non offre una misura diretta. Se iOS chiude l'app per memoria, compare un'operazione «interrotta», senza la causa.
5. F003-1 e STRICT-DURABILITY restano OPEN. La migrazione V4.2 → V5 non è disponibile.

## 6. Note per la futura Release Candidate

Il candidato **non è congelato**. Servono, nell'ordine: PASS fisico firmato, certificazione consolidata di Codex, autorizzazione scritta del PO (G9).

**Rollback:** nel progetto QA si ripubblica la build precedente; l'app chiede conferma come per un aggiornamento. Formati e database sono gli stessi di V3, quindi il libro si apre in entrambe. Prima di ogni cambio di build: una copia fuori dal telefono. Prova: M7-16.
