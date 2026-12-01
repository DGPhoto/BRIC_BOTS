import json
import math
import re
from collections import Counter
from functools import lru_cache

def tokens(text):
    return re.findall(r"[^\W_]{2,}", text.casefold())

@lru_cache(maxsize=32)
def load_index(path, modified):
    return json.loads(path.read_text())

def search(bot, query, limit=5):
    path = bot.directory / "index.json"
    if not path.exists():
        return []
    chunks = load_index(path, path.stat().st_mtime_ns)
    terms = set(tokens(query))
    scored = []
    for chunk in chunks:
        words = Counter(tokens(chunk["text"]))
        score = sum(math.log1p(words[t]) for t in terms)
        if score:
            scored.append((score, chunk))
    return [chunk for _, chunk in sorted(scored, key=lambda x: x[0], reverse=True)[:limit]]
