# Wealth OS Signature Collection · Phase 02

La sorgente consegnata dal Product Owner resta in `assets/signature/textures/Wealth-OS-Signature-Textures-Final.png`. I tre WebP derivano da ritagli rettangolari a risoluzione nativa. Le coordinate sono (sinistra, alto, destra esclusa, basso escluso), in pixel della sorgente 1774 × 887.

| Texture | Coordinate | Dimensione | Uso |
|---|---|---|---|
| `signature-gold-wave.webp` | 32, 35, 1743, 384 | 1711 × 349 | Testata liquidità di Conti; asset riservato anche a future viste patrimoniali |
| `signature-titanium-blue.webp` | 30, 411, 873, 842 | 843 × 431 | Carta di debito, elenco e dettaglio |
| `signature-champagne-bronze.webp` | 905, 411, 1744, 842 | 839 × 431 | Carta di credito, elenco e dettaglio |

Codifica WebP lossless. Il confronto RGB, a parità di coordinate e dimensione, dà zero pixel differenti. Nessuna correzione colore, riscalatura o ritocco. I bordi del fotogramma sono nel file e non vengono duplicati sulle carte; il CSS conserva il rapporto nativo con `contain`. La testata usa un ritaglio responsivo ancorato in alto a destra, senza deformazione. Testo, cifre, icone e azioni restano HTML/SVG accessibili e dinamici, separati dalla texture. La prepagata mantiene una superficie neutra: la collezione non include una texture dedicata.

| Ruolo | Peso Manrope |
|---|---:|
| Importo principale e futuro patrimonio complessivo | ExtraLight 200 |
| Saldo conto, importo movimento, numero carta, importo in registrazione | Light 300 |
| Titolo schermata | Light 300 |
| Titolo sezione, testo descrittivo, etichetta navigazione | Regular 400 |
| Pulsante | Medium 500 |

Il Manrope variabile locale WOFF2 deriva dallo stesso binario Manrope approvato. Mantiene l’asse `wght` 200–800 e la funzione OpenType `tnum`. L’app dichiara Manrope e un fallback generico di emergenza. Il file OFL originale è incluso. Cifre tabulari attive per gli importi. Palette, monogramma, icone e geometria della barra Signature ereditati dallo [standard precedente](SIGNATURE-UI.md). Nessuna nuova navigazione o funzionalità finanziaria.

Il build usa le risorse canonicalizzate e aggiunge WOFF2, licenza e tre asset WebP al precache con SHA-256. La PNG sorgente rimane nel repository e nella consegna di revisione. Il test locale serve un albero statico temporaneo con la configurazione reale di precache e verifica i file senza predisporre un archivio QA da distribuire. Leggibilità dei pesi leggeri, resa dei bordi e prestazioni Safari rimangono da provare su iPhone fisico dopo approvazione.

## Icone informative

Usare `informationLabel` per affiancare il simbolo ⓘ a un’etichetta. La distanza visiva è 6 px e il glifo misura 14 × 14 px, allineato al centro dell’etichetta. L’icona eredita il colore dell’etichetta e usa il tratto sottile Signature. L’area interattiva misura almeno 44 × 44 px e si estende oltre il glifo verso destra. Il pulsante mantiene l’indicatore di focus, un nome accessibile, lo stato `aria-expanded` e un riferimento alla sezione che apre.
