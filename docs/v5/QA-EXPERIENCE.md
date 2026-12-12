# Experience QA su iPhone

Pacchetto per provare personalmente Home, Quick Entry e schermate secondarie su iPhone. È **separato dalla produzione**: progetto Cloudflare Pages nuovo, dominio `*.pages.dev` diverso da GitHub Pages e dagli altri progetti QA, dati solo sintetici.

Generazione (dal branch `claude/g-experience-prototype`):

```
node prototypes/experience/qa-package.mjs Wealth-OS-Experience-QA-<commit>.zip --release
node prototypes/experience/verify-qa-package.mjs Wealth-OS-Experience-QA-<commit>.zip
```

`--release` rifiuta un albero di lavoro con modifiche. Accanto allo ZIP viene scritto `<zip>.sha256`; dentro lo ZIP, `BUILD.json` riporta il commit completo e lo SHA-256 di ogni file. La verifica controlla il checksum, i file e la ricostruzione dallo stesso commit, che deve dare file identici.

```
```

Richiede `esbuild` e `playwright` installati senza salvarli (`npm i --no-save --package-lock=false esbuild playwright`) e il comando `zip`.

## Installazione

1. Salva lo ZIP in File. Non estrarlo. Se vuoi, confronta il suo SHA-256 con quello indicato nel rapporto.
2. In Safari apri Cloudflare → **Workers & Pages → Create application → Pages → Upload assets** (le etichette possono variare).
3. Crea un progetto **nuovo** per questo collaudo, per esempio `wealth-os-foundation-qa-002`. Non riusare i progetti QA precedenti (`wealth-os-experience-qa` e simili): un'origine nuova parte senza archivi delle versioni precedenti. Niente domini personalizzati.
4. Carica lo ZIP e conferma con **Deploy site**. La pubblicazione avviene solo in quel progetto QA.
5. Apri `https://<nome-progetto>.pages.dev/wealth-os/experience-qa/`. Il primo avvio richiede rete e prepara i dati dimostrativi (qualche secondo).
6. **Condividi → Aggiungi alla schermata Home**. L'icona è nera con la W oro e la scritta "QA"; il nome è "WOS QA". In alto al centro compare il segno "QA".
7. In **Altro** sono indicati versione e data del pacchetto. Da lì "Ricrea i dati dimostrativi" riporta il libro all'inizio.

Per una nuova versione usa **Create deployment** nello stesso progetto. Se in quel momento hai un foglio aperto (per esempio una spesa in corso), la nuova versione aspetta: si attiva quando torni alla Home e la pagina si ricarica da sola. In **Altro** trovi la versione del pacchetto e quella del service worker che la controlla: devono coincidere.

Se su un'origine c'è un archivio di una versione precedente (per esempio aprendo il pacchetto in un progetto QA già usato), l'app lo segnala con un avviso, lo conserva intatto e non lo usa: le cifre mostrate sono un nuovo libro dimostrativo. La migrazione dei dati reali V4.2 → V5.0 è un lavoro separato e non riguarda questo pacchetto.

## QA Center

In **Altro → QA Center** il collaudo è automatico: Quick Test, Full Certification e Stress Test, checkpoint di chiusura e riapertura, report JSON da condividere. Usa solo database sintetici separati dal libro. Dettagli: `QA-CENTER.md`.

## Cosa provare

- Home: leggibilità, gerarchia, prima schermata (si vedono titolo e numero di "Da verificare"), occhio che nasconde gli importi, dettagli espandibili.
- Quick Entry: tempo per una spesa abituale, tastierino (virgola, cancella), cambio carta e data, "Ripeti", avviso di doppione.
- Fogli: preautorizzazione, verifica saldo, conferma con Annulla.
- Uso a una mano, contrasto all'aperto, dimensione del testo.

## Limiti

- Dati sintetici. Non inserire dati reali: il pacchetto non è un ambiente di produzione e non fa backup.
- I dati restano nel browser di quel dominio (localStorage); cancellare i dati di Safari li azzera.
- L'approvazione estetica non è approvazione dei workflow finanziari, che restano soggetti alle correzioni di Claude Code e alla revisione di Codex.
- Provato su Chromium con viewport iPhone 13; Safari su iPhone reale è proprio lo scopo di questo pacchetto.
