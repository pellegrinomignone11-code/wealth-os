# Guida Cloudflare Pages · V5 CORE QA

1. Salva **Wealth-OS-V5-Core-QA.zip** in File, preferibilmente in Download. Conserva lo ZIP intero. Il pacchetto contiene già il percorso `/wealth-os/phase01/`, il manifest, le icone e il service worker.
2. In Safari apri il pannello Cloudflare. Accedi con il tuo account Cloudflare. Se il pannello è difficile da usare, nella barra degli indirizzi scegli **Richiedi sito desktop**. Apri **Workers & Pages**, poi **Create application → Pages → Upload assets** o **Direct Upload**. Le etichette possono variare.
3. Crea un progetto Pages gratuito nuovo, per esempio `wealth-os-v5-core-qa` con un suffisso se necessario. Usa il nuovo dominio HTTPS `*.pages.dev`. Verifica che il dominio sia diverso sia da GitHub Pages di produzione sia dallo staging V4.2. Evita domini personalizzati e progetti esistenti.
4. Seleziona il file ZIP con **Sfoglia** in File. Conferma il caricamento manuale nel progetto QA. Il pulsante Cloudflare può chiamarsi **Deploy site** o **Save and Deploy**. La pubblicazione è esclusivamente nel nuovo progetto QA.
5. In Safari apri `https://<nome-progetto>.pages.dev/wealth-os/phase01/`. Controlla intestazione **V5 CORE QA**, modalità **browser**, commit comunicato nel report e **Service worker attivo**. Il primo avvio richiede rete. Se il controllo rimane in attesa, attendi e riapri la stessa pagina una volta. Segnala un eventuale errore di registrazione.
6. In Safari usa **Condividi → Aggiungi alla schermata Home**, quindi apri dalla nuova icona circolare oro con V5. Verifica che l'intestazione indichi **standalone**. Ripeti i test previsti nella [checklist iPhone](QA-IPHONE-CHECKLIST.md).

Per un nuovo ZIP approvato nello stesso progetto QA, usa **Create deployment**. Chiudi tutti i contesti QA prima della riapertura, controlla il commit visualizzato ed esporta il report precedente se serve conservarlo. I file selezionati dal telefono rimangono nel browser. QA12 accetta esclusivamente il backup generato dallo stesso test.

Il piano gratuito è adeguato alla dimensione del pacchetto e non richiede un servizio a pagamento. L'account e il caricamento spettano al Product Owner. Se le opzioni del pannello differiscono, consulta la procedura Cloudflare. https://developers.cloudflare.com/pages/get-started/direct-upload/
