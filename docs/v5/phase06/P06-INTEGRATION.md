# Phase 06 · Integrazione e collaudo QA

Baseline finanziaria autorizzata `7205af6ef77606890bc981420cfe67f6df9a3938`, integrata nel ramo che contiene il prototipo `1e88a79bfceb19aaf478cb33d721069451612911`. Specifica, tavola e registro D131–D140 sono conservati nella stessa directory. La precedente nota P06-IMPLEMENTATION-QA descrive il perimetro storico prima di M0.

## Contratti

- L'adapter legge il libro verificato e scarta la lettura se libro, generazione, revisione o data cambiano. L'apertura deriva dai movimenti contabili fino alla data economica. La data contrattuale rimane visibile per gli impegni già maturati, esigibili all'apertura. La serie registra i punti di fine mese e l'ultimo giorno dell'orizzonte, limitato al giorno civile corrispondente; il minimo include i movimenti intermedi.
- L'adapter usa il calendario unificato C4. Le rate rappresentate e quelle proprie sono emesse dallo stesso calendario contrattuale, con somme e date del finanziamento. Il Radar continua a fornire gli impegni indipendenti. Il valore storico dei beni non è ricalcolato automaticamente. Se è disponibile il residuo in cassa ma manca una scomposizione riconciliabile della rata, la proiezione della passività è N/D; nessuna quota capitale fittizia. Le scadenze senza conto richiedono un conto ipotetico dichiarato. Le condizioni mancanti, le valutazioni obsolete e il perimetro parziale sono indicati in Previsioni.
- La liquidità accessibile esclude i conti vincolati. Nel patrimonio rimangono i saldi contabili, inclusi quelli vincolati. Gli scoperti emergono per conto e fra le passività complessive senza essere sottratti due volte al PN. Le uscite nello stesso giorno precedono prudenzialmente le entrate. Le preautorizzazioni correnti restano prudenzialmente accantonate nel calcolo della cassa libera. Le entrate future non alimentano Safe to Spend attuale.
- Le date delle carte riusano D94. Una spesa a credito diminuisce il patrimonio all'acquisto e la cassa al regolamento. Un addebito di data ignota è segnalato come mancante. Le riserve del libro riusano l'allocazione D99/D100 fino al primo impegno associato e non costituiscono nuovo patrimonio.
- Lo scenario Base usa esclusivamente le fonti effettive e gli addendi esplicitamente confermati dall'utente. Gli addendi mensili sono applicati a fine mese dal mese successivo. Lo stress è datato, applicabile alle spese essenziali confermate e alla variazione del tasso contrattuale. Ricalcolo e rimborso extra sono ammessi quando il piano Phase 05 riproduce le date contrattuali e il residuo; in caso contrario il modello richiede condizioni riconciliabili. L'app non aumenta affidamenti né crea credito per colmare un deficit.
- Il salvataggio esplicito registra un comando D87 con CAS sulla revisione e un record `p06-scenario` versionato nel libro, con capability omonima. Saldi, risultati e calendari proiettati non sono salvati. Il salvataggio incrementa la revisione una volta. Qualsiasi successiva scrittura, cambio libro, attivazione o data rende l'ipotesi salvata obsoleta. L'apertura di una copia ripristinata conserva il metadato e segnala che l'identità di origine è differente. Replay e backup usano il percorso canonico. Il Core protetto è invariato.

## Matrice di accettazione mirata

| ID | Evidenza automatica locale e limiti |
|---|---|
| F01 | Oracolo indipendente, 0/3/6/12/24/60 mesi e bridge al centesimo. |
| F02 | Rata 420 € con capitale 250 € e interessi 170 €. |
| F03 | Acquisto e regolamento distinti. Verifica C4 del residuo leasing rimborsato con libro reale sintetico. |
| F04 | Identità degli impegni in memoria, rata posticipata C4 una volta alla data contrattuale dal libro registrato. |
| F05 | Rate trimestrali e cap nel piano ricalcolato. Maxi-rata, estinzione e storno nelle regressioni Phase 05 riusate. Quota ignota esplicitata. |
| F06, F07 | Minimo e primo deficit intermedi, sequenza prudenziale, conto singolo e saldo aggregato. |
| F08 | Due riserve sullo stesso impegno, nessuna doppia copertura, entrata futura esclusa dall'apertura. |
| F09 | N/D per dato mancante, spese aggiuntive distinte, D101 assente dagli input. |
| S01 | Oracolo del dataset approvato. Editor con shock datati su libro sintetico. |
| S02 | Prova di tasso, cap e rate trimestrali. Percorsi senza piano compatibile esplicitamente rifiutati. |
| S03, S04 | 100 confronti identici senza mutazioni, scope obsoleto rilevato, CAS, receipt idempotente e capability. |
| G01, G02, G03 | Accantonamento e autonomia con verifiche indipendenti, tasso positivo esplicito e N/D in assenza. |
| Q01 | Confini, bisestile, fine mese, ordine e 40 sequenze deterministiche. |
| Q02 | Nessuna scrittura economica nel browser, serializzazione delle sole ipotesi e replay/restore. |
| Q03 | D83/D87, attivazione, non-downgrade e isolamento QA. |
| U01, U02 | Flusso delle dodici viste, D138, controllo Chromium e pacchetto riproducibile. Safari iOS, VoiceOver e iPhone fisico NOT RUN. |

## Checklist iPhone

Usare uno staging HTTPS isolato dal percorso `/wealth-os/app-p06-qa/` con libro sintetico. Annotare modello, versione iOS, build e modalità Safari o standalone.

1. Aprire Previsioni da Piano, Patrimonio e Altro. Verificare che il selettore e i cinque accessi Signature siano ancora disponibili.
2. Cambiare orizzonte da 3 a 60 mesi. Controllare scadenza, cassa, patrimonio, debito e stato parziale. Verificare un rinvio Radar e un rimborso C4.
3. Impostare ipotesi esplicite, confrontare tre scenari e salvare una variante. Riaprire e verificare stato obsoleto dopo una scrittura o un cambio libro. Controllare che la simulazione non aggiunga movimenti.
4. Provare obiettivo, sospensione degli investimenti volontari nella simulazione senza reddito e tasso di prelievo vuoto. Controllare font, grafici, mascheramento, orientamento, VoiceOver, aree di tocco e safe area.
5. Con service worker attivo, passare in modalità aereo e riaprire in Safari e da Home. Riattivare la rete e verificare la versione. Esportare e ripristinare un backup sintetico sullo stesso ambiente QA.

La rifinitura delle viste e le ottimizzazioni prestazionali rimangono nell'Excellence Backlog. Revisione indipendente a Claude Code. Produzione NO-GO fino a F003-1, Archive 2, strict durability, collaudo fisico e approvazione del PO.
