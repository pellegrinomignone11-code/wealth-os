# Collaudo fisico M7 · Checklist ed esiti

**Stato: NOT RUN.** Nessuna di queste prove è stata eseguita. Una riga vale solo se una persona l'ha fatta sul telefono indicato. Esiti ammessi: PASS / FAIL / BLOCKED; una riga vuota o NOT RUN mantiene il NO-GO.

| | iPhone recente | iPhone meno recente |
|---|---|---|
| Modello | | |
| Versione iOS | | |
| Build nel QA Center | | |
| Scrittura rigorosa dichiarata | | |
| Spazio libero all'inizio | | |
| Eseguito da, date | | |
| Report JSON (nome del file) | | |

## A · Installazione e aggiornamento

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
| M7-01 | Installare la build precedente | G4 | NOT RUN | NOT RUN | |
| M7-02 | Aggiornare alla build nuova senza perdere ciò che stai scrivendo (C03) | G4 | NOT RUN | NOT RUN | |
| M7-03 | Collaudo automatico completo | G7 | NOT RUN | NOT RUN | |

## B · Durabilità

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
| P01 | Venti conferme seguite da chiusura forzata o spegnimento | G2 | NOT RUN | NOT RUN | |
| C01 | Chiusura completa e riapertura | G7 | NOT RUN | NOT RUN | |
| C02 | Riapertura senza rete | G7 | NOT RUN | NOT RUN | |
| P05 | Riavvio del telefono | G7 | NOT RUN | NOT RUN | |
| P03 | Due schede di Safari sullo stesso libro | G7 | NOT RUN | NOT RUN | |

## C · Copie, spazio esaurito e recupero

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
| M7-04 | Copia fuori dal telefono e ripristino | G3 | NOT RUN | NOT RUN | |
| M7-05 | Copia cifrata | G3 | NOT RUN | NOT RUN | |
| P02 | Spazio esaurito | G7 | NOT RUN | NOT RUN | |

## D · Accessibilità

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
| M7-06 | VoiceOver · Home e barra in basso | G6 | NOT RUN | NOT RUN | |
| M7-07 | VoiceOver · Nuovo movimento | G6 | NOT RUN | NOT RUN | |
| M7-08 | VoiceOver · Movimenti | G6 | NOT RUN | NOT RUN | |
| M7-09 | VoiceOver · Conti e carte | G6 | NOT RUN | NOT RUN | |
| M7-10 | VoiceOver · Piano, Budget e Previsioni | G6 | NOT RUN | NOT RUN | |
| M7-11 | VoiceOver · Copia e ripristino | G6 | NOT RUN | NOT RUN | |
| M7-12 | VoiceOver · Importi nascosti | G6 | NOT RUN | NOT RUN | |
| M7-13 | Testo grande e movimento ridotto | G6 | NOT RUN | NOT RUN | |

## E · Prestazioni

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
| M7-14 | Uso con 10.000 movimenti | G5 | NOT RUN (facoltativa) | NOT RUN | |
| M7-15 | Verifica, copia e ripristino con 50.000 movimenti | G5 | NOT RUN (facoltativa) | NOT RUN | |

## F · Ritorno alla versione precedente e recupero

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
| M7-16 | Tornare alla build precedente e di nuovo alla nuova | G4 | NOT RUN | NOT RUN | |
| M7-17 | Recupero guidato con una copia arrivata da fuori | G3 | NOT RUN | NOT RUN | |

## Misure

Copia i valori dal registratore del QA Center. Soglie bloccanti sul telefono meno recente: nessun blocco oltre 2 secondi con 10.000 movimenti; verifica, copia e ripristino con 50.000 movimenti terminano; ogni attesa lunga mostra l'avanzamento. Gli obiettivi D149 si annotano ma non bloccano.

| Operazione | 10.000: tempo | 10.000: blocco | 50.000: tempo | 50.000: blocco | Obiettivo D149 |
|---|---|---|---|---|---|
| Avvio | | | | | 1,5 s |
| Conferma di una spesa | | | | | 0,3 s |
| Conferma con data passata | | | | | 0,3 s |
| Previsioni | | | | | 1 s |
| Copia verificata | | | | | misura |
| Anteprima del ripristino | | | | | misura |
| Preparazione del ripristino | | | | | misura |
| Attivazione e verifica | | | | | misura |

## P01 · Riepilogo

| | Recente | Meno recente |
|---|---|---|
| Conferme ritrovate su 20 | | |
| Di cui dopo un riavvio forzato | | |
| Conferme lette e poi perse | | |

## Riepilogo dei gate

| Gate | Condizione | Esito |
|---|---|---|
| G2 | P01 superata e scrittura rigorosa dichiarata dal browser; altrimenti quell'ambiente è escluso dalla beta | NOT RUN |
| G3 | M7-04, M7-05, M7-17 | NOT RUN |
| G4 | M7-01, M7-02, M7-16 | NOT RUN |
| G5 | M7-14, M7-15 sul meno recente | NOT RUN |
| G6 | Da M7-06 a M7-13 | NOT RUN |
| G7 | P02, P03, P05, C01, C02, C03 e M7-03 su entrambi | NOT RUN |

Firma: ______________________ Data: ______________

La firma attesta l'esecuzione, non la certificazione: quella spetta alla verifica indipendente consolidata.
