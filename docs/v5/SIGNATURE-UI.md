# Wealth OS Signature UI · Phase 02

Per le regole correnti su font, pesi e texture, consultare [Signature Collection](SIGNATURE-COLLECTION.md). Questo documento conserva lo standard della navigazione e il contesto della prima implementazione.

La schermata approvata dal Product Owner il giorno 11 dicembre 2026 governa la composizione. I concept precedenti guidano le funzioni che non compaiono nell’immagine ufficiale. L’implementazione risiede esclusivamente nella shell QA della Phase 02.

| Elemento | Contratto visivo |
|---|---|
| Colori | Obsidian Black `#080A0D`, Champagne Gold `#C4A875`, Ivory `#E8DFCD`, Sage `#91B5A0`. Gradiente della carta neutro o per tipo; superficie scura e bordo a bassa opacità. |
| Font | Manrope variabile locale, asse `wght` 200–800. Importi, saldi, movimenti e cifre carta peso 300; titoli e testo 400; azione principale 500. `tabular-nums lining-nums`, funzionalità OpenType `tnum` presente nel file. |
| Monogramma | `viewBox="0 0 100 90"`, `M8 16 L28 73 L50 31 L72 73 L92 16`, tratto champagne 3, riempimento assente. |
| Onde e carte | Linee decorative vettoriali con opacità contenuta, dietro le superfici. Tipo, identificativo parziale e relazione o importo realmente disponibile. |
| Navigazione | Un solo componente per Home, Conti, Nuovo, Patrimonio e Altro. Attiva champagne con `aria-current`, tasto Nuovo circolare, bordo superiore e safe area. Home e Patrimonio indicano che la vista Signature è futura. |
| Leggibilità | Titoli e messaggi espressi in linguaggio naturale. Pulsanti ordinari con area di almeno 44 px. Focus visibile, icone ornamentali escluse dall’albero accessibile, feedback con ruolo status e transizioni ridotte su richiesta del sistema. |

Il riepilogo Conti mostra il totale netto derivato e, quando esistono saldi positivi, una barra della loro distribuzione. Gli importi negativi restano visibili nel conto e nel totale; la barra descrive soltanto i saldi positivi. Conti attivi ordinati per saldo, archiviati in un’area espandibile; le carte sono raggruppate per tipo. Variazione mensile e indicatore notifiche vengono omessi in assenza di funzioni o dati corrispondenti. L’anteprima del riferimento usa operazioni sintetiche realmente registrate nel ledger isolato, con dati esemplificativi coerenti con il layout approvato. Le schermate operative non copiano gli importi dell’immagine.

Manrope proviene dalla directory `ofl/manrope` del repository Google Fonts. La licenza SIL OFL 1.1 originale è inclusa insieme al binario e i due file sono catalogati e verificati dal precache SHA-256. Nessuna richiesta a servizi di font durante l’uso. Il fallback soffre delle normali differenze di piattaforma; la shell funziona anche durante la sostituzione del font.

L’aggiornamento riutilizza lo stesso scope QA Phase 02, il nome del database e il flusso RC2. Il pacchetto contiene anche il worker di verifica asset e il manifest indipendente dalla produzione. L’attivazione controllata è verificata dal test con un cambio identificativo della cache. Gli strumenti di fixture, commit, backup, recupero e benchmark sono raggiungibili da Altro → Strumenti QA. Percorsi contabili, persistenza e produzione restano fuori dalla modifica estetica.
