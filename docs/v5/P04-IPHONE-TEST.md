# Phase 04 · Collaudo integrato su iPhone

Pacchetto: `Wealth-OS-Phase04-QA-<sha>.zip` (SHA-256 nel report di consegna). Dati solo sintetici: non inserire dati
finanziari reali. La build usa un'origine e un database propri (`wealth-os-p04-qa`), separati dalla produzione V4.2 e
dalla build Phase 03 QA. Esito di ogni passo: PASS / FAIL / BLOCKED, con screenshot in caso di FAIL.

## Installazione

1. Carica lo ZIP in un **nuovo** progetto Cloudflare Pages QA (procedura: `QA-CLOUDFLARE.md`, passi 1–4). Non usare il
   progetto della Phase 03 né domini di produzione.
2. In Safari apri `https://<progetto>.pages.dev/wealth-os/app-p04-qa/`. Controlla che l'intestazione QA indichi il commit
   del report e che il service worker sia attivo.
3. **Condividi → Aggiungi alla schermata Home**, poi apri dall'icona. Al primo avvio la build crea il libro dimostrativo
   con 140 giorni di movimenti e un piano sintetico (budget, fondo di emergenza, obiettivo «Vacanze 2027», riserva
   «Spese annuali», carta con chiusura 14 e addebito 15).

## Percorso di collaudo

| # | Passo | Risultato atteso |
| --- | --- | --- |
| I-01 | Home → riga «Disponibile oggi» | Si apre Piano; la cifra al giorno è la stessa della riga di Home |
| I-02 | Barra in basso, quarta voce | Etichetta «Piano»; Home, Conti e Quick Entry invariati |
| I-03 | Piano → Fine mese / Stipendio / 30 giorni | Cambiano la data finale, i giorni, il grafico e la cifra; il grafico non scende mai sotto zero senza un avviso di deficit |
| I-04 | Disponibilità libera | Liquidità netta − carte − impegni − riserve = cifra principale; «Nessun deficit previsto» o data e importo del deficit |
| I-05 | Disponibilità libera → Date delle carte di credito | Chiusura 14, addebito 15; un valore fuori 1–28 è rifiutato |
| I-06 | Budget → frecce del mese | Dicembre: «Ancora da spendere», speso su 1.700,00 €; mesi passati in sola lettura |
| I-07 | Budget → Carburante | Movimenti del mese, proposta spiegata con la mediana |
| I-08 | Budget → mese successivo → Imposta il budget → Usa tutte le proposte → Salva | «Budget di … salvato»; nulla cambia nei saldi |
| I-09 | Piano → Riserve → Fondo di emergenza | Anello «N mesi su 6 mesi»; 3 / 6 / 12 mesi cambiano obiettivo e mancante |
| I-10 | Fondo → Accantona un importo oltre il disponibile | Rifiutato con messaggio; poi 200,00 € accettati |
| I-11 | Piano → Obiettivi → Vacanze 2027 | Copertina, 450,00 € su 2.400,00 €, mancano, tempo rimasto, da accantonare al mese, data stimata |
| I-12 | Movimenti → una spesa → «Pagata con una riserva» → Spese annuali, 5,00 € | Collegata; il budget conta ancora la spesa per intero; la riserva scende di 5,00 € |
| I-13 | Piano → Autonomia | Mesi «se da oggi non avessi più entrate», autonomia dopo i prossimi 30 giorni, base dei mesi |
| I-14 | Piano → Posso permettermelo? → 350,00 €, Acquisti → Calcola | Simulazione: prima/dopo, disponibilità libera −350,00 €, «Nessun movimento registrato» |
| I-15 | Dopo I-14, Conti e Movimenti | Nessun nuovo movimento; patrimonio netto invariato |
| I-16 | Chiudi l'app dal selettore, riaprila | Budget, riserve, collegamenti e date delle carte salvati restano; Piano mostra le stesse cifre |
| I-17 | Modalità aereo, riapri l'app | Funziona offline; tutte le schermate di Piano si aprono |
| I-18 | Altro → Backup e ripristino: crea una copia, poi ripristinala nello stesso progetto QA | Le cifre del Piano dopo il ripristino coincidono con quelle prima |
| I-19 | Altro → QA Center → suite N-P04 e N-P04F | PASS sul dispositivo |
| I-20 | VoiceOver su Piano, Budget, Fondo | Cifre e barre lette con etichette comprensibili |

## Cosa segnalare

Ogni cifra che non torna con la composizione mostrata, una scrittura avvenuta senza conferma, un movimento creato da
una simulazione, un valore mostrato quando il dato non è disponibile (deve comparire N/D), testi tagliati o
sovrapposti, tempi di apertura percepibili. Allegare l’esportazione del QA Center.
