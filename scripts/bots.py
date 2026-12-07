"""Manage bots and build per-bot lexical search indexes."""
import argparse
import json
import re
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from types import SimpleNamespace
BOTS_DIR = Path(__file__).resolve().parents[1] / "bots"

def load_bot(bot_id):
    directory = BOTS_DIR / bot_id
    data = json.loads((directory / "bot.json").read_text())
    return SimpleNamespace(id=bot_id, directory=directory, **data)

def list_bots():
    return [load_bot(p.parent.name) for p in sorted(BOTS_DIR.glob("*/bot.json"))]

def extract(path):
    suffix = path.suffix.casefold()
    if suffix == ".pdf":
        from pypdf import PdfReader
        return [(f"page {i+1}", p.extract_text() or "") for i, p in enumerate(PdfReader(path).pages)]
    if suffix == ".docx":
        from docx import Document
        doc = Document(path)
        # Preserve document order including table rows.
        from docx.table import Table
        from docx.text.paragraph import Paragraph
        parts = []
        for element in doc.element.body.iterchildren():
            if element.tag.endswith("}p"):
                parts.append(Paragraph(element, doc).text)
            elif element.tag.endswith("}tbl"):
                parts.append("\n".join(" | ".join(c.text for c in r.cells)
                                       for r in Table(element, doc).rows))
        return [("document", "\n\n".join(parts))]
    if suffix in {".html", ".htm"}:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(path.read_text(encoding="utf-8"), "html.parser")
        for el in soup(["script", "style", "nav", "footer"]):
            el.decompose()
        # A table becomes labelled rows, repeating headers for retrieval.
        for table in soup.find_all("table"):
            rows = table.find_all("tr")
            texts = [[" ".join(c.stripped_strings) for c in r.find_all(["td", "th"], recursive=False)] for r in rows]
            lines = []
            header = " | ".join(texts[0]) if texts else ""
            for row in texts[1:]:
                lines.append(header + "\n" + " | ".join(row))
            table.replace_with("\n\n".join(lines or [header]))
        return [("document", soup.get_text("\n", strip=True))]
    if suffix in {".md", ".txt", ".conf"}:
        return [("document", path.read_text(encoding="utf-8"))]
    raise ValueError(f"Unsupported document format: {path.name}")

def index_bot(bot):
    manifest_path = bot.directory / "sources.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    chunks = []
    for path in sorted((bot.directory / "knowledge").glob("*")):
        if path.name.startswith(".") or path.is_dir():
            continue
        if path.suffix.casefold() == ".css":
            print(f"Skipping stylesheet (not knowledge text): {path.name}", file=sys.stderr)
            continue
        for location, text in extract(path):
            if not text.strip():
                print(f"WARNING: no extractable text: {path.name}, {location}", file=sys.stderr)
            # Overlap preserves context; HTML table headings are repeated above.
            for offset in range(0, len(text), 1500):
                fragment = text[offset:offset+2000].strip()
                if fragment:
                    chunks.append({
                        "source": f"{path.name} — {location}",
                        "text": fragment,
                        **manifest.get(path.name, {}),
                    })
    dest = bot.directory / "index.json"
    temp = dest.with_suffix(".tmp")
    temp.write_text(json.dumps(chunks, ensure_ascii=False, indent=2))
    temp.replace(dest)
    print(f"{bot.id}: {len(chunks)} searchable chunks")

def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create")
    create.add_argument("id")
    create.add_argument("--name", required=True)
    create.add_argument("--scope", required=True)
    create.add_argument("--access", choices=["public", "restricted"], default="public")
    index = commands.add_parser("index")
    index.add_argument("id", nargs="?")
    index.add_argument("--all", action="store_true")
    commands.add_parser("list")
    args = parser.parse_args()
    if args.command == "create":
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,47}", args.id):
            parser.error("Use a lowercase slug with at most 48 characters.")
        path = BOTS_DIR / args.id
        if path.exists():
            parser.error("Bot already exists; choose a different ID.")
        path.mkdir(parents=True)
        (path / "knowledge").mkdir()
        (path / "knowledge" / ".gitkeep").touch()
        (path / "bot.json").write_text(json.dumps({
            "name": args.name, "description": f"Ask about {args.name}.",
            "scope": args.scope, "access": args.access, "daily_requests": 100,
            "prompts": ["What services can you help me with?"],
        }, indent=2))
        (path / "instructions.md").write_text(
            f"You assist users with {args.scope}.\n"
            "Use only the documents configured for this bot.\n")
        (path / "sources.json").write_text("{}\n")
        index_bot(load_bot(args.id))
        print(f"Created {args.id}. Add documents to {path}/knowledge and run index.")
    elif args.command == "index":
        if not args.all and not args.id:
            parser.error("Specify a bot ID or --all.")
        for bot in list_bots() if args.all else [load_bot(args.id)]:
            index_bot(bot)
    else:
        for bot in list_bots():
            print(f"{bot.id}\t{bot.access}\t{bot.name}")

if __name__ == "__main__":
    main()
