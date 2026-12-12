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
| Tasto in basso a destra del tastierino (approvato) | "+" | Cancella (⌫) | La somma di importi sarebbe una funzione nuova. Dal refinement il tasto "00" è sostituito da ⌫, che prima stava accanto all'importo: "00" si ottiene con due tocchi su 0 |
| Navigazione | Solo icone, ordine diverso | Barra approvata con etichette | Indicazione del mandato |
| Marcatore di qualità sulle figure verificate | Assente | Assente; segnalate solo stime, figure incomplete e N/D | D25: le figure verificabili restano disponibili senza rumore visivo |
| Selezione del conto o della carta | Non disegnata | Pillola sotto l'importo, affiancata alla data | Requisito del mandato |
| Texture | Pietra dorata | Onda dorata originale | Vincolo: solo asset del repository |

> Direzione estetica approvata il 12 dicembre 2026. Il Design System definitivo è in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md); i valori sotto descrivono il percorso.

## Entrate in Quick Entry (approvato dal Founder il 12 dicembre 2026)

- Selettore **Spesa · Entrata** al posto del titolo; Spesa preselezionata. Stesso foglio, stesso tastierino, stesso "Registra".
- Entrata: categorie Stipendio, Rimborso, Vendita, Altra entrata; "Provenienza" al posto dell'esercente; solo Conto principale e Contanti (niente carte); conferma "Entrata registrata" con importo "+" verde salvia.
- Suggerimenti, "Ripeti" e avviso di doppione separati per tipo. Un importo digitato resta se si cambia tipo.
- Motore invariato: l'entrata usa `money.record` con `type: "income"`, già supportato. Le categorie di entrata sono conti tecnici `income` creati dal prototipo in modo idempotente (anche nei libri salvati prima).
- È un'aggiunta funzionale del prototipo: il workflow resta soggetto alla revisione di Codex.

## Intervento finale (approvazione del 12 dicembre 2026)

- Tolto il titolo "Oggi": la data è l'intestazione della Home.
- Spaziature verticali ridotte (sezioni a 40 px). Titolo e contatore di "Da verificare" sono visibili sulla prima schermata, insieme alla prima riga.
- Riquadro della disponibilità prudenziale più basso (padding verticale 16 px).
- Texture della Home attenuata del 20% (opacità da .78 a .62).
- Preautorizzazione e verifica saldo: azioni subito dopo il testo, nessuno spazio vuoto in mezzo.
- Conferma di registrazione senza tempo di esecuzione e senza riferimento al libro contabile.
- Approvato il tasto cancella al posto di "00".

## Visual refinement (dicembre 2026)

Stessa identità (palette, Manrope, texture, monogramma), meno disordine. Confronto: `screens/signature/confronto-refinement.jpg`.

**Sistema**
- Spaziature solo da una scala 4/8: 4, 8, 12, 16, 24, 32, 48, 64. Margine laterale unico di 24 px, uguale anche nella navigazione e nei fogli.
- Scala tipografica con un ruolo per gradino: display 32–40 (200), importo in inserimento 48–64 (200), titolo 28 (300), cifra dominante 28 (300), cifra secondaria 20 (300), intestazione di sezione 17, corpo 15, etichetta 13, didascalia 12, data 11 maiuscoletto.
- Icone in due misure: 20 px nelle righe e nei valori, 24 px nelle azioni, nella navigazione e nel tastierino. Tratto unico 1,45.
- 48 px tra sezioni concettualmente diverse; dentro una sezione 8–24 px.

**Home**: quattro sezioni, ognuna con un solo elemento dominante.
- Patrimonio: invariato. Liquidità e Debiti diventano due colonne senza riquadri, separate da un filetto.
- Disponibilità prudenziale: l'unico contenitore della schermata. Formula, stima dopo gli abbinamenti, fido e credito carte restano dietro "Come è calcolata".
- Da verificare: righe con filetti, senza pannello. Ne mostra 2; "Mostra tutti (n)" apre le altre. Le scadenze mostrano la data come didascalia e l'importo a destra, come le altre righe.
- Mese: titolo con il nome del mese, entrate e uscite in due colonne, indicatori senza pannello; i motivi degli N/D sono dietro "Perché N/D".

**Navigazione**: cinque colonne uguali; ogni icona in uno slot di 24 px sulla stessa riga e ogni etichetta sulla stessa linea di base. Il disco dorato di "Nuovo" è disegnato dietro lo slot e non sposta l'etichetta.

**Quick Entry**
- Intestazione su una riga: chiudi, titolo, "Ripeti l'ultima spesa" (icona, prima era un pulsante in fondo).
- Esercente come riga con filetto, senza riquadro; categorie come icone piatte, riempita solo quella selezionata.
- Conto e data affiancati sotto l'importo (3:2, perché il conto mostra le ultime cifre della carta).
- Tastierino senza riquadri: 1–9, virgola, 0, ⌫. Il tocco dà un riscontro di sfondo.
- "Registra" in fondo, nella zona del pollice. Sta tutto in 664 px di altezza (iPhone 13 con barre di Safari): fondo del pulsante a 648 px.

**Schermate secondarie** (verifica saldo, preautorizzazione, scelte, conferma): usano gli stessi token. Le scelte sono righe con filetti e icona di categoria; i pulsanti stanno in fondo, nella zona del pollice. Nella scelta dell'esercente non si ripete più l'importo abituale. Confronto: `screens/signature/secondarie-refinement.jpg`.

**Contrasto**: il testo terziario passa da #6F6C68 a #8C8882 (5,5:1 su Obsidian, livello AA anche a 12 px).

**Funzioni e informazioni**: nessuna rimossa. Cambiano solo posizione o livello (dettagli espandibili). Le aree di tocco restano almeno 44 px.

**Effetto collaterale** (corretto nell'intervento finale): con più spazio tra le sezioni, "Da verificare" era sceso sotto la piega.

## Dati

- Patrimonio, liquidità, debiti e la linea dei 30 giorni sono letti dal libro contabile (valori giornalieri reali, non interpolati). Il gradino visibile nella linea è lo stipendio del 27.
- Entrate e uscite del mese sono registrate; con differenze aperte compare "Incompleto" con l'importo.
- Tasso di risparmio e Freedom Clock sono N/D con il motivo.

## Non ancora verificato

- Safari su iPhone. Le schermate vengono da Chromium con viewport iPhone 13.
- Contrasto e VoiceOver: etichette ARIA presenti, non provate con lettore di schermo.
