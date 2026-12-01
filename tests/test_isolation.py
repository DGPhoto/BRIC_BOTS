import asyncio
import importlib
import json
from datetime import datetime, timezone
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from chatkit.store import NotFoundError
from chatkit.types import ThreadMetadata, UserMessageItem, InferenceOptions
from backend.store import SQLStore, Context, metadata, engine_for
from backend.config import load_bot
from backend.knowledge import search

@pytest.fixture
def store(tmp_path):
    engine = engine_for("sqlite:///" + str(tmp_path / "store.db"))
    metadata.create_all(engine)
    return SQLStore(engine)

def context(bot="flow", user="alice"):
    return Context(SimpleNamespace(id=bot), user)

def thread(id="thr_a"):
    return ThreadMetadata(id=id, created_at=datetime.now(timezone.utc))

def test_cross_user_and_cross_bot_cannot_read_or_overwrite(store):
    async def run():
        await store.save_thread(thread(), context())
        for wrong in [context(user="bob"), context(bot="lasm")]:
            with pytest.raises(NotFoundError):
                await store.load_thread("thr_a", wrong)
            with pytest.raises(NotFoundError):
                await store.save_thread(thread(), wrong)
            with pytest.raises(NotFoundError):
                await store.delete_thread("thr_a", wrong)
            assert not (await store.load_threads(10, None, "desc", wrong)).data
        assert (await store.load_thread("thr_a", context())).id == "thr_a"
    asyncio.run(run())

def test_items_cursor_and_persistence(store):
    async def run():
        await store.save_thread(thread(), context())
        for i in range(3):
            item = UserMessageItem(
                id=f"msg_{i}", thread_id="thr_a",
                created_at=datetime(2026, 1, 1, 0, 0, i, tzinfo=timezone.utc),
                content=[{"type": "input_text", "text": f"sample {i}"}],
                inference_options=InferenceOptions())
            await store.add_thread_item("thr_a", item, context())
        first = await store.load_thread_items("thr_a", None, 2, "asc", context())
        assert first.has_more and first.after == "msg_1"
        second = await store.load_thread_items("thr_a", first.after, 2, "asc", context())
        assert [x.id for x in second.data] == ["msg_2"]
        with pytest.raises(NotFoundError):
            await store.load_item("thr_a", "msg_0", context(user="bob"))
        reloaded = SQLStore(store.engine)
        assert (await reloaded.load_item("thr_a", "msg_0", context())).id == "msg_0"
        await store.delete_thread("thr_a", context())
        with pytest.raises(NotFoundError):
            await reloaded.load_item("thr_a", "msg_0", context())
    asyncio.run(run())

def test_quota_and_document_scope(store):
    assert store.consume_quota("test", 1)
    assert not store.consume_quota("test", 1)
    results = search(load_bot("flow"), "S8 laser filter")
    assert results and all("ImageXpress" not in c["text"] for c in results)

@pytest.fixture
def client(tmp_path, monkeypatch):
    module = importlib.import_module("backend.app")
    monkeypatch.setenv("SESSION_SECRET", "test-secret-with-more-than-thirty-two-characters")
    monkeypatch.setenv("APP_ORIGIN", "http://testserver")
    monkeypatch.setenv("DEMO_MODE", "1")
    monkeypatch.delenv("VERCEL", raising=False)
    engine = engine_for("sqlite:///" + str(tmp_path / "app.db"))
    monkeypatch.setattr(module, "engine", engine)
    monkeypatch.setattr(module, "store", SQLStore(engine))
    monkeypatch.setattr(module, "server", module.BotServer(module.store))
    with TestClient(module.app) as client:
        yield client

def test_normal_chatkit_entrypoint_and_access(client):
    url = "/api/bots/flow"
    payload = {"type": "threads.create", "params": {"input": {
        "content": [{"type":"input_text","text":"antibody titration"}],
        "attachments": [], "inference_options": {}}}}
    assert client.post(url+"/chatkit", json=payload).status_code == 401
    assert client.post(url+"/session", json={},
                       headers={"Origin":"https://other.invalid"}).status_code == 403
    assert client.post(url+"/session", json={}).status_code == 200
    response = client.post(url+"/chatkit", json=payload)
    assert response.status_code == 200
    assert "Offline document preview" in response.text
    assert "thread.item.done" in response.text
    # Another bot cannot use the flow session cookie.
    assert client.post("/api/bots/lasm/chatkit", json=payload).status_code == 401
    assert client.post(url+"/chatkit", json={"type":"attachments.create","params":{}}).status_code == 400
    assert client.post("/api/bots/unknown/session",json={}).status_code == 404

def test_restricted_bot_fails_closed(client, monkeypatch, tmp_path):
    module = importlib.import_module("backend.app")
    import backend.config as config
    folder = tmp_path / "private"; folder.mkdir()
    (folder/"bot.json").write_text(json.dumps({
        "name":"Internal","description":"Internal","scope":"BRIC","access":"restricted"}))
    monkeypatch.setattr(config, "BOTS_DIR", tmp_path)
    assert client.get("/api/bots").json() == []
    assert client.post("/api/bots/private/session",json={}).status_code == 401
    monkeypatch.setenv("BOT_PRIVATE_ACCESS_KEY","correct-key")
    assert client.post("/api/bots/private/session",json={"access_key":"wrong"}).status_code == 401
    assert client.post("/api/bots/private/session",json={"access_key":"correct-key"}).status_code == 200

def test_scope_refusal_is_streamed_without_answer_generation(client, monkeypatch):
    agent_module = importlib.import_module("backend.agent")
    monkeypatch.setenv("DEMO_MODE", "0")
    monkeypatch.setenv("OPENAI_MODEL", "test-model")
    monkeypatch.setenv("OPENAI_API_KEY", "offline-test-placeholder")
    async def reject(*args, **kwargs):
        return SimpleNamespace(final_output=agent_module.ScopeDecision(
            allowed=False, response="Posso aiutarti solo con Flow Cytometry BRIC."))
    monkeypatch.setattr(agent_module.Runner, "run", reject)
    client.post("/api/bots/flow/session", json={})
    payload = {"type":"threads.create", "params":{"input":{
        "content":[{"type":"input_text","text":"Give me a lasagna recipe"}],
        "attachments":[], "inference_options":{}}}}
    response = client.post("/api/bots/flow/chatkit", json=payload)
    assert response.status_code == 200
    assert "Posso aiutarti solo" in response.text
