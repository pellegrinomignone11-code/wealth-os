# Wealth OS · Phase 07 · Chiusura V2-01 e V2-02, M5 Prestazioni, M6 Accessibilità

Baseline `f8300a2b6348d199ef0cfa1201ccca1540a0723b`, branch `claude/phase07`, Draft PR #28. Solo dati sintetici.
**Non è una certificazione:** V2-01, V2-02, M5 (G5) e M6 (G6) restano aperti fino alla verifica V3 di Codex. Produzione NO-GO.

## 1. Finding V2

Riprodotti su IndexedDB nativo, nell'app reale, prima della correzione: `docs/v5/evidence/p07/v2-native-before.log` e `v2-native-after.log`.

| Finding | Causa | Correzione | Test |
|---|---|---|---|
| **V2-01** · un recupero fallito cancellava il database recuperato da un'altra scheda, con la spesa registrata dopo | Due schede sceglievano lo stesso nome; chi falliva cancellava «il suo» database, che era dell'altra | Ogni tentativo riserva un nome che solo lui può avere creato e cancella solo quello. Un recupero per volta (Web Locks). La conferma si ferma se un'altra scheda ha già recuperato il libro (`RECOVERY_SUPERSEDED`) | `p07.v2.test.mjs` V201: con e senza Web Locks, scheda rimasta indietro |
| **V2-02** · una riga già presente nell'archivio di sicurezza valeva come copia verificata | Il controllo guardava l'esistenza della riga, non il contenuto | Prima di ogni operazione che richiede l'archivio, la riga è riletta e giudicata dal lettore del ripristino. Se è danneggiata si rifà e si rilegge; se non si può rifare, l'operazione è rifiutata | V202: illeggibile, troncata, alterata, spazio esaurito, migrazione e promozione, archivio eliminato |

Limite di V2-01: senza Web Locks due recuperi possono completarsi entrambi. Restano due database, nessuno cancellato.

## 2. M5 — Prestazioni

**Bloccanti trovati prima:** a 10.000 movimenti (processore ×4) sei operazioni bloccavano la schermata per 2,2–6,5 s senza avanzamento. **Ora, in Chromium, nessuno:** blocco massimo 0,21 s a 10.000 e 0,28 s a 50.000; avanzamento visibile su verifica, esportazione, ripristino, avvio e Previsioni. A 50.000 tutte le operazioni terminano. Tabella completa in `EXCELLENCE-BACKLOG.md` § 4.

| Intervento | Cosa cambia |
|---|---|
| EB-05, EB-06 · worker | Verifica, esportazione, anteprima, staging e attivazione girano in un secondo thread con lo **stesso** motore e la stessa estensione. Le scritture passano dal blocco di scrittura dell'app. Se il worker manca, lavora la pagina; se si ferma, errore esplicito (`WORKER_STOPPED`) e libro invariato |
| EB-04 · staging | Lo staging riusa la copia appena verificata nell'anteprima: una volta sola, solo per byte identici. Conferma, contesto e controlli di scrittura sono invariati |
| EB-02, EB-27 · letture | L'andamento del patrimonio legge solo i giorni che servono, invece dell'intero journal 33 volte |
| EB-03 | Misurato, non bloccante: `journal.js` non toccato |

**Non raggiunti i valori D149** (non bloccanti, nel backlog con la misura): avvio 5,1 s contro 1,5 (EB-37); conferma 1,15 s contro 0,3 (EB-38); Previsioni 3,3 s contro 1 (EB-39).

**Due difetti trovati durante il lavoro e corretti:**
- **Copia cifrata grande:** a 50.000 movimenti il file cifrato non si riapriva (stack esaurito nel controllo del base64, `engine/compat/vault.js`). La prova immediata impediva di consegnarlo. Il nuovo controllo accetta gli stessi testi (488.281 confronti, 0 differenze); formato invariato. Test V5, rosso prima.
- **Barriera e worker:** nella prima stesura di M5 un libro preparato dalla pagina e attivato dal worker restava dietro la barriera V1-02-R. L'ha rilevato un test esistente. Ora attiva il motore che ha giudicato la copia. Test W8.

## 3. M6 — Accessibilità

| Requisito | Realizzazione | Prova |
|---|---|---|
| Nomi | Barra di icone, finestre, righe, carte e comandi con un nome che contiene il testo visibile | A11Y1, A11Y3, A11Y4 |
| Focus | Sul titolo della nuova schermata; al ritorno, sul comando di partenza; mai perso dopo un ridisegno | A11Y2 |
| Finestre | Sfondo irraggiungibile, Esc chiude, importo digitato, esiti e rifiuti annunciati | A11Y3 |
| Importi e grafici | Segno meno vero e valuta nello stesso testo; ogni grafico ha i valori a parole | A11Y5 |
| Testo al 200% | Segue la dimensione del dispositivo; da 130% le coppie si dispongono in colonna; nulla esce, è tagliato o si sovrappone | A11Y7 |
| Movimento ridotto | Nessuna animazione, anche in Conti e carte | A11Y8 |
| Contrasto | Colori Signature invariati, tutti ≥ 4,5:1 sul nero. **Tre testi delle carte sotto soglia, v. sotto** | A11Y6 |

**Identità Signature:** nell'aspetto predefinito 17 schermate sono identiche alla baseline, 0 pixel diversi (`default-look.md`).

**Contrasto delle carte: requisito non soddisfatto nell'aspetto predefinito.** Misurati sui pixel: «164,39 €» 2,52:1, «CREDIT» 3,03:1, «DEBIT» 4,39:1. axe non li vede, perché stanno sopra un'immagine. Il ritocco è pronto (testo Ivory e una velatura scura sotto l'ultima riga: minimo 5,22:1), ma il test `conti.test.mjs` impone la schermata Phase 02 approvata pixel per pixel. Modificarlo è una condizione di stop della specifica. Perciò il ritocco si attiva solo con «Aumenta contrasto» del dispositivo; **estenderlo a tutti è una decisione del PO**.

Lista VoiceOver pronta in `P07-VOICEOVER-CHECKLIST.md`: **NOT RUN**, da firmare in M7.

## 4. Perimetro

- **File protetti:** solo `engine/application/engine.js`, voce **E1** (staging dal libro già verificato, EB-04): 10 righe aggiunte, 2 sostituite. E2 ed E3 non usate. Dominio, schemi, comandi, `versions.js`, decoder e corpus congelati: invariati. Database 4, dataset 3, involucro 4: invariati. Nessuna regola finanziaria modificata.
- **Fuori dai file protetti:** `engine/compat/vault.js`, modulo nato in M3 e non nominato fra quelli di M5: corretto perché un ripristino a 50.000 che non termina è un bloccante di M5. Lo segnalo per la verifica.
- **Test esistenti: nessuno modificato**; a `p07.vault.test.js` è stato aggiunto un caso.
- Strumento di sviluppo nuovo: `axe-core@4.14.1`, installato con `--no-save`, mai nel pacchetto.
- Pacchetto: un file in più, `assets/wealth-worker-<impronta>.js`, della stessa origine; CSP `worker-src 'self'`. I pacchetti delle fasi chiuse non lo contengono.

## 5. Matrice di accettazione

| Requisito | Prova | Ambiente | Esito |
|---|---|---|---|
| V2-01 | `p07.v2.test.mjs` V201 (3) | Chromium, IndexedDB nativo | FAIL su `f8300a2`, ora PASS |
| V2-02 | V202 (6) | Chromium, IndexedDB nativo | FAIL su `f8300a2`, ora PASS |
| Sonde V1 di Codex | `v2-codex-independent.mjs` | Node | 13/13 PASS |
| Sonde V2 di Codex 14–17 | `v3-codex-extra.mjs` (asserzioni invariate, import adattati) | Node | 4/4 PASS; 18–21 coperte da V201 e V202 |
| M5 · benchmark 1.000, 10.000, 50.000 | `bench-*.json` | Chromium, ×4 fino a 10.000 | Nessun bloccante |
| M5 · equivalenza | `p07.equivalence.test.mjs` (6) | Node | PASS |
| M5 · worker: stessi byte, avanzamento, assenza, arresto, scheda superata, spazio esaurito | `p07.worker.test.mjs` (9) | Chromium | PASS |
| M5 · D149 | backlog § 4 | Chromium | Avvio, conferma e Previsioni **non raggiunti** (non bloccanti) |
| M5 · soglie bloccanti e memoria sull'iPhone più vecchio | — | iPhone | **NOT RUN** |
| M6 · zero violazioni axe (WCAG 2.0–2.2 A e AA) | A11Y1; esplorazione automatica di 292 stati (`a11y-crawl.json`) | Chromium | PASS; l'unica segnalazione minore (ruolo dei grafici) è stata corretta dopo l'esplorazione |
| M6 · contrasto | A11Y6 | Chromium, pixel | **FAIL su tre testi delle carte**; PASS con «Aumenta contrasto» |
| M6 · focus, annunci, importi, grafici, 200%, movimento | A11Y2–5, 7, 8 | Chromium | PASS |
| Regressione completa locale | tutte le suite Node, Chromium e V4.2 | Node 24, Chromium | 617 PASS, 0 FAIL, 1 SKIP già previsto (T31) |
| ZIP V2 → V3 → V2; uso offline con worker | `v2-previous-build.mjs`, `v3-zip-offline.mjs` | Chromium, ZIP ufficiali | Nel rapporto di consegna |
| M6 · VoiceOver e testo grande reali | checklist | iPhone | **NOT RUN** |

## 6. Limiti e rischi residui

1. Le misure sono su PC, con un campione per operazione. Il rallentamento ×4 non si applica al worker: su un telefono i suoi tempi saranno più lunghi. L'iPhone può ancora rivelare un bloccante, in particolare di memoria a 50.000.
2. L'esportazione ripete sempre la verifica completa. Riusare l'esito precedente sarebbe più rapido ma non vedrebbe un danno avvenuto nel frattempo.
3. Il libro si apre in 5 s a 10.000 movimenti perché la protezione D83 lo rilegge a ogni avvio. Ridurre quel tempo richiede una decisione del PO (EB-37).
4. «Nascondi importi» non vale per VoiceOver (EB-40).
5. La stabilizzazione di FLAKY-P07-01 resta da certificare in modo indipendente.
6. **M0-01** resta da chiudere prima della beta con dati reali. F003-1 e STRICT-DURABILITY restano OPEN.

## 7. Decisioni aperte per il PO

- Contrasto maggiore sulle carte per tutti, accettando che la schermata Conti non sia più identica alla Phase 02.
- Avvio (EB-37): Home in sola lettura durante la verifica, oppure verifica ricordata per revisione e versione dell'app.
- «Nascondi importi» anche per la lettura vocale (EB-40).
