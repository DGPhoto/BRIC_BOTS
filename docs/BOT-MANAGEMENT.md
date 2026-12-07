# Create and maintain BRIC bots

This guide is for facility staff and anyone responsible for the assistants' content.
A technician must first install the tools on your computer. You do not need to configure Cloudflare or handle API keys.

## What is a bot?

A bot is a chat assistant dedicated to one subject.
For example, a Histocore bot could explain histology services and sample preparation.
Its documents are separate from the documents used by other bots. When answering, it can search for relevant passages, inspect a named document, and search again if information is missing. It cannot run commands on the cluster or check live availability.

You manage three things:

- **Details:** its name, short description, and topics it may answer.
- **Instructions:** how it should help visitors, such as when to recommend contacting staff.
- **Documents:** the reference material it uses when answering questions.

The website address is based on the bot's short name, for example:
`https://bots.brichpc.info/bots/histocore`.

## Open the manager

Open a terminal in your BRIC_BOTS project folder and run:

```bash
./manage-bots.sh
```

If you see a setup message, contact your technician. No administrator password is needed to use the manager after setup.

Choose a menu number and press Enter:

| Option | What it does |
|---|---|
| 1 | Create a new bot |
| 2 | Add a document or replace an existing document |
| 3 | Remove a document |
| 4 | Change a bot's details or instructions |
| 5 | Remove a bot |
| 6 | Restore a removed bot from a local backup |
| 7 | List bots and their addresses |
| 0 | Exit |

**Changes are local drafts. They do not change the live website until a technician publishes them.**
If your team uses automatic deployment, the technician should explain the review and publishing process.

## Create a bot

1. Choose **1 — Create a bot**.
2. Enter a display name, such as `Histology and Microscopy`.
3. Accept the suggested short address name, or enter something like `histocore`.
4. Describe its topics, for example: `BRIC histology services, tissue preparation, staining and slide scanning`.
5. Review the description and instructions. Press Enter to keep a suggested value.
6. Choose **2 — Add a document** to give the bot reference material.

Short address names contain lowercase letters, numbers, and hyphens, with no spaces.
They cannot be longer than 48 characters. The manager checks the name for you.

New bots are public. Ask your technician if you need access restrictions.
Do not rename the bot's short address by renaming folders; ask the technician to handle address changes.

## Add or replace a document

1. Choose **2** and select the bot by number.
2. Enter the full path to the document on your computer, without surrounding quotes.
   For example: `/home/david/Documents/service-guide.pdf`.
3. If a document with that filename already exists, confirm whether to replace it.
4. Optionally enter the original source URL.

The manager copies the file into the bot's document folder and makes its text searchable automatically.
Your original file stays in its original location.
A URL records the source; it does not download the linked page or its attachments.

Accepted formats are PDF, Word `.docx`, HTML, Markdown `.md`, and plain text `.txt`.
Scanned PDFs need text recognition (OCR) first. Ask for help if the manager cannot find readable text.
Check documents containing tables: automatic extraction can lose their meaning.

Only add materials approved for this public repository. Do not upload personal data, credentials, or confidential research.

## Remove a document

Choose **3**, select the bot, select the document, and confirm.
The manager updates the searchable text automatically.
The live bot stops using it after publication. The document may remain in Git history and local backups.

## Change details and instructions

Choose **4** and select the bot.
Press Enter to keep an existing value.
You can change the name shown to visitors, its description, its allowed topics, and its specific instructions.

To replace instructions, answer `y`, enter your text, then type `END` on a separate line.
For example:

```text
Help researchers choose the appropriate histology service.
Use the reference documents for sample requirements and contacts.
If a requirement is missing, recommend contacting facility staff.
Reply in the visitor's language.
END
```

Shared rules also apply to every bot. A technician manages those rules.

## Remove a bot

1. Choose **5** and select the bot.
2. Check the displayed name carefully.
3. Type its short address name to confirm, such as `histocore`.

The manager saves a local backup and removes the bot from your working copy.
After publication, it disappears from the website and its chat address stops working.
Other bots are unaffected.

Removing a bot does not delete historical conversations from the database, remove old Git history,
or remove copies of documents from other computers. Ask your technician if data cleanup is required.

## Undo a removal

On the same computer, choose **6** and select the saved backup.
If a bot with that address already exists, the manager stops instead of overwriting it.
Ask your technician for help restoring an older version of an existing bot.

Backups are local to this computer and are not uploaded to GitHub. They are a convenience, not a substitute for institutional backups.

## Make changes visible on the website

Exit with **0** and tell your technician which bots you changed.
The technician reviews, tests, saves, and publishes the changes.
After publication, check the bot on the website with a few relevant questions.
Check that answers cite appropriate documents and decline unrelated questions.

For maintainers performing publication themselves, follow [Save and publish after using the manager](../README.md#save-and-publish-after-using-the-manager). Always return to the repository root before staging files. Git's scrollable viewer closes with **q**; the documented commands avoid it with `--no-pager`.

## Troubleshooting

| Message or problem | What to do |
|---|---|
| Setup is missing | Ask a technician to prepare the Bot Manager |
| No readable text | Use a document containing selectable text, or request OCR |
| Address name already exists | Choose another short name |
| An update failed | Read the message; document/detail changes are restored from backup if indexing fails |
| Website still shows old content | Ask whether the technician has published your changes |
| Wrong or missing answer | Check the documents and ask the facility to verify the information |
