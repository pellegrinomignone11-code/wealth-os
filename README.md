# Wealth OS V4.2 Foundation Hardening

Wealth OS Signature Edition è una PWA locale per la gestione patrimoniale personale. Usa HTML, CSS e JavaScript nativi e può funzionare offline dopo il primo caricamento. I movimenti alimentano il consuntivo del budget. I saldi patrimoniali si aggiornano in Patrimonio.

## Avvio

Con Node.js 24 esegui `npm start` e apri `http://localhost:8080/`. Imposta `HOST=127.0.0.1` per limitare il server di sviluppo alla macchina locale. Su un host statico HTTPS, inclusi i project site GitHub Pages come `/wealth-os/`, servi la root con asset e MIME corretti. Tieni `index.html`, `sw.js`, manifest, icona, `css/` e `js/` sotto lo stesso percorso.

## Dati e backup

In **Altro → Backup** puoi esportare JSON e CSV e vedere l’anteprima di un ripristino. La V4.2 legge i dati V4.1 e mantiene le copie precedenti. Quando rileva record incoerenti, mostra il dettaglio e consente di scaricare o correggere una copia prima di attivarla.

Salvataggi e ripristini persistenti richiedono un browser con Web Locks. Quando lo storage è leggibile ma non scrivibile, puoi consultare i dati ed esportarli. Se lo storage non è leggibile, l’app indica la modalità volatile. Conserva un backup esterno prima di cambiare versione, dispositivo o origine.

Dati locali e backup sono in chiaro. **Oscura importi** è una protezione visiva. I file scaricati rimangono sotto il tuo controllo.

## Verifica

- `npm test` controlla la generazione della cache e avvia i test Node.
- `npm run test:browser` esegue Chromium con Playwright. [Configurazione e procedura di verifica](docs/FOUNDATION-4.2.md#verifica)
- Dopo una modifica agli asset, esegui `npm run release:assets` e verifica il diff generato prima della revisione. [Protocollo di aggiornamento](docs/FOUNDATION-4.2.md#aggiornamenti-pwa)
- [Contratto dati, persistenza, migrazioni e recupero](docs/FOUNDATION-4.2.md)
- [Procedura di rollback](docs/FOUNDATION-4.2.md#rollback)
- [Checklist Safari iOS e iPhone fisico](docs/IPHONE-QA.md)
