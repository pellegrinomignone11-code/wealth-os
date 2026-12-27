// Phase 07 · M7 — the guide and the checklist of the physical tests, written from the same definitions as the QA Center:
//   node scripts/m7-docs.mjs            → docs/v5/phase07/M7-GUIDA-COLLAUDO.md, M7-CHECKLIST.md
//   node scripts/m7-docs.mjs --pdf DIR  → the same two as PDF (Chromium), for who reads or fills them on paper
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PARTS, TESTS } from '../app/src/qa/m7-tests.js'

const minutes = list => list.reduce((t, x) => t + x.minutes, 0)
const hours = n => [n >= 60 && Math.floor(n / 60) + ' h', n % 60 && n % 60 + ' min'].filter(Boolean).join(' ')
const common = TESTS.filter(t => t.device === 'entrambi'), older = TESTS.filter(t => t.device !== 'entrambi')

const guide = () => `# Collaudo fisico M7 · Guida passo per passo

Si esegue su **due iPhone**: uno recente con l'iOS corrente e il più vecchio che vuoi supportare. Servono circa ${hours(minutes(common))} per telefono, più ${hours(minutes(older))} sul meno recente; si può dividere in più giorni. Non serve saper programmare.

**Regole**

- Solo dati inventati. Non inserire importi, nomi, conti o passphrase reali, nemmeno nelle note.
- Un esito lo scrive chi ha fatto la prova. Ciò che non hai eseguito resta **NOT RUN**.
- PASS solo se succede tutto quello che leggi in «Atteso». Se qualcosa è diverso è FAIL: fai uno screenshot e continua con la prova successiva.
- BLOCKED se la prova non si può fare su quel telefono; scrivi perché.

## Che cosa ti serve

- I due file \`Wealth-OS-Phase07-V3-QA.zip\` (build precedente) e \`Wealth-OS-Phase07-M7-QA.zip\` (build nuova). Non decomprimerli.
- Un computer, oppure Safari in versione desktop, e un account Cloudflare gratuito.
- I telefoni in carica, con almeno 5 GB liberi, e l'app File.

## Installazione

1. **Crea il progetto.** Nel pannello Cloudflare: Workers & Pages → Create → Pages → Upload assets. Scegli un nome nuovo, per esempio \`wos-collaudo-m7\`. Non usare progetti esistenti né domini personalizzati.
2. **Pubblica la build precedente.** Carica \`Wealth-OS-Phase07-V3-QA.zip\` e conferma con Deploy site. L'indirizzo da aprire è \`https://<nome-progetto>.pages.dev/wealth-os/app-p06-qa/\`. Su entrambi i telefoni esegui la prova M7-01.
3. **Pubblica la build nuova.** Nello stesso progetto: Create deployment → carica \`Wealth-OS-Phase07-M7-QA.zip\`. L'indirizzo non cambia. Esegui M7-02 su entrambi i telefoni.
4. **Controlla la versione.** Altro → QA Center: in alto c'è «Build» seguito da sette caratteri. Devono essere quelli scritti nel rapporto di consegna.
5. **Per tornare indietro (solo per M7-16).** Deployments → la prima pubblicazione → menu ⋯ → Rollback to this deployment. Per tornare alla build nuova fai lo stesso sulla seconda. Con un rollback l'app chiede conferma come per un aggiornamento.

La build QA ha un archivio proprio (\`wealth-os-p06-qa\`) in un indirizzo separato: la Wealth OS che usi oggi non viene toccata.

## Dove si annotano gli esiti

Nel telefono: **Altro → QA Center → Collaudo M7**. Trovi le stesse prove di questa guida, con i pulsanti per l'esito e uno spazio per le note. Scrivi la tua sigla in «Eseguito da». Gli esiti restano sul telefono anche se chiudi l'app. P01, C01, C02 e C03 si valutano da soli.

## Le prove

${PARTS.map(([part, title, why]) => `### ${part} · ${title}

${why}

${TESTS.filter(t => t.part === part).map(t => `**${t.id} · ${t.title}** (${t.device === 'entrambi' ? 'entrambi i telefoni' : 'obbligatoria sul meno recente'}, circa ${t.minutes} min)

${t.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}

Atteso: ${t.expected}`).join('\n\n')}`).join('\n\n')}

### Come usare VoiceOver

Attivalo da Impostazioni → Accessibilità → VoiceOver, o chiedendo a Siri «Attiva VoiceOver». Un dito verso destra passa all'elemento successivo, un doppio tocco lo attiva, tre dita verso l'alto scorrono la pagina. Se una frase non si capisce o manca una cifra che vedi sullo schermo, è un FAIL: annota la frase sentita.

## Alla fine

1. QA Center → scrivi il modello del telefono → **Esporta report JSON** e salvalo in File. Uno per telefono.
2. Compila e firma \`M7-CHECKLIST\`.
3. Raccogli in una cartella i due report, la checklist, gli screenshot dei FAIL e la registrazione dello schermo delle prove P01, P02 e M7-16.
4. Tocca **Svuota** in P02 se non l'hai già fatto, poi elimina l'app dalla schermata Home e il progetto Cloudflare quando la certificazione è conclusa.

## Se qualcosa va storto

| Che cosa vedi | Che cosa fare |
|---|---|
| L'aggiornamento non compare | Chiudi l'app dal selettore e riaprila con la rete attiva; aspetta un minuto |
| «Il libro non si apre» fuori da M7-17 | Non cancellare nulla. Tocca «Prepara copia diagnostica», salvala e segna FAIL |
| L'app si chiude o si ricarica da sola | Annota quale operazione avevi fatto; nel registratore compare «interrotta» |
| Il telefono avvisa che lo spazio è pieno | QA Center → P02 → Svuota |
| «Archivio precedente trovato» | Hai usato un progetto già esistente: crea un progetto nuovo |
`

const checklist = () => `# Collaudo fisico M7 · Checklist ed esiti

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

${PARTS.map(([part, title]) => `## ${part} · ${title}

| Prova | Che cosa si prova | Gate | Recente | Meno recente | Evidenza e note |
|---|---|---|---|---|---|
${TESTS.filter(t => t.part === part).map(t => `| ${t.id} | ${t.title} | ${t.gate} | ${t.device === 'entrambi' ? 'NOT RUN' : 'NOT RUN (facoltativa)'} | NOT RUN | |`).join('\n')}`).join('\n\n')}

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
`
export const documents = () => ({ 'M7-GUIDA-COLLAUDO.md': guide(), 'M7-CHECKLIST.md': checklist() })

// Only the Markdown used above: headings, paragraphs, lists, tables, bold, code.
const inline = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/NOT RUN/g, '<span class="nr">NOT RUN</span>')
export function html(markdown) {
  const out = []
  for (const block of markdown.trim().split(/\n{2,}/)) {
    const lines = block.split('\n'), h = /^(#+) (.*)$/.exec(lines[0])
    if (h) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
    else if (lines[0].startsWith('|')) { const rows = lines.filter((_, i) => i !== 1).map(l => l.slice(1, -1).split('|').map(c => inline(c.trim())))
      out.push(`<table><tr>${rows[0].map(c => `<th>${c}</th>`).join('')}</tr>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`) }
    else if (/^\d+\. /.test(lines[0])) out.push(`<ol>${lines.map(l => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`)
    else if (lines[0].startsWith('- ')) out.push(`<ul>${lines.map(l => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`)
    else out.push(`<p>${inline(lines.join(' '))}</p>`)
  }
  return `<!DOCTYPE html><html lang="it"><meta charset="utf-8"><title>${inline(markdown.split('\n')[0].slice(2))}</title><style>body{font:11pt/1.5 system-ui,sans-serif;color:#1a1a1a}h1{font-size:20pt;font-weight:500}h2{font-size:15pt;font-weight:500;margin-top:18pt;break-after:avoid}h3{font-size:12.5pt;break-after:avoid}
    table{border-collapse:collapse;width:100%;font-size:9.5pt;margin:8pt 0}th,td{border:1px solid #bbb;padding:5pt;text-align:left;vertical-align:top;min-height:18pt}td:empty{height:20pt}td:first-child{white-space:nowrap}.nr{white-space:nowrap}tr,li{break-inside:avoid}ol,ul{padding-left:18pt}p:has(+ol){break-after:avoid;margin-bottom:2pt}code{font-size:9.5pt}</style>${out.join('\n')}</html>`
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--pdf')
  if (at < 0) for (const [name, text] of Object.entries(documents())) writeFileSync(fileURLToPath(new URL('../docs/v5/phase07/' + name, import.meta.url)), text)
  else {
    const { chromium } = await import('playwright'), dir = process.argv[at + 1]; mkdirSync(dir, { recursive: true })
    const browser = await chromium.launch(), page = await browser.newPage()
    for (const [name, text] of Object.entries(documents())) { await page.setContent(html(text)); await page.pdf({ path: join(dir, name.replace('.md', '.pdf')), format: 'A4', margin: { top: '16mm', bottom: '16mm', left: '15mm', right: '15mm' } }) }
    await browser.close()
  }
}
