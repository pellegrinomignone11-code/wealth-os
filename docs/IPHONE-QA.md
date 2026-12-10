# Checklist Safari iOS e iPhone fisico

**Stato della consegna** Da eseguire su dispositivo fisico. Registrare modello, versione iOS, origine HTTPS, release, data e modalità Safari o Home Screen per ogni prova. Usare soltanto dati sintetici.

- [ ] Aprire `/wealth-os/` su HTTPS. Verificare che icona, stile, moduli, safe area e viewport siano corretti in verticale e in orizzontale.
- [ ] Aggiungere a Home, avviare in standalone, salvare dati sintetici e riaprire. Annotare se Safari e PWA condividono la partizione e se Web Locks è disponibile in ciascuna modalità.
- [ ] Verificare tastiera italiana, importi con decimali, VoiceOver nei dialog, zoom, focus, tema chiaro/scuro e movimento ridotto.
- [ ] Aprire due schede della stessa partizione, aggiornare da una sola e tentare una scrittura dalla seconda. Verificare avviso, conservazione della bozza e rifiuto della revisione obsoleta.
- [ ] Eseguire purge con un’altra scheda aperta. Verificare che i saldi spariscano e che la scheda obsoleta non ripristini il dato.
- [ ] Importare una fixture V4.1 valida, un backup estraneo e un archivio con duplicati/date invalide. Verificare anteprima, recupero, correzione e conservazione dell’originale. Provare due reset e un annullamento dopo una modifica.
- [ ] Attivare l’oscuramento. Verificare grafici, tooltip, Freedom Clock, movimenti, limiti, backup e rendiconto mentre si scorre e si ruota il dispositivo.
- [ ] Esportare un JSON in File, riaprirlo e ripristinarlo. Provare anche sola lettura o spazio insufficiente se riproducibili in un profilo di prova.
- [ ] Caricare una release con rete, attendere il worker, attivare la modalità aereo e riaprire. Ripetere dopo la chiusura dell’app; verificare dati, schermate e salvataggi compatibili con la partizione.
- [ ] Su un’origine di prova aggiornare dalla V4.1, chiudendo le vecchie finestre, poi da V4.2 a una nuova generazione. Provare bozza aperta, più schede, attivazione esplicita e reload offline. Registrare quale worker è attivo prima e dopo.
- [ ] Esercitare il rollback con i file di prova e confrontare il patrimonio, i conteggi e gli importi campione.
