# Signature Experience — Home e Quick Entry

Stato: **proposta da approvare**. Riguarda solo Home e Quick Entry del prototipo (PR #6). Le altre schermate non adottano ancora questo stile e la schermata Conti approvata non è modificata.

Confronto: `docs/v5/screens/signature/confronto-prima-dopo.jpg`. Schermate: `docs/v5/screens/signature/`.

## Fonti visive

- Riferimenti del Product Owner: immagine 1 (Home) e immagine 2 (Quick Entry), usati per composizione e gerarchia, mai come sfondo.
- Asset originali del repository, copiati byte per byte dal build:
  - monogramma W (`engine/accounts/qa/index.html`);
  - Manrope variabile (`engine/accounts/qa/fonts/Manrope-Variable.woff2`, con licenza OFL);
  - texture `assets/signature/textures/signature-gold-wave.webp`.
- Token esistenti di `engine/accounts/qa/qa.css`, riusati con gli stessi valori.

## Design token (`prototypes/experience/src/ui/tokens.css`)

| Token | Valore | Origine | Uso |
|---|---|---|---|
| `--obsidian` | `#080A0D` | approvato | Fondo |
| `--gold` | `#C4A875` | approvato | Accento: icone, selezione, pulsante principale, pochi dettagli |
| `--gold-soft` / `--gold-line` | `#C4A87526` / `#C4A87559` | nuovo | Riempimento e bordo degli elementi selezionati |
| `--sage` | `#91B5A0` | approvato | Andamento positivo, conferma |
| `--ivory` | `#E8DFCD` | approvato | Testo |
| `--money` | `#F5F5F5` | approvato | Importi (bianchi) |
| `--muted` / `--faint` | `#A7A49F` / `#6F6C68` | approvato / nuovo | Testo secondario e terziario |
| `--warn` | `#D6B07A` | nuovo | Figure incomplete (caldo, non allarmante) |
| `--surface` / `--surface-raised` | bianco al 3% / 5% | nuovo | Riquadri piatti leggermente trasparenti; tasti |
| `--line` / `--divider` | bianco all'8% / 14% | nuovo / approvato | Bordi quasi impercettibili; separatori |
| Pesi | 200 importo principale · 300 importi e titoli · 400 testo · 500 pulsanti | approvati | Numeri sottili, mai grassetto |
| `--size-hero` | `clamp(32px, 9.2vw, 40px)` | nuovo | Patrimonio |
| `--size-entry` | `clamp(50px, 8.6vh, 66px)` | nuovo | Importo in registrazione |
| `--radius` / `--radius-key` | 16px / 14px | nuovo | Riquadri; tasti |
| `--fast` / `--base` | 140 ms / 220 ms, `cubic-bezier(.2,.7,.2,1)` | nuovo | Animazioni brevi; disattivate con riduzione del movimento |

Le altezze di Quick Entry seguono l'altezza dello schermo (`vh`), così tastierino, "Registra", "Ripeti ultima" e data stanno in una sola schermata anche in Safari su iPhone 13 (664 px utili, verificato).

## Componenti riutilizzabili

Presentazione in `src/ui/`, nessun accesso al motore:

| Componente | File | Descrizione |
|---|---|---|
| `glyph(name)` | `glyphs.js` | Set approvato più 25 glifi nuovi, stesso reticolo 24 px e tratto 1,45 |
| `MONOGRAM`, `brand()` | `glyphs.js`, `components.js` | Monogramma W e scritta WEALTH OS approvati |
| `money(minor)` | `components.js` | Importo bianco, sottile, cifre tabulari, euro dopo l'importo |
| `sparkline(series)` | `components.js` | Linea oro sottile con sfumatura leggera, da valori giornalieri verificati |
| `tile`, `listRow`, `sectionHeader` | `components.js` | Riquadri di Home ed elenco "Da verificare" |
| `unavailable` | `components.js` | N/D con motivo esplicito (D25) |
| `keypad`, `pill` | `components.js` | Tastierino e selettori a pillola |
| Texture | `components.css` (`.texture`) | Asset originale, solo nella parte superiore, con maschera verso l'ossidiana |
| Navigazione | `sheets.js` (`nav`) | Barra approvata: Home, Conti, Nuovo, Patrimonio, Altro |

Separazione: `src/app/data.js` (logica applicativa, motore e moduli sperimentali) · `src/ui/*` (presentazione) · `engine/` (invariato).

## Scelte da confermare

| Punto | Riferimento | Scelta | Motivo |
|---|---|---|---|
| Formato importi | "€ 487.320,00" | "16.808,94 €" | Coerenza con la schermata Conti approvata |
| Icona in alto a destra della Home | Calendario | Occhio (nasconde gli importi) | Nessuna funzione calendario esiste: non aggiungo funzioni solo perché disegnate |
| Tasto in basso a destra del tastierino | "+" | "00" | La somma di importi sarebbe una funzione nuova; la virgola decimale è stata aggiunta |
| Navigazione | Solo icone, ordine diverso | Barra approvata con etichette | Indicazione del mandato |
| Marcatore di qualità sulle figure verificate | Assente | Assente; segnalate solo stime, figure incomplete e N/D | D25: le figure verificabili restano disponibili senza rumore visivo |
| Selezione del conto o della carta | Non disegnata | Pillola sotto l'importo | Requisito del mandato |
| Texture | Pietra dorata | Onda dorata originale | Vincolo: solo asset del repository |

## Dati

- Patrimonio, liquidità, debiti e la linea dei 30 giorni sono letti dal libro contabile (valori giornalieri reali, non interpolati). Il gradino visibile nella linea è lo stipendio del 27.
- Entrate e uscite del mese sono registrate; con differenze aperte compare "Incompleto" con l'importo.
- Tasso di risparmio e Freedom Clock sono N/D con il motivo.

## Non ancora verificato

- Safari su iPhone. Le schermate vengono da Chromium con viewport iPhone 13.
- Contrasto e VoiceOver: etichette ARIA presenti, non provate con lettore di schermo.
