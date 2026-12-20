# WEALTH OS — V5
## Phase 06 · Registro delle decisioni approvate

**Approvazione del Product Owner: 21 dicembre 2026.** Il PO ha approvato la progettazione funzionale e grafica e le decisioni D131–D140. Il testo seguente riproduce le regole della sezione 3 della Master Specification del 20 dicembre senza cambiarne il contenuto. Le indicazioni “proposta” e “da approvare” della specifica sono superate da questa approvazione quanto al perimetro e alle decisioni. Verificare gli ID nel repository prima della registrazione definitiva; in caso di collisione preservare il contenuto e documentare il mapping.

| Decisione | Regola |
|---|---|
| D131 | Phase 06 separata dal presente contabile: ogni cifra futura è una proiezione condizionata. Nessuna entrata futura eleva la disponibilità spendibile di oggi. |
| D132 | Orizzonti 3, 6, 12, 24 e 60 mesi; vista mensile (saldi a fine mese), dettaglio giornaliero degli eventi e primo deficit alla data effettiva. Estensione ulteriore rinviata. |
| D133 | Il piano base nasce dall'ultimo snapshot verificato, da obbligazioni e condizioni note e da ipotesi esplicite; informazioni mancanti non diventano zero. Nessuna inferenza automatica da dati incompleti. |
| D134 | Un solo calendario scenariale, derivato dalle fonti certificate; rate, carte, riserve e impegni senza duplicazioni. L'identità delle obbligazioni è quella del dominio, non un match per descrizione/importo. |
| D135 | Scenari manuali, confrontabili alla stessa data e con stesse fonti/assunzioni iniziali; modifiche temporali specifiche, salvataggio facoltativo esplicito solo di metadati. Nessuna scrittura economica. |
| D136 | Stress deterministici: riduzione/interruzione reddito, aumento spese essenziali, imprevisto, variazione tassi nei limiti contrattuali; nessuna probabilità inventata. |
| D137 | Obiettivi e percorso strategico: simulare accantonamenti e acquisti futuri; autonomia senza reddito e capitale obiettivo opzionale, solo con costi e ipotesi consapevolmente indicati. Nessun consiglio di investimento o tasso di prelievo suggerito. |
| D138 | Navigazione: mantenere D103 (Piano/Patrimonio sul quarto accesso); Previsioni come voce interna raggiungibile da Piano, Patrimonio e Altro. Nessun sesto tab e nessuna modifica alle schermate Home/Conti/Nuovo certificate. |
| D139 | Importi in centesimi, quantità/tassi a precisione D11, arrotondamento esplicito; calcolo puro deterministico, offline; qualità dichiarata per ogni traiettoria. Scenario legato a libro, generazione, revisione e date. |
| D140 | Esporre i limiti, la fonte e la data delle ipotesi; verde/ambra/rosso solo per stato concreto, nessun rating opaco. Le funzioni di ottimizzazione, fiscalità avanzata, probabilistiche e feed live restano fuori perimetro. |

## Condizioni operative invariate

- Product First — Excellence Later.
- L’approvazione del progetto non equivale a certificazione funzionale o produttiva.
- Il gate M0 resta obbligatorio per l’integrazione delle funzionalità dipendenti da rate, forecast e simulazioni: retest indipendente F05-01–04 e C4 nominale, baseline autorizzata dal PO.
- Nel frattempo autorizzate le attività indipendenti, su branch e database QA isolati.
- D101 non alimenta il motore previsionale e non si integra autonomamente.
- Nessuna modifica al Core protetto senza autorizzazione specifica; nessun merge in main, deploy o release.
