# BRIC Bots — Create chatbots from a knowledge base

## 1. About the project

BRIC Bots is a system for **creating and managing chatbots that answer questions using a knowledge base**: a collection of documents you choose for each chatbot.

You can create several chatbots in the same installation. Each one has its own name, subject, instructions, and reference documents. For example, one chatbot can explain Flow Cytometry services while another helps with histology or microscopy.

You do not need to write application code to create a chatbot. A guided menu asks you for its details and lets you add documents. After a technician publishes it, people can open its web address and start asking questions.

The BRIC installation is available at **[bots.brichpc.info](https://bots.brichpc.info)**. Visitors use it in their browser without installing software.

### What is a knowledge base?

A knowledge base is the material you want a chatbot to consult: service descriptions, equipment guides, sample requirements, protocols, contact details, and frequently asked questions.

Supported files include PDF, Word (`.docx`), HTML, Markdown, and plain text. Scanned PDFs need text recognition (OCR) before they can be used.

For each question, the AI model can search that chatbot's knowledge base, list the available documents, and read relevant documents in sections. If the first results do not answer the question, it can search again or inspect another source before writing its answer. Adding documents does not train a new AI model; it provides reference material the model can consult.

### What can you do?

- Create multiple chatbots for different facilities, services, or subjects.
- Give each chatbot its own knowledge base and instructions.
- Define the topics it should answer and instruct it to decline unrelated questions.
- Add, replace, and remove documents as information changes.
- Remove chatbots and restore them from local backups.
- Share a chatbot through its own web address or a link on the BRIC website.

The quality of answers depends on the documents and instructions provided. Important scientific and operational information should still be checked with facility staff.

## 2. Technology

| Component | Role |
|---|---|
| OpenAI Responses API | Generates answers using the question, instructions, and retrieved document passages |
| ChatKit | Displays the chat interface in the visitor's browser |
| Cloudflare Workers | Runs the application online |
| Cloudflare D1 | Stores conversations and usage counters |
| TypeScript and Node.js | Implement and build the application |
| Python | Extracts document text and runs the guided Bot Manager |
| Git and GitHub | Keep the project files, documents, and change history |

Each chatbot's configuration and searchable document text are included in the application when it is built. The model controls document inspection through read-only tools. The underlying search uses keywords rather than embeddings. Tool calls are limited, so complex questions may still require clarification or a statement of missing evidence.

The chatbots have separate content and conversations within a shared application and database. Creating another chatbot on the same website does not require another database, API key, or ChatKit domain key.

Python is used on the computer managing content; it is not the online server. The current setup does not require R2 storage.

## 3. Installation — for technicians and system administrators

A technician installs and configures the system once, then prepares the Bot Manager on the computers used by content editors.

The complete setup and operating reference is in **[Technical installation and operations](docs/INSTALLATION.md)**.

### Requirements

- Node.js 24 recommended, with nvm; minimum supported version: 22.12.0.
- Git, npm, Python 3, and Python venv support.
- A Cloudflare account with Workers, D1, and a domain for the website.
- An OpenAI API project with billing and access to the chosen model.
- A ChatKit domain key registered for the website.

### Download and install

```bash
git clone https://github.com/DGPhoto/BRIC_BOTS.git
cd BRIC_BOTS

nvm install
nvm use
npm ci
npx wrangler login
```

For a new installation, create the database:

```bash
npx wrangler d1 create bric-bots
```

Update the existing database entry in `wrangler.jsonc` with the returned ID. Keep its binding name `DB`; do not append a second entry. Then apply the schema:

```bash
npm run db:remote
```

Do not repeat database creation for an existing installation or when adding chatbots.

### Configure the service

In `wrangler.jsonc`, configure:

| Setting | Value |
|---|---|
| `APP_ORIGIN` | Website origin, such as `https://bots.brichpc.info`, without a trailing slash |
| `OPENAI_MODEL` | Model ID available to your API project |
| `CHATKIT_DOMAIN_KEY` | Public ChatKit domain key for the website |
| `DEMO_MODE` | `0` for real model responses |

Store the API key and a random session secret through Wrangler:

```bash
npx wrangler secret put OPENAI_API_KEY
openssl rand -hex 32
npx wrangler secret put SESSION_SECRET
```

Paste the generated random string into the last prompt. Never commit these secrets.

Connect the website domain in Cloudflare and register it for ChatKit. The [technical guide](docs/INSTALLATION.md#3-domain-model-and-secrets) describes these steps and the configuration entries.

### Prepare the guided Bot Manager

On each content editor's computer, from the project folder:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-index.txt
```

The launcher supports Linux/macOS, or Windows through WSL. Editors do not need Cloudflare credentials or API keys to prepare content locally.

### Test and publish the installation

```bash
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
npm run check:bundle
npm run deploy
```

Check the website, its `/health` endpoint, and a chatbot with a real question.

## 4. How to use it — create and maintain chatbots

This section is for people responsible for chatbot content. Once a technician has prepared your computer, you can use the guided menu without editing JSON files or remembering indexing commands.

The complete illustrated-by-examples procedure is in **[Create and maintain bots](docs/BOT-MANAGEMENT.md)**.

### Open the Bot Manager

Open a terminal in your BRIC_BOTS project folder and run:

```bash
./manage-bots.sh
```

Choose a number and press Enter:

| Option | Action |
|---|---|
| 1 | Create a chatbot |
| 2 | Add or replace a document |
| 3 | Remove a document |
| 4 | Change a chatbot's name, description, topics, or instructions |
| 5 | Remove a chatbot |
| 6 | Restore a removed chatbot from a local backup |
| 7 | List chatbots and their addresses |
| 0 | Exit |

### Create a chatbot

1. Choose **1**.
2. Enter its display name, such as **Histology and Microscopy**.
3. Choose a short address name, such as `histocore`.
4. Describe the topics it should cover.
5. Review the suggested description and instructions.
6. Choose **2** to add its reference documents.

After publication, this example chatbot is available at:

`https://bots.brichpc.info/bots/histocore`

New chatbots are public. Ask your technician about access restrictions if needed.

### Build and maintain its knowledge base

Choose **2**, select the chatbot, and enter the full path to a document on your computer. The manager copies it and automatically prepares its text for searching.

To replace a document, add a file with the same filename and confirm replacement. Choose **3** to remove a document.

You can also record the original source URL. This records where the document came from; it does not download the page or follow its links.

Use clear, current documents. Review extraction from tables and scanned files. Only add material approved for this public repository.

### Change its instructions

Choose **4** and select the chatbot. Press Enter to keep existing values.

You can specify its topics and how it should help visitors. To replace instructions, answer `y`, enter your text, and finish with `END` on a separate line.

For example:

```text
Help researchers understand BRIC histology services.
Use the documents for sample requirements and contact details.
If information is missing, recommend contacting facility staff.
Reply in the visitor's language.
END
```

Shared instructions also apply to every chatbot.

### Remove or restore a chatbot

Choose **5**, select the chatbot, and type its short address name to confirm removal.

The manager saves a local backup first. Choose **6** on the same computer to restore a removed chatbot. Restoration does not overwrite an existing chatbot.

Removal takes effect on the website after publication. It does not erase stored conversations, Git history, or copies of documents elsewhere. Database cleanup is a separate task for the administrator.

### Publish your changes

**The manager saves local drafts. It does not change the live website.**

Exit with **0** and ask your technician to review and publish the changes. The technician tests them, commits the intended files, and deploys the application using the [publishing procedure](docs/INSTALLATION.md#5-review-and-publish-content-changes).

A Git push alone does not publish changes unless automatic deployment has been configured.

After publication, open the chatbot and check a few answers, including their document references.

### Save and publish after using the manager

Run these commands from inside your repository. The first command returns to the project root even if you are currently inside a bot's knowledge folder:

```bash
cd "$(git rev-parse --show-toplevel)"
nvm use
npm test && npm run check:bundle
```

Continue only if both checks pass. Review and stage the bot changes:

```bash
git status
git add -A -- bots/
git --no-pager diff --cached --stat
```

This includes new files, updates, and deletions under `bots/`. Check that the summary contains only the changes you intend to publish.
If you also intentionally changed production configuration, review `git diff -- wrangler.jsonc` and stage it separately with `git add wrangler.jsonc`.

Then save to GitHub and publish:

```bash
git commit -m "Update bots and knowledge bases" &&
git push origin main &&
npm run deploy
```

The `&&` operators stop this sequence if a command fails. If there are no new changes to commit, check `git status` before deciding whether a push or deploy is needed.

**Push updates GitHub. Deploy updates the live website.** If Cloudflare automatic deployment is configured, omit `npm run deploy` and check its build result instead.

`git --no-pager` prevents Git from opening its scrollable viewer. If you use a Git command without this option and a viewer opens, press **q** to close it. It is not a request to edit a file.

Document changes made through the manager are indexed automatically. If you copied files into `knowledge/` manually, rebuild that bot's index before testing, committing, and deploying:

```bash
.venv/bin/python scripts/bots.py index YOUR_BOT_ID
```

### Use the published chatbots

Visitors open **[bots.brichpc.info](https://bots.brichpc.info)**, choose a chatbot, and type their questions. Public chatbots can also be shared through their individual addresses.

## Reasoning and response budgets

The current configuration uses `gpt-6-luna` at `high` reasoning effort for final answers, with a 25,000-token output limit and a five-minute overall timeout. Document inspection uses separate `low` reasoning and a 4,000-token limit per step; redundant inspection is skipped when the complete indexed knowledge base is already supplied. These are limits, not guaranteed usage or response times. Reasoning tokens count toward these budgets, and costs can increase. Administrators can tune them in `wrangler.jsonc`; see the [technical guide](docs/INSTALLATION.md#reasoning-effort-token-budgets-and-response-time). No document changes are required.

## Knowledge-base references

The microscopy assistants include general scientific guides alongside local facility documents. See [Knowledge-base content and review](docs/KNOWLEDGE-BASE.md) for the topics, provenance and pending review status. General technique information does not establish the configuration or operating policy of a BRIC instrument.

## Single Cell Genomics assistant

A dedicated public assistant is available after deployment at `/bots/single-cells`. Its knowledge base includes the supplied facility information, technology and price cards, existing PDF protocols and linked-resource content. See [Single Cell Genomics knowledge and resource report](docs/SINGLE-CELLS.md) for provenance, representations and version ambiguities.

## Histology and Microscopy assistant

The Histocore assistant is available after deployment at `/bots/histocore`. It covers tissue processing, staining, slide scanning, image analysis and project planning, distinguishing service-based work from access after training. See [Histocore knowledge and source notes](docs/HISTOCORE.md).

## Further documentation

- [Content management guide](docs/BOT-MANAGEMENT.md): detailed menu instructions and troubleshooting.
- [Technical guide](docs/INSTALLATION.md): hosting, restricted bots, deployments, retention, backups, and operating limits.

## Website appearance

The assistant directory and conversation pages use a shared stylesheet at
`web/assets/bric.css`. It follows the BRIC/KU website's Open Sans typography,
KU red (`#901a1e`), grey utility bar and restrained card layout. Update the CSS
variables at the top of that file to change the palette. The conversation theme
is configured separately in `web/chat.html` because ChatKit renders its own UI.

The local KU mark (`web/assets/ku-sund.svg`) and externally loaded Open Sans fonts
come from the same [KU website assets](https://github.com/ku-kom/bootstrap/tree/294f7fa35a686a0c662e08655a7319ee8ca836ae/docs)
referenced by the BRIC page source. Font URLs are pinned to that revision and use
system fallbacks if unavailable. The full KU Bootstrap stylesheet is not needed.

Publish appearance changes with `npm run deploy` after the normal checks; no
knowledge-base reindexing or database migration is required.


## Simple chat and support references

Visitors type directly into the chat; suggested-question buttons are hidden.
Answers omit internal filename citations and may link to public source pages.
Technical failures display a support reference for administrators to match against
Worker logs. See [latency and error diagnosis](docs/INSTALLATION.md#11-answer-presentation-latency-and-error-diagnosis).
