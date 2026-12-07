# BRIC Bots

BRIC Bots is a website where visitors can ask questions about BRIC services.
Each assistant focuses on one subject, such as Flow Cytometry, microscopy, or histology.

You give an assistant a name, tell it which topics it should cover, and add reference documents.
It uses those documents to help answer visitors' questions and is instructed to decline unrelated requests.
Answers can still be wrong: check important information with the facility.

Visitors do not need to install software. They open the website and choose an assistant:

**https://bots.brichpc.info**

## Choose your guide

| What do you need to do? | Guide |
|---|---|
| Create an assistant, add documents, change its instructions, or remove it | [Create and maintain bots](docs/BOT-MANAGEMENT.md) |
| Install the system, configure hosting, or publish changes | [Technical installation and operations](docs/INSTALLATION.md) |

## For people managing content

After a technician has prepared your computer, open the project folder in a terminal and run:

```bash
./manage-bots.sh
```

A numbered menu guides you through each task. You do not need to edit configuration files or run indexing commands.
Changes stay on your computer until a technician reviews and publishes them.

The repository is public. Add only documents approved for public release.

## For technicians and system administrators

The application uses a TypeScript Cloudflare Worker, D1 for conversations and usage counters,
and ChatKit for the chat interface. It calls the OpenAI Responses API directly.
Python is only needed for managing and extracting knowledge documents.

See the [technical guide](docs/INSTALLATION.md) for setup, secrets, deployment, testing, and operational limits.
