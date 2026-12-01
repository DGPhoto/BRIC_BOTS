import asyncio
import hashlib
import hmac
import json
import logging
import os
import secrets
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from itsdangerous import URLSafeTimedSerializer, BadSignature
from chatkit.server import StreamingResult
from chatkit.store import NotFoundError
from .config import ROOT, load_bot, list_bots
from .store import SQLStore, Context, metadata, engine_for
from .agent import BotServer


engine = engine_for(os.getenv("DATABASE_URL", "sqlite:///./bric-bots.db"))
store = SQLStore(engine)
server = BotServer(store)
logger = logging.getLogger("bric-bots")
SAFE_REQUESTS = {
    "threads.create", "threads.add_user_message", "threads.get_by_id",
    "threads.list", "items.list", "threads.update", "threads.delete",
}
GENERATIONS = {"threads.create", "threads.add_user_message"}

def bot_or_404(bot_id):
    try:
        return load_bot(bot_id)
    except KeyError:
        raise HTTPException(404, "Bot not found") from None

def signer():
    secret = os.getenv("SESSION_SECRET", "")
    if len(secret) < 32:
        raise HTTPException(503, "Configure SESSION_SECRET with at least 32 characters")
    return URLSafeTimedSerializer(secret, salt="bric-bots-session-v1")

def cookie_name(bot_id):
    return "bric_" + bot_id.replace("-", "_")

def session_context(request, bot):
    try:
        data = signer().loads(request.cookies.get(cookie_name(bot.id), ""), max_age=86400)
    except BadSignature:
        raise HTTPException(401, "Start a session first") from None
    if data.get("bot") != bot.id or not isinstance(data.get("owner"), str):
        raise HTTPException(401, "Invalid session")
    return Context(bot=bot, owner=data["owner"])

def check_origin(request):
    origin = request.headers.get("origin")
    allowed = os.getenv("APP_ORIGIN", "").rstrip("/")
    if os.getenv("VERCEL") and not allowed:
        raise HTTPException(503, "APP_ORIGIN is required on Vercel")
    expected = allowed or str(request.base_url).rstrip("/")
    if origin and origin != expected:
        raise HTTPException(403, "Origin not allowed")

def visitor_key(request):
    # Trust Vercel's platform header only when running on Vercel.
    ip = request.client.host if request.client else "unknown"
    if os.getenv("VERCEL"):
        ip = request.headers.get("x-vercel-forwarded-for", ip).split(",")[0].strip()
    return hmac.new(os.environ.get("SESSION_SECRET", "").encode(),
                    ip.encode(), hashlib.sha256).hexdigest()[:40]

async def small_body(request):
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 24000:
            raise HTTPException(413, "Request too large")
    try:
        data = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(400, "Invalid JSON") from None
    if not isinstance(data, dict):
        raise HTTPException(400, "Expected a JSON object")
    return bytes(body), data

def quota(key, maximum):
    if not store.consume_quota(key, maximum):
        raise HTTPException(429, "Usage limit reached. Please try again later.")

@asynccontextmanager
async def lifespan(app):
    if os.getenv("VERCEL") and not os.getenv("DATABASE_URL", "").startswith(
            ("postgres://", "postgresql://", "postgresql+psycopg://")):
        raise RuntimeError("Vercel requires a persistent PostgreSQL DATABASE_URL")
    if os.getenv("VERCEL") and os.getenv("DEMO_MODE") == "1":
        raise RuntimeError("Disable DEMO_MODE before production deployment")
    with engine.begin() as db:
        if engine.dialect.name == "postgresql":
            from sqlalchemy import text
            db.execute(text("SELECT pg_advisory_xact_lock(64789213)"))
        metadata.create_all(db)
    yield

app = FastAPI(title="BRIC Bots", lifespan=lifespan)

@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Cache-Control"] = "no-store"
    return response

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/api/bots")
def bots():
    return [b.public_data() for b in list_bots() if b.access == "public"]

@app.get("/api/bots/{bot_id}")
def bot_details(bot_id: str):
    bot = bot_or_404(bot_id)
    data = bot.public_data()
    data["domainKey"] = os.getenv("CHATKIT_DOMAIN_KEY", "")
    data["demo"] = os.getenv("DEMO_MODE") == "1"
    return data

@app.post("/api/bots/{bot_id}/session")
async def start_session(bot_id: str, request: Request):
    check_origin(request)
    bot = bot_or_404(bot_id)
    signer()  # Fail before consuming a quota if configuration is incomplete.
    _, data = await small_body(request)
    bucket = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H")
    quota(f"login:{bot.id}:{visitor_key(request)}:{bucket}", 30)
    if bot.access == "restricted":
        expected = os.getenv("BOT_" + bot.id.upper().replace("-", "_") + "_ACCESS_KEY", "")
        supplied = data.get("access_key", "")
        if not expected or not isinstance(supplied, str) or not secrets.compare_digest(expected, supplied):
            raise HTTPException(401, "Invalid access key")
    try:
        context = session_context(request, bot)
        owner = context.owner
    except HTTPException as error:
        if error.status_code != 401:
            raise
        owner = secrets.token_hex(24)
    token = signer().dumps({"bot": bot.id, "owner": owner})
    response = JSONResponse({"ok": True})
    response.set_cookie(cookie_name(bot.id), token, httponly=True,
        secure=request.url.scheme == "https" or bool(os.getenv("VERCEL")),
        samesite="strict", max_age=86400, path="/api/bots/" + bot.id)
    return response

@app.post("/api/bots/{bot_id}/chatkit")
async def chatkit(bot_id: str, request: Request):
    check_origin(request)
    bot = bot_or_404(bot_id)
    context = session_context(request, bot)
    body, data = await small_body(request)
    operation = data.get("type")
    if operation not in SAFE_REQUESTS:
        raise HTTPException(400, "Unsupported operation")
    if operation in GENERATIONS:
        day = datetime.now(timezone.utc).date().isoformat()
        quota(f"ip:{bot.id}:{visitor_key(request)}:{day}", bot.daily_requests)
        quota(f"user:{bot.id}:{context.owner}:{day}", bot.daily_requests)
        quota(f"bot:{bot.id}:{day}", int(os.getenv("BOT_DAILY_LIMIT", "1000")))
        # Uploads/client-defined tools are disabled, even with a modified browser.
        params = data.get("params", {})
        message = params.get("input", {}) if isinstance(params, dict) else {}
        if isinstance(message, dict) and message.get("attachments"):
            raise HTTPException(400, "Attachments are disabled")
    try:
        result = await server.process(body, context)
    except NotFoundError:
        raise HTTPException(404, "Conversation not found") from None
    if isinstance(result, StreamingResult):
        async def events():
            try:
                async with asyncio.timeout(120):
                    async for event in result:
                        yield event
            except Exception:
                # Do not log prompts, secrets, or upstream error bodies.
                logger.error("Stream failed for bot %s", bot.id)
                yield 'event: error\ndata: {"type":"error","error":{"code":"server_error","message":"The response was interrupted. Please try again."}}\n\n'
        return StreamingResponse(events(), media_type="text/event-stream",
                                 headers={"X-Accel-Buffering": "no"})
    return Response(content=result.json, media_type="application/json")

@app.get("/")
def index():
    return FileResponse(ROOT / "web" / "index.html")

@app.get("/bots/{bot_id}")
def bot_page(bot_id: str):
    bot_or_404(bot_id)
    return FileResponse(ROOT / "web" / "chat.html")
