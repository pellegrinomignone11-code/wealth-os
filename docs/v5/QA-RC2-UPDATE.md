# Aggiornare Wealth OS V5 Core QA a RC2 da iPhone

1. Salva **Wealth-OS-V5-Core-QA-RC2.zip** in File. Apri **Workers & Pages** in Cloudflare e seleziona il progetto QA esistente **wealth-os-v5-core-qa**.
2. Scegli **Create deployment**, seleziona l'ambiente **Production del progetto QA** così da aggiornare il suo indirizzo `pages.dev`, carica lo ZIP intero e attendi l'esito positivo. La scelta riguarda il dominio QA. GitHub Pages è fuori da questa procedura.
3. Chiudi le schede QA e l'eventuale app QA già aperta. Con Safari online apri la [pagina di aggiornamento QA](https://wealth-os-v5-core-qa.pages.dev/wealth-os/qa-recovery).
4. Tocca **Aggiorna il worker QA**. Attendi **Worker RC2 attivo** e poi tocca **Apri V5 CORE QA**. La pagina di aggiornamento è fuori dallo scope del vecchio worker e può aprirsi anche quando l'app è bloccata. La sostituzione del worker conserva IndexedDB e localStorage QA.
5. Confronta il commit visualizzato con quello del report di consegna. Ricarica una volta in Safari online. Se l'app era già installata, aprila dalla Home e verifica anche lì il nuovo commit. Safari e standalone possono conservare worker e dati in partizioni diverse. Se l'app installata resta bloccata, registra l'esito e rimanda il test standalone.
6. In Safari avvia **QA07** online. Disattiva Wi-Fi e dati mobili, chiudi e riapri la stessa app o scheda, poi ripeti QA07. Ripeti in standalone dopo aver confermato il commit RC2 anche in quella modalità.

Se la pagina di aggiornamento mostra un errore, verifica che l'ultimo deploy del progetto QA sia riuscito e riprova online. Annota modello, versione iOS, modalità, commit ed errore. Conserva i dati del sito per poter diagnosticare la transizione.
