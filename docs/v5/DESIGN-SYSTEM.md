# Wealth OS · Design System Signature

Stato: direzione estetica approvata dal Founder il 12 dicembre 2026 (Home, Quick Entry e schermate secondarie, PR #6), con le ultime due modifiche: navigazione solo icone e texture confinata all'angolo dell'intestazione.
Questa approvazione è estetica: i workflow finanziari restano soggetti alle correzioni tecniche e alla revisione indipendente.

Fonte di verità del codice: `app/src/ui/tokens.css` (token) e `components.css` (componenti); per Conti e Carte, `engine/accounts/qa/qa.css` più le regole Compact Flat di `app/src/accounts/conti.js` (§ 11).
La schermata Conti approvata resta invariata; questo documento non la modifica. Estendere il sistema ad altre schermate richiede l'approvazione del Product Owner, schermata per schermata.

## 1. Principi

1. **Un elemento dominante per sezione.** Una sola cifra o azione guida l'occhio; il resto è secondario.
2. **Pochi contenitori.** Un riquadro solo dove dà significato (in Home: la disponibilità prudenziale). Altrove filetti da 1 px.
3. **Separazione per spazio, non per scatole.** 40 px tra sezioni diverse; 8–24 px dentro una sezione.
4. **Compattezza non è affollamento.** Le informazioni secondarie restano disponibili dietro un dettaglio espandibile, mai rimosse.
5. **Oro con parsimonia.** Al massimo un accento oro per sezione: icona, cifra o azione primaria.
6. **Numeri sottili e bianchi.** Gli importi usano Manrope 200–300, cifre tabulari, euro dopo l'importo ("16.808,94 €").
7. **Superfici piatte.** Nessuna ombra; gradiente solo nel riquadro dominante e nel pulsante primario.
8. **Onestà dei dati.** Le figure stimate, incomplete o N/D sono dichiarate; le figure verificate non portano marcatori.

## 2. Colore

| Token | Valore | Uso |
|---|---|---|
| `--obsidian` | #080A0D | Sfondo di tutte le schermate |
| `--gold` | #C4A875 | Accento: icone, selezione, azione primaria, schede attive |
| `--gold-soft` | #C4A8751F | Riempimento dell'elemento selezionato |
| `--gold-line` | #C4A8754D | Bordo dell'elemento selezionato e del riquadro dominante |
| `--sage` | #91B5A0 | Andamento positivo, entrate |
| `--ivory` | #E8DFCD | Testo primario |
| `--money` | #F5F5F5 | Importi |
| `--muted` | #A7A49F | Etichette, testo secondario |
| `--faint` | #8C8882 | Didascalie e testo terziario (5,5:1 su Obsidian, AA a 12 px) |
| `--warn` | #D6B07A | Figure incomplete, avvisi |
| `--line` | #FFFFFF12 | Filetti |
| `--divider` | #FFFFFF23 | Bordo superiore della navigazione e dei fogli |
| `--surface` | #FFFFFF08 | Riscontro al tocco, campi di testo |

Il rosso non fa parte del sistema: un valore negativo si esprime con il segno "−" e il testo, non con il colore.

## 3. Spaziatura

Scala unica, solo multipli di 4 e 8:

| Token | px | Uso tipico |
|---|---|---|
| `--s1` | 4 | Etichetta → valore |
| `--s2` | 8 | Elementi della stessa riga, pillole affiancate |
| `--s3` | 12 | Icona → testo, padding verticale delle righe |
| `--s4` | 16 | Gruppi dentro una sezione, padding verticale del riquadro dominante |
| `--s5` | 24 | **Margine laterale** (`--gutter`), padding orizzontale del riquadro dominante |
| `--s6` | 32 | Blocchi ampi dentro un foglio |
| `--section` | 40 | Tra sezioni concettualmente diverse |
| `--s7` | 48 | Altezza dell'intestazione e dei campi |
| `--s8` | 64 | Altezza minima di una riga a due livelli, grafici compatti |

Regole: un solo margine laterale (24 px) in schermate, fogli e navigazione. Nessun valore fuori scala nei componenti.

## 4. Tipografia

Solo Manrope variabile (asset del repository, licenza OFL). Un ruolo per gradino:

| Token | Dimensione | Peso | Uso |
|---|---|---|---|
| `--t-display` | 32–40 px | 200 | Patrimonio netto |
| `--t-entry` | 48–64 px | 200 | Importo in inserimento e importo principale dei fogli |
| `--t-title` | 28 px | 300 | Titolo di una schermata senza data (es. Altro) |
| `--t-dominant` | 28 px | 300 | Cifra dominante di una sezione |
| `--t-value` | 20 px | 300 | Cifre secondarie, nome dell'esercente |
| `--t-heading` | 17 px | 400 | Titolo di sezione, titolo dei fogli |
| `--t-body` | 15 px | 400 | Righe, testo |
| `--t-label` | 13 px | 400 | Etichette (`--muted`) |
| `--t-caption` | 12 px | 400 | Didascalie e motivi (`--faint`) |
| `--t-eyebrow` | 11 px | 500, maiuscolo, spaziatura .14em | Data in testa alla Home |

Le cifre usano `tabular-nums lining-nums`. In Home la data è l'intestazione principale (`h1`): nessun titolo "Oggi".

## 5. Icone

- Set approvato in `src/ui/glyphs.js`, tratto unico 1,45, estremità arrotondate, viewBox 24.
- **Due sole misure**: 20 px (righe, valori, pillole, pulsanti testuali) e 24 px (azioni dell'intestazione, navigazione, tastierino, categorie).
- Colore: `accent` (oro) per l'icona che identifica una riga; `quiet` (`--faint`) per chevron e frecce; altrimenti il colore del testo.

## 6. Forme, tocco, movimento

- Raggi: 16 px per riquadri e pulsanti larghi, 12 px per pillole, campi, tasti e categorie; 24 px per l'angolo superiore dei fogli.
- Area di tocco minima 44 × 44 px (`--target`). Righe a due livelli: 64 px.
- Movimento: 140 ms (riscontri), 220 ms (fogli, dettagli). Curva `cubic-bezier(.2,.7,.2,1)`. Rispetto di "riduci movimento".
- Texture: onda dorata del repository. In Home è confinata all'angolo superiore destro dell'intestazione (64% della larghezza, 96 px di altezza), con sfumatura radiale verso il nero; finisce prima del grafico del patrimonio e non lo tocca. Nei fogli: solo in alto, opacità .40. Mai come sfondo di contenuti.

## 7. Componenti

| Componente | Classe | Regole |
|---|---|---|
| Intestazione Home | `.masthead` | Monogramma + "WEALTH OS" a sinistra, azione a destra (occhio: nasconde gli importi) |
| Intestazione foglio | `.sheet-head` | Griglia 44 · titolo centrato · 44. Sinistra: chiudi (freccia giù). Destra: un'azione o vuoto |
| Selettore a due voci | `.mode` | Al posto del titolo quando il foglio ha due modalità (Quick Entry: Spesa · Entrata). Bordo `--line`, voci da 40 px, voce attiva `--gold-soft` e testo oro; `role=radiogroup` |
| Cifra principale | `.display` + `.trend` | Etichetta, importo, variazione in `--sage` se positiva; grafico a destra |
| Coppia di figure | `.pair` / `.figure` | Due colonne uguali, filetto verticale, icona 20 px allineata all'etichetta |
| Riquadro dominante | `.dominant` | Uno per schermata al massimo. Etichetta con icona 24, cifra `--t-dominant`, dettaglio espandibile |
| Dettaglio espandibile | `.disclosure` + `.details` | Testo `--t-label` con chevron che ruota; `aria-expanded` obbligatorio |
| Titolo di sezione | `.section-head` | Titolo `--t-heading` a sinistra; a destra contatore oro o stato (`.flag`) |
| Riga | `.row` | Griglia: icona 20 · testo su due livelli · valore · chevron. Solo filetti, nessun pannello. Senza azione: niente chevron |
| Elenco lungo | `.rows` + disclosure | Mostra 2 elementi, poi "Mostra tutti (n)" |
| Flussi del mese | `.flows` + `.meter` | Due colonne, barra 4 px: entrate `--sage`, uscite `--gold` |
| Indicatore | `.stat` | Icona, etichetta, valore; "N/D" con motivo dietro "Perché N/D" |
| Pillola | `.pill` | Icona · etichetta · chevron, bordo `--line`. Affiancate in griglia; testo troncato con ellissi |
| Categorie | `.categories` / `.category` | 5 colonne di icone piatte 24 px; solo la selezionata ha `--gold-soft` e `--gold-line` |
| Importo in inserimento | `.entry` | Centrato, `--t-entry`, euro a .7em, cursore oro |
| Tastierino | `.keypad` / `.key` | 3 × 4 senza riquadri: 1–9, virgola, 0, cancella (icona 24). Riscontro di sfondo al tocco |
| Azione primaria | `.primary` | Larghezza piena, 52 px, gradiente oro, testo Obsidian 600. In Quick Entry in fondo (zona del pollice); nei fogli subito dopo il contenuto |
| Azione secondaria | `.secondary` | Come la primaria, ma solo bordo `--line` |
| Azione testuale | `.text-button` | Testo `--muted`, 44 px |
| Foglio di scelta | `.picker` / `.option` | Pannello dal basso, righe con filetti: icona 20 · testo · spunta oro sulla scelta attiva |
| Avviso | `.warning` | Testo `--warn` su fondo tenue, icona 20 |
| Navigazione | `.signature-nav` | Barra approvata: Home, Conti, Nuovo, Patrimonio, Altro. **Solo icone**, senza etichette visibili; i nomi restano per l'accessibilità (testo nascosto visivamente, `aria-label` su Nuovo). Cinque colonne uguali, aree di tocco 56 px, icone 24 centrate sulla stessa riga; disco oro di 44 px dietro l'icona di "Nuovo"; scheda attiva in oro |

## 8. Struttura delle schermate

- **Home**: data · patrimonio · liquidità e debiti · disponibilità prudenziale · da verificare · mese. Sulla prima schermata (iPhone 13, 664 px utili) devono vedersi almeno il titolo e il contatore di "Da verificare".
- **Quick Entry**: intestazione (chiudi · Spesa/Entrata · ripeti) · esercente o provenienza · categorie · importo · conto e data · tastierino · Registra. Tutto entro 664 px, senza scorrere. In modalità Entrata cambiano solo i contenuti: categorie di entrata (4 colonne), solo conti (niente carte), conferma con importo "+" in `--sage`.
- **Fogli di verifica** (saldo, preautorizzazione): intestazione · importo · spiegazione · azioni subito sotto, senza spazio vuoto in mezzo.
- **Conferma**: segno di spunta, "Registrata", importo, esercente · categoria · conto, Annulla e Fatto. Nessun tempo di esecuzione né riferimenti tecnici.

## 9. Testi

- Italiano semplice, frasi brevi, nessun gergo contabile in superficie ("libro contabile", "evento", "comando" non compaiono nell'interfaccia).
- Importi: punto per le migliaia, virgola per i decimali, spazio e € dopo.
- Date: "12 dic", "Oggi", "Ieri"; in testa alla Home la data estesa in maiuscoletto.

## 10. Checklist per una nuova schermata

1. Margine laterale 24 px; spaziature solo dalla scala.
2. Un elemento dominante per sezione; al massimo un riquadro.
3. Tipografia solo dai token; icone solo 20 o 24 px.
4. Informazioni secondarie dietro un dettaglio espandibile, non eliminate.
5. Aree di tocco ≥ 44 px; etichette ARIA su pulsanti a sola icona.
6. Testo terziario `--faint` (mai più scuro).
7. Verifica a 390 × 664 (iPhone 13 con barre di Safari) e confronto prima/dopo per l'approvazione.
8. Rispetto delle regole permanenti del § 11.

## 11. Regole permanenti · Signature Compact Flat Edition

Riferimento permanente per ogni schermata, nuova o esistente, dell'app unificata (Founder, Unified Foundation Final Refinement). L'approvazione estetica delle schermate secondarie così realizzate resta in sospeso fino alla verifica visiva (D54): le regole sono fisse, il loro esito sulle singole schermate va ancora approvato.

| Regola | Come si applica |
|---|---|
| **Manrope** | Unico carattere (Manrope Variable, incluso nell'app). Niente caratteri di sistema per testo o importi |
| **Importi bianchi e sottili** | `--money` #F5F5F5, pesi 200–300, cifre tabulari. Mai oro, mai grassetto, mai rosso |
| **Pannelli piatti** | Nessun pannello sopra un pannello. Le schermate secondarie (dettagli, editor, storico, backup) separano le sezioni con un filetto, senza sfondi a riquadro. Un solo riquadro dominante dove dà significato (Home: disponibilità prudenziale; Conti: le carte) |
| **Bordi quasi invisibili** | Filetti e bordi solo `--line` (#FFFFFF12) o `--divider` (#FFFFFF23) per navigazione e fogli. Spessore 1 px |
| **Spaziature compatte** | Scala del § 3; nelle schermate secondarie sezioni a 12 px di respiro, campi a 8 px, titolo 25 px. Compattezza senza togliere informazioni |
| **Accenti champagne** | `--gold` #C4A875 per una sola cosa per sezione: icona, selezione o azione primaria. Il pulsante primario resta l'unico gradiente champagne |
| **Navigazione senza etichette** | Cinque icone (Home, Conti, Nuovo, Patrimonio, Altro), nomi solo per l'accessibilità; disco champagne dietro "Nuovo" |
| **Niente ombre pesanti, niente 3D** | Nessuna `box-shadow` decorativa, nessun rilievo, prospettiva o riflesso. Le carte di Conti restano superfici con texture piatta |

Nomi lunghi (D53): un nome di conto o carta si mostra sempre per intero dove c'è spazio (elenchi, fogli di scelta: va a capo dentro lo schermo); nelle pillole resta su una riga con ellissi e il nome completo va nell'etichetta di accessibilità. Il layout non si sposta mai per la lunghezza di un nome.

Ogni modifica a queste regole richiede l'approvazione del Founder. I confronti visivi deterministici (`app/visual.test.mjs`, `app/conti.test.mjs`) proteggono le schermate già approvate.
