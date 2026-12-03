# BRIC Bots — Cloudflare Workers + D1

Tre assistenti BRIC indipendenti, con interfaccia ChatKit e un backend TypeScript
eseguito su Cloudflare Workers. D1 conserva conversazioni e contatori di utilizzo.
Le configurazioni e gli indici dei bot vengono inclusi nel Worker durante il build.

- Core Facilities: `/bots/core-facilities`
- LASM: `/bots/lasm`
- Flow Cytometry: `/bots/flow`

Il runtime usa il protocollo HTTP/SSE di ChatKit per messaggi testuali, cronologia,
paginazione, rinomina e cancellazione dei thread. Il backend chiama direttamente
l'API Responses. Gli SDK Python ChatKit e Agents non sono dipendenze del servizio.
Upload, strumenti client, feedback e rigenerazione dei messaggi non sono implementati.

## 1. Prerequisiti

- Node.js 24 consigliato (minimo 22.12.0), npm e Git.
- Un account Cloudflare con accesso a Workers e D1.
- Una chiave API OpenAI e un modello disponibile nel relativo progetto.
- Una domain key ChatKit registrata per il dominio del sito.
- Python serve soltanto per aggiungere/estrarre documenti, non al server online.

Se usi nvm, `.nvmrc` seleziona Node.js 24. Node.js 16 non esegue Wrangler.
Installa prima nvm seguendo https://github.com/nvm-sh/nvm#installing-and-updating
e riapri il terminale. Poi:

```bash
git clone https://github.com/DGPhoto/BRIC_BOTS.git
cd BRIC_BOTS
nvm install
nvm use
npm ci
npx wrangler login
```

I documenti e gli indici sono già nel repository, in base all'autorizzazione BRIC.
`plugin-source/` conserva i materiali del plugin 0.1.3. Il report di importazione
riporta provenienza e controllo della dimensione degli allegati.
Le tariffe e le configurazioni iniziali provengono dalla raccolta di novembre 2026.
Il PDF S8 è allegato ma privo di testo estratto. La sua trascrizione va verificata.

## 2. Crea D1

```bash
npx wrangler d1 create bric-bots
```

Copia il database_id restituito in `wrangler.jsonc`, sostituendo lo UUID di soli
zeri. Mantieni `binding: "DB"` e `database_name: "bric-bots"`. Se Wrangler propone
di aggiungere una seconda voce al file, modifica invece quella già presente.

Applica lo schema al database remoto:

```bash
npm run db:remote
```

Lo schema contiene thread, messaggi, quote e un lease per evitare due generazioni
simultanee sulla stessa conversazione. Le cancellazioni dei thread rimuovono i
messaggi con una foreign key. Ogni lettura/modifica verifica bot e proprietario.

## 3. Configura modello e dominio

In `wrangler.jsonc`, sezione `vars`, imposta:

| Variabile | Valore |
|---|---|
| APP_ORIGIN | URL esatto del sito, senza slash finale |
| OPENAI_MODEL | ID del modello disponibile nel tuo progetto API |
| CHATKIT_DOMAIN_KEY | Domain key ChatKit registrata per quel sito |
| BOT_DAILY_LIMIT | Numero massimo di richieste al giorno per bot |
| DEMO_MODE | `0` per risposte reali, `1` per estratti offline |

Puoi iniziare con `https://bric-bots.TUO-SUBDOMAIN.workers.dev`. Dopo il primo deploy
Wrangler mostra l'indirizzo. Aggiorna APP_ORIGIN e la domain key e distribuisci di
nuovo prima di provare la chat. Se conosci già il dominio finale, usa quello.

I segreti si inseriscono via terminale, senza metterli nel repository:

```bash
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put SESSION_SECRET
```

Per SESSION_SECRET genera un valore casuale di almeno 32 caratteri:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

La domain key è una configurazione del componente ChatKit, distinta dalla chiave API.
Segui la documentazione ufficiale per registrare il dominio:
https://developers.openai.com/api/docs/guides/custom-chatkit
https://openai.github.io/chatkit-js/api/openai/chatkit/type-aliases/customapiconfig/

OPENAI_BASE_URL è opzionale. L'endpoint deve supportare Responses, streaming e
output JSON strutturati. La compatibilità di altri provider richiede una prova.

## 4. Distribuisci

```bash
npm test
npm run check:bundle
npm run deploy
```

Apri prima `https://TUO-SITO/health`, poi la home e uno dei bot.
La verifica del bundle non pubblica nulla. Il deploy reale richiede il tuo account.
Le chiavi modello non sono state usate nei test automatici.

## 5. Collega il dominio Cloudflare

Nel dashboard Cloudflare apri Workers & Pages → bric-bots → Settings →
Domains & Routes → Add → Custom Domain. Inserisci per esempio `chat.tuodominio.it`.
Cloudflare crea i record DNS e il certificato.

Se sullo stesso hostname esiste già un CNAME, risolvi il conflitto prima di
aggiungere il Custom Domain. Puoi registrare il dominio anche in wrangler.jsonc:

```json
"routes": [
  {"pattern": "chat.tuodominio.it", "custom_domain": true}
]
```

Conserva questa configurazione nel file per i deploy successivi.
Aggiorna APP_ORIGIN e la domain key per il dominio finale, poi riesegui il deploy.
Sul CMS BRIC basta un pulsante verso la home o verso il percorso di un bot.

Guida ufficiale:
https://developers.cloudflare.com/workers/configuration/routing/custom-domains/

## 6. Sviluppo locale

```bash
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

Imposta un vero SESSION_SECRET in .dev.vars. Le variabili non segrete rimangono in
wrangler.jsonc. Per la prova locale usa APP_ORIGIN=`http://localhost:8787`.
Inserisci OPENAI_API_KEY in .dev.vars per risposte reali, oppure DEMO_MODE=1.
Per visualizzare il componente ChatKit serve una domain key valida per il dominio
di prova. Il database locale è separato da quello remoto.
Non committare .dev.vars: è già escluso tramite .gitignore.

## 7. Aggiungi bot e documenti

La struttura per bot resta:

```text
bots/nome-bot/
  bot.json
  instructions.md
  knowledge/
  sources.json
  index.json
```

Le regole comuni sono in instructions.md alla radice.
Per creare un nuovo bot, installa le sole dipendenze di estrazione:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-index.txt
python scripts/bots.py create histocore \
  --name "Histology and Microscopy" \
  --scope "BRIC histology, tissue processing, staining and slide scanning"
```

Modifica bot.json e instructions.md. Copia i documenti approvati in knowledge.
Registra fonti e date in sources.json, poi:

```bash
python scripts/bots.py index histocore
npm test
npm run deploy
```

Per ricostruire tutti gli indici usa `python scripts/bots.py index --all`.
Il build npm incorpora gli indici già presenti. Non estrae nuovamente i PDF.
La ricerca usa parole chiave inglesi prodotte dal classificatore, con massimo
cinque estratti per risposta. È lessicale, non una ricerca semantica a embeddings.
PDF con immagini e tabelle complesse possono richiedere trascrizione/OCR e verifica.

I file originali restano nel repository. R2 non è richiesto per la ricerca:
i testi indicizzati sono già inclusi nel bundle Worker. Se il volume dei documenti
cresce si può spostare lo storage in R2 senza cambiare le cartelle di lavoro.

## 8. Bot riservati

Crea un bot con `--access restricted`, per esempio `internal`.
Imposta una chiave forte di almeno 16 caratteri:

```bash
npx wrangler secret put BOT_INTERNAL_ACCESS_KEY
```

Il nome della variabile deriva dall'ID, in maiuscolo, con trattini sostituiti da
underscore. Il bot è escluso dalla home pubblica. Il backend verifica la chiave e
assegna una sessione personale per browser. Ruotare la chiave invalida anche le
sessioni di quel bot; ruotare SESSION_SECRET invalida tutte le sessioni.
Il controllo è applicato sul server.

Questa modalità usa una chiave condivisa e non identifica individualmente
gli utenti KU. Per SSO e revoca selettiva occorre integrare il sistema KU o
Cloudflare Access e verificare i token nel backend. Un repository pubblico
rende pubblici anche i documenti lì committati: per materiale riservato usa
un repository privato e un deployment/database dedicati.

## 9. Aggiornamenti da GitHub

Puoi collegare il repository a Cloudflare Workers Builds oppure usare la CLI.
Per Workers Builds configura build `npm run build` e deploy `npx wrangler deploy`.
Il database D1 e i segreti devono essere configurati prima.
Applica le nuove migrazioni esplicitamente con `npm run db:remote`.

GitHub Actions esegue test e bundle check, senza deploy automatico o chiavi API.
Il workflow Import plugin documents resta disponibile per reimportare i materiali
approvati e ricostruire gli indici. Non aggiorna automaticamente le pagine del sito.

## 10. Gestione e limiti

- Sessioni firmate, HttpOnly, SameSite=Strict, scadenza 24 ore.
- APP_ORIGIN deve corrispondere al dominio effettivo della chat.
- Le quote sono atomiche in D1 per IP, sessione e bot. Limitano le richieste,
  non costituiscono un tetto monetario del provider.
- I messaggi restano in D1 fino alla cancellazione del thread. Definisci la
  conservazione applicabile al servizio e ai backup prima dell'uso pubblico.
- Per ripulire i contatori scaduti puoi eseguire periodicamente via CLI:
  `npx wrangler d1 execute DB --remote --command "DELETE FROM quotas WHERE expires < unixepoch()*1000"`.
- Il controllo semantico rifiuta domande fuori tema, ma non garantisce il rifiuto
  di ogni tentativo di aggiramento. Valutalo con esempi reali.
- Richieste limitate a 24 KB e 6.000 caratteri di testo; 20 messaggi recuperati,
  massimo 32.000 caratteri di cronologia passati al modello.
- Il timeout applicativo è 120 secondi e il lease conversazione 180 secondi.
  Uno stream fallito non salva la risposta parziale come risposta completata.
- Domande e frammenti documentali sono inviati al provider API configurato.
  L'API Responses riceve store=false, che non sostituisce le condizioni del
  provider sulla conservazione e sul trattamento dei dati.
- Il servizio richiede di verificare limiti, condizioni e costi dei piani scelti.

## Verifiche

`npm test` controlla compilazione TypeScript e sette test su workerd/Miniflare
con D1 locale e risposte modello simulate: protocollo SSE, isolamento,
cancellazione, quote, lease, rifiuto fuori ambito e rotazione chiavi.
`npm run check:bundle` verifica il pacchetto di deploy Cloudflare.
La data di compatibilità è quella verificata con il runtime locale.
Il modello reale, il dominio ChatKit registrato e il deploy nel tuo account
richiedono una verifica con le tue credenziali.
