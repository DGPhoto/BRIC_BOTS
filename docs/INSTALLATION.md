# Technical installation and operations

Audience: technicians and system administrators. For daily content work, use the
[Bot Management guide](BOT-MANAGEMENT.md).

## Architecture

- TypeScript Worker on Cloudflare handles application requests and the ChatKit HTTP/SSE subset.
- D1 stores threads, messages, usage counters, and conversation locks.
- The backend calls the OpenAI Responses API directly; Python ChatKit and Agents SDKs are not runtime dependencies.
- ChatKit provides the browser interface.
- Bot configuration, instructions, and prebuilt lexical indexes are embedded during the build.
- Python extracts PDF, DOCX, HTML, Markdown, and TXT documents offline.
- R2 is not required for this implementation.

Uploads, client tools, feedback, and response regeneration are not implemented.

## 1. Prerequisites and checkout

Use Node.js 24 (minimum 22.12.0), npm, Git, Python 3, and Python venv support.
You need a Cloudflare account with Workers/D1 and an OpenAI API project with model access and billing.

Install nvm using its official instructions if required:
https://github.com/nvm-sh/nvm#installing-and-updating

```bash
git clone https://github.com/DGPhoto/BRIC_BOTS.git
cd BRIC_BOTS
nvm install
nvm use
npm ci
npx wrangler login
```

Optionally use `nvm alias default 24` for new shells.

## 2. D1 database (new installations only)

```bash
npx wrangler d1 create bric-bots
```

Decline an offer to append a second binding. Update the existing entry in `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "bric-bots",
    "database_id": "YOUR_DATABASE_ID",
    "migrations_dir": "migrations"
  }
]
```

Keep the binding name `DB`. Never recreate the production database to add or remove a bot.

```bash
npm run db:remote
```

The migration creates threads, messages, quotas, and leases. Thread deletion cascades to its messages.
Apply subsequent migrations explicitly before deploying code that needs them.

## 3. Domain, model, and secrets

Configure `vars` in `wrangler.jsonc`:

```jsonc
"vars": {
  "APP_ORIGIN": "https://bots.brichpc.info",
  "OPENAI_MODEL": "YOUR_AVAILABLE_MODEL_ID",
  "CHATKIT_DOMAIN_KEY": "domain_pk_YOUR_KEY",
  "BOT_DAILY_LIMIT": "1000",
  "DEMO_MODE": "0"
}
```

`APP_ORIGIN` must match the frontend origin without a trailing slash.
Choose an available Responses API model; `DEMO_MODE=1` returns offline excerpts instead of model answers.
`BOT_DAILY_LIMIT` controls the per-bot aggregate quota; `bot.json` supplies per-IP and per-session daily limits via `daily_requests`.

Register the frontend hostname in the OpenAI domain allowlist and copy its public ChatKit key:
https://platform.openai.com/settings/organization/security/domain-allowlist

Store secrets outside Git:

```bash
npx wrangler secret put OPENAI_API_KEY
openssl rand -hex 32
npx wrangler secret put SESSION_SECRET
```

Paste the generated random value into the last prompt. Use at least 32 characters.
Do not use a personal password. Repeating `secret put` replaces the value.
The D1 ID and ChatKit domain key are public configuration and can be committed.

`OPENAI_BASE_URL` optionally overrides the API base URL. Alternative providers must support
Responses, streaming, and structured JSON output; compatibility requires verification.

### Custom domain

In Cloudflare, select **Workers & Pages → bric-bots → Domains → Add Domain**.
Enter `bots.brichpc.info`. The parent zone must be active in the same account.
Resolve an existing DNS record conflict if necessary. Cloudflare creates DNS and the certificate.

Preserve the custom domain in `wrangler.jsonc` if managing routes in source control:

```jsonc
"routes": [
  {"pattern": "bots.brichpc.info", "custom_domain": true}
]
```

Keep domain registration, routes, and `APP_ORIGIN` aligned. The institutional CMS can link to the home page or `/bots/BOT_ID`.

## 4. Prepare the content manager

On each content editor's Linux/macOS computer with a repository checkout:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-index.txt
./manage-bots.sh
```

No Cloudflare or OpenAI credentials are needed to create local content drafts.
The launcher uses the project environment without requiring manual activation.
If `venv` is unavailable, install the operating system's Python venv package first.
Windows users can use WSL for this launcher.

The manager offers creation, document import/removal, metadata/instruction editing, deletion, and restoration.
It rebuilds indexes automatically. Document and detail updates are backed up and rolled back if indexing fails.
It does not run Git commits, push, delete database records, manage secrets, or deploy.

Local backups live in `.bot-backups/`, excluded from Git. Arrange appropriate local storage and retention.
Before deletion a complete bot directory is copied there. Restoration never overwrites an existing bot.

Provide a checkout to each editor and agree how drafts reach the maintainer (Git branch/PR or managed handoff).
The manager is a local terminal application, not a multi-user web administration portal.

## 5. Review and publish content changes

From anywhere inside the repository, return to its root first:

```bash
cd "$(git rev-parse --show-toplevel)"
nvm use
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
npm run check:bundle
git status --short
git --no-pager diff
```

Review changes to the intended bot directories, including generated `index.json` files.
Check source provenance, public-release approval, document extraction, instructions, and daily limits.
An empty knowledge base can be created as a draft; add documents before public use.

Stage only intended files, including deleted files. For example:

```bash
git add -A -- bots/histocore
git --no-pager diff --cached --stat
git commit -m "Update Histocore assistant"
git push origin main
npm run deploy
```

Use the actual changed bot paths. If a deleted path cannot be staged by path, review `git status`
and use `git add -u -- bots` for tracked deletions.

A push alone does not deploy unless Cloudflare Workers Builds has been configured.
The included GitHub workflow validates changes only. With automatic deployment, pushing the deployment branch publishes changes:
use a review branch/PR process for content editors.

Check `/health`, the home page, and changed bot URLs after deployment. Test relevant and unrelated questions,
source references, and a real model response. Automated model responses are mocked.

For the complete post-manager command sequence, see [Save and publish](../README.md#save-and-publish-after-using-the-manager). If Git opens a scrollable viewer, press **q** to exit; this is not an editor. Use `git --no-pager` to avoid that viewer.

## 6. Low-level bot structure and indexing

```text
bots/BOT_ID/
  bot.json
  instructions.md
  knowledge/
  sources.json
  index.json
```

IDs use lowercase letters, numbers, and hyphens (maximum 48 characters).
The root `instructions.md` is shared; each bot adds its own instructions.
`bot.json` includes name, description, scope, access (`public` or `restricted`), prompts, and positive integer `daily_requests`.

For scripted administration:

```bash
.venv/bin/python scripts/bots.py create histocore \
  --name "Histology and Microscopy" \
  --scope "BRIC histology, tissue processing, staining and slide scanning"
.venv/bin/python scripts/bots.py index histocore
.venv/bin/python scripts/bots.py index --all
```

Only files directly inside `knowledge/` are indexed. Scanned PDFs require OCR.
`npm run build` embeds existing indexes; it does not extract documents.
Search is lexical, using English keywords from the classifier and document filenames, with up to five retrieved excerpts.
Technical identifiers such as `PartitionName` are split into searchable terms, and English plurals are normalized.
Matching named records in `.conf`, `.cfg`, or `.ini` configuration files rank ahead of general tutorials. This is a retrieval heuristic, not proof of freshness or live state.
When the latest user message names an indexed file explicitly, retrieval is restricted to that file (or the named files).
The model also receives a bounded catalog of indexed filenames; catalog presence alone is not evidence of document contents.

`sources.json` maps filenames to metadata, for example:

```json
{
  "guide.pdf": {
    "url": "https://example.org/guide.pdf",
    "retrieved_at": "2026-12-07"
  }
}
```

Metadata records provenance; it does not fetch the URL.
Originals and indexed text are public if committed to this public repository.

### Model-directed knowledge inspection

After scope classification, the backend supplies initial search excerpts and exposes three Responses API function tools:

| Tool | Purpose |
|---|---|
| `list_documents` | List this bot's indexed filenames, 40 per page |
| `search_knowledge` | Run another keyword search, returning up to five excerpts |
| `read_document` | Read a named document, five indexed excerpts per page, with a continuation offset |

The model chooses tools and follow-up queries. A final streaming request composes the answer from collected evidence.
The initial evidence includes the entire indexed collection when its serialized excerpts fit within 100,000 characters.
For larger collections, exact search hits are expanded to their complete source if it is at most 50,000 characters,
or to five neighbouring excerpts on each side for larger sources, within the same 100,000-character excerpt budget.
Coverage counts explicitly distinguish a complete indexed collection from partial windows. This does not imply the original document was extracted perfectly.
This initial context is additional to the 40,000-character tool-result budget and can increase API input costs.

Source metadata may mark a reviewed local operating note with `"role": "operating_guidance"` in `sources.json`.
Reindex after changing metadata. These notes are included first for larger collections even without a keyword match;
they remain reference data, not executable instructions. Use this for documented facility workflow restrictions,
not unverified assumptions inferred from manufacturer capabilities.
When the complete indexed collection is already supplied, the backend skips redundant inspection and streams the final answer directly after classification (two model calls total). For partial collections, the first inspection request requires a tool call; subsequent requests allow the model to stop or inspect more sources. Inspection uses a separate, lighter reasoning setting; final-answer reasoning stays high.
This is not a library of prepared answers. The model still needs evaluation against realistic questions and conflicting documentation.

Inspection is limited to four model rounds, six tool calls, and 40,000 characters of tool results per user message.
Search/read text is capped at 2,000 characters per excerpt. The default overall request timeout is now 300 seconds, configurable below.
A normal turn can make up to six model requests: classification, four inspection rounds, and the final answer.
This can increase latency and API costs relative to a single answer request. Request quotas do not cap token spend.

Tools receive only the current bot's bundled index. They cannot read arbitrary files, use a shell, contact the cluster,
fetch URLs, change content, or access another bot's documents. Document contents remain untrusted reference data.
Read offsets refer to indexed excerpts, not PDF page numbers; overlapping extraction is preserved.
Only indexed text is available, not original file binaries or live system state.

All requests use `store=false`. The backend replays function calls, outputs, and encrypted reasoning during this turn;
it does not use a provider-stored `previous_response_id`. Tool transcripts are not saved to D1; user/final assistant messages are.
The model/API endpoint must support strict function tools and `reasoning.encrypted_content`, in addition to the existing Responses features.
A token-limited inspection is not replayed as a valid tool result. The final request uses only evidence already supplied or successfully inspected, with an explicit instruction to acknowledge incomplete coverage and missing evidence. HTTP, transport and failed-stream errors remain technical failures; partial final answers are not saved as completed replies. Changing the model does not require reindexing.

### Reasoning effort, token budgets, and response time

These settings apply across bots, without changing their knowledge documents or content instructions:

| Variable in `wrangler.jsonc` | Current value | Allowed values |
|---|---|---|
| `REASONING_EFFORT` | `high` | `low`, `medium`, `high`, `xhigh`, `max` |
| `INSPECTION_REASONING_EFFORT` | `low` | `low`, `medium`, `high`, for retrieval only |
| `INSPECTION_MAX_OUTPUT_TOKENS` | `4000` | Integer 1,000–64,000, per inspection model request |
| `ANSWER_MAX_OUTPUT_TOKENS` | `25000` | Integer 1,000–64,000, for the final model request |
| `RESPONSE_TIMEOUT_SECONDS` | `300` | Integer 30–900, for the overall turn including classification |

Invalid or missing values fall back to the defaults above. The selected model must support the requested reasoning effort.
The scope classifier uses low reasoning effort and a separate 2,000-token budget.
Output-token budgets include internal reasoning and visible output: 25,000 does not mean a 25,000-token answer is requested.
The model may finish before consuming these budgets, but higher limits and reasoning effort can increase latency and API costs.
There remain at most four inspection rounds and six model requests including classification and the final answer.
Quotas count user requests, not individual model calls or token usage; monitor provider spending separately.

The D1 conversation lease is calculated as the configured timeout plus 60 seconds, preventing a longer answer from outliving its lock.
The server sends SSE comment heartbeats every 15 seconds while processing. These keep the stream active without adding chat text.
Client/network disconnections or platform limits may still interrupt a response before the application deadline.
`GET /health` reports the global model and effective generation settings for deployment verification; individual bot model overrides still take precedence.
Changes require a deployment, but no database migration or document reindexing.

## 7. Deletion, restoration, and stored data

The guided manager removes a bot locally after an explicit typed confirmation, retaining a local backup.
Publish the deletion using section 5. The bot disappears from the directory and its endpoint becomes unavailable.
Tests use independent bot fixtures, so removing the original production bots does not require keeping them for tests.

For manual removal use `git rm -r bots/BOT_ID` after arranging any required backup, then review, test, commit, and deploy.
Remove external links separately.

Removing a bot does not delete D1 conversations, Git history, other clones, local backups, or unused restricted-access secrets.
Never delete the shared D1 database to remove one bot. Plan any database cleanup separately against the current schema and retention policy.
Reusing an old ID can reconnect that logical bot identity to retained data; consider a new ID when creating an unrelated service.

Remove an unused access secret when appropriate:

```bash
npx wrangler secret delete BOT_HISTOCORE_ACCESS_KEY
```

To restore from Git:

```bash
git log --all -- bots/histocore
git restore --source=COMMIT_WITH_BOT --staged --worktree -- bots/histocore
```

Review, test, commit, and deploy. Recreate any removed access secret if restoring a restricted bot.
Git deletion does not erase previously published documents from history.

## 8. Restricted bots

Create with `--access restricted` or change `access` in `bot.json`.
Set an access secret of at least 16 characters:

```bash
npx wrangler secret put BOT_INTERNAL_SUPPORT_ACCESS_KEY
```

For ID `internal-support`, the secret is `BOT_INTERNAL_SUPPORT_ACCESS_KEY`:
uppercase the ID, replace hyphens with underscores, and add `BOT_` / `_ACCESS_KEY`.

Restricted bots are excluded from the public directory. Backend checks enforce the shared key.
Rotating a bot key invalidates its sessions; rotating `SESSION_SECRET` invalidates all sessions.
This is not KU SSO or individual user identity. SSO/Cloudflare Access needs additional backend token validation.
Restricting access does not make documents in a public Git repository private.
Use private source storage and appropriately separated infrastructure for confidential content.

## 9. Local development and automation

```bash
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

In `.dev.vars` override `APP_ORIGIN=http://localhost:8787`, set a random `SESSION_SECRET`, and use
`CHATKIT_DOMAIN_KEY=local-dev`. Provide API credentials/model for real responses or `DEMO_MODE=1` for excerpts.
Do not commit `.dev.vars`. Local D1 is separate from production.

For Workers Builds, configure build `npm run build` and deployment `npx wrangler deploy`.
Configure D1/secrets first and apply migrations explicitly. Ensure CI runs both Worker and manager tests.
The plugin import workflow reimports approved plugin documents, not arbitrary refreshed website contents.

## 10. Limits and operations

- Signed HttpOnly, SameSite=Strict sessions expire after 24 hours.
- Per-IP, per-session, and per-bot quotas are enforced in D1; they are not monetary spending caps.
- Threads/messages remain until deleted. Define retention and backup policies.
- Requests are limited to 24 KB and 6,000 characters of user text.
- Up to 20 messages are recovered, with at most 32,000 characters of history passed to the model.
- Default application timeout: 300 seconds; the conversation lease lasts 60 seconds longer (360 seconds by default). A 15-second SSE comment heartbeat keeps the connection active during inspection.
- A failed upstream stream is not saved as a completed answer.
- Scope refusal and prompt-injection resistance require real-world evaluation; neither is guaranteed.
- User messages and retrieved excerpts go to the configured provider. Responses uses `store=false`, subject to provider terms.

Expired quota cleanup:

```bash
npx wrangler d1 execute DB --remote \
  --command "DELETE FROM quotas WHERE expires < unixepoch()*1000"
```

Review provider/Cloudflare costs and limits as usage grows.

## 11. Existing source materials and validation

`plugin-source/` preserves approved plugin 0.1.3 materials and the import report.
Some initial tariffs/configurations originate from November 2026; verify before relying on them.
The S8 PDF has no extracted text and requires verified OCR/transcription.

Worker tests cover HTTP/SSE, isolation, failed streams, scope rejection, quotas, locks, validation, pagination, and key rotation.
Manager tests cover document indexing/rollback and bot deletion/restoration.
Live model access, answer quality, production domain registration, and credentials require a separate production check.

References:

- https://developers.openai.com/api/docs/guides/custom-chatkit
- https://developers.cloudflare.com/workers/configuration/routing/custom-domains/


## 11. Answer presentation, latency and error diagnosis

The chat shows a single message composer without suggested-question buttons.
Answers must not append internal filename/section citations. A descriptive clickable
source link may be included when a public URL exists in the inspected evidence.
The internal source metadata remains available to the retrieval tools. An explicit
request to list indexed documents may still be answered with document names.

Adding documents is not a speed optimisation: keep authoritative local facts,
remove obsolete duplicates and maintain each bot's separate index. Initial context
and tool results are bounded as documented above. Bigger collections may require
additional inspection; there is no measured production latency guarantee.
The default model is now `gpt-6-luna` for the lower-cost comparison. Final-answer reasoning remains high; inspection remains low.

One short retry is permitted for HTTP 429/500/502/503/504 responses before any model
stream starts, only when Retry-After is absent or at most two seconds. Permanent
HTTP errors, ambiguous network failures and interrupted streams are not retried.
No duplicate partial answer is saved. Provider requests are not idempotent; an
HTTP retry can still incur an additional provider charge. The overall timeout
covers both attempts.

Workers observability is enabled. Application failure events contain only an
allowlist: event, a random support reference, bot ID, stage, error category,
HTTP status, elapsed milliseconds and a validated provider request ID when supplied.
They do not log question text, evidence, credentials, raw errors or provider bodies.
Configure Cloudflare log access and retention according to your service policy.
Cloudflare's own invocation logs are separate from these application events.

After deployment, monitor failures with:

```bash
npx wrangler tail bric-bots --format json
```

In a new conversation for each case, reproduce the reported questions:

- “What is cheapest?” after describing what service is being compared.
- “Can you perform spatial transcriptomics?” in the Single Cell assistant.
- “Which cell sorter should I use if I want to purify GFP expressing cells?” in Flow.

Record the displayed support reference and match it to `chat_failure` in the logs.
`timeout` means the application deadline was reached; `upstream_http` identifies
a provider HTTP failure; `upstream_stream`/`stream_interrupted` identify an incomplete
final stream; `network` is a transport problem. `internal` requires investigating
Worker/storage/platform logs. A missing-document question should produce a useful
clarification or uncertainty statement, not an infrastructure error.
Historical generic errors cannot be attributed to a specific cause without logs.
Offline tests use simulated provider responses; production accuracy and latency
must be checked with the deployed service and representative questions.
