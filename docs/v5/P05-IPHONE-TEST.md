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
   metà di un appartamento, un'auto, un mutuo, un prestito, un leasing).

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
| I-23 | Altro → QA Center → N-P05, N-P05M | PASS sul dispositivo |
| I-24 | VoiceOver su Patrimonio, Portafoglio, Debito, Confronto | Selettore, righe e cifre con etichette comprensibili |
| I-25 | Zoom del testo al massimo, rotazione | Nessun testo tagliato o sovrapposto; tocchi ≥ 44 pt |

## Cosa segnalare

Una cifra che non torna con le sue componenti, un patrimonio diverso da Home, una scrittura senza conferma, un
movimento creato da una simulazione o da una consultazione, un valore inventato dove deve comparire N/D, una rata
contata due volte, importi visibili in modalità nascosta, tempi di apertura percepibili. Allegare l'esportazione del
QA Center.
