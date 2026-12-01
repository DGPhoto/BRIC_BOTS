import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BOTS_DIR = Path(os.getenv("BOTS_DIR", ROOT / "bots"))

@dataclass(frozen=True)
class Bot:
    id: str
    name: str
    description: str
    scope: str
    access: str
    prompts: list[str]
    directory: Path
    model: str
    daily_requests: int

    def instructions(self):
        return (ROOT / "instructions.md").read_text() + "\n\n" + (
            self.directory / "instructions.md"
        ).read_text()

    def public_data(self):
        return {key: getattr(self, key) for key in
                ("id", "name", "description", "access", "prompts")}

def load_bot(bot_id: str) -> Bot:
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,47}", bot_id):
        raise KeyError(bot_id)
    directory = BOTS_DIR / bot_id
    try:
        data = json.loads((directory / "bot.json").read_text())
    except FileNotFoundError:
        raise KeyError(bot_id) from None
    access = data.get("access", "public")
    if access not in {"public", "restricted"}:
        raise ValueError(f"Invalid access for {bot_id}")
    return Bot(
        id=bot_id, name=data["name"], description=data["description"],
        scope=data["scope"], access=access, prompts=data.get("prompts", []),
        directory=directory, model=data.get("model") or os.getenv("OPENAI_MODEL", ""),
        daily_requests=int(data.get("daily_requests", 100)),
    )

def list_bots():
    return [load_bot(p.parent.name) for p in sorted(BOTS_DIR.glob("*/bot.json"))]
