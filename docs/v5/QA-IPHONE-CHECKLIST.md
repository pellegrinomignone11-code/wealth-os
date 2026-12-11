# Checklist iPhone fisico · V5 CORE QA

Registra modello, versione iOS, commit e URL QA. Esegui prima in Safari non privato e poi dalla Home. Riporta separatamente i due contesti. Il laboratorio usa nomi separati per modalità anche qualora Safari condivida una parte dello storage. L'assenza del campione nell'altra modalità è attesa e da sola non identifica la partizione fisica del browser.

| Test | Procedura su iPhone | Atteso |
|---|---|---|
| QA01 Apertura | Tocca **Avvia test** in Safari e nella PWA installata. | Controllo leggibile e vuoto per il database appena creato. |
| QA02 Libro | Avvia nelle due modalità. | Liquidità 10.000 centesimi, debiti 2.000 e patrimonio 8.000. |
| QA03 Quadratura | Avvia nelle due modalità. | Scrittura valida conservata, `UNBALANCED` sul tentativo di un centesimo. |
| QA04 Operazioni | Avvia nelle due modalità. | Giroconto invariato nel totale, costo carta unico, saldo carta senza nuova spesa e capitale che riduce cassa e debito. |
| QA05 Riapertura | Avvia, chiudi scheda o app QA, riaprila e avvia di nuovo nella stessa modalità. | Campione con stesso saldo e replay. |
| QA06 Home | Da Safari aggiungi alla Home. Apri l'icona dorata V5 e avvia. | In Safari BLOCKED è atteso. In standalone PASS con modalità rilevata. |
| QA07 Offline | Prepara online e attendi il worker. Disattiva Wi-Fi e rete mobile, chiudi e riapri lo stesso URL o icona, poi avvia. Riattiva la rete dopo la prova. | Caricamento e scrittura offline. Saldo 9.750 centesimi. |
| QA08 Due schede | In Safari prepara A, apri lo stesso URL in B, tocca **Scrivi in B**, torna ad A e tocca **Verifica A**. | Solo B scrive. A riceve `STALE_CONTEXT`. La versione standalone richiede due contesti nella stessa partizione, se iOS non li consente lascia il caso NOT RUN. |
| QA09 Retry | Avvia nelle due modalità. | Il retry restituisce il risultato durevole, il payload diverso viene respinto. |
| QA10 Abort | Avvia nelle due modalità. | Collisione nativa e nessuna riga parziale dopo il rifiuto. |
| QA11 Migrazione | Avvia senza importare file. | Patrimonio 47.500 centesimi. Zero movimenti storici contabilizzati. |
| QA12 Files | Genera il backup. Tocca il link di download e salvalo in File. Dal selettore dell'harness scegli lo stesso JSON. Tocca **Anteprima e ripristina** e conferma solo se l'anteprima corrisponde. | Patrimonio 8.000 centesimi, copia precedente conservata. |
| QA13 Backup incompatibili | Avvia senza allegare file. | JSON troncato, checksum errato e versione futura respinti. |
| QA14 Recovery | Avvia per preparare il candidato. Chiudi la scheda o l'app, riaprila e avvia di nuovo. | Il vecchio libro è ancora attivo dopo riapertura. Il candidato viene attivato solo al secondo passo. È una ripresa dopo staging completato, senza simulare spegnimento nel mezzo della transazione. |
| QA15 Purge | Avvia nelle due modalità. | Dopo la tombstone una nuova connessione rifiuta il vecchio contesto e completa il purge. |
| QA16 Benchmark | Parti da 1.000, nella singola modalità. Solo se stabile, con spazio e tempo disponibili, prova 10.000. Lascia 50.000 opzionale e procedi solo con spazio abbondante e le prove inferiori stabili. | Registrazione dei tempi e replay del numero esatto di eventi. Il libro del benchmark viene eliminato al termine. |
| QA17 Riavvio | Prepara, riavvia fisicamente l'iPhone, riapri dalla stessa modalità, ripeti e conferma l'attestazione. | Stesso campione persistito. Annotazione manuale del riavvio. |
| QA18 Quota | Esegui prima il guasto simulato. Salva o esporta questo risultato prima di avviare l'eventuale prova reale, che usa la stessa scheda risultato. Conferma solo con margine disponibile. Il test aggiunge fino a 2 MiB in un database dedicato e offre **Interrompi prova**. | Simulazione PASS con catalogo e replay invariati. Prova fisica BLOCKED se il browser non rifiuta entro il limite. Nessuna saturazione del telefono. |

Per ogni modalità usa **Esporta report JSON**, poi tocca il link e salva il file in File. Ripeti i test FAIL solo dopo aver esportato o annotato il primo esito. Annota separatamente chiusure inattese, versioni e assenza di stima storage. Prima dell'eventuale azzeramento esporta i risultati. Il reset agisce sui database e sulle chiavi sintetiche registrati nella modalità corrente. Le esportazioni già salvate in File si gestiscono da File.

Esegui le prove nella nuova origine QA. Usa soltanto i file generati qui. Nessuna verifica su iPhone è attestata dai risultati desktop.
