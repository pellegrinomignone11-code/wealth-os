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
| D95 | Autonomia: cifra principale = mesi di spesa essenziale coperti da oggi usando anche le riserve utilizzabili in emergenza; a parte l'autonomia libera e quella residua dopo gli impegni dei prossimi 30 giorni, con M30 = C30 + max(0, E − C30e) | Mandato § 8; nessuna spesa essenziale sottratta due volte |
| D96 | «Posso permettermelo?»: la simulazione ricalcola l'intero snapshot di pianificazione su una situazione simulata in memoria (liquidità − x, riserva − u, spesa ipotetica nel budget); nessuna formula abbreviata | Mandato M4 «precisazione economica» |
| D97 | Baseline ufficiale `5f312c9` (Official Development Authorization): il lavoro Phase 04, nato su `bb21a6c`, è stato riportato sopra lo SHA certificato con un rebase; conflitti solo nel workflow CI, in un import del Radar e nella numerazione dell'Excellence Backlog (le voci Phase 04 diventano EB-23–EB-26, EB-19 resta quella di Codex) | Il delta `bb21a6c → 5f312c9` (D86 strumento storico, D88 previsioni, D83 sblocco) è preservato; tutte le prove rieseguite sul nuovo candidato |
| D98 | Composizione grafica secondo le tavole approvate: cifra dominante centrata, grafico della traiettoria nel Piano, barra di composizione della disponibilità, selettore del mese con frecce, righe di categoria con barra e percentuale, copertina SVG originale per gli obiettivi (nessuna immagine esterna), anello dei mesi coperti nel fondo di emergenza, barre prima/dopo nella simulazione; azioni secondarie come collegamenti testuali | Solo presentazione: due grandezze nuove esposte dal motore (`sts.path`, `coveredTenths`) con test; Home, Conti e Quick Entry invariati |

Nessun intervento sul motore protetto (`engine/domain`, `engine/application`, `engine/persistence`,
`engine/accounts/{commands,domain,schema}.js`, `engine/versions.js`) è stato necessario: nessun mandato a Claude Code.
