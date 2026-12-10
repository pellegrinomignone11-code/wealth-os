# Wealth OS V4.1 Foundation Edition

Family office personale, locale e offline. Questa release è una PWA statica: HTML, CSS e moduli JavaScript, senza bundler, senza dipendenze di runtime e senza backend.

La base è la Signature Preview 02.2, commit `0f69c48dd7752c2b7e87ec7f4b325845a3fbdc1d`. Il lavoro sta sul branch locale `feature/v4.1-foundation`. Non è stato fatto push, merge o pubblicazione.

## Cosa fa

- Patrimonio netto = liquidità + investimenti + immobile − mutuo − prestito. Il leasing è escluso.
- I movimenti non modificano i saldi. I saldi si aggiornano solo in Patrimonio.
- Importi interni in centesimi interi. Tassi in centesimi di punto percentuale (7,80% = 780).
- Date di calendario sul fuso del dispositivo. Le date già registrate non vengono riscritte.
- Stima di ammortamento per prestito e mutuo, a tasso costante. Il leasing non è ammortizzato.
- Freedom Clock sulla liquidità totale. La Free Financial Runway non è calcolata.
- Backup JSON in chiaro. La cifratura è predisposta e testata, ma non collegata all’export.

## Installazione

Non c’è una build. Il sito è la cartella così com’è.

1. Copia i file della root (`index.html`, `sw.js`, `manifest.webmanifest`, `manifest.json`, `icon.png`, `css/`, `js/`) sull’host statico. Su GitHub Pages la cartella di pubblicazione deve essere la root del sito, oppure un sottocartella: i percorsi sono relativi.
2. I file `.js` devono essere serviti come `text/javascript`. `scripts/serve.mjs` lo fa. Aprirli con `file://` non basta: i moduli e il service worker richiedono HTTP.
3. Su iPhone: Safari, Condividi, Aggiungi a Home. Poi segui [docs/IPHONE-QA.md](docs/IPHONE-QA.md). Questo pacchetto non è stato provato su un iPhone vero.

Per un server locale:

```sh
node scripts/serve.mjs
```

Porta predefinita `8080`, ascolto su tutte le interfacce. `PORT` e `HOST` sono opzionali.

## Test

```sh
node --test tests/foundation.test.js tests/precache.test.js
node --test tests/browser.test.js
```

Il secondo comando usa Playwright e Chromium già presenti nell’ambiente di verifica. Non è un test su Safari iOS. I risultati registrati sono in [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md).

I test e gli screenshot usano solo cifre sintetiche.

## Documentazione

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/DATA-SCHEMA.md](docs/DATA-SCHEMA.md)
- [docs/MIGRATIONS.md](docs/MIGRATIONS.md)
- [docs/CHANGELOG.md](docs/CHANGELOG.md)
- [docs/PROBLEM-MATRIX.md](docs/PROBLEM-MATRIX.md)
- [docs/OPEN-ISSUES.md](docs/OPEN-ISSUES.md)
- [docs/ROLLBACK.md](docs/ROLLBACK.md)
- [docs/IPHONE-QA.md](docs/IPHONE-QA.md)
- [docs/FINANCIAL-ENGINE.md](docs/FINANCIAL-ENGINE.md)
- [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md)

## Dati

Tutto resta nel browser, chiavi `wealth-os-v1` e, finché non si cancella in modo definitivo, `wealth-os`. Nessuna telemetria, nessun collegamento bancario. Un backup scaricato o una copia del sistema non è cancellabile dall’app.
