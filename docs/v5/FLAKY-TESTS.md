# Registro dei test instabili

Un test instabile resta un difetto finché la causa non è dimostrata. Superarlo in esecuzione isolata non prova l'assenza di un problema di concorrenza.

## FLAKY-001 — Cloudflare 308, aggiornamento RC1 → RC2

| Campo | Valore |
|---|---|
| Test | `engine/qa/iphone/smoke.test.mjs` › "Cloudflare 308: RC1 conserva redirected=true, RC2 recupera dal worker precedente" |
| Stato | **Aperto, correzione proposta.** Causa probabile identificata (12 dicembre 2026); resta aperto fino alla verifica di Codex sul commit corrente |
| Sintomo | `locator.waitFor` su "Worker RC2 attivo." scade dopo 30 s |
| Baseline | `245bf7e`, Chromium 158 (Playwright 1.63), Node 22, 2 CPU |

### Osservazioni (11 dicembre 2026)

| Condizione | Esiti |
|---|---|
| Suite V5 browser completa, 7 file in parallelo | 1 fallimento su 3 esecuzioni |
| Test isolato, macchina scarica | 3 su 3 superati |
| Test isolato con 3 processi che saturano la CPU | 1 fallimento su 2 |
| Test isolato con 3–6 processi che saturano la CPU, con diagnostica | 5 su 5 superati, RC2 attivo in circa 1,8 s |
| Test isolato dopo l'aggiunta della diagnostica | 1 fallimento su 15, motivo non catturato dal filtro dei log |
| Test isolato con 4 processi che saturano la CPU | 8 su 8 superati |

Frequenza osservata: 3 fallimenti su 29 esecuzioni (nota del 12 dicembre: le righe della tabella sommano 36 esecuzioni, non 29; il dato aggregato non è affidabile) (circa 10%), senza correlazione chiara con il carico. Quando il test passa, RC2 risulta attivo in meno di 2 s, ben sotto la scadenza di 15 s della pagina di recupero.

### Ipotesi

1. **Esclusa** — click prima che lo script della pagina colleghi il pulsante: `page.goto` attende l'evento `load`, e i moduli vengono eseguiti prima.
2. **Esclusa come causa principale** — lentezza generica: sotto saturazione il tempo resta sotto 2 s.
3. **Smentita (12 dicembre)** — `register()` o `update()` restano in attesa oltre 30 s per una corsa fra il worker RC1 che controlla lo scope e l'installazione di RC2. In questo caso la pagina non mostra né successo né errore, coerente con il sintomo, perché la scadenza di 15 s parte solo dopo `update()`.
4. **Smentita (12 dicembre)** — una richiesta di asset durante l'installazione resta senza risposta dal server di test sotto carico.

5. **Causa probabile (12 dicembre)** — la pagina di recupero interroga il worker *attivo* ogni ~650 ms con
   `postMessage` (attesa di 350 ms + pausa di 300 ms). Finché RC2 è in attesa, il worker attivo è RC1: i messaggi
   lo tengono occupato e Chromium rinvia l'attivazione di RC2 richiesta con `skipWaiting` (il worker precedente deve
   prima diventare inattivo). Se la finestra non si libera entro 15 s, la pagina mostra "RC2 non risulta attivo".

### Osservazioni (12 dicembre 2026)

Ambiente: Node 24.24.0, Chromium 158 (Playwright 1.63), 4 CPU; carico = 3 processi che saturano la CPU.

| Condizione | Esiti | Firma dei fallimenti |
|---|---|---|
| Test isolato, macchina scarica | 19 su 20 superati | RC2 `installed` (waiting), RC1 `activated`, nessun controller |
| Test isolato sotto carico | 8 su 10 superati | identica |
| A/B sotto carico — controllo (pagina invariata) | 25 su 30 superati | identica nei 5 artefatti |
| A/B sotto carico — variante senza messaggi a RC1 mentre RC2 attende | 30 su 30 superati | — |

In tutti gli 8 fallimenti catturati `register()` e `update()` si completano entro ~100 ms e ogni richiesta riceve 200 in
pochi millisecondi: le ipotesi 3 e 4 non sono compatibili con i dati. Differenza A/B: test esatto di Fisher a una coda
p ≈ 0,026. È un'evidenza statistica, non una dimostrazione: il meccanismo interno di Chromium non è stato osservato
direttamente e il comportamento di Safari/iOS non è stato verificato.

### Correzione proposta

`engine/qa/iphone/qa-recovery.js`: il ciclo attende senza interrogare finché `registration.waiting` esiste
(`while (registration.waiting || !await isRC2(registration.active))`). La regressione
"FLAKY-001: la pagina di recupero non interroga il worker precedente mentre RC2 è in attesa" simula i worker nella
pagina e fallisce in modo deterministico prima della correzione (3 messaggi a RC1 durante l'attesa), passa dopo.

Il file fa parte del pacchetto QA (anche come `accounts-qa-recovery.js` in Phase 02): ricostruire il pacchetto ne
cambia il contenuto, ma nessuna pubblicazione sull'origine QA avviene senza autorizzazione del PO.

### Diagnostica aggiunta

`engine/qa/iphone/flaky-diagnostics.mjs` (12 dicembre) sostituisce la mutazione di `error.message`. Il test è diviso in
passi (`rc1-goto`, `rc1-controller`, `recovery-goto`, `recovery-click`, `rc2-active`, `open-rc2`). Se un passo fallisce:
viene lanciato un nuovo errore con il passo, lo stato della pagina, le registrazioni, le richieste con stato HTTP e la
cronologia degli eventi del service worker (`statechange`, `controllerchange`, `updatefound`, `postMessage`), con
`cause` sull'errore originale; la raccolta ha un budget di 5 s; l'artefatto JSON va in `WEALTH_FLAKY_DIR` (in CI caricato
come `flaky-diagnostics`). Il test "un guasto controllato riporta la diagnostica nello stack e nell'artefatto" lo
verifica: con il meccanismo precedente fallisce.

### Prossimo passo

1. Revisione Codex della correzione e ripetizione indipendente dell'A/B (almeno 30+30 esecuzioni sotto carico).
2. Verifica su iPhone fisico (gate aperto) del percorso di aggiornamento RC1 → RC2 con la pagina corretta.
3. Nessun retry nella CI: un nuovo fallimento produce l'artefatto e riapre l'analisi.

## FLAKY-002 — Filtri di Movimenti, limite d'importo invertito

| Campo | Valore |
|---|---|
| Test | `app/history.context.test.mjs` › "P2: date impossibili nei filtri rifiutate senza eccezioni" |
| Stato | **Aperto, correzione del test proposta** (17 dicembre 2026); resta aperto fino alla verifica di Codex sul commit corrente |
| Sintomo | `amount 50–10: not applicable, explained` → `false`, CI run 50060745293 (evento push, commit `53c29f1`), job «Test browser (Chromium)» |
| Osservazioni | Stesso commit: superato nel run 50060750849 (evento pull_request) e localmente (Signature 54/54, Node 24.24.0, Chromium Playwright). Il codice di Movimenti non è stato modificato dal mandato Structural Hardening |

**Causa dimostrata dal codice.** Il ciclo prova tre limiti non validi in sequenza. Dopo il primo (`abc`) il pulsante
«Mostra» è già disabilitato, quindi l'attesa `disabled === true` del secondo (`50`–`10`) è soddisfatta subito. Il testo
di spiegazione viene invece riscritto da `syncFilterCount` dopo un `await` (conteggio dei risultati). Sotto carico il
test può leggere ancora la spiegazione del limite precedente («minimo non valido») invece di «supera il massimo». È
una corsa del test, non dell'app: `syncFilterCount` calcola i problemi dalla bozza corrente dopo l'`await`, quindi
l'ultimo aggiornamento mostra sempre lo stato giusto.

**Correzione proposta.** Il test attende la spiegazione attesa per quel limite, non solo il pulsante disabilitato. Le
asserzioni sono invariate.

Esecuzioni locali del 17/12/2026 (Node 24.24.0, Chromium Playwright, 4 processi che saturano la CPU): versione
precedente del test 5 su 5 superate, versione corretta 5 su 5 superate, più 3 su 3 senza carico. Il fallimento **non
è stato riprodotto localmente**: la causa resta dimostrata dal codice, non da una riproduzione.

## FLAKY-P07-01 — FC03-UI-2, «the sheet closes» dopo il rifiuto D87 della Spesa rapida

| Campo | Valore |
|---|---|
| Test | `app/fc.p03.test.mjs` › "FC03-UI-2 · D87 Spesa rapida e modifica del piano preparate in A non scrivono in B" (riga 126) |
| Stato | **Aperto, segnalato a V1.** Il test non è stato modificato (regola del mandato: nessun test esistente modificato per passare) |
| Sintomo | `assert.equal(await page.locator('[data-action=confirm]').count(), 0, 'the sheet closes')` trova ancora il foglio aperto (1 ≠ 0) |
| Osservazioni (25/12/2026, Chromium, isolato) | baseline `83571c1`: 0 fallimenti su 8; `claude/phase07` (M1–M2): 2 fallimenti su 10 (più 1 nella suite completa) |

**Causa dimostrata nel codice, non nel motore.** In `app/src/main.js` il gestore d'errore D87 chiude il foglio (`ui.sheet = null`), mostra il toast **in modo sincrono** e solo dopo esegue `await render()`, che rimuove il foglio dal DOM. Il test attende `.toast` e controlla subito il foglio: tra le due cose c'è un `render()` asincrono che rilegge i dati. Il rifiuto D87 e l'assenza di scritture (asserzioni precedenti dello stesso test) passano sempre. Con M1–M2 il bundle importa anche il modulo dell'archivio e le scritture chiedono la durabilità strict: la finestra temporale cambia, la logica no.

**Correzione proposta (non applicata):** nel test, attendere la rimozione del foglio (`waitForSelector('[data-action=confirm]', { state: 'detached' })`), oppure nell'app mostrare il toast dopo `render()`. Richiede la decisione di V1 o del PO.

**Aggiornamento M3–M4 (27/12/2026).** Applicata la seconda opzione, nell'app: `render()` precede il messaggio. Test non modificato. Misure isolate: `a6029a6` 1 fallimento su 10; M3–M4 prima della correzione 3 su 10; dopo la correzione 0 su 24. Stato: in attesa della verifica V2.
