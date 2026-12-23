# Phase 06 · Perimetro implementato prima di M0

Le tre fonti in questa directory sono gli originali approvati dal Product Owner. D131–D140 sono registrate con i loro identificativi. Prima della registrazione è stato controllato il registro nel riferimento Phase 05. La nota di avvio precedente citava l'intervallo, ma non assegnava altri contenuti a questi identificativi.

## Contratti del prototipo

- Il motore puro riceve uno snapshot e un calendario esplicito, entrambi sintetici nel build QA. La foto iniziale è al 31 dicembre 2026. Cassa e debito variano in centesimi interi in base alle componenti degli eventi. Le riserve restano destinazioni della cassa. Il bridge verifica la quadratura del PN a ogni passaggio. Null indica un importo ignoto.
- L'orizzonte si chiude sul giorno civile corrispondente, limitato all'ultimo giorno di quel mese. I punti intermedi chiudono a fine mese. A parità di data le uscite precedono le entrate, salvo sequenza esplicita completa. Il grafico mostra i punti, mentre il rilievo dei deficit comprende l'apertura e i movimenti intermedi.
- Gli scenari in memoria confrontano Base e al massimo due varianti sullo stesso scope. Il prototipo usa un'identità sintetica. I dati del libro attivo non vengono acquisiti dal proiettore. Nessuna ipotesi è inviata al journal. La registrazione facoltativa D135 richiederà uno scope reale verificato, expectedVersion, idempotenza e prove canoniche di replay e backup. Evitare uno storage parallelo.
- La demo usa le rate didattiche approvate. Una variazione di tasso, un nuovo piano o il ricalcolo delle rate dopo un rimborso reale richiedono l'adapter Phase 05 consolidato. Nel ramo in memoria, il rimborso extra ipotetico ha data e capitale espliciti e lascia dichiarato il calendario didattico.
- Previsioni si apre da Piano, Patrimonio e Altro. Le dodici viste usano i componenti Signature esistenti. Il riferimento sintetico è esplicito su ogni schermata. D101 resta fuori.

## Matrice prima di M0

| Gruppo | Stato |
|---|---|
| F01, F06, F07, S01, G01–G03 | Asserzioni indipendenti in memoria sui dati approvati e sui casi avversi. |
| F02, F03, F04, F09, Q01 | Regole pure testate con input normalizzati espliciti. Deduplicazione C4, riserve sovrapposte, limiti dei tassi e fonti contabili reali restano da integrare. |
| F05, F08, S02 | L'adapter di finanziamenti e impegni dipende da M0. |
| S03, S04, Q02 | Confrontabilità e immutabilità in memoria testate. Scope del libro effettivo, salvataggio, replay e restore restano aperti. |
| Q03, U01, U02 | Verifiche Chromium di isolamento e navigazione. Il collaudo di Safari iOS, VoiceOver e iPhone fisico resta NOT RUN. |

## Istruzioni QA

Aprire soltanto una build `--phase06` su origine di test dedicata. Da Piano, Patrimonio o Altro aprire Previsioni. Controllare dapprima i valori del Base a 12 mesi, poi Scenari, Stress test, Obiettivo, Senza reddito e Indipendenza finanziaria. Provare cambio di orizzonte, retrocessione, privacy, tab e rotazione; riaprire offline dopo avere consentito l'installazione del service worker. Lo scenario in memoria si azzera dopo una riapertura completa. Verificare che il libro e i dati sintetici già registrati conservino gli stessi saldi e movimenti.

Il candidato integrato, la Draft PR e la CI sullo SHA remoto seguono il gate M0 e l'autorizzazione del PO. La certificazione spetta a un revisore indipendente.
