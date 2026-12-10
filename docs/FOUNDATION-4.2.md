# V4.2 Foundation Hardening

## Persistenza e garanzie

Il bootstrap apre una sessione da `js/persist/session.js`. Lettura e sonda di scrittura avvengono separatamente. Uno storage leggibile con scrittura bloccata o Web Locks indisponibile passa in sola lettura. Un errore di accesso anche in lettura avvia uno storage in memoria e l’interfaccia mantiene l’avviso dopo i salvataggi. Una sessione che perde l’accesso mentre è aperta conserva la propria copia consultabile e blocca nuove scritture.

La chiave `wealth-os-v4.2-session` contiene una busta con versione 1, revisione UUID, generazione del purge, stato, copie di import e copia di reset. Il JSON applicativo conserva `schemaVersion: 1`. La prima modifica confermata crea la busta. Fino a quel momento l’app legge il dataset storico senza riscriverlo. Gli eventi `storage` e la riapertura della pagina controllano se lo stato è cambiato.

### Invarianti delle operazioni

- Il contesto viene acquisito prima della coda: identificativo UUID, tipo, token esatto del dataset, revisione, generazione e payload serializzato. Anche la fonte dell’import è acquisita prima dell’attesa. La serializzazione cattura i dati indipendentemente da modifiche successive all’oggetto del chiamante.
- Sotto Web Lock esclusivo, l’operazione confronta il proprio contesto con lo storage riletto. Una rilettura della sessione può cambiare la vista e il flag di obsolescenza, ma lascia invariato il contesto dell’operazione già accodata. Se token, revisione o generazione divergono, l’operazione termina senza scrivere. Il token comprende le chiavi V4.1 prima della prima migrazione. L’anteprima di ripristino resta legata alla revisione mostrata.
- Una singola scrittura `setItem` impegna stato e copie V4.2. Un errore di quota conserva la busta precedente. L’undo usa il payload del reset originario e richiede che la sua revisione sia ancora quella attiva. In presenza di modifiche successive l’undo passa dall’anteprima.
- Il purge confermato scrive prima una busta vuota con nuova generazione. Le altre schede puliscono la vista e rifiutano i payload della generazione precedente. Il marcatore di generazione continua a valere dopo nuove scritture V4.2. Le conferme di purge e pulizia restano legate alle copie legacy osservate e sotto lock l’app ricontrolla il contenuto prima della rimozione.

### Chiavi V4.1 e pulizia interrotta

Alla prima scrittura V4.2 si conserva una fingerprint SHA-256 delle chiavi V4.1 e delle copie storiche presenti. Le chiavi rimangono inalterate. Riapertura, eventi di storage e consultazione controllano se sono cambiate. **Verifica copie V4.1** consente di scaricare i valori raw ancora presenti per recupero o rollback. Una busta V4.2 preesistente priva di fingerprint segnala la presenza di copie non confrontabili. L’app conserva gli archivi separati.

La fase di eliminazione delle chiavi storiche segue la scrittura del marcatore. Se viene interrotta o una vecchia sessione riscrive copie legacy, la generazione del purge protegge il dataset V4.2 e alla riapertura la UI segnala i residui. **Completa pulizia V4.1** consente di scaricare le copie e rimuoverle con una nuova conferma. La pulizia non riscrive la busta attiva e quindi conserva i dati V4.2 creati dopo il purge. L’operazione segnala un errore se rileva ancora chiavi gestite o non può verificarle.

**Limiti della garanzia.** Il lock coordina le schede V4.2 cooperanti nella stessa origine e partizione browser. La busta è impegnata in un’unica scrittura; la rimozione delle chiavi storiche è separata. Il browser può espellere lo storage o perderlo insieme al profilo. Vecchi client V4.1 e altri processi che ignorano il lock possono continuare a modificare le chiavi storiche, anche tra verifica ed eliminazione o dopo la verifica finale. La V4.2 segnala ciò che può osservare e conserva i valori ancora presenti; versioni che una vecchia pagina sovrascrive prima della lettura non sono recuperabili da questa procedura. La protezione dalla ricomparsa vale finché il browser conserva la busta con il marcatore. Chiudi le vecchie schede prima della migrazione, del purge o del rollback. Per installazioni indipendenti usa origini distinte. Cambiare soltanto percorso isola le cache V4.2, ma non le chiavi finanziarie.

## Contratto dati e validazione

| Sezione | Regola |
|---|---|
| Importi | Interi sicuri in centesimi. Campi patrimoniali, spese e disponibilità sono non negativi. Il netto può essere negativo. I movimenti registrati richiedono almeno un centesimo. |
| Tassi | Interi in centesimi di punto percentuale. TAN da 0 a 1.000% secondo il limite V4.1. Aliquota immobiliare da 0 a 100%. Proiezione Investment Lab da 0 a 20%. |
| Movimenti | ID non vuoto e univoco nel dataset, data di calendario valida, tipo ammesso, categoria e nota entro i limiti del form. I nuovi ID usano UUID. Le categorie esistenti, comprese quelle fuori dall’elenco predefinito, continuano a essere aggregate. L’editor dei limiti include i nomi legacy. |
| Date | Calendario gregoriano, anni 0001–9999, mesi 01–12. La data locale del dispositivo è il valore iniziale. Le finestre mensili conservano il giorno se possibile e usano l’ultimo giorno del mese altrimenti. |
| Storico e rendiconto | Una rilevazione per data e un rendiconto per mese, entrambi con identificatore temporale valido. I flussi del rendiconto si riferiscono al mese scelto. La liquidità e il patrimonio restano quelli del momento di salvataggio. |
| Identità | Lettera, diario e rendiconti vengono validati senza filtrare voci da un backup V4.1. I campi facoltativi già ammessi nei metadati restano nella copia. |
| Saldi e piano | Patrimonio netto, leasing, fondi, trasferimenti e aggiornamento manuale dei saldi seguono la semantica Foundation. Nessun movimento scrive nei campi di patrimonio. |

La validazione rifiuta i dataset che produrrebbero attività, passività, budget, flusso immobiliare o totali mensili non rappresentabili. Una simulazione fuori intervallo visualizza un esito non calcolabile. L’interfaccia mostra gli errori nella vista o nel dialog di modifica e preserva i campi immessi.

## Arrotondamento

- Parser di importi e tassi e conversione legacy ai centesimi usano il decimale e arrotondano le metà lontano da zero. La UI dei movimenti impone il passo di un centesimo.
- Totali e verifiche monetarie usano interi e controlli di rappresentabilità. Il netto usa BigInt negli intermedi, anche quando attività e debiti quasi si compensano. Nel CSV l’importo si formatta dai centesimi senza dividere in virgola mobile per ottenere le due cifre decimali.
- Ammortamento con TAN nominale diviso 12, interessi arrotondati al centesimo ogni mese, metà lontano da zero, ultima rata limitata al dovuto. I totali oltre l’intervallo sicuro sono segnalati.
- Immobile con imposta sui canoni annui e media mensile arrotondate al centesimo, incluse metà negative. Investimenti con tasso mensile effettivo, versamenti a fine mese, risultati nominali arrotondati nei punti visualizzati e nessun arrotondamento alle scadenze intermedie. La proiezione a tasso positivo usa un’approssimazione in virgola mobile. Il caso tasso zero usa contributi interi esatti.
- Progresso obiettivi troncato a un decimo di punto. Le unità del Freedom Clock usano le convenzioni di visualizzazione della Foundation.

## Migrazione, backup e recupero

1. La V4.2 valida prima la busta, poi il v1 originario se la busta manca, poi il legacy. Nel percorso iniziale il legacy viene letto da una chiave nota. Per un file esterno, il legacy deve avere solo campi noti, array di movimenti e storico e almeno un valore monetario numerico o una riga legacy riconoscibile. Versioni sconosciute e oggetti generici vengono rifiutati.
2. Una fonte V4.1 valida resta utilizzabile e le chiavi storiche sono conservate. Un dataset che viola i nuovi vincoli entra nella vista **Dati non letti**, con campo o indice della riga. Scarica l’originale o usa **Correggi una copia**. Per duplicati, verifica che rappresentino operazioni distinte prima di assegnare ID diversi. Per date impossibili, correggi dalla fonte reale. La correzione passa da validazione e anteprima e conserva l’originale. Le normalizzazioni legacy con avvisi richiedono una scelta esplicita e la fonte importata viene conservata.
3. L’anteprima mostra conteggi prima/dopo, record aggiunti/modificati/rimossi, variazioni nei campi principali e anomalie. La sostituzione richiede **Conferma sostituzione**. **Copie di sicurezza** permette di scaricare o ripristinare per anteprima. Le copie V4.1 di safety, recupero e premigrazione sono acquisite quando la V4.2 crea la busta.
4. Un reset già pendente blocca un secondo reset. L’annullamento diretto è disponibile finché la revisione del reset è quella attiva. In presenza di nuove modifiche, il recupero usa l’anteprima con conferma e conserva lo stato più recente tra le copie.
5. Le esportazioni sono JSON applicativo V1 e CSV, indipendenti dalla busta. L’oscuramento nasconde importi, grafici, tooltip, campi finanziari e parti del testo libero sullo schermo. I dati restano nel browser, nel DOM e negli eventuali file esportati.

## Aggiornamenti PWA

`npm run release:assets` calcola SHA-256 dei file statici e genera nel worker un ID che include la versione package, le fingerprint e il codice del worker. `npm test` e il workflow di sola verifica eseguono il controllo di corrispondenza. Il workflow non esegue deploy. Una pubblicazione futura deve usare un checkout che supera questo controllo.

Prima di installarsi il worker rilegge gli asset dalla rete e confronta le fingerprint. Una pubblicazione incompleta lascia il worker attivo e la relativa generazione offline. Il worker installato resta in attesa. La UI offre **Aggiorna** e controlla bozze, dialog e scritture in corso. Il worker rifiuta l’attivazione esplicita se vede altre finestre nello scope. Il normale ciclo browser può attivarlo dopo la chiusura di tutte le pagine vecchie. Le V4.1 già aperte seguono questo ciclo naturale, poiché non mostrano la nuova notifica.

La cache include lo scope nell’identità. In attivazione vengono pulite le generazioni della stessa installazione e le cache legacy riconoscibili solo se contengono la shell esatta e tutte le richieste sono nello scope. Le cache estranee restano. Il worker usa percorsi relativi compatibili con `/wealth-os/`. Il primo caricamento richiede rete. Il controllo delle finestre non blocca atomicamente l’apertura di nuovi client; l’UI controlla ancora la bozza prima del reload e non ricarica automaticamente finestre che non hanno chiesto l’aggiornamento.

## Verifica

```sh
npm test
npm install --no-save --package-lock=false playwright@1.65.2
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-cache" npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-cache" npm run test:browser
```

Puoi usare una directory browser temporanea già installata e specificarne il percorso con `PLAYWRIGHT_BROWSERS_PATH`. Con `WEALTH_OS_SCREENSHOTS` puoi scegliere dove salvare le catture dei test. La prova tra release richiede Git, tar e il commit base `fbe754e97e9593d208b240df3f7708a117753c43` presente nella storia locale. Il test serve asset sintetici solo su loopback, blocca la data fixture e usa il sottopercorso del project site.

## Rollback

1. Dalla V4.2 esporta il dataset attivo in JSON. Se compare un avviso V4.1, usa **Verifica copie V4.1** e scarica separatamente i valori divergenti prima di decidere quale archivio ripristinare. Se servono anche copie di reset, recupero o sorgenti anomale, scaricale dal Backup e conserva una copia della busta prima di qualunque rimozione. Se la pagina è in sola lettura, puoi comunque generare l’export.
2. Chiudi tutte le finestre Wealth OS. Prepara la V4.1 da `fbe754e97e9593d208b240df3f7708a117753c43` in un ambiente separato. Esercita il rollback in un profilo o origine di prova con dati sintetici prima di sostituire una release.
3. Apri V4.1 e importa esplicitamente il JSON attivo esportato dalla V4.2. Una V4.1 può mostrare i saldi storici presenti nelle proprie chiavi fino a quel ripristino. Verifica contatori, liquidità, patrimonio e un campione di movimenti.
4. Per tornare di nuovo alla V4.2, importa dalla UI V4.2 l’export più recente se nel frattempo è stata usata la V4.1. La busta V4.2 ha precedenza sulle chiavi V4.1. Durante l’intero rollback, conserva i file esportati separatamente dai dati del browser.

## Limitazioni residue

La V4.2 mantiene localStorage sincrono, stato monolitico, saldi manuali e render delle liste senza paginazione. La garanzia di durabilità è quella del browser. Un archivio molto grande può raggiungere la quota; nessuna copia viene scartata automaticamente per far posto. Il recupero dei record anomali è una correzione esplicita del JSON e può richiedere consultazione della fonte originale. Il browser riceve solo dati sintetici nei test. La checklist iOS va eseguita sul dispositivo e il servizio Pages effettivo richiede verifica dopo un eventuale rilascio autorizzato.
