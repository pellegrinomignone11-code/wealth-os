# Phase 04 — Financial Planning & Decision Intelligence · decisioni

Riferimento funzionale permanente: documento progettuale definitivo «Wealth OS — Phase 04: Financial Planning &
Decision Intelligence» (approvato dal PO il 18/12/2026, undici schermate, milestone M0–M4). Contratti e formule:
`P04-PLANNING.md`. Direttiva permanente: **Product First — Excellence Later**; correttezza finanziaria, integrità,
sicurezza e protezione dei dati restano inderogabili.

## Decisioni del Product Owner (18/12/2026, definitive)

| ID | Decisione | Applicazione |
| --- | --- | --- |
| D-01 | Phase 04 dedicata alla Pianificazione | Perimetro M1 Smart Budget, M2 Goals & Reserves, M3 Safe to Spend e Autonomia, M4 Posso permettermelo?, F-6 |
| D-02 | Budget rinnovato ogni mese, senza riporto | Il residuo non passa al mese dopo; storico consultabile; proposta di destinare il risparmio del mese concluso e confermato a un obiettivo, solo con conferma esplicita (comando con id `p04-saving-AAAA-MM`, idempotente) |
| D-03 | Spese finanziate da riserva partecipano integralmente | Contano per intero in budget, Analisi e CSV; la copertura è mostrata a parte e non riduce la disponibilità libera |
| D-04 | Riserve sulla liquidità complessiva ammissibile | Solo conti monetari con accesso «available»; fidi, credito delle carte, investimenti e conti «restricted» esclusi; conti di accesso ignoto non contati (stima) |
| R-01 | Quarto posto della barra = «Piano» | La barra resta di cinque voci; il segnaposto Patrimonio diventa Piano nella build Phase 04 QA; Patrimonio sarà collocato nella Phase 05 |
| R-02 | Soglie iniziali (registro D75) | Vicino al limite 80 %; tolleranza del ritmo 5 %; autonomia N/D oltre il 10 % di spese non classificate (10 % esatto ammesso). Centralizzate in `P04_THRESHOLDS` |

## Decisioni di progetto del ciclo di implementazione (Lead Developer, entro i contratti approvati)

| ID | Decisione | Motivo |
| --- | --- | --- |
| D89 | Build Phase 04 QA isolata: flag `--phase04` (include le funzioni Phase 03), database `wealth-os-p04-qa`, pacchetto `wealth-os/app-p04-qa`, cache `wealth-os-app-p04-qa-`. Estensione del motore `PHASE04` = planner Phase 03 + comandi di pianificazione, registro delle capacità esteso per aggiunta (`p04-planning`, `p04-card-cycle`) | D64: nessun codice Phase 04 nelle build Foundation e Phase 03 (verificato dal test D64/D89); non-downgrade: una build Phase 03 rifiuta un libro Phase 04 senza modificarlo (`BACKUP_FROM_NEWER_RELEASE`) |
| D90 | Budget = un record per mese con tutte le righe (`plan.budget`), CAS di versione, periodo chiuso immutabile | Un piano non è mai salvato a metà; D72 |
| D91 | Riserve = registro virtuale nei record (`plan.reserve`, `plan.reserveMove`, `plan.reserveUse`); accumulato derivato, mai memorizzato | Nessun effetto su saldi, patrimonio, entrate o consumi; riserve sempre ricostruibili dal log |
| D92 | Comportamenti delle riserve: uso parziale ≤ netto e ≤ accumulato; rimborso → uso ridotto al netto; storno → uso decaduto; correzione → «da ricollegare»; storno di un rimborso dopo una liberazione → uso «non più coperto» (riserva mai negativa); chiusura solo a saldo zero o con liberazione/trasferimento nello stesso comando; capienza verificata nella transazione di scrittura | Mandato M2 § comportamenti |
| D93 | Safe to Spend: liquidità di partenza = Σ (saldo − preautorizzazioni) dei conti accessibili, esposizioni negative incluse (= punto di partenza D78); debito carte contato per intero una volta, alla data F-6 o a fine orizzonte; stima giornaliera = massimo importo spendibile ogni giorno senza scendere sotto zero in alcun giorno | Mandato M3 «precisazione economica»; formule in `P04-PLANNING.md` § 3 |
| D94 | F-6: termini di ciclo della carta di credito `{ closingDay, debitDay }` (1–28) versionati nei record; il debito si divide in estratto (acquisti fino all'ultima chiusura) e ciclo corrente, mai contato due volte; nel Radar le carte con termini compaiono alla data di addebito | F-6 senza toccare i contratti carta protetti della Phase 02 |
| D95 | (aggiornata da D102 per il calcolo dopo 30 giorni) Autonomia: cifra principale = mesi di spesa essenziale coperti da oggi usando anche le riserve utilizzabili in emergenza; a parte l'autonomia libera e quella residua dopo gli impegni dei prossimi 30 giorni, con M30 = C30 + max(0, E − C30e) | Mandato § 8; nessuna spesa essenziale sottratta due volte |
| D96 | «Posso permettermelo?»: la simulazione ricalcola l'intero snapshot di pianificazione su una situazione simulata in memoria (liquidità − x, riserva − u, spesa ipotetica nel budget); nessuna formula abbreviata | Mandato M4 «precisazione economica» |
| D97 | Baseline ufficiale `5f312c9` (Official Development Authorization): il lavoro Phase 04, nato su `bb21a6c`, è stato riportato sopra lo SHA certificato con un rebase; conflitti solo nel workflow CI, in un import del Radar e nella numerazione dell'Excellence Backlog (le voci Phase 04 diventano EB-23–EB-26, EB-19 resta quella di Codex) | Il delta `bb21a6c → 5f312c9` (D86 strumento storico, D88 previsioni, D83 sblocco) è preservato; tutte le prove rieseguite sul nuovo candidato |
| D98 | Composizione grafica secondo le tavole approvate: cifra dominante centrata, grafico della traiettoria nel Piano, barra di composizione della disponibilità, selettore del mese con frecce, righe di categoria con barra e percentuale, copertina SVG originale per gli obiettivi (nessuna immagine esterna), anello dei mesi coperti nel fondo di emergenza, barre prima/dopo nella simulazione; azioni secondarie come collegamenti testuali | Solo presentazione: due grandezze nuove esposte dal motore (`sts.path`, `coveredTenths`) con test; Home, Conti e Quick Entry invariati |

## Targeted Financial Integrity Closure (decisioni del PO D99–D102, 18/12/2026)

Mandato «V5 Phase 04 — Targeted Financial Integrity Closure» (baseline `21c92f4`). Due P1 con la stessa causa: nessun
limite cumulativo sulle coperture finanziarie. Correzione della causa comune con **una sola regola di allocazione**
(`engine/phase04/coverage.js`), usata da comando, registro delle riserve, Safe to Spend, grafico, autonomia e simulazione.

| ID | Decisione (PO) | Applicazione (Lead Developer) |
| --- | --- | --- |
| D99 | Copertura unificata: logica di allocazione condivisa, deterministica, verificabile. P04-I01: più riserve su una spesa, somma delle coperture ≤ netto, validazione atomica nella transazione di scrittura, eccedenza rifiutata senza modifiche, protezione da conferme concorrenti e retry, coperture multiple legittime preservate. P04-I02: più riserve sulla stessa scadenza, copertura utilizzabile ≤ residuo dell'impegno, eccedenza accantonata, nessuna duplicazione della disponibilità | `allocate(need, parts)`: Σ ≤ need → parti intere; altrimenti proporzionale, `⌊need · p_i / Σ⌋`, centesimi residui ai resti maggiori, parità per id (D11). `plan.reserveUse` link: Σ importi collegati degli altri usi attivi della spesa + importo ≤ netto attuale, letto nella stessa transazione (`RESERVE_USE_EXCEEDS_EXPENSE`); la concorrenza è serializzata dalla transazione e respinta dal controllo di contesto (`STALE_CONTEXT`), il reinvio dalla regola cumulativa. `dueCoverage`: per ogni impegno nell'orizzonte copertura = min(Σ A_r destinate, importo aperto D77), ripartita con `allocate`; l'eccedenza resta tra le riserve da preservare |
| D100 | Recupero delle riserve: rimborso parziale e totale, storno del rimborso, storno e correzione della spesa, pagamenti parziali degli impegni, coperture da più riserve; copertura efficace mai > netto economico corrente; collegamenti storici e audit preservati; ripartizione deterministica quando il netto diminuisce, privilegiando la conservazione delle allocazioni originarie e criteri stabili di arrotondamento; mai ripristino automatico oltre la capienza; incoerenze esplicite | Gli importi collegati restano registrati come sono (nessuna riscrittura): la copertura efficace è derivata, `allocate(netto, importi collegati)` — proporzionale agli importi originari, arrotondamento D11 — e torna intera se il netto risale (storno del rimborso). Poi, per riserva, la regola esistente «non più coperto» (usi più recenti tagliati, riserva mai negativa): nessun ripristino oltre ciò che la riserva può ancora dare. Storno e correzione: copertura 0, collegamento conservato come storia. Pagamento parziale: la copertura segue il residuo aperto |
| D101 | Budget Intelligence (P04-I03): distinguere completezza dei dati fino a oggi, chiusura del periodo e differenze da classificare; il ritmo non è N/D solo perché il mese è in corso; proiezione esplicita di fine mese (stima, metodo deterministico, dati sufficienti); nessun nuovo sistema predittivo | Ritmo e stima richiedono ogni giorno del mese fino a oggi dichiarato (D76), non il mese chiuso; con giorni non dichiarati: «Ritmo N/D» con il motivo. Differenze di riconciliazione da classificare: ritmo e stima restano, marcati «Incompleto» con l'importo (D25). Stima = speso + scadenze del mese ancora da pagare + spese variabili allo stesso ritmo giornaliero dei giorni trascorsi, dal 7° giorno (`P04_THRESHOLDS.projectionMinDays`, registro R-02) |
| D102 | Integrità dell'autonomia (chiarisce e aggiorna D95): autonomia dopo 30 giorni = risorse effettivamente utilizzabili dopo gli impegni dell'orizzonte; una riserva che copre un impegno non si sottrae due volte; caso L 300, riserva 100, impegno essenziale coperto 100, E 100/mese → 2 mesi; autonomia libera e con riserve distinte | Libera dopo 30 giorni = (W − M30 + V30) / E, con V30 = copertura degli impegni dei 30 giorni da parte delle riserve destinate (stessa `dueCoverage`); emergenza = (We − M30 + V30n) / E, V30n la parte coperta da riserve non utilizzabili (quelle utilizzabili sono già rientrate in We). D95 resta valida per il resto |

**Applicazione di D83 ai libri QA sintetici precedenti.** Un libro Phase 04 scritto da `21c92f4` con coperture oltre il
netto non è più riproducibile con la regola D99: la guardia della build Phase 04 verifica ora anche i libri con capacità
`p04-planning` (oltre a `d77-association`) e li protegge prima di ogni scrittura («Replay non riuscito:
RESERVE_USE_EXCEEDS_EXPENSE»), senza modificare nulla; il ripristino del loro backup è rifiutato con lo stesso codice.
I libri compatibili restano scrivibili. La lettura è comunque robusta: anche in un libro protetto la copertura mostrata
non supera il netto. Nessuna versione di database, dataset o backup cambia; nessun file del motore protetto è modificato.

Nessun intervento sul motore protetto (`engine/domain`, `engine/application`, `engine/persistence`,
`engine/accounts/{commands,domain,schema}.js`, `engine/versions.js`) è stato necessario: nessun mandato a Claude Code.
