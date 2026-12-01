# BRIC Bots

Sistema modulare con frontend ChatKit, backend FastAPI e bot configurati in
cartelle indipendenti. Pronto da inserire in un repository GitHub o Bitbucket.

## Stato della pubblicazione

Il proprietario BRIC ha autorizzato la pubblicazione dei materiali del plugin.
La cartella `plugin-source/` conserva il sorgente della release 0.1.3.
Il workflow Import plugin documents recupera gli allegati dalle fonti pubbliche,
popola le knowledge base e genera gli indici. Lo stato di ogni documento è in
`plugin-source/import-report.json`, quando il workflow ha terminato.

## Bot inclusi

- `/bots/core-facilities` — orientamento fra le core facility.
- `/bots/lasm` — microscopia, screening e automazione.
- `/bots/flow` — citometria, sorting e formazione tecnica.

I tre bot sono pubblici. Le cartelle knowledge sono predisposte per i documenti di ogni bot.
I file sources.json indicano le pagine di riferimento del materiale BRIC.
Gli indici vengono ricostruiti dall'importazione. Controlla il relativo report.

## Requisiti

Python 3.12. Account API con modello abilitato, dominio registrato per ChatKit
e relativa domain key. L'accesso al modello usa le credenziali API del servizio,
indipendenti dalla sessione ChatGPT con cui hai creato il plugin.

## Avvio locale

Dalla radice del repository:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -c "import secrets; print(secrets.token_hex(32))"
```

Copia il segreto generato in SESSION_SECRET. Compila OPENAI_API_KEY,
OPENAI_MODEL con un ID effettivamente disponibile nel tuo account, e
CHATKIT_DOMAIN_KEY. La domain key deve essere valida per il dominio del
frontend. Vedi la guida ufficiale
https://developers.openai.com/api/docs/guides/custom-chatkit
e la configurazione frontend
https://openai.github.io/chatkit-js/api/openai/chatkit/type-aliases/customapiconfig/

```bash
python scripts/bots.py index --all
uvicorn backend.app:app --env-file .env --host 127.0.0.1 --port 8000
```

Apri http://localhost:8000. SQLite conserva le conversazioni nel file locale.
DEMO_MODE=1 consente di provare il protocollo e la ricerca senza chiamate al
modello: restituisce estratti testuali e segnala esplicitamente la modalità.
Il frontend ChatKit richiede comunque la domain key. Su Vercel DEMO_MODE=1
viene rifiutato per evitare di pubblicare accidentalmente la dimostrazione.

## Creare un nuovo bot

```bash
python scripts/bots.py create histocore \
  --name "Histology and Microscopy" \
  --scope "BRIC histology, tissue processing, staining and slide scanning"
```

1. Modifica `bots/histocore/bot.json`: descrizione, scope, domande iniziali,
   accesso, limite richieste giornaliere. Puoi specificare `model` per un
   modello diverso da OPENAI_MODEL.
2. Scrivi le istruzioni specifiche in `bots/histocore/instructions.md`.
3. Copia i documenti approvati in `bots/histocore/knowledge/`.
4. Aggiungi URL e date a `sources.json` usando il nome del file come chiave.
5. Esegui `python scripts/bots.py index histocore`.
6. Esegui commit e push. Il nuovo bot appare sulla home pubblica.

Formati gestiti: PDF con testo, HTML, Markdown, TXT e DOCX. La ricerca è
lessicale, senza embeddings: per domande italiane il modello viene istruito
a cercare anche con parole tecniche inglesi. La funzione di ricerca legge
esclusivamente l'indice del bot corrente. Per aggiungere fonti condivise
copiale esplicitamente nelle cartelle dei bot interessati.

Il comando create rifiuta ID già esistenti. Rimuovi documenti e ricostruisci
l'indice per escluderli dalle risposte.

## Bot riservato

```bash
python scripts/bots.py create internal \
  --name "BRIC Internal Assistant" \
  --scope "BRIC internal procedures in the approved documents" \
  --access restricted
```

Imposta `BOT_INTERNAL_ACCESS_KEY` sul server con una chiave forte. Il bot è
raggiungibile a `/bots/internal` e non viene elencato nella home pubblica.
Il backend verifica la chiave e assegna una sessione personale per browser.

Questo è un accesso con chiave condivisa, non SSO KU: chi conosce la chiave
può accedere. Per identità individuali e revoca selettiva occorre integrare
l'Identity Provider KU, verificare il token e derivare da esso l'owner.
Non caricare documenti interni finché il metodo di accesso non è quello
approvato per quei documenti. Le istruzioni del modello non concedono accessi.
Il codice isola thread e messaggi tramite bot e owner a ogni operazione.
Tutti i bot condividono infrastruttura e credenziali del servizio modello.
Per separazione amministrativa completa usa deployment/database distinti.

## Deploy su Vercel

1. Usa questa cartella come radice del progetto Git.
2. Importa il repository in Vercel. Framework preset: Other.
3. Mantieni il build command `python scripts/bots.py index --all`.
4. Collega un database PostgreSQL persistente. Configura DATABASE_URL con
   un URL PostgreSQL, incluse le opzioni TLS richieste dal fornitore.
5. Imposta SESSION_SECRET, OPENAI_MODEL, OPENAI_API_KEY, APP_ORIGIN con
   l'esatto URL pubblico (senza slash finale), CHATKIT_DOMAIN_KEY e
   BOT_DAILY_LIMIT. Disabilita DEMO_MODE.
6. La configurazione instrada le richieste alla funzione Python e include
   istruzioni, bot, documenti, indici e frontend nel deployment.
7. Esegui il deploy, controlla `/health`, poi prova sessione, risposta e fonti.
8. Vercel avvia il server e crea le tabelle se assenti. Per il pilota usa un
   account DB con permessi di creazione; in ambienti gestiti inizializza lo
   schema prima del deploy e rimuovi l'autocreazione secondo le vostre procedure.

Non usare SQLite nel filesystem Vercel. Prima di pubblicare verifica i limiti
di esecuzione e le condizioni del piano Vercel applicabile al servizio BRIC.
La durata richiesta dalla funzione è 180 secondi, lo stream applicativo ha
un timeout di 120 secondi. Il deploy reale su Vercel non è stato eseguito qui.
Per le anteprime configura APP_ORIGIN e la domain key per il dominio di prova
appropriato; un valore produzione non autorizza automaticamente un URL preview.

## Dominio Cloudflare e CMS BRIC

In Vercel aggiungi per esempio `chat.tuodominio.it` a Settings → Domains.
In Cloudflare inserisci il record esatto indicato da Vercel e usa DNS only.
Aggiorna APP_ORIGIN e la registrazione dominio ChatKit.
Sul CMS BRIC basta un link alla home o a un singolo bot.

## Limiti e gestione operativa

- Le API key e i segreti rimangono nel backend. Non inserirli nei file Git.
- Le sessioni scadono dopo 24 ore. I thread restano nel DB fino a cancellazione:
  definisci la conservazione per il servizio e una procedura periodica di pulizia.
- La cancellazione di un thread rimuove anche i suoi messaggi nel DB applicativo.
- I limiti sono atomici nel database, per bot, sessione e IP. I contatori
  giornalieri/orari vanno ripuliti periodicamente; non sono un tetto monetario.
- Dietro proxy diversi da Vercel l'IP visto dal server può essere quello del
  proxy: configura il reverse proxy e l'identificazione client in modo fidato.
- La chiave condivisa non ha revoca individuale. Una rotazione SESSION_SECRET
  invalida tutte le sessioni; una semplice rotazione della access key impedisce
  nuovi login ma non annulla le sessioni già emesse fino a scadenza.
- Il controllo semantico rifiuta richieste fuori tema prima della generazione,
  ma va valutato con esempi reali e tentativi di aggiramento.
- La ricerca non effettua scraping né aggiornamenti automatici. La qualità
  dipende dai documenti, dalla loro estrazione e dal modello configurato.
- Tracing Agents SDK disabilitato. Le domande e i brani recuperati vengono
  comunque inviati al provider scelto. L'hosting del server non ospita il modello.
- Il parametro OPENAI_BASE_URL permette di provare un endpoint compatibile
  con Chat Completions. Supporto a strumenti e output strutturati va testato.
- Upload, azioni di prenotazione, invio email e strumenti client sono disabilitati.

## Verifiche

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

I test verificano isolamento fra bot e utenti, persistenza, paginazione,
cancellazione, quote, accesso riservato e una risposta SSE attraverso il normale
endpoint ChatKit in modalità offline. Non verificano risposte reali del modello,
SSO KU, browser con dominio ChatKit registrato o deployment Vercel.
