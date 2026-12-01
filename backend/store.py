import os
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from pydantic import TypeAdapter
from sqlalchemy import (create_engine, MetaData, Table, Column, String, Text,
                        Integer, select, update, delete, insert)
from sqlalchemy.exc import IntegrityError
from chatkit.store import Store, NotFoundError
from chatkit.types import ThreadMetadata, ThreadItem, Page

@dataclass(frozen=True)
class Context:
    bot: Any
    owner: str

metadata = MetaData()
threads = Table("threads", metadata,
    Column("id", String(100), primary_key=True),
    Column("bot", String(48), nullable=False, index=True),
    Column("owner", String(100), nullable=False, index=True),
    Column("created", String(50), nullable=False),
    Column("data", Text, nullable=False))
items = Table("items", metadata,
    Column("id", String(100), primary_key=True),
    Column("thread", String(100), nullable=False, index=True),
    Column("created", String(50), nullable=False),
    Column("data", Text, nullable=False))
quotas = Table("quotas", metadata,
    Column("key", String(200), primary_key=True),
    Column("count", Integer, nullable=False))
item_adapter = TypeAdapter(ThreadItem)

def engine_for(url):
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    args = {"check_same_thread": False} if url.startswith("sqlite:") else {}
    return create_engine(url, connect_args=args, pool_pre_ping=True)

class SQLStore(Store[Context]):
    def __init__(self, engine):
        self.engine = engine

    def _thread(self, db, thread_id, context):
        row = db.execute(select(threads).where(
            threads.c.id == thread_id, threads.c.bot == context.bot.id,
            threads.c.owner == context.owner)).mappings().first()
        if row is None:
            raise NotFoundError("Conversation not found")
        return row

    async def load_thread(self, thread_id, context):
        with self.engine.connect() as db:
            return ThreadMetadata.model_validate_json(self._thread(db, thread_id, context)["data"])

    async def save_thread(self, thread, context):
        with self.engine.begin() as db:
            row = db.execute(select(threads.c.id).where(threads.c.id == thread.id)).first()
            if row:
                self._thread(db, thread.id, context)
                db.execute(update(threads).where(threads.c.id == thread.id)
                           .values(data=thread.model_dump_json()))
            else:
                db.execute(insert(threads).values(
                    id=thread.id, bot=context.bot.id, owner=context.owner,
                    created=thread.created_at.isoformat(), data=thread.model_dump_json()))

    def _page(self, rows, after, limit, adapter):
        ids = [row["id"] for row in rows]
        if after is not None:
            if after not in ids:
                raise NotFoundError("Cursor not found")
            rows = rows[ids.index(after) + 1:]
        data = [adapter(row["data"]) for row in rows[:limit]]
        return Page(data=data, has_more=len(rows) > limit,
                    after=data[-1].id if len(rows) > limit and data else None)

    async def load_threads(self, limit, after, order, context):
        with self.engine.connect() as db:
            sort = threads.c.created.asc() if order == "asc" else threads.c.created.desc()
            rows = db.execute(select(threads).where(
                threads.c.bot == context.bot.id, threads.c.owner == context.owner)
                .order_by(sort, threads.c.id)).mappings().all()
        return self._page(rows, after, limit, ThreadMetadata.model_validate_json)

    async def load_thread_items(self, thread_id, after, limit, order, context):
        with self.engine.connect() as db:
            self._thread(db, thread_id, context)
            sort = items.c.created.asc() if order == "asc" else items.c.created.desc()
            rows = db.execute(select(items).where(items.c.thread == thread_id)
                              .order_by(sort, items.c.id)).mappings().all()
        return self._page(rows, after, limit, item_adapter.validate_json)

    async def add_thread_item(self, thread_id, item, context):
        await self.save_item(thread_id, item, context)

    async def save_item(self, thread_id, item, context):
        if item.thread_id != thread_id:
            raise NotFoundError("Conversation mismatch")
        with self.engine.begin() as db:
            self._thread(db, thread_id, context)
            existing = db.execute(select(items.c.thread).where(items.c.id == item.id)).first()
            if existing and existing[0] != thread_id:
                raise NotFoundError("Item not found")
            if existing:
                db.execute(update(items).where(items.c.id == item.id)
                           .values(data=item.model_dump_json()))
            else:
                db.execute(insert(items).values(id=item.id, thread=thread_id,
                    created=item.created_at.isoformat(), data=item.model_dump_json()))

    async def load_item(self, thread_id, item_id, context):
        with self.engine.connect() as db:
            self._thread(db, thread_id, context)
            row = db.execute(select(items.c.data).where(
                items.c.id == item_id, items.c.thread == thread_id)).first()
            if row is None:
                raise NotFoundError("Item not found")
            return item_adapter.validate_json(row[0])

    async def delete_thread_item(self, thread_id, item_id, context):
        with self.engine.begin() as db:
            self._thread(db, thread_id, context)
            db.execute(delete(items).where(items.c.id == item_id, items.c.thread == thread_id))

    async def delete_thread(self, thread_id, context):
        with self.engine.begin() as db:
            self._thread(db, thread_id, context)
            db.execute(delete(items).where(items.c.thread == thread_id))
            db.execute(delete(threads).where(threads.c.id == thread_id))

    async def save_attachment(self, attachment, context):
        raise ValueError("Uploads are disabled")

    async def load_attachment(self, attachment_id, context):
        raise NotFoundError("Uploads are disabled")

    async def delete_attachment(self, attachment_id, context):
        raise NotFoundError("Uploads are disabled")

    def consume_quota(self, key, maximum):
        # Conditional SQL update prevents overspending the counter across workers.
        try:
            with self.engine.begin() as db:
                db.execute(insert(quotas).values(key=key, count=0))
        except IntegrityError:
            pass
        with self.engine.begin() as db:
            changed = db.execute(update(quotas).where(
                quotas.c.key == key, quotas.c.count < maximum)
                .values(count=quotas.c.count + 1)).rowcount
        return changed == 1
