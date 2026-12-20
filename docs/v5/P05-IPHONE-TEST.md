# Phase 05 · Collaudo integrato su iPhone

Pacchetto: `Wealth-OS-Phase05-QA-<sha7>.zip` (SHA-256 nel report di consegna). Solo dati sintetici: non inserire dati
finanziari reali. La build usa un'origine nuova e un database proprio (`wealth-os-p05-qa`), separati dalla produzione
V4.2 e dalle build QA Phase 03 e Phase 04. Esito di ogni passo: PASS / FAIL / BLOCKED, con screenshot per ogni FAIL.

## Installazione

1. Carica lo ZIP in un **nuovo** progetto Cloudflare Pages QA (procedura `QA-CLOUDFLARE.md`, passi 1–4). Non riusare i
   progetti Phase 03 o Phase 04 né domini di produzione.
2. In Safari apri `https://<progetto>.pages.dev/wealth-os/app-p05-qa/`. Controlla che l'intestazione QA indichi il
   commit del report e che il service worker sia attivo.
3. **Condividi → Aggiungi alla schermata Home**, apri dall'icona «WOS P05». Al primo avvio la build crea il libro
   dimostrativo (140 giorni di movimenti, il piano della Phase 04 e il patrimonio sintetico: 4 strumenti su un broker,
   metà di un appartamento, un'auto, un mutuo, un prestito, un leasing, e un aggregato storico «Investimenti (saldo
   storico)» di 5.000 € da scomporre, come in un libro proveniente da V4).

## Percorso

| # | Passo | Atteso |
| --- | --- | --- |
| I-01 | Barra in basso, quarto posto | Si apre «Piano» con il selettore Piano · Patrimonio in alto; cinque posti, Home, Conti, Nuovo e Altro invariati |
| I-02 | Selettore → Patrimonio; chiudi e riapri l'app | L'ultima selezione resta (etichetta del quarto posto «Patrimonio») |
| I-03 | Patrimonio | Patrimonio netto uguale a quello di Home; grafico reale; 1M · 3M · 6M · 1A · Tutto cambiano il periodo |
| I-04 | Evoluzione del patrimonio | Le voci sommate danno la variazione; giroconti e rimborsi del capitale non compaiono |
| I-05 | Storico | Valori di fine giornata; «Stimato» dove una valutazione era vecchia |
| I-06 | Portafoglio → ETF Azionario Mondo | 50 quote, costo, costo medio, latente, proventi, commissioni, risultato cumulato |
| I-07 | Compra o vendi → Vendita, 5 quote a 101,2, commissione 2 → Anteprima | Costo rilasciato 477,00, realizzato lordo +29,00, netto +27,00, patrimonio −2,00; cambiando un campo torna «Anteprima» |
| I-08 | Conferma vendita | «Vendita registrata»; 45 quote; Conti: il broker riceve 504,00 € |
| I-09 | Aggiorna prezzo con una data futura | Rifiutato; con la data di oggi: anteprima della variazione, poi conferma |
| I-10 | Allocazione | Pesi, target, scostamenti in punti, riequilibrio informativo |
| I-11 | Beni → Appartamento Via Verdi | Quota 50%, equity = valore − debito attribuito, LTV, valutazione con data |
| I-12 | Beni → Nuovo → Già posseduto, 25.000 €, 100% → Anteprima → Conferma | Patrimonio +25.000, liquidità invariata |
| I-13 | Debiti → Mutuo casa | Capitale residuo effettivo, rata 541,36 €, un pagamento «da verificare» |
| I-14 | Registra pagamento → Conferma | Uscita 541,36 €, il residuo scende della sola quota capitale; la stessa scadenza non si paga due volte |
| I-15 | Radar e Piano | La prossima rata compare una sola volta; toccandola nel Radar si apre il mutuo |
| I-16 | Simula rimborso extra 5.000 € | Prima/dopo, interessi stimati, disponibilità libera; «Nessun movimento registrato» |
| I-17 | Simulazioni → Confronta strategie, 10.000 €, 12 mesi, 4% | Quattro strategie con le stesse ipotesi, nessuna indicata come migliore |
| I-18 | Dopo I-16 e I-17: Conti e Movimenti | Nessun nuovo movimento |
| I-19 | Indicatori → ogni voce | Definizione, componenti, N/D dove mancano dati |
| I-20 | Home → occhio (nascondi importi) → Patrimonio | Importi, grafici e barre nascosti; VoiceOver non legge importi |
| I-21 | Modalità aereo, riapri | Tutto Patrimonio funziona offline |
| I-22 | Altro → Backup e ripristino: copia e ripristina nello stesso progetto | Patrimonio netto, posizioni e debiti identici dopo il ripristino |
| I-23 | Altro → QA Center → N-P05, N-P05M, N-P05C | PASS sul dispositivo |
| I-24 | VoiceOver su Patrimonio, Portafoglio, Debito, Confronto | Selettore, righe e cifre con etichette comprensibili |
| I-25 | Zoom del testo al massimo, rotazione | Nessun testo tagliato o sovrapposto; tocchi ≥ 44 pt |

## Estensione del Core C1–C5 (direttiva del 20/12/2026)

Annota il Patrimonio netto e la liquidità (Home) prima di ogni passo.

| # | Passo | Atteso |
| --- | --- | --- |
| C-01 | Portafoglio → «Aggregati da scomporre» → Investimenti (saldo storico) | Saldo 5.000,00 € |
| C-02 | Parte 1 «ETF Globale», ETF, 3.000, quantità 30; parte 2 «Azioni Italia», Azioni, 1.000, 50; Aggiungi parte: «Cripto», Crypto, 1.000, 0,02 → Anteprima | Totale 5.000,00 €, resta 0,00 €, patrimonio netto e liquidità invariati. Con 1.001 nella terza parte: «Le parti superano il saldo» |
| C-03 | Conferma scomposizione | Tre strumenti nuovi, l'aggregato sparisce; Patrimonio netto e liquidità identici a prima; costo di carico N/D (non inventato) |
| C-04 | ETF Azionario Mondo → tocca il primo «Acquisto» → quantità 42 → Anteprima | Quantità 52 (prima 50), valore di carico 5.262,40 € (prima 5.060,00 €). Senza motivo la conferma è rifiutata |
| C-05 | Motivo → Applica correzione | «Correzione registrata»; 52 quote; dal conto del broker escono solo 190,00 € (2 quote × 95); nello storico l'operazione originale resta, compensata |
| C-06 | Debiti → Nuovo → Prestito → Nuova erogazione: capitale 1.000, costi iniziali 10, rata 100, TAN 0, 10 rate, prima scadenza fra un mese | Anteprima: accredito 990,00 €, debito 1.000,00 €, costi 10,00 €, patrimonio netto −10,00 € |
| C-07 | Salva | «Erogazione registrata»; liquidità +990,00 €, patrimonio netto −10,00 €; nessuna entrata nei redditi (Evoluzione: Redditi invariati) |
| C-08 | Apri il prestito → Annulla erogazione → motivo → conferma | «Erogazione annullata»; liquidità e patrimonio netto come prima di C-06; il prestito resta «Annullato» nello storico |
| C-09 | Mutuo casa → Rate e piano → tocca il pagamento «Da verificare» | Si apre «Ripartisci» con il movimento selezionato; «Nuova uscita dal conto 0,00 €» |
| C-10 | Quota capitale 1 → Conferma | Rifiutato: il totale deve essere l'importo del movimento |
| C-11 | Ripristina la quota proposta → Conferma | «Movimento ripartito»; liquidità invariata; residuo del mutuo −quota capitale; il pagamento originale è «Ripartito» |
| C-12 | Prestito personale → Collega al Radar | Nessuna ricorrenza in uscita da scegliere oppure l'elenco: la ricorrenza va scelta, non viene proposta da sola |
| C-13 | Radar → Ricorrenze → Nuova: «Rata finanziaria», Prestito, importo = rata del prestito, prima scadenza = data proposta in C-12, Conto principale | Ricorrenza salvata. Piano → Disponibilità libera (giorni): la rata compare due volte (finanziamento e ricorrenza) |
| C-14 | Prestito personale → Collega al Radar → scegli «Rata finanziaria» → Collega | «Collegato alla ricorrenza: un solo impegno». Disponibilità libera: la rata compare una volta sola |
| C-15 | Registra pagamento | Le scadenze sono quelle della ricorrenza; Conferma → «Rata registrata»; la scadenza risulta pagata nel Radar; il residuo scende della sola quota capitale |
| C-16 | Altro → Backup e ripristino dopo C-01…C-15 | Dopo il ripristino: posizioni, prestito annullato, mutuo, collegamento e decisioni identici |

## Cosa segnalare

Una cifra che non torna con le sue componenti, un patrimonio diverso da Home, una scrittura senza conferma, un
movimento creato da una simulazione o da una consultazione, un valore inventato dove deve comparire N/D, una rata
contata due volte, importi visibili in modalità nascosta, tempi di apertura percepibili. Allegare l'esportazione del
QA Center.
