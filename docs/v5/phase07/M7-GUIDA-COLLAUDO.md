# Collaudo fisico M7 · Guida passo per passo

Si esegue su **due iPhone**: uno recente con l'iOS corrente e il più vecchio che vuoi supportare. Servono circa 3 h 38 min per telefono, più 55 min sul meno recente; si può dividere in più giorni. Non serve saper programmare.

**Regole**

- Solo dati inventati. Non inserire importi, nomi, conti o passphrase reali, nemmeno nelle note.
- Un esito lo scrive chi ha fatto la prova. Ciò che non hai eseguito resta **NOT RUN**.
- PASS solo se succede tutto quello che leggi in «Atteso». Se qualcosa è diverso è FAIL: fai uno screenshot e continua con la prova successiva.
- BLOCKED se la prova non si può fare su quel telefono; scrivi perché.

## Che cosa ti serve

- I due file `Wealth-OS-Phase07-V3-QA.zip` (build precedente) e `Wealth-OS-Phase07-M7-QA.zip` (build nuova). Non decomprimerli.
- Un computer, oppure Safari in versione desktop, e un account Cloudflare gratuito.
- I telefoni in carica, con almeno 5 GB liberi, e l'app File.

## Installazione

1. **Crea il progetto.** Nel pannello Cloudflare: Workers & Pages → Create → Pages → Upload assets. Scegli un nome nuovo, per esempio `wos-collaudo-m7`. Non usare progetti esistenti né domini personalizzati.
2. **Pubblica la build precedente.** Carica `Wealth-OS-Phase07-V3-QA.zip` e conferma con Deploy site. L'indirizzo da aprire è `https://<nome-progetto>.pages.dev/wealth-os/app-p06-qa/`. Su entrambi i telefoni esegui la prova M7-01.
3. **Pubblica la build nuova.** Nello stesso progetto: Create deployment → carica `Wealth-OS-Phase07-M7-QA.zip`. L'indirizzo non cambia. Esegui M7-02 su entrambi i telefoni.
4. **Controlla la versione.** Altro → QA Center: in alto c'è «Build» seguito da sette caratteri. Devono essere quelli scritti nel rapporto di consegna.
5. **Per tornare indietro (solo per M7-16).** Deployments → la prima pubblicazione → menu ⋯ → Rollback to this deployment. Per tornare alla build nuova fai lo stesso sulla seconda. Con un rollback l'app chiede conferma come per un aggiornamento.

La build QA ha un archivio proprio (`wealth-os-p06-qa`) in un indirizzo separato: la Wealth OS che usi oggi non viene toccata.

## Dove si annotano gli esiti

Nel telefono: **Altro → QA Center → Collaudo M7**. Trovi le stesse prove di questa guida, con i pulsanti per l'esito e uno spazio per le note. Scrivi la tua sigla in «Eseguito da». Gli esiti restano sul telefono anche se chiudi l'app. P01, C01, C02 e C03 si valutano da soli.

## Le prove

### A · Installazione e aggiornamento

Si parte dalla build precedente e si passa a quella nuova, come farà un utente.

**M7-01 · Installare la build precedente** (entrambi i telefoni, circa 10 min)

1. Con la build precedente (V3) pubblicata, apri l’indirizzo QA in Safari.
2. Tocca Condividi → Aggiungi alla schermata Home → Aggiungi.
3. Chiudi Safari e apri l’app dall’icona appena aggiunta («WOS QA» o «WOS P06»).
4. Registra una spesa di 1 € (Nuovo → 1 → Registra).
5. Altro → QA Center → Checkpoint → Prepara C03. Aspetta che compaia IN ATTESA.

Atteso: L’app si apre a tutto schermo con il libro dimostrativo; la spesa compare in Movimenti; C03 è IN ATTESA.

**M7-02 · Aggiornare alla build nuova senza perdere ciò che stai scrivendo (C03)** (entrambi i telefoni, circa 10 min)

1. Pubblica la build nuova nello stesso progetto (guida, passo 3).
2. Sul telefono apri l’app, tocca Nuovo e digita 2 senza registrare.
3. Aspetta un minuto: la finestra non deve chiudersi né ricaricarsi.
4. Tocca Registra e chiudi la conferma.
5. Quando compare «Aggiornamento pronto», tocca Aggiorna.
6. Altro → QA Center: controlla la nuova versione e il checkpoint C03.

Atteso: La spesa da 2 € e quella da 1 € ci sono entrambe; la versione è quella nuova; C03 diventa PASS.

**M7-03 · Collaudo automatico completo** (entrambi i telefoni, circa 15 min)

1. Altro → QA Center → Full. Lascia lo schermo acceso fino alla fine.
2. Leggi «Esito della sessione».
3. Altro → Sicurezza dei dati → Questo dispositivo: annota che cosa dice «Scrittura rigorosa».

Atteso: Esito della sessione: PASS. Isolamento del libro attivo: PASS. La scrittura rigorosa è riportata così come la dichiara il browser.

### B · Durabilità

Ciò che l’app dichiara registrato deve esserci dopo una chiusura brutale, un riavvio o un aggiornamento.

**P01 · Venti conferme seguite da chiusura forzata o spegnimento** (entrambi i telefoni, circa 40 min)

1. QA Center → P01 → «Registra e poi chiudo l’app».
2. Appena leggi CONFERMATA con il numero, chiudi subito l’app: apri il selettore delle app e scorrila via.
3. Riapri l’app e torna nel QA Center: la prova si valuta da sola.
4. Ripeti fino a 18.
5. Per le ultime due usa «Registra e poi spengo»: appena leggi CONFERMATA, forza il riavvio (volume su, volume giù, tasto laterale premuto finché compare la mela).

Atteso: 20 prove riuscite e 0 perse. Una sola prova persa è un FAIL.

**C01 · Chiusura completa e riapertura** (entrambi i telefoni, circa 3 min)

1. QA Center → Checkpoint → Prepara C01. Aspetta che compaia IN ATTESA.
2. Chiudi l’app dal selettore, riaprila e torna nel QA Center.

Atteso: C01 diventa PASS da solo.

**C02 · Riapertura senza rete** (entrambi i telefoni, circa 5 min)

1. QA Center → Checkpoint → Prepara C02. Aspetta che compaia IN ATTESA.
2. Attiva la modalità aereo e chiudi l’app dal selettore.
3. Riapri l’app, registra una spesa, poi torna nel QA Center.
4. Disattiva la modalità aereo.

Atteso: L’app funziona offline e C02 diventa PASS da solo.

**P05 · Riavvio del telefono** (entrambi i telefoni, circa 8 min)

1. Registra una spesa di 3 € e annota il patrimonio netto della Home.
2. Spegni il telefono, riaccendilo, sbloccalo e apri l’app.

Atteso: Stessa cifra e spesa da 3 € presente.

**P03 · Due schede di Safari sullo stesso libro** (entrambi i telefoni, circa 10 min)

1. In Safari (non nell’app installata) apri l’indirizzo QA in due schede.
2. Nella scheda 1 tocca Nuovo e digita 4, senza registrare.
3. Nella scheda 2 registra una spesa di 5 €.
4. Torna nella scheda 1 e tocca Registra.
5. Apri Movimenti in entrambe le schede.

Atteso: Nelle due schede ci sono la spesa da 4 € e quella da 5 €, una volta sola. In caso di rifiuto l’app lo dice e nulla è registrato a metà.

### C · Copie, spazio esaurito e recupero

Uscire dal telefono con una copia valida e tornare indietro senza perdere nulla.

**M7-04 · Copia fuori dal telefono e ripristino** (entrambi i telefoni, circa 10 min)

1. Altro → Sicurezza dei dati → Backup e ripristino → Prepara copia → Scarica copia di prova; salvala in File e poi su un altro dispositivo.
2. Registra una spesa di 6 €.
3. Nella stessa pagina seleziona la copia da File → Mostra anteprima ripristino.
4. Leggi l’elenco delle operazioni successive alla copia, poi Prepara ripristino → Attiva copia preparata.

Atteso: Prima della conferma l’app dice che la spesa da 6 € non è nella copia. Dopo l’attivazione la Home torna alle cifre della copia.

**M7-05 · Copia cifrata** (entrambi i telefoni, circa 8 min)

1. Prepara copia → Proteggi con passphrase: scegli una passphrase inventata, non una che usi davvero.
2. Scarica la copia cifrata.
3. Selezionala per il ripristino e scrivi una passphrase sbagliata; poi quella giusta.

Atteso: Con la passphrase sbagliata: rifiuto e nessuna modifica. Con quella giusta: anteprima con le stesse cifre.

**P02 · Spazio esaurito** (entrambi i telefoni, circa 20 min)

1. QA Center → P02 → Riempi lo spazio. Aspetta «Spazio esaurito». Se si ferma prima, l’esito è BLOCKED.
2. Senza svuotare, chiudi il QA Center e prova a registrare una spesa di 7 €.
3. Torna nel QA Center → Svuota.
4. Registra di nuovo la spesa di 7 €.

Atteso: Con lo spazio esaurito: «Non registrata… Nulla è stato salvato» e nessuna spesa. Dopo Svuota la spesa si registra una volta sola.

### D · Accessibilità

VoiceOver, testo grande, movimento ridotto e importi nascosti sui flussi principali.

**M7-06 · VoiceOver · Home e barra in basso** (entrambi i telefoni, circa 6 min)

1. Apri l’app e scorri tutta la Home.
2. Scorri i cinque comandi della barra.

Atteso: Patrimonio con «euro»; il grafico è un solo elemento con valori e date; ogni comando ha nome e stato.

**M7-07 · VoiceOver · Nuovo movimento** (entrambi i telefoni, circa 6 min)

1. Nuovo → digita un importo → apri categoria e conto → Registra.

Atteso: Ogni cifra è annunciata; le finestre dicono il titolo e lo sfondo non si raggiunge; la conferma è annunciata e «Annulla» si raggiunge.

**M7-08 · VoiceOver · Movimenti** (entrambi i telefoni, circa 6 min)

1. Cerca un movimento, aprilo, torna indietro.

Atteso: Nome, data e importo con «meno» per le uscite; al ritorno la lettura riparte da quel movimento.

**M7-09 · VoiceOver · Conti e carte** (entrambi i telefoni, circa 6 min)

1. Conti → un conto → indietro → una carta.

Atteso: Nome, tipo e saldo; ultime quattro cifre e importo da pagare. Sulle carte «DEBIT», «CREDIT» e l’importo si leggono bene anche a schermo poco luminoso.

**M7-10 · VoiceOver · Piano, Budget e Previsioni** (entrambi i telefoni, circa 6 min)

1. Piano → Budget → indietro → Previsioni.

Atteso: Percentuali e stati a parole; i grafici dicono partenza, arrivo, minimo e massimo.

**M7-11 · VoiceOver · Copia e ripristino** (entrambi i telefoni, circa 6 min)

1. Ripeti M7-04 con VoiceOver fino all’anteprima.

Atteso: Avanzamento, esito e collegamento per scaricare sono annunciati.

**M7-12 · VoiceOver · Importi nascosti** (entrambi i telefoni, circa 6 min)

1. Home → Nascondi gli importi.
2. Scorri Home, Patrimonio e Previsioni.
3. Tocca Mostra gli importi.

Atteso: Si sente «importo nascosto» e mai una cifra in euro; dopo «Mostra gli importi» tutto torna leggibile.

**M7-13 · Testo grande e movimento ridotto** (entrambi i telefoni, circa 12 min)

1. Impostazioni → Accessibilità → Schermo e dimensioni testo → Testo più grande: porta il cursore al massimo.
2. Ripercorri Home, Nuovo, Movimenti, Conti, Piano e Altro.
3. Attiva Accessibilità → Movimento → Riduci movimento e apri tre schermate.

Atteso: Nessun testo tagliato o sovrapposto; tutti i pulsanti si raggiungono; nessuna animazione.

### E · Prestazioni

Il registratore misura da solo tempi e blocchi mentre usi l’app con libri grandi.

**M7-14 · Uso con 10.000 movimenti** (obbligatoria sul meno recente, circa 25 min)

1. QA Center → Libri di prova → Carica 10.000.
2. Altro → Sicurezza dei dati → Archivi di sicurezza → Anteprima del ripristino → Prepara ripristino → Attiva copia preparata.
3. QA Center → Registratore → Avvia, poi chiudi e riapri l’app.
4. Tre volte: Home, Movimenti, Radar, Analisi, Conti, Piano, Budget, Patrimonio, Previsioni; registra una spesa di oggi e una con data di un mese fa (con questo libro esercente e categoria vanno scelti).
5. QA Center → Registratore: leggi il riepilogo.

Atteso: Nessun blocco oltre 2 secondi; ogni attesa oltre 2 secondi mostra l’avanzamento.

**M7-15 · Verifica, copia e ripristino con 50.000 movimenti** (obbligatoria sul meno recente, circa 30 min)

1. Con il registratore attivo: QA Center → Libri di prova → Carica 50.000.
2. Ripristina il libro come in M7-14.
3. Prepara copia e scaricala.
4. Selezionala e arriva all’anteprima del ripristino.
5. Chiudi e riapri l’app; registra una spesa.

Atteso: Tutto termina, l’app non si ricarica da sola e non compare «interrotta» nel registratore. I tempi restano nel report.

### F · Ritorno alla versione precedente e recupero

Per ultime: cambiano la build pubblicata o danneggiano apposta il libro di prova.

**M7-16 · Tornare alla build precedente e di nuovo alla nuova** (entrambi i telefoni, circa 15 min)

1. Altro → Ricrea i dati dimostrativi, se hai ancora un libro grande.
2. Registra una spesa di 8 € e annota patrimonio netto e numero di movimenti.
3. Ripubblica la build precedente (guida, passo 5), riapri l’app e conferma l’aggiornamento.
4. Controlla le cifre e registra una spesa di 9 €.
5. Ripubblica la build nuova, conferma e controlla di nuovo.

Atteso: Le stesse cifre in ogni passaggio, le spese da 8 € e 9 € presenti, nessuna operazione persa.

**M7-17 · Recupero guidato con una copia arrivata da fuori** (entrambi i telefoni, circa 10 min)

1. Prepara e scarica una copia; meglio se usi quella dell’altro iPhone, passata da File.
2. QA Center → Guasto di prova → Danneggia il libro di prova, e conferma.
3. L’app riaperta dice «Il libro non si apre»: scegli la copia → Controlla la copia → Recupera da questa copia.

Atteso: Nessuna cancellazione; il libro della copia si apre con le sue cifre; in Sicurezza dei dati compare l’archivio messo da parte.

### Come usare VoiceOver

Attivalo da Impostazioni → Accessibilità → VoiceOver, o chiedendo a Siri «Attiva VoiceOver». Un dito verso destra passa all'elemento successivo, un doppio tocco lo attiva, tre dita verso l'alto scorrono la pagina. Se una frase non si capisce o manca una cifra che vedi sullo schermo, è un FAIL: annota la frase sentita.

## Alla fine

1. QA Center → scrivi il modello del telefono → **Esporta report JSON** e salvalo in File. Uno per telefono.
2. Compila e firma `M7-CHECKLIST`.
3. Raccogli in una cartella i due report, la checklist, gli screenshot dei FAIL e la registrazione dello schermo delle prove P01, P02 e M7-16.
4. Tocca **Svuota** in P02 se non l'hai già fatto, poi elimina l'app dalla schermata Home e il progetto Cloudflare quando la certificazione è conclusa.

## Se qualcosa va storto

| Che cosa vedi | Che cosa fare |
|---|---|
| L'aggiornamento non compare | Chiudi l'app dal selettore e riaprila con la rete attiva; aspetta un minuto |
| «Il libro non si apre» fuori da M7-17 | Non cancellare nulla. Tocca «Prepara copia diagnostica», salvala e segna FAIL |
| L'app si chiude o si ricarica da sola | Annota quale operazione avevi fatto; nel registratore compare «interrotta» |
| Il telefono avvisa che lo spazio è pieno | QA Center → P02 → Svuota |
| «Archivio precedente trovato» | Hai usato un progetto già esistente: crea un progetto nuovo |
