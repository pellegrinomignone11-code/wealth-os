# Experience QA su iPhone

Pacchetto per provare personalmente Home, Quick Entry e schermate secondarie su iPhone. È **separato dalla produzione**: progetto Cloudflare Pages nuovo, dominio `*.pages.dev` diverso da GitHub Pages e dagli altri progetti QA, dati solo sintetici.

Generazione (dal branch `claude/g-experience-prototype`):

```
node prototypes/experience/qa-package.mjs Wealth-OS-Experience-QA.zip
```

Richiede `esbuild` e `playwright` installati senza salvarli (`npm i --no-save --package-lock=false esbuild playwright`) e il comando `zip`.

## Installazione

1. Salva **Wealth-OS-Experience-QA.zip** in File. Non estrarlo.
2. In Safari apri Cloudflare → **Workers & Pages → Create application → Pages → Upload assets** (le etichette possono variare).
3. Crea un progetto **nuovo**, per esempio `wealth-os-experience-qa`. Non usare progetti esistenti né domini personalizzati.
4. Carica lo ZIP e conferma con **Deploy site**. La pubblicazione avviene solo in quel progetto QA.
5. Apri `https://<nome-progetto>.pages.dev/wealth-os/experience-qa/`. Il primo avvio richiede rete e prepara i dati dimostrativi (qualche secondo).
6. **Condividi → Aggiungi alla schermata Home**. L'icona è nera con la W oro e la scritta "QA"; il nome è "WOS QA". In alto al centro compare il segno "QA".
7. In **Altro** sono indicati versione e data del pacchetto. Da lì "Ricrea i dati dimostrativi" riporta il libro all'inizio.

Per una nuova versione usa **Create deployment** nello stesso progetto.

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
