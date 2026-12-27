# Wealth OS · Phase 07 · P07-CC-01-V1 — Chiusura mirata di Archive 2

Baseline `8f01d0d4a3a314a41d5c2f8ed44d338da352c647`, branch `claude/phase07`, Draft PR #28 verso `codex/phase07`. Solo dati sintetici.
**Non è una certificazione:** M1, F003-1 e G1 restano aperti fino al retest di Codex. Produzione NO-GO.

## 1. Che cosa cambia

| Finding | Prima | Ora |
|---|---|---|
| **V1-01** (P1) | «Prepara copia» consegnava un file che il ripristino poteva rifiutare | Il motore rilegge i byte da consegnare con lo stesso lettore del ripristino. Se passano: backup. Se no: avviso prima del download e, a richiesta, copia diagnostica |
| **V1-02** (P2) | Una regola nuova del planner rendeva irrecuperabile una copia valida (`INVALID_DIVIDEND`) | La validità si prova con le regole storiche congelate. Il planner corrente decide solo se si può scrivere |

## 2. V1-01 — un solo percorso, due esiti

`engine.prepareBackup()` legge il libro in una transazione di sola lettura, produce l'Archive 2 e lo passa a `decodeRestore`.

| Esito | Quando | Nell'app |
|---|---|---|
| `backup` | Il ripristino accetta quei byte | «Copia verificata», link «Scarica copia» |
| `diagnostic` + `reason` | Il file si può produrre, ma il ripristino lo rifiuta (claim divergente, contratto D83, regola delle riserve) | «Questa copia non è un backup», con il motivo. Il link compare solo dopo «Prepara copia diagnostica»; il nome del file è `Wealth-OS-Diagnostica-NON-ripristinabile-…` |
| Errore `KERNEL_*`, `ARCHIVE_PROJECTION_MISMATCH` | Il file non si può produrre | Rifiuto esplicito, libro intatto |

- `exportArchive()` restituisce solo un backup. Negli altri casi: `BACKUP_NOT_RECOVERABLE` con `reason`.
- La copia dichiara libro, generazione e revisione. Se cambiano durante la verifica: `STALE_CONTEXT`, nessun file.
- Nessuna scrittura, nessuna riparazione, nessun effetto su D83.
- **Contratto per M3:** solo `kind: 'backup'` può aggiornare «ultima copia», promemoria e stato di recuperabilità. Oggi questi indicatori non esistono.

## 3. V1-02 — validità e autorizzazione separate

| Domanda | Chi risponde |
|---|---|
| Il libro è valido? | Le regole congelate `r83571c1` (baseline M0, 50 moduli con SHA-256), con parità su ogni elemento archiviato, valori dei claim inclusi |
| Il contratto economico è ancora ammesso? | Il planner corrente: `BOOK_CONTRACT_INCOMPATIBLE` resta un rifiuto anche se la storia lo accetta (D83) |
| Questa build può scriverci? | Il planner corrente, con la guardia D83 |

**Selezione** (`engine/compat/rulesets.js`). Dipende solo da dataset e capacità, entrambi verificati: il replay deve dedurre esattamente le capacità dichiarate. `producer` non è mai letto. Si prova un solo verificatore, senza cascata. Due gruppi di regole per gli stessi dataset e capacità sono rifiutati alla registrazione (`RULESET_AMBIGUOUS`): servirà una decisione del PO. Oggi il gruppo è uno solo, quindi la scelta è univoca.

**Instradamento** (`engine/compat/restore.js`, unico lettore)

| File | Percorso |
|---|---|
| Archivio 1–2 | Integrità → kernel → regole congelate con parità → planner corrente per l'autorizzazione |
| Involucro 1–4 | Decoder certificato e regole congelate. Se il planner corrente rifiuta per una regola cambiata, decide il decoder congelato, che ripete ogni controllo di integrità |

**Come si applica**

| Operazione | Comportamento |
|---|---|
| `previewRestore` | Aggiunge `rules` (`current` o `historical`) e `refusal` |
| `stageRestore` | Un libro `historical` viene segnato `unverified` nella stessa transazione: è la barriera FC-04 già esistente, senza nuovo schema |
| `activate` | Il libro si consulta; quello precedente resta `retained`. L'app esegue subito la guardia D83, che lo protegge |
| Scrittura | `BOOK_UNVERIFIED`, poi `BOOK_PROTECTED` |
| `prepareBackup` | Un libro `historical` resta esportabile e recuperabile |
| `verify()`, `exportBackup()` | Invariati: replay con le regole correnti, usato per diagnosi e prova D83 |

## 4. Matrice

| Prova | Ambiente | Esito |
|---|---|---|
| Sonda originale di Codex, non modificata: riproduce V1-01 sulla baseline; sul candidato si ferma perché l'esportazione è rifiutata | Node | Riprodotta / atteso |
| `v1-retest.mjs`, stessa iniezione con attesi corretti | Node | Baseline 2 FAIL, candidato 6 PASS |
| `v1-closure.test.js`: corpus valido, claim divergente, D83, riserve, cambio concorrente, planner più stretto e più permissivo, manomissioni con digest ricalcolato, involucri 1–4, archivi 1–2, selezione | Node | 12/12 PASS |
| Suite di compatibilità completa | Node | 50/50 PASS |
| `archive-native.test.mjs` N1–N3: strict su ogni scrittura, esportazione in sola lettura, barriera durevole alla riapertura | Chromium | 3/3 PASS |
| `backup.p07.test.mjs` UI1–UI4 nelle schermate reali | Chromium | 4/4 PASS |
| Sweep delle suite del motore, 755 setup | Node | 733 parità; 4 diagnostiche; 6 rifiuti o guasti espliciti; 12 errori di setup già classificati |
| V4.2 | Node | 66/66 PASS |
| `v1-zip-upgrade.mjs`: ZIP M0 sostituito da questo ZIP sulla stessa origine, libro identico; copia, ripristino e riapertura offline | Chromium | PASS |
| `v1-previous-build.mjs`: build `83571c1` che riceve un Archive 2, rifiuto senza scritture; controllo positivo con il suo involucro 4. Compilata con la sola guardia di sessione QA disattivata: nello ZIP M0 ufficiale il file si ferma già a quella guardia, che non prova nulla sul formato | Chromium | PASS |
| Pacchetto riproducibile, isolamento da Phase 05, CI | Chromium, Actions | Nel rapporto di consegna |
| Safari iOS, VoiceOver, iPhone fisico, P01–P05, T31 | — | NOT RUN |

Lo sweep non prova ogni combinazione di capacità.

## 5. File e perimetro

| File | Motivo |
|---|---|
| `engine/application/engine.js` (**E1**, unico file protetto) | `prepareBackup`, `exportArchive`, instradamento, esito in anteprima, marcatura in staging e sua rimozione allo scarto |
| `engine/compat/{restore,rulesets,history-p06}.js` nuovi; `archive2.js`, `rules-p06.js` | Lettore unico, regole storiche, parità |
| `app/src/accounts/conti.js`, `app/src/main.js`, `app/src/app/data.js`, `app/dist` | Schermata Backup, guardia dopo l'attivazione, messaggi |
| Test, sonde, workflow, `candidate-manifest.json` | Prove; una voce in più nella suite browser; impronta di `data.js` |

E2, E3, schemi, dataset, formati, registro delle capacità, decoder e corpus congelati: invariati.

**Test esistente modificato: A2-05.** Asseriva `INVALID_DIVIDEND` al ripristino, cioè il difetto V1-02. Ora asserisce il recupero; la garanzia che proteggeva (nessuna scrittura con regole che rifiutano il libro) è in V1-02-2.

## 6. Scostamenti e limiti

1. **Regole storiche solo nella build Phase 06**, il prodotto candidato. Le build Foundation e QA Phase 03–05 restano con il planner corrente: non devono contenere codice di fasi successive (D64). La build Phase 06 legge comunque tutti i dataset e le fasi.
2. **Libri dataset 1–2 recuperati con regole storiche.** La guardia D83 approvata non riguarda i libri senza capacità Phase 03+: dopo il suo passaggio accettano scritture secondo le regole correnti, come gli stessi libri già presenti sul dispositivo. Politica invariata.
3. **Un libro recuperato con regole storiche è in sola lettura.** Consentire scritture sarebbe una nuova politica di compatibilità e richiede il PO.
4. **La copia diagnostica è riconoscibile dal nome e dall'avviso, non dal contenuto:** segnarla nel file avrebbe cambiato il formato. Il ripristino la rifiuta comunque.
5. **Prestazioni.** Le due verifiche hanno un costo: ripristino a 50.000 eventi 4,4 s contro 2,8 s della baseline, a 10.000 0,9 s contro 0,6 s (Node 24, stessa macchina). La preparazione della copia ora comprende anche la rilettura: 1,9 s + 4,4 s, circa 6,3 s a 50.000 eventi (somma, non misura diretta). Il ripristino dell'involucro ha lo stesso doppio controllo, non misurato qui. Obiettivo M1 di 3 s non raggiunto; resta in M5/M7.
6. **FLAKY-P07-01** resta aperto; test e asserzioni non modificati.

## 7. Preparazione progettuale M3–M4 (nessuna implementazione)

- **M3, promemoria:** legge solo l'esito `backup` e il suo `context` (generazione, revisione, movimenti).
- **M3, cifratura:** la prova di decifratura deve terminare con lo stesso `decodeRestore` sui byte decifrati, non con il solo digest.
- **M3, recupero guidato:** offre la copia diagnostica solo dove `prepareBackup` la dichiara tale.
- **M4, archivio di sicurezza:** richiede `kind: 'backup'`; con `diagnostic` l'aggiornamento o la migrazione non procede.
- **M4, nuove regole:** V1-02-8 fallisce se il planner cambia senza congelare un nuovo gruppo di regole. Se il cambio non porta una nuova capacità serve una decisione del PO.
- **M4, schede vecchie aperte:** il blocco deve stare nella transazione di scrittura; la barriera `unverified` è un punto di partenza, da estendere solo con mandato.
