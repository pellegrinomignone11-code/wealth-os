# WEALTH OS — V5
## Phase 06 · Financial Forecast & Strategic Intelligence
### Progettazione consolidata · proposta 1.0 · 20 dicembre 2026

**Product First — Excellence Later.** Documento di progettazione da approvare, non certificazione né autorizzazione al rilascio. Le regole D131–D140 sono proposte di numerazione; verificare gli ID liberi prima di registrarle. Nessun codice applicativo modificato.

## 1. Visione

Wealth OS ha tre livelli distinti:
- **Patrimonio:** cosa possiedo e devo realmente (Phase 05).
- **Piano:** quanto posso utilizzare oggi senza compromettere impegni e riserve (Phase 04, Radar Phase 03).
- **Previsioni:** cosa potrebbe succedere nel tempo, sotto ipotesi dichiarate (Phase 06).

La nuova fase risponde a cinque domande: dove sarò tra 3/6/12/24/60 mesi? Quando potrei incontrare una carenza di liquidità? Cosa accade se modifico un'entrata, una spesa, un debito o un investimento? Quali obiettivi sono compatibili con le mie ipotesi? Quanto resiste il piano in condizioni avverse?

Il sistema non promette risultati, non propone operazioni automatiche e non modifica il libro durante una simulazione.

## 2. Baseline e governance

| Riferimento | Stato al 20/12/2026 |
|---|---|
| Phase 05, Draft PR #25, claude/phase05 | 3202dee5a2fc48512ee32093419f8e8f258f7232: SHA di lavoro, NON baseline funzionale consolidata |
| Phase 05, verifica indipendente | M1–M3 e C1/C2/C3/C5 PASS nel perimetro provato; F05-01/02 P1, F05-03/04 P2 aperti |
| Sviluppo Phase 06 | CONDITIONAL GO soltanto per lavoro isolato indipendente da rate, forecast e simulazioni; progettazione consentita |
| Phase 04 (D101) | 2bd8254c75c100aff9b87e85f9cf75c0005c4583: correzione consegnata, retest indipendente non documentato qui |
| Produzione | NO-GO: F003-1, Archive 2, strict durability, certificazione fisica definitiva e autorizzazione PO |

Fonti lette: Master Specification Phase 05, PHASE05-DECISIONS.md, P05-WEALTH.md, P05-CORE-CHANGES.md, certificazione indipendente Phase 05 e sonde allegate; tavole Signature QA delle Phase 04/05. Questa è una proposta di estensione delle decisioni esistenti, non una nuova interpretazione di D10, D77, D83, D87, D99–D102 e D103–D130.

**Gate M0:** prima di collegare la Phase 06 a rate/forecast/simulazioni, ottenere retest mirato indipendente F05-01–04 + caso nominale C4, registrare il nuovo SHA autorizzato. Il ramo di implementazione, proposto come `claude/phase06` o `codex/phase06`, deve avere una sola sessione scrivente alla volta. Se D101 ottiene conferma indipendente e autorizzazione del PO, integrare il delta tracciato; altrimenti non usarlo. Non ricostruire le milestone già approvate. Nessun merge in main, deploy o release; nessun dato reale.

## 3. Decisioni proposte per il PO

| ID proposto | Regola |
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

## 4. Milestone

### M1 — Financial Forecast (previsioni integrate)
Dashboard prospettica, 3–60 mesi: liquidità, patrimonio netto, debito e date critiche. Dettaglio Cash Flow mensile (entrate/uscite/trasferimenti), saldo per conto quando disponibile, grafico del patrimonio (componenti reali alla base, stimate dopo), debiti e capitale/interessi/costi. Vista calendario delle voci che determinano i valori, link alla fonte in sola lettura.

### M2 — Scenario Lab
Scenario Base derivato da input certificati e confermati. Duplica per creare scenari con ipotesi sovrapposte: variazioni di redditi e spese, versamenti a portafoglio o obiettivo, grande acquisto, rimborso extra, variazione tasso ammessa dal contratto. Editing in memoria, confronto di massimo tre scenari alla volta, stesso orizzonte e stesso snapshot. Reset e ricalcolo esplicito. Salvataggio facoltativo come modello non economico, non come nuove transazioni.

### M3 — Stress test
Configurazioni deterministiche, componibili: redditi ridotti/sospesi, spesa essenziale più alta, spesa inattesa una tantum, shock di tasso su finanziamenti variabili. Output: minimo di liquidità, primo deficit, massimo deficit, delta rispetto al base, fonti interessate. Un deficit non attiva fidi, vendite o nuovo debito automatico; mostra fabbisogno non coperto e segnala che l'evoluzione successiva è condizionata al finanziamento del deficit.

### M4 — Strategic Planning & Financial Independence
Pianificazione di obiettivo esistente (Phase 04): data target, contributi ipotetici, gap, effetto su disponibilità libera simulata. Un nuovo acquisto è solo un evento ipotetico; se bene o debito modellabile, distinguere cassa e variazione patrimoniale, altrimenti trattarlo come spesa con informazione esplicita. Autonomia senza reddito con spese, impegni, riserve da preservare e sospensione dei contributi volontari scelta dall'utente. Capitale obiettivo informativo separato dall'autonomia: solo con spesa annua e tasso di prelievo **scelto dall'utente**, nessun valore predefinito o garanzia. N/D se le ipotesi sono mancanti. Non duplicare la metrica Autonomia Phase 04: denominarla “Simulazione senza reddito”.

### M5 — Integrazione e consegna QA
12 viste logiche con navigazione progressiva; spiegazioni dei risultati; scope delle conferme di salvataggio scenari; isolamento build, DB, cache; test permanenti mirati, pacchetto riproducibile, retest indipendente, checklist iPhone. Un ciclo di implementazione, un candidato; nessuna autocertificazione.

## 5. Modello economico e formule

### 5.1 Snapshot e date
T = data economica di riferimento del libro (giorno di apertura della proiezione, fine giornata). Leggere un unico snapshot coerente identificato da bookId/generation/revision. Base effettiva al T: saldi per conto, PN, Debito, posizioni, rate, impegni, riserve, obiettivi, stato delle carte; qualità e copertura. Nessun saldo inventato. Eventi futuri in (T, H] ordinati per data civile (timezone del libro secondo convenzione esistente). Orizzonti interi di mesi di calendario con regola fine mese documentata e coerente. Scadenze maturate ancora insolute al T sono esposte come debiti/impegni esigibili all'apertura, non dimenticate e non ricontabilizzate come spese effettive. Orizzonte 0 restituisce snapshot senza eventi futuri.

### 5.2 Eventi prospettici
Evento ipotetico: id stabile fonte+scadenza+componente, data, tipo, delta per conto/attività/passività, importo in centesimi, stato qualità, fonte o ipotesi, eventuale scenario/versione. Gli eventi non sono eventi del ledger. Fonti certe disponibili: calendario Radar e finanziamenti consolidato Phase 05, addebiti carte, impegni non saldati, condizioni esplicite, obiettivi e riserve. Entrate e spese variabili: pattern confermato o input manuale con date/frequenza/inizio/fine. Consuntivi e stima D101 non si sommano agli impegni: la stima di Budget non è una fonte di eventi. Le spese variabili dichiarate sono al netto delle categorie/impegni già coperti, altrimenti show warning e richiedere chiarimento. Non trasformare saldo carta, plafond, fido o riserva in nuova liquidità. Le riserve sono destinazioni di saldi già esistenti.

| Evento | Cassa | Altre attività | Debito (positivo) | Effetto PN |
|---|---|---|---|---|
| Reddito ipotetico R | +R | 0 | 0 | +R |
| Spesa pagata S | −S | 0 | 0 | −S |
| Acquisto a credito S | 0 | 0 | +S | −S |
| Regolamento carta C | −C | 0 | −C | 0 |
| Rata P capitale, I interessi, F costi | −(P+I+F) | 0 | −P | −(I+F) |
| Erogazione D, costi F | +(D−F) | 0 | +D | −F |
| Investimento X, costi F | −(X+F) | +X | 0 | −F |
| Trasferimento tra conti | netto 0 | 0 | 0 | 0 |
| Rivalutazione ipotetica V | 0 | +V | 0 | +V |
| Accantonamento riserva / obiettivo | 0 | 0 | 0 | 0 |

Rispettare specificazioni e identità Phase 03/04/05; matrice come invariante prospettico, non nuovi kind. Nessuna doppia copertura di rate collegate C4; dopo estinzione non generare rate future fittizie, salvo obbligazioni effettive residue; capitale mai negativo. Carte: acquisto economico oggi, cassa al regolamento. Un forecast che usa l'addebito non sottrae nuovamente il costo cassa all'acquisto. Oneri non determinabili e quote ignote devono essere visibili come N/D/condizionate.

### 5.3 Traiettoria
Per ogni data d, a partire dagli importi effettivi:
- L(d) = L(d-1) + somma dei delta cassa del giorno; anche serie per conto, senza compensare automaticamente uno scoperto con altri conti.
- A(d) = somma delle attività proiettate al giorno d; D(d) = somma delle passività proiettate (positive).
- PN(d) = A(d) − D(d). Bridge PN = somma dei contributi economici dichiarati (redditi, consumi, interessi/costi, rivalutazioni ecc.). Cassa, PN e debito devono riconciliarsi al centesimo.
- L_free_sim(d) = L_accessibile_sim(d) − riserve da preservare(d) − impegni esigibili non già sottratti alla cassa. Applicare la stessa regola di allocazione Phase 04 (D99/D100) con eventuale copertura una sola volta; la linea è **simulata**, non Safe to Spend attuale.
- Primo deficit = prima data con saldo disponibile del conto o perimetro dichiarato sotto zero, dopo riserve protette se selezionate. Minimo = min su ogni data/evento rilevante, inclusa apertura; deficit max = max(0, −min). Per eventi nello stesso giorno senza ora nota usare precedenza prudenziale uscite prima di entrate salvo ordine contrattuale esplicito; distinguere minimo intragiornaliero prudenziale da saldo di fine giornata.
- Nessun arrotondamento cumulativo casuale: usare centesimi, regole D11 e arrotondare una volta dove richiesto; eventuali resti deterministici. Un conto negativo è un disavanzo ipotetico, non un finanziamento implicito. Non capitalizzare interessi su debito inventato.

### 5.4 Investimenti, tassi e qualità
Prezzi futuri non stimati automaticamente. Base a valore nominale noto mantenuto costante se l'utente accetta l'ipotesi “nessuna variazione di valore”; indicare data dell'osservazione. Valore non noto rimane N/D e non entra come zero in un PN certificabile. Scenari con variazione esplicita (opzionale): tasso per periodo dichiarato, no default rendimento; conversione annuale/mensile definita e testabile (proposta: tasso nominale annuo / 12 per periodicità mensile; etichettarlo, tassi negativi entro −100% per periodo). Costi noti una volta, nessuna fiscalità simulata non indicata. Ammortamenti e tassi usano la Phase 05 corretta, calendario effettivo e cap/floor; non prendere la rata n per il mese n. Se non determinabile, segnalarlo, senza inventare quota capitale.

Ogni valore ha qualità: reale al T, proiezione con ipotesi completa, proiezione parziale, N/D. Nessuna distribuzione probabilistica. Se un dato manca mostra parti note e causa della mancanza; nessuna cifra totale presentata come completa. Assunzioni di scenario sono modificabili e datate.

### 5.5 Obiettivi e autonomia strategica
Obiettivo: G = target; R0 = accantonato corrente (parte del saldo, non nuova ricchezza); R(d) = R0 + contributi simulati − utilizzi previsti; gap(d) = max(0,G−R(d)); prima data con R(d)≥G, se raggiungibile nell'orizzonte. L'accantonamento non cambia la cassa totale, riduce la cassa libera simulata. Non contare contributi incompatibili con i fondi: segnalarli come non sostenibili, non promettere target raggiunto.

Autonomia stress senza reddito: porre a zero soltanto le entrate selezionate, tenere impegni/spese/riserva da preservare, eventuale sospensione volontaria degli investimenti. Applicare il calendario. Mostrare mesi completi precedenti al primo deficit e data di deficit; N/D se insufficiente informazione. Se non raggiunto, “oltre orizzonte di X mesi”, non infinito.

Capitale obiettivo informativo opzionale K = E_annua / w, con E_annua e tasso di prelievo w>0 inseriti e confermati, perimetro e costi dichiarati; gap = max(0,K−capitale investibile selezionato). Non usare patrimonio immobiliare illiquido come capitale investibile automaticamente. Non proporre una percentuale “sicura”; nessuna probabilità di successo o raccomandazione. Non sostituisce la metrica patrimoniale o l'autonomia reale.

## 6. Dati, persistenza e protezioni

Proposta: engine/phase06/input.js (snapshot e normalizzazione), calendar.js (eventi), project.js (riduttore puro), scenarios.js (overlay e confronto), stress.js, goals.js, read.js (view-model), tests; app/src/p06/source.js, view.js, controller.js. Riutilizzare API Phase 03/04/05 consolidate, non replicarne i calcoli finanziari. Nessuna modifica al Core protetto senza autorizzazione specifica.

Scenario draft vive in memoria e non produce scritture; salvataggio esplicito, se approvato D135, come metadato p06-scenario (id, nome, versione, source scope, data, orizzonte, ipotesi, override), via contratto additivo/capability e transazione canonica. Non persistere proiezioni numeriche come fatti. Riutilizzare store esistenti se possibile; se incompatibile, chiedere autorizzazione. Salvataggio/rinomina/eliminazione: D83/D87, expectedVersion, idempotenza, replay deterministico; nessuna variazione del ledger finanziario. Un risultato aperto su revisione diversa è marcato “da aggiornare”; non ricalcolare invisibilmente e non trasferire scenari fra libri. Scenario salvato non è un ordine di investimento/pagamento. Export/restore conserva solo ipotesi e metadati; libri incompatibili rifiutati prima dello staging secondo regole esistenti.

Build --phase06 solo QA, nuova origine/DB/cache/percorso (proposti wealth-os-p06-qa e /wealth-os/app-p06-qa/); isolamento build normale e Phase 03–05, nessuna modifica a prod o libri QA precedenti. Nessuna condivisione di database tra build incompatibili.

## 7. Navigazione e Signature

Quarto accesso: D103 resta Piano | Patrimonio. Dentro entrambi, riga “Previsioni”; anche da Altro. Tocchi: Home → quarto accesso → Previsioni; tutte le viste principali accessibili da una dashboard, approfondimento come sheet/pagina. Nessun sesto tab.

12 viste (la tavola è dimostrativa, non un'app implementata):
1. Previsioni: orizzonte, saldo futuro scenario base, trend, PN/debito, stato.
2. Liquidità: flussi per mese, minimo e data critica.
3. Patrimonio futuro: linea reale/prospettica distinta, variazioni separate.
4. Debiti futuri: residuo e calendario rate, capitale/interessi.
5. Ipotesi: fonti, reddito, spese ordinarie, contributi, valori nominali, riserva.
6. Calendario: voci per giorno, dettaglio e causa.
7. Scenari: base e varianti, confronto tabellare su stesso orizzonte.
8. Scenario stress: interventi datati, saldi prima/dopo, nessun movimento registrato.
9. Stress test: minimo, fabbisogno e prima data critica.
10. Obiettivo: gap, data e accantonamenti.
11. Simulazione senza reddito: mesi completi e primo deficit.
12. Indipendenza finanziaria: capitale obiettivo informativo, input mancanti/N/D.

Stile: Obsidian Black, Champagne Gold, Manrope, superficie sobria, grafici leggibili (punti mensili a fine mese; data critica calcolata sui giorni, nessuna interpolazione presentata come saldo reale), importi grandi, label sintetiche, feedback su stime e N/D. Reale e simulato distinguibili con label (non solo colore). Nessuna riprogettazione di Home/Conti/Nuovo, nessun badge ornamentale. Target touch 44 pt, safe area, scroll senza sovrapposizioni, VoiceOver con valore e unità, mascheramento coerente anche nei grafici. La tavola usa dati sintetici e font/texture del QA Phase 05; non prova funzionale o dispositivo fisico.

## 8. Dataset sintetico dimostrativo (al 31/12/2026)

Cassa accessibile 12.000 € (di cui 3.000 € accantonati), investimenti 10.000 €, immobile 100.000 €, debito 60.000 €, PN 62.000 €. Dal gennaio 2027, reddito 2.600 € il giorno 5, spese variabili 1.400 € il giorno 8 (ipotesi non sovrapposta alle rate), rata 600 € il giorno 15 (split didattico 400 capitale e 200 interessi), investimento 300 € il giorno 20 (trasferimento di ricchezza, non consumo). Nessuna variazione prezzi, tasse o costi aggiuntivi nel demo. Rata split semplificato, non modello reale di un mutuo.

- Base: delta mensile cassa +300, investimenti +300, debito −400, PN +1.000. A 12 mesi: cassa 15.600, investimenti 13.600, debito 55.200, PN 74.000. Cassa minima 12.000 (all'apertura; calendario nominale). Nessun deficit nel perimetro del demo.
- Stress: reddito −500 per gennaio-marzo, spese +200/mese per 12 mesi. Cassa −400/mese nei primi tre, +100 nei nove successivi; cassa finale 11.700, PN 70.100. Minimo cassa di fine giornata **10.800 €**, primo verificato il 20 marzo (conto unico dimostrativo). Differenza finale −3.900. Nessun nuovo movimento reale.
- Obiettivo: riserva iniziale 3.000, target 6.000, contributo ipotetico 250/mese, fine mese. Copertura al dicembre 2027 6.000, cassa complessiva invariata, cassa libera finale (sola riserva) 9.600. Non sommare contributo all'investimento; è earmarking distinto.
- Senza reddito: sospesi reddito e investimento volontario, spese+rata 2.000/mese, protezione riserva 3.000. Mesi integri prima del deficit: gennaio-aprile, 4; primo deficit libero 8 maggio (saldo cassa 2.600, meno riserva 3.000 → −400), saldo libero a fine maggio −1.000 €, nessun prestito automatico. Display condizionato all'ipotesi.
- Indipendenza: N/D finché tasso volontario non definito. Nell'oracolo sintetico, E=18.000 e w=0,04 dati solo di prova producono K=450.000; non sono consigli o predefiniti.

## 9. Matrice di accettazione (da eseguire sul futuro candidato)

| ID | Scenario e atteso |
|---|---|
| P06-F01 | Orizzonte zero = saldi del T; 12 mesi demo: 15.600 cassa, 55.200 debito, 74.000 PN. Bridge +12.000. |
| P06-F02 | Pagamento 420=250+170: cassa −420, debito −250, PN −170, una volta in forecast. |
| P06-F03 | Carta: acquisto 100 → PN −100, cassa immutata; regolamento 100 → cassa −100, PN immutato. |
| P06-F04 | Due obbligazioni dal medesimo importo senza mapping non si fondono; mapping valido non nasconde residui; F05-01–02 e C4 corretti. |
| P06-F05 | Quattro rate trimestrali da 250: luglio/agosto una rata, residuo 750; maxi-rata 200+200 alla quarta data; estinzione e storno coerenti. |
| P06-F06 | Paga 300 da cassa100 il 2 e incassa 500 il 5: minimo −200 il 2, saldo 300 il 5; nessun “nessun deficit” basato solo su fine mese. |
| P06-F07 | Due conti: A −100, B +300; totale +200 non cancella il deficit di A, nessun giroconto automatico. |
| P06-F08 | Riserve multiple e coperture sovrapposte: regole D99/D100; nessuna entrata futura aumenta Safe to Spend attuale. |
| P06-F09 | Spesa variabile non duplicata con impegni; D101 non usato come input. Dato ignoto → N/D/condizionato con causa. |
| P06-S01 | Overlay stress demo: cassa 11.700 e PN 70.100; delta −3.900, minimo 10.800. Base invariato. |
| P06-S02 | Tasso stress con cap/floor; data di cambio effettiva; nessuna rata fuori orizzonte. |
| P06-S03 | Scenari con identiche ipotesi base danno risultati identici; confronto stessa revisione/orizzonte; niente scritture consultando. |
| P06-S04 | Scenario stale al cambio revisione/libro/generazione; rebind vietato; salvataggio unico idempotente se previsto. |
| P06-G01 | Obiettivo 3.000+250×12=6.000; PN/cassa totale non cambiano per accantonamento; cassa libera ridotta della sola quota. |
| P06-G02 | Scenario senza reddito demo: quattro mesi integri, primo deficit libero 8 maggio −400; non confondere autonomia Phase 04. |
| P06-G03 | Capitale obiettivo: input mancanti N/D; E=18.000, w=0,04 → 450.000; w=0/negativo rifiutato; nessun default. |
| P06-Q01 | Calendario scadenze trimestrali, anno bisestile, fine mese, inclusione confini, somme esatte e arrotondamenti deterministici. |
| P06-Q02 | Snapshot immutato prima/dopo 100 scenari; backup/replay e persistenza delle sole ipotesi se salvate. |
| P06-Q03 | Build normale e Phase 03–05 isolate; D83/D87, concorrenza per save; offline, ripristino, incompatibilità esplicita. |
| P06-U01 | 12 viste, accessi D138, mascheramento, grafici e font reali, nessuna modifica pixel alle viste protette. |
| P06-U02 | Browser dallo ZIP ufficiale su flusso base/stress/obiettivo, reload e offline; iPhone, Safari, VoiceOver dichiarati NOT RUN finché non fisicamente verificati. |

Unità e integrazione: oracolo indipendente dei delta in centesimi, calendario per date e confronto delle somme; casi avversi e generativi **mirati**, non ricertificazione generale. Baseline funzionale autorizzata, regressioni solo pertinenti, CI verde sul candidato, verifica byte-per-byte dello ZIP. Certificazione successiva da revisore diverso dall'autore delle modifiche.

## 10. Fuori perimetro
Monte Carlo, probabilità di successo, raccomandazioni personali, robo-advisor, operazioni automatiche, feed quotazioni, previsioni AI non verificabili, ottimizzazione fiscale, inflazione automatica, sincronizzazione bancaria, multiutente, nuova UI globale. Performance a 50.000 movimenti, polish generale e requisiti produttivi Phase 07 restano nell'Excellence Backlog o nei gate previsti. Non eliminare limitazioni note silenziosamente.

## 11. Decisione richiesta
Approvazione del perimetro e D131–D140 (in particolare navigazione, salvataggio opzionale dei soli metadati, orizzonte 60 mesi, capitale obiettivo solo con tasso scelto). Dopo approvazione, preparare mandato implementativo unico con SHA autorizzato al momento e regressioni pertinenti. Nel frattempo autorizzati soltanto progettazione e lavoro non dipendente dai finding F05. Nessun ricorso a Claude per preparare questa specifica.

