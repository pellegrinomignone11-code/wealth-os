# Wealth OS · Design System Signature

Stato: direzione estetica approvata dal Founder il 12 dicembre 2026 (Home, Quick Entry e schermate secondarie, PR #6), con le ultime due modifiche: navigazione solo icone e texture confinata all'angolo dell'intestazione. Il 13 dicembre 2026 (Signature Design Consolidation) il Founder ha confermato Home, Conti e Quick Entry come riferimento visivo ufficiale di tutta l'applicazione: questo documento è il riferimento permanente per le fasi future. Lo stesso giorno il Founder ha approvato le schermate secondarie (D54) e confermato il Design System Signature come riferimento permanente.
Questa approvazione è estetica: i workflow finanziari restano soggetti alle correzioni tecniche e alla revisione indipendente.

Fonte di verità del codice: `app/src/ui/tokens.css` (token) e `components.css` (componenti); per Conti e Carte, `engine/accounts/qa/qa.css` più le regole Compact Flat di `app/src/accounts/conti.js` (§ 11).
Le schermate approvate (Home, Quick Entry, Conti) restano invariate e sono protette da confronti al pixel; ogni altra schermata segue il § 12. Una nuova schermata o una deroga richiede l'approvazione del Founder.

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
- Importi: punto per le migliaia, virgola per i decimali, spazio e € dopo ("6.433,83 €"). Segno meno tipografico "−"; "+" solo dove una direzione va dichiarata (entrate nello storico, conferma di un'entrata). Mai "€ 6433,83".
- Date: "Oggi", "Ieri", "12 dic"; con l'anno solo se diverso dall'anno corrente ("12 dic 2025"); con l'ora: "14 dic, 10:30". In testa alla Home la data estesa in maiuscoletto. Mai date ISO in superficie (i campi data del sistema mostrano il formato del dispositivo).
- Percentuali: virgola decimale e simbolo attaccato ("6,1%").

## 10. Checklist per una nuova schermata

1. Margine laterale 24 px; spaziature solo dalla scala.
2. Un elemento dominante per sezione; al massimo un riquadro.
3. Tipografia solo dai token; icone solo 20 o 24 px.
4. Informazioni secondarie dietro un dettaglio espandibile, non eliminate.
5. Aree di tocco ≥ 44 px; etichette ARIA su pulsanti a sola icona.
6. Testo terziario `--faint` (mai più scuro).
7. Verifica a 390 × 664 (iPhone 13 con barre di Safari) e confronto prima/dopo per l'approvazione.
8. Rispetto delle regole permanenti del § 11.

## 11. Regole permanenti

Riferimento permanente per ogni schermata, nuova o esistente (Founder, Unified Foundation Final Refinement e Signature Design Consolidation). Ogni modifica a queste regole richiede l'approvazione del Founder.

| Regola | Come si applica |
|---|---|
| **Private banking, non gestionale** | Elegante, minimale, contemporaneo: un elemento dominante per sezione, molto nero, poche parole, niente decorazione che non porti informazione |
| **Manrope ovunque** | Unico carattere (Manrope Variable, incluso nell'app), anche in campi, menu e messaggi |
| **Gerarchia tipografica** | Titolo di schermata 28 px 300 · titolo di sezione 17 px 400 · testo 15 px · etichette 13 px `--muted` · didascalie 12 px `--faint` · cifra dominante 32–40 px 200 |
| **Importi bianchi e sottili** | `--money` #F5F5F5, pesi 200–300, cifre tabulari. Mai oro, mai grassetto, mai rosso |
| **Sfondo Obsidian** | `--obsidian` #080A0D su ogni schermata; la texture solo nell'angolo delle intestazioni (§ 6) |
| **Accenti Champagne discreti** | `--gold` #C4A875 per una sola cosa per sezione: icona, selezione o azione primaria. L'azione primaria è l'unico gradiente champagne della schermata |
| **Pannelli piatti** | Appena distinguibili dallo sfondo: `--surface` #FFFFFF08, bordo `--line`, raggio 16 px. Mai un pannello dentro un pannello; i moduli non sono pannelli (i campi bastano) |
| **Bordi quasi invisibili** | Solo `--line` #FFFFFF12 (filetti, pannelli, campi) e `--divider` #FFFFFF23 (navigazione, fogli). 1 px |
| **Icone minimali e uniformi** | Tratto 1,45, 20 px nelle righe, 24 px nelle intestazioni; chevron `--faint` per la navigazione |
| **Spaziature compatte** | Scala del § 3: 16 px tra sezioni di una schermata secondaria, 14 px tra campi, 8 px tra azioni |
| **Pulsanti leggeri** | Primaria: champagne, piena larghezza, 52 px. Le altre: trasparenti, filetto `--line`, testo avorio 400. Aree di tocco ≥ 44 px ovunque |
| **Navigazione senza etichette** | Cinque icone, nomi solo per l'accessibilità; disco champagne dietro "Nuovo" |
| **Nessuna ombra, nessun 3D** | Nessuna `box-shadow` o `text-shadow`, nessun rilievo, prospettiva o riflesso. Le carte di Conti restano superfici con texture piatta |
| **Formattazione uniforme** | Importi, date e percentuali come nel § 9, in ogni schermata e messaggio |

Nomi lunghi (D53): un nome di conto o carta si mostra per intero dove c'è spazio (elenchi, fogli di scelta: va a capo dentro lo schermo); nelle pillole resta su una riga con ellissi e il nome completo va nell'etichetta di accessibilità. Il layout non si sposta mai per la lunghezza di un nome.

## 12. Schermate secondarie (Signature Compact Flat Edition)

Dettagli, editor, storico, verifiche, carte, backup, fogli, messaggi e stati vuoti seguono Home, Conti e Quick Entry. Codice: `app/src/accounts/conti.js` (`COMPACT_FLAT`, valido su ogni schermata di Conti e Carte tranne quella approvata) e `app/src/ui/components.css`.

| Elemento | Regola |
|---|---|
| Struttura | Intestazione (monogramma · impostazioni) · titolo 28 px con l'azione di modifica in oro a destra (testo, senza riquadro) · sezioni |
| Figure | Riga chiave–valore: etichetta 13 px `--muted` a sinistra, valore a destra (importi `--money` 300), filetto tra le righe. La cifra principale della sezione 32–40 px 200 sotto il titolo della sezione |
| Navigazione verso altre schermate | Righe a piena larghezza, 52 px, testo avorio e chevron `--faint`, filetti; mai pulsanti sparsi |
| Azione primaria | Una per schermata: champagne, piena larghezza, 52 px, raggio 16, in fondo al modulo o sopra le righe di navigazione |
| Decisioni (conferma, annulla, lascia da verificare) | Impilate a piena larghezza: prima la conferma champagne, poi l'alternativa leggera, come nei fogli dell'app |
| Campi | 48 px, `--surface`, filetto `--line`, raggio 12; fuoco `--gold-line`; menu con chevron proprio; importo digitato 32 px 200 bianco; etichetta 13 px `--muted` sopra |
| Storico | Righe come la Home: cosa (15 px) e "quando · nota" (12 px `--faint`) a sinistra, importo firmato a destra, chevron che ruota; le azioni (rimborso, annullamento) si aprono sotto la riga |
| Messaggi | Una riga quieta in un pannello piatto con un punto: `--sage` per un esito, `--warn` per un problema da correggere. Nessun rosso |
| Stati vuoti | Una frase sobria nella sezione ("Nessun conto aggiunto.", "Nessun movimento per questo conto."); per una schermata intera, pannello piatto centrato con icona 32 px champagne, titolo 17 px e didascalia |
| Fogli e menu di scelta | Pannello dal basso (§ 7), righe con icona 20 · testo su due livelli · spunta champagne |
| Conferme | Segno di spunta, "Registrata", importo grande sottile, dettaglio in una riga; Annulla leggero e Fatto champagne affiancati (approvato) |

Verifica automatica (`app/design.test.mjs`), su ogni schermata implementata, anche con un libro vuoto:

- carattere Manrope;
- nessuna ombra;
- colori del testo solo della tavolozza;
- importi, date e percentuali nel formato del § 9;
- aree di tocco ≥ 44 px.

L'unica eccezione approvata sono le voci da 40 px del selettore Spesa · Entrata, dentro un controllo da 44 px. I confronti al pixel (`app/visual.test.mjs`, `app/conti.test.mjs`) proteggono le schermate approvate.

## 13. Signature Editorial (direzione approvata il 16/12/2026)

Il Founder ha approvato una direzione estetica per le schermate secondarie: un'evoluzione del Design System Signature, non una sua sostituzione. Le immagini di riferimento sono una guida estetica, non una specifica pixel-perfect; dati, grafici e marchi dimostrativi non sono specifiche contabili. Le immagini non sono nel repository perché contengono marchi di terzi.

Home, Conti e Quick Entry restano invariati e protetti dai confronti al pixel. Le regole dei §§ 1–12 restano valide; questa sezione le precisa per le schermate secondarie.

### 13.1 Principi

| Principio | Come si applica |
|---|---|
| Numeri protagonisti | Ogni schermata ha una cifra dominante (40–48 px, 200, `--money`); le cifre di supporto 24–28 px 200 in una riga a due colonne separata da un filetto verticale |
| Gerarchia | Titolo dell'intestazione centrato · cifra dominante · contesto in una riga 13 px · sezioni con titolo 17 px e contatore in un disco champagne piccolo |
| Meno contenitori | Nessun riquadro attorno a cifre e grafici; righe con filetti. Un pannello solo per un messaggio o per una scelta (fogli) |
| Grafici minimali | Linea sottile champagne, area sfumata quasi trasparente, tratto punteggiato per la parte stimata con etichetta «Stima»; nessuna griglia, nessun asse se non indispensabile. Solo dati reali del libro |
| Icone | Tratto sottile uniforme dell'insieme `glyphs.js`; mai loghi o marchi di esercenti |
| Oro con moderazione | Selezione corrente, azione primaria, contatore, un'icona per sezione |
| Progressività | La panoramica mostra l'essenziale; calendario, abbonamenti, suggerimenti, promemoria e storico sono righe che aprono la loro schermata |
| Una sola azione primaria | Champagne a piena larghezza; le alternative sono riquadri leggeri affiancati (icona + etichetta, filetto `--line`) o righe |
| Stati come etichette | Pillola piccola con punto o bordo: Registrato `--sage`, Previsto avorio, Da verificare champagne, Saltato `--faint`; legenda disponibile nel calendario |
| Navigazione | Barra inferiore invariata; il contenuto termina sopra la barra (spazio inferiore ≥ altezza della barra + area sicura), nessuna sovrapposizione |

### 13.2 Applicazione per schermata (prossimo ciclo, insieme a M5 e alle attività P03-T1–T4)

| Schermata | Struttura |
|---|---|
| Financial Radar | Selettore 7 / 30 / 90 · «Saldo previsto» dominante con variazione rispetto a oggi · grafico del saldo previsto (reale fino a oggi, stimato dopo) · disponibilità effettiva e «fino all'entrata» affiancate · «Prossime scadenze» (3 righe) · righe Calendario, Abbonamenti, Suggerimenti, Promemoria con contatore |
| Calendario | Mese con frecce, griglia dei giorni con punto sotto i giorni con scadenze, oggi in un disco champagne · elenco del giorno scelto o del periodo · stati come etichette · legenda |
| Dettaglio scadenza | Icona e nome · tipo e stato · importo dominante · righe Data, Ricorrenza, Categoria, Conto / Carta · Associa, Rinvia, Salta affiancati · «Registra pagamento» primaria con la spiegazione sotto |
| Abbonamenti | Costo annuale dominante e costo mensile · variazioni osservate · schede Attivi / Sospesi / Terminati con contatore · righe con prossimo pagamento · storico importi per abbonamento |
| Ricorrenze | Come Abbonamenti, raggruppate per tipo; editor con i campi del § 12 |
| Suggerimenti | Messaggio di sintesi con il numero trovato e la regola usata · righe spiegate · «Vedi proposte» primaria e «Ignora tutte» leggera |
| Smart Import | Pannello file con icona di caricamento · elenco delle garanzie (formati, mappatura, anteprima, atomicità fino a 1.000 righe) · riga «Storico importazioni» |
| Anteprima importazione | Entrate, Uscite, Effetto previsto · contatori Nuovi / Associati / Duplicati / Errori con icona · schede di filtro · righe con casella di selezione · «Importa N righe» primaria |
| Storico importazioni | Una voce per importazione con data, conto e contatori; stato e annullamento nel dettaglio |
| Movimenti e dettagli | Stessa gerarchia: cifra dominante del mese, contatori, righe; dettaglio con cifra dominante, righe chiave–valore, azioni leggere affiancate, una primaria |

### 13.3 Vincoli

- Tutte le funzioni, le protezioni finanziarie (D68, CAS, conferme esplicite, stati onesti, N/D) e l'accessibilità (etichette, aree di tocco ≥ 44 px, contrasto, ordine di lettura) restano.
- Le verifiche del § 12 (`design.test.mjs`) si estendono alle nuove schermate; si aggiunge il controllo che nessun contenuto finisca sotto la barra di navigazione.
- Nessun ciclo dedicato solo alla grafica: l'evoluzione accompagna lo sviluppo funzionale.
- Consegna con screenshot delle schermate effettivamente implementate.
