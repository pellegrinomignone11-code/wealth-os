# P07-CC-02 — Mandato di esecuzione M3–M4

Registrato dalla direttiva del Product Owner («PHASE 07 — M3–M4 EXECUTION MANDATE»). Estratto operativo.

- Verdetto condizionato V1 accettato. Baseline `a6029a620b95823277e8a94c2814e46a1711bca5`, branch `claude/phase07`, Draft PR #28.
- **M3:** backup cifrato opzionale; gestione sicura della passphrase; verifica effettiva della recuperabilità; recupero guidato; promemoria dopo 14 giorni oppure 200 movimenti; distinzione rigorosa tra backup verificato e copia diagnostica; conservazione dei libri.
- **M4:** aggiornamenti e rollback secondo la Master Specification 1.1. Nello stesso ciclo, chiusura di **V1-02-R**: impedire lo sblocco non autorizzato dei libri storici privi di `d77`; preservare la barriera anche alla ripresa di uno staging; verifica su libro, generazione e revisione corretti; sonde indipendenti 8 e 9 a PASS con i controlli positivi preservati.
- **Vincoli:** regole finanziarie invariate; perimetro del motore protetto rispettato, estensioni solo con approvazione; M0–M2 non riaperti oltre alla correzione richiesta; nessuna certificazione generale delle Phase 01–06; M0-01 tracciato prima della beta reale; soli dati sintetici; nessuna modifica estetica estranea.
- **Consegna:** un unico ZIP; stop al gate V2 per la verifica di Codex. M5–M7 non avviate. Nessun merge, deploy, release o beta con dati reali. Produzione NO-GO.
