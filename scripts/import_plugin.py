"""Import public attachments listed in the approved plugin snapshot."""
import hashlib
import json
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "plugin-source"
DOCUMENTS = SNAPSHOT / "skills/core-facility-guide/references/documents"
inventory = json.loads((SNAPSHOT / "inventory.json").read_text())
report = {"plugin_version": inventory["plugin"]["version"], "files": [], "indexes": {}}
for entry in inventory["files"]:
    path = SNAPSHOT / entry["path"]
    result = {"path": entry["path"]}
    if path.exists():
        result.update(status="included", size=path.stat().st_size)
    elif entry.get("url"):
        try:
            request = urllib.request.Request(entry["url"], headers={"User-Agent": "BRIC-Knowledge-Import/1.0"})
            raw = None
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(request, timeout=60) as response:
                        raw = response.read(25_000_001)
                    break
                except Exception:
                    if attempt == 2:
                        raise
                    time.sleep(2)
            if raw is None or len(raw) > 25_000_000:
                raise ValueError("Invalid attachment size")
            suffix = path.suffix.lower()
            if suffix == ".pdf" and b"%PDF-" not in raw[:1024]:
                raise ValueError("Response is not PDF")
            if suffix == ".docx" and not raw.startswith(b"PK"):
                raise ValueError("Response is not DOCX")
            if len(raw) != entry["size_bytes"]:
                raise ValueError("Public document changed size since the plugin snapshot")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
            result.update(status="included", size=len(raw),
                          sha256=hashlib.sha256(raw).hexdigest(), url=entry["url"])
        except Exception as error:
            result.update(status="unavailable", reason=type(error).__name__ + ": " + str(error))
    else:
        result.update(status="unavailable", reason="No public download URL in plugin references")
    report["files"].append(result)

reference = DOCUMENTS / "BRIC_Core_Facilities_Original(1).html"
soup = BeautifulSoup(reference.read_text(), "html.parser")
for bot_id, section_id in (
    ("core-facilities", None),
    ("flow", "facs"),
    ("lasm", "laboratory-automation-screening-and-microscopy-lasm"),
):
    target = ROOT / "bots" / bot_id / "knowledge"
    target.mkdir(parents=True, exist_ok=True)
    section = soup if section_id is None else soup.find("section", id=section_id)
    if section is None:
        raise ValueError("Missing source section: " + str(section_id))
    (target / "bric-reference.html").write_text(str(section), encoding="utf-8")
    for path in DOCUMENTS.iterdir():
        if path.suffix not in {".pdf", ".docx"}:
            continue
        if bot_id == "core-facilities":
            shutil.copy2(path, target / path.name)
        elif bot_id == "flow" and any(term in path.name for term in
                ("S8_", "AriaIII", "Melody", "Fortesa", "celesta", "FSC_Area")):
            shutil.copy2(path, target / path.name)
        elif bot_id == "lasm" and path.name == "LASM_ERDA_Filters.pdf":
            shutil.copy2(path, target / path.name)
    if bot_id in {"flow", "core-facilities"}:
        shutil.copy2(DOCUMENTS / "BRIC_Flow_Cytometry_Knowledge(2).html",
                     target / "flow-learning.html")
    if bot_id in {"lasm", "core-facilities"}:
        shutil.copy2(SNAPSHOT / "skills/core-facility-guide/references/lasm-source.md",
                     target / "lasm-source.md")
    sources = {"bric-reference.html": {
        "url": "https://www.bric.ku.dk/core-facilities/" + (section_id + "/" if section_id else ""),
        "retrieved": "2026-11-11"}}
    for path in target.iterdir():
        for item in inventory["files"]:
            if Path(item["path"]).name == path.name and item.get("url"):
                sources[path.name] = {"url": item["url"]}
    (target.parent / "sources.json").write_text(json.dumps(sources, indent=2))
subprocess.run([sys.executable, "scripts/bots.py", "index", "--all"], cwd=ROOT, check=True)
for path in (ROOT / "bots").glob("*/index.json"):
    report["indexes"][path.parent.name] = len(json.loads(path.read_text()))
report["complete"] = all(item["status"] == "included" for item in report["files"])
(SNAPSHOT / "import-report.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report, indent=2))
