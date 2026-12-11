# Registro dei test instabili

Un test instabile resta un difetto finché la causa non è dimostrata. Superarlo in esecuzione isolata non prova l'assenza di un problema di concorrenza.

## FLAKY-001 — Cloudflare 308, aggiornamento RC1 → RC2

| Campo | Valore |
|---|---|
| Test | `engine/qa/iphone/smoke.test.mjs` › "Cloudflare 308: RC1 conserva redirected=true, RC2 recupera dal worker precedente" |
| Stato | **Aperto.** Causa non ancora dimostrata; diagnostica permanente aggiunta |
| Sintomo | `locator.waitFor` su "Worker RC2 attivo." scade dopo 30 s |
| Baseline | `245bf7e`, Chromium 158 (Playwright 1.63), Node 22, 2 CPU |

### Osservazioni (11 dicembre 2026)

| Condizione | Esiti |
|---|---|
| Suite V5 browser completa, 7 file in parallelo | 1 fallimento su 3 esecuzioni |
| Test isolato, macchina scarica | 3 su 3 superati |
| Test isolato con 3 processi che saturano la CPU | 1 fallimento su 2 |
| Test isolato con 3–6 processi che saturano la CPU, con diagnostica | 5 su 5 superati, RC2 attivo in circa 1,8 s |
| Test isolato dopo l'aggiunta della diagnostica | 1 fallimento su 15, motivo non catturato dal filtro dei log |
| Test isolato con 4 processi che saturano la CPU | 8 su 8 superati |

Frequenza osservata: 3 fallimenti su 29 esecuzioni (circa 10%), senza correlazione chiara con il carico. Quando il test passa, RC2 risulta attivo in meno di 2 s, ben sotto la scadenza di 15 s della pagina di recupero.

### Ipotesi

1. **Esclusa** — click prima che lo script della pagina colleghi il pulsante: `page.goto` attende l'evento `load`, e i moduli vengono eseguiti prima.
2. **Esclusa come causa principale** — lentezza generica: sotto saturazione il tempo resta sotto 2 s.
3. **Da verificare** — `register()` o `update()` restano in attesa oltre 30 s per una corsa fra il worker RC1 che controlla lo scope e l'installazione di RC2. In questo caso la pagina non mostra né successo né errore, coerente con il sintomo, perché la scadenza di 15 s parte solo dopo `update()`.
4. **Da verificare** — una richiesta di asset durante l'installazione resta senza risposta dal server di test sotto carico.

### Diagnostica aggiunta

In caso di fallimento il messaggio d'errore riporta il testo di stato della pagina, lo stato di ogni registrazione del service worker e le ultime 15 richieste ricevute dal server. Basta un solo fallimento per distinguere fra le ipotesi 3 e 4.

### Prossimo passo

Se il fallimento conferma l'ipotesi 3, la correzione va nella pagina di recupero e non nel test: far partire la scadenza prima di `register()` e mostrare uno stato esplicito se il worker non si attiva. Il caso interessa anche un iPhone lento, non solo l'ambiente di prova.
