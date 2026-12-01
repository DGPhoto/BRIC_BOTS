PRAGMA foreign_keys = ON;
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  bot TEXT NOT NULL,
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  title TEXT,
  lock_token TEXT,
  lock_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX threads_owner ON threads(bot, owner, created_at, id);
CREATE TABLE items (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  data TEXT NOT NULL
);
CREATE INDEX items_thread ON items(thread_id, seq);
CREATE TABLE quotas (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX quotas_expiry ON quotas(expires);
