"""Chat API against a real PostgreSQL database.

Runs only when TEST_DATABASE_URL points at a disposable database that already has
db/001_init.sql applied (DATABASE_URL must be the same URL, since the app reads it
at import). Without it the tests are skipped.
"""
import io
import os
from pathlib import Path

import pytest

TEST_DB = os.getenv("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not TEST_DB, reason="TEST_DATABASE_URL is not set")

if TEST_DB:
    from fastapi.testclient import TestClient
    from PIL import Image
    from sqlalchemy import text

    from app.core.security import create_access_token
    from app.database.connection import engine
    from app.database.migrations import run_migrations
    from app.main import app
    from app.routers import live
    from app.services import chat_media


SEED = '''
TRUNCATE "MessageReaction", "Message", "ConversationParticipant", "Conversation", "Block",
         "Profile", "User" RESTART IDENTITY CASCADE;
INSERT INTO "User" (id, "telegramId", "firstName", status, "createdAt", "updatedAt", "lastSeenAt") VALUES
  (1, 1001, 'Ali', 'ACTIVE', now(), now(), now()),
  (2, 1002, 'Vali', 'ACTIVE', now(), now(), now()),
  (3, 1003, 'Hidden', 'ACTIVE', now(), now(), now()),
  (4, 1004, 'Stranger', 'ACTIVE', now(), now(), now());
INSERT INTO "Profile" ("userId", "displayName", "locationVisibility", "isVisible", "trackingEnabled",
                       "trackingInterval", "createdAt", "updatedAt") VALUES
  (1, 'Ali', 'EXACT', true, false, 300, now(), now()),
  (2, 'Vali', 'EXACT', true, false, 300, now(), now()),
  (3, 'Hidden', 'HIDDEN', false, false, 300, now(), now()),
  (4, 'Stranger', 'EXACT', true, false, 300, now(), now());
INSERT INTO "Conversation" (id, "createdAt", "updatedAt") VALUES (1, now(), now());
SELECT setval(pg_get_serial_sequence('"Conversation"', 'id'), 1);
INSERT INTO "ConversationParticipant" ("conversationId", "userId", "joinedAt") VALUES (1, 1, now()), (1, 2, now());
'''

OLD_MESSAGE = '''INSERT INTO "Message" ("conversationId", "senderId", content, "createdAt")
                 VALUES (1, 2, 'old message', now() - interval '1 hour')'''


async def _exec(sql: str) -> None:
    async with engine.begin() as conn:
        for statement in [s for s in sql.split(";\n") if s.strip()]:
            await conn.execute(text(statement))


async def _reset_schema_extras() -> None:
    # Simulate production before this release: no new columns yet
    await _exec('''
DROP TABLE IF EXISTS "LiveStreamBan";
DROP TABLE IF EXISTS "LiveStream";
DROP TABLE IF EXISTS "MessageReaction";
ALTER TABLE "Message" DROP COLUMN IF EXISTS "type", DROP COLUMN IF EXISTS "replyToId",
  DROP COLUMN IF EXISTS "editedAt", DROP COLUMN IF EXISTS "deletedAt", DROP COLUMN IF EXISTS "deliveredAt",
  DROP COLUMN IF EXISTS "updatedAt", DROP COLUMN IF EXISTS "attachment";
ALTER TABLE "Profile" DROP COLUMN IF EXISTS "notifyMessages";
TRUNCATE "Message", "ConversationParticipant", "Conversation", "Block", "Profile", "User" RESTART IDENTITY CASCADE
''')


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(chat_media, "MEDIA_DIR", tmp_path)
    live.reset_rooms()
    with TestClient(app) as c:
        c.portal.call(_reset_schema_extras)
        # Rows written by the old API keep working after the upgrade
        c.portal.call(_exec, SEED.replace('TRUNCATE "MessageReaction",', 'TRUNCATE'))
        c.portal.call(_exec, OLD_MESSAGE)
        c.portal.call(run_migrations, engine)
        c.portal.call(run_migrations, engine)  # idempotent
        yield c
        # Pooled connections belong to this client's event loop
        c.portal.call(engine.dispose)


def auth(user_id: int) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user_id)}"}


def jpeg_bytes(size=(2400, 1200)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, (200, 30, 30)).save(out, format="PNG")
    return out.getvalue()


def test_full_chat_flow(client, tmp_path):
    a, b = auth(1), auth(2)

    page = client.get("/api/v1/chats/1/messages", headers=a).json()
    assert [m["content"] for m in page["data"]] == ["old message"]
    old = page["data"][0]
    assert old["type"] == "text" and old["deliveredAt"]

    listing = client.get("/api/v1/chats", headers=a).json()["data"]
    assert listing[0]["unreadCount"] == 1
    assert client.get("/api/v1/chats/unread", headers=a).json()["data"] == {"messages": 1, "chats": 1}

    assert client.post("/api/v1/chats/1/read", headers=a, json={"upToId": old["id"]}).json()["data"]["read"] == 1
    assert client.get("/api/v1/chats/unread", headers=a).json()["data"]["messages"] == 0

    # Text, length limit, reply
    assert client.post("/api/v1/chats/1/messages", headers=a, json={"content": "x" * 4097}).status_code == 422
    assert client.post("/api/v1/chats/1/messages", headers=a, json={"content": "   "}).status_code == 422
    sent = client.post(
        "/api/v1/chats/1/messages", headers=a, json={"content": "**hi** _there_", "replyToId": old["id"]}
    ).json()["data"]
    assert sent["replyTo"]["content"] == "old message"
    assert sent["readAt"] is None and sent["deliveredAt"] is None

    cursor = client.get("/api/v1/chats/1/messages", headers=a).json()["cursor"]

    # Partner polls: delivered, reads, reacts, sees typing
    client.post("/api/v1/chats/1/typing", headers=a)
    updates = client.get("/api/v1/chats/1/updates", headers=b, params={"since": cursor}).json()
    assert updates["isTyping"] is True
    assert any(m["id"] == sent["id"] for m in updates["data"])
    client.post("/api/v1/chats/1/read", headers=b, json={"upToId": sent["id"]})
    reacted = client.put(f"/api/v1/chats/1/messages/{sent['id']}/reaction", headers=b, json={"emoji": "🔥"})
    assert reacted.json()["data"]["reactions"] == [{"emoji": "🔥", "count": 1, "mine": True}]
    assert client.put(
        f"/api/v1/chats/1/messages/{sent['id']}/reaction", headers=b, json={"emoji": "<b>"}
    ).status_code == 400

    mine = client.get("/api/v1/chats/1/updates", headers=a, params={"since": cursor}).json()["data"]
    seen = next(m for m in mine if m["id"] == sent["id"])
    assert seen["readAt"] and seen["reactions"] == [{"emoji": "🔥", "count": 1, "mine": False}]

    # Edit and delete: only own messages
    assert client.patch(f"/api/v1/chats/1/messages/{sent['id']}", headers=b, json={"content": "hack"}).status_code == 403
    edited = client.patch(f"/api/v1/chats/1/messages/{sent['id']}", headers=a, json={"content": "edited"}).json()["data"]
    assert edited["content"] == "edited" and edited["editedAt"]

    # Image: re-encoded, resized, thumbnail, stored under the chat folder
    image = client.post(
        "/api/v1/chats/1/attachments", headers={**a, "Content-Type": "image/png"},
        params={"kind": "image", "caption": "photo"}, content=jpeg_bytes(),
    ).json()["data"]
    att = image["attachment"]
    assert image["type"] == "image" and image["content"] == "photo"
    assert att["mime"] == "image/jpeg" and att["width"] == 1600 and att["height"] == 800
    stored = tmp_path / att["url"][len("/media/"):]
    assert stored.read_bytes().startswith(b"\xff\xd8\xff")
    assert (tmp_path / att["thumbUrl"][len("/media/"):]).exists()

    bad = client.post(
        "/api/v1/chats/1/attachments", headers={**a, "Content-Type": "image/png"},
        params={"kind": "image"}, content=b"<html><script>alert(1)</script>",
    )
    assert bad.status_code == 400

    # Any file is stored as .bin so the web server never renders it
    doc = client.post(
        "/api/v1/chats/1/attachments", headers={**a, "Content-Type": "text/html"},
        params={"kind": "file", "name": "../../evil<>.html"}, content=b"<script>alert(1)</script>",
    ).json()["data"]
    assert doc["attachment"]["url"].endswith(".bin")
    assert "/" not in doc["attachment"]["name"] and "<" not in doc["attachment"]["name"]

    voice = client.post(
        "/api/v1/chats/1/attachments", headers={**a, "Content-Type": "audio/webm"},
        params={"kind": "voice", "duration": 3.2}, content=b"\x1a\x45\xdf\xa3" + b"\x00" * 100,
    ).json()["data"]
    assert voice["attachment"]["url"].endswith(".webm") and voice["attachment"]["duration"] == 3.2
    assert client.post(
        "/api/v1/chats/1/attachments", headers=a, params={"kind": "voice"}, content=b"not audio"
    ).status_code == 400

    # A large file in parts, each under the reverse proxy's body limit
    import secrets as _secrets
    from app.routers import chats as chats_router
    big = _secrets.token_bytes(2 * 1024 * 1024 + 123)
    upload_id = _secrets.token_hex(16)
    step = chats_router.UPLOAD_PART_BYTES
    for offset in range(0, len(big), step):
        part = client.post(
            f"/api/v1/chats/1/uploads/{upload_id}", headers=a, params={"offset": offset},
            content=big[offset:offset + step],
        )
        assert part.status_code == 200, part.text
    assert client.post(
        f"/api/v1/chats/1/uploads/{upload_id}", headers=a, params={"offset": 5}, content=b"x"
    ).status_code == 409
    assembled = client.post(
        "/api/v1/chats/1/attachments", headers=a,
        params={"kind": "file", "name": "big.zip", "mime": "application/zip", "uploadId": upload_id},
    ).json()["data"]
    assert assembled["attachment"]["size"] == len(big) and assembled["attachment"]["mime"] == "application/zip"
    assert (tmp_path / assembled["attachment"]["url"][len("/media/"):]).read_bytes() == big
    assert client.post(
        "/api/v1/chats/1/attachments", headers=a, params={"kind": "file", "uploadId": upload_id}
    ).status_code == 400
    assert client.post(
        "/api/v1/chats/1/attachments", headers=a, params={"kind": "file", "uploadId": "../../etc"}
    ).status_code == 400

    deleted = client.delete(f"/api/v1/chats/1/messages/{image['id']}", headers=a).json()["data"]
    assert deleted["deletedAt"] and deleted["attachment"] is None and deleted["content"] == ""
    assert not stored.exists()
    assert client.delete(f"/api/v1/chats/1/messages/{old['id']}", headers=a).status_code == 403

    # Pagination
    for i in range(60):
        client.post("/api/v1/chats/1/messages", headers=b, json={"content": f"m{i}"})
    newest = client.get("/api/v1/chats/1/messages", headers=a).json()
    assert len(newest["data"]) == 50 and newest["hasMore"] is True
    older = client.get("/api/v1/chats/1/messages", headers=a, params={"before": newest["data"][0]["id"]}).json()
    assert older["hasMore"] is False
    assert older["data"][-1]["id"] < newest["data"][0]["id"]

    # Strangers can't read the chat
    assert client.get("/api/v1/chats/1/messages", headers=auth(4)).status_code == 403


def test_wave_from_map(client):
    a = auth(1)
    first = client.post("/api/v1/chats/wave", headers=a, json={"targetUserId": 4, "emoji": "👋"})
    assert first.status_code == 200
    conversation_id = first.json()["data"]["conversationId"]
    again = client.post("/api/v1/chats/wave", headers=a, json={"targetUserId": 4, "emoji": "🔥"})
    assert again.status_code == 429

    assert client.post("/api/v1/chats/wave", headers=a, json={"targetUserId": 3, "emoji": "👋"}).status_code == 404
    assert client.post("/api/v1/chats/wave", headers=a, json={"targetUserId": 2, "emoji": "💩"}).status_code == 400
    assert client.post("/api/v1/chats/wave", headers=a, json={"targetUserId": 1, "emoji": "👋"}).status_code == 400

    listing = client.get("/api/v1/chats", headers=auth(4)).json()["data"]
    chat = next(c for c in listing if c["id"] == conversation_id)
    assert chat["latestMessage"]["type"] == "reaction" and chat["unreadCount"] == 1


def test_rate_limit_is_per_user(client):
    from app import main

    main.rate_limit_records.clear()
    for _ in range(main.USER_LIMIT):
        assert client.get("/api/v1/chats/unread", headers=auth(1)).status_code == 200
    assert client.get("/api/v1/chats/unread", headers=auth(1)).status_code == 429
    # Another user behind the same proxy is not affected
    assert client.get("/api/v1/chats/unread", headers=auth(2)).status_code == 200
    main.rate_limit_records.clear()


def test_notifications_batch_and_skip_active(client, monkeypatch):
    import asyncio
    import time as _time
    from app.services import notifications

    sent = []

    async def fake_deliver(payload):
        sent.append(payload)
        return True

    monkeypatch.setenv("NOTIFY_URL", "https://relay.invalid/notify")
    monkeypatch.setenv("NOTIFY_SECRET", "test")
    monkeypatch.setattr(notifications, "BATCH_DELAY_SECONDS", 0.2)
    monkeypatch.setattr(notifications, "deliver", fake_deliver)
    notifications.last_notified.clear()
    notifications.last_activity.clear()

    a = auth(1)
    for i in range(3):
        client.post("/api/v1/chats/1/messages", headers=a, json={"content": f"secret text {i}"})
    client.portal.call(asyncio.sleep, 0.6)
    assert len(sent) == 1
    assert sent[0]["chat_id"] == 1002
    assert sent[0]["url"].endswith("#/chats/1")
    assert "secret" not in sent[0]["text"] and "Ali" in sent[0]["text"]
    assert sent[0]["text"] == "💬 3 новых сообщения от Ali"

    # Same chat, not read yet: no second notification
    client.post("/api/v1/chats/1/messages", headers=a, json={"content": "more"})
    client.portal.call(asyncio.sleep, 0.6)
    assert len(sent) == 1

    # Someone using the app right now is not notified
    notifications.last_notified.clear()
    notifications.last_activity[2] = _time.time()
    client.post("/api/v1/chats/1/messages", headers=a, json={"content": "hi"})
    client.portal.call(asyncio.sleep, 0.6)
    assert len(sent) == 1

    # Turned off in Settings
    notifications.last_notified.clear()
    notifications.last_activity.clear()
    assert client.patch("/api/v1/profiles/me", headers=auth(2), json={"notifyMessages": False}).json()["data"]["notifyMessages"] is False
    notifications.last_activity.clear()
    client.post("/api/v1/chats/1/messages", headers=a, json={"content": "quiet"})
    client.portal.call(asyncio.sleep, 0.6)
    assert len(sent) == 1

    # Map reaction
    notifications.last_activity.clear()
    client.post("/api/v1/chats/wave", headers=a, json={"targetUserId": 4, "emoji": "👋"})
    client.portal.call(asyncio.sleep, 0.6)
    assert sent[-1]["chat_id"] == 1004 and "реакцию с карты" in sent[-1]["text"]


def test_website_sign_in_with_code(client):
    from app.routers import auth as auth_router

    auth_router.web_logins.clear()
    auth_router.web_codes.clear()
    started = client.post("/api/v1/auth/web/start", headers={"User-Agent": "TestBrowser/1.0"}).json()["data"]
    request_id, code = started["requestId"], started["code"]
    assert client.post("/api/v1/auth/web/poll", json={"requestId": request_id}).json()["data"]["status"] == "pending"

    # Confirming needs a signed-in Mini App session
    assert client.post("/api/v1/auth/web/approve", json={"code": code}).status_code in (401, 403)
    assert client.post("/api/v1/auth/web/approve", headers=auth(2), json={"code": "WRONG-CODE"}).status_code == 404
    lookup = client.post("/api/v1/auth/web/lookup", headers=auth(2), json={"code": code.lower()}).json()["data"]
    assert lookup["userAgent"] == "TestBrowser/1.0"
    assert client.post("/api/v1/auth/web/approve", headers=auth(2), json={"code": code}).status_code == 200
    # A confirmed code can't be confirmed again by someone else
    assert client.post("/api/v1/auth/web/approve", headers=auth(4), json={"code": code}).status_code == 404

    done = client.post("/api/v1/auth/web/poll", json={"requestId": request_id}).json()["data"]
    assert done["status"] == "approved" and done["user"]["id"] == 2
    # The session works and is handed out only once
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {done['token']}"}).json()["data"]["user"]["id"] == 2
    assert client.post("/api/v1/auth/web/poll", json={"requestId": request_id}).status_code == 404

    for _ in range(auth_router.WEB_LOGIN_PER_IP):
        client.post("/api/v1/auth/web/start")
    assert client.post("/api/v1/auth/web/start").status_code == 429


def test_live_stream_peer_to_peer(client, monkeypatch):
    monkeypatch.setenv("LIVE_MAX_VIEWERS", "2")
    client.portal.call(_exec, '''INSERT INTO "User" (id, "telegramId", "firstName", status, "createdAt", "updatedAt", "lastSeenAt")
        VALUES (5, 1005, 'Fifth', 'ACTIVE', now(), now(), now());
INSERT INTO "Profile" ("userId", "displayName", "locationVisibility", "isVisible", "trackingEnabled",
                       "trackingInterval", "createdAt", "updatedAt") VALUES (5, 'Fifth', 'EXACT', true, false, 300, now(), now())''')

    config = client.get("/api/v1/live/config").json()["data"]
    assert config["media"] == "p2p" and config["maxViewers"] == 2
    assert all(str(s["urls"]).startswith("['stun:") or str(s["urls"]).startswith("stun:") for s in config["iceServers"])

    started = client.post("/api/v1/live/start", json={"title": "  Hello  "}, headers=auth(1)).json()["data"]
    sid, host_cursor = started["id"], started["cursor"]
    assert started["title"] == "Hello" and started["isHost"]

    listed = client.get("/api/v1/live", headers=auth(2)).json()["data"]
    assert [s["id"] for s in listed] == [sid] and listed[0]["host"]["displayName"] == "Ali"

    # Hidden host's stream and blocked people stay out of sight
    hidden = client.post("/api/v1/live/start", json={}, headers=auth(3)).json()["data"]
    assert hidden["id"] not in [s["id"] for s in client.get("/api/v1/live", headers=auth(2)).json()["data"]]
    assert client.post(f"/api/v1/live/{hidden['id']}/join", headers=auth(2)).status_code == 404
    assert client.post("/api/v1/social/blocks/4", headers=auth(1)).status_code == 200
    assert sid not in [s["id"] for s in client.get("/api/v1/live", headers=auth(4)).json()["data"]]
    assert client.post(f"/api/v1/live/{sid}/join", headers=auth(4)).status_code == 404

    # A viewer joins: the host hears of it and sends an offer, the viewer answers
    joined = client.post(f"/api/v1/live/{sid}/join", headers=auth(2)).json()["data"]
    session, viewer_cursor = joined["session"], joined["cursor"]
    assert not joined["isHost"] and joined["viewers"] == 1
    events = client.get(f"/api/v1/live/{sid}/events", params={"since": host_cursor, "wait": 0}, headers=auth(1)).json()["data"]
    assert [e["type"] for e in events["events"]] == ["joined"]
    assert events["events"][0]["data"]["userId"] == 2 and events["events"][0]["data"]["session"] == session
    host_cursor = events["cursor"]

    offer = {"to": 2, "session": session, "kind": "offer", "sdp": "v=0 offer"}
    assert client.post(f"/api/v1/live/{sid}/signal", json=offer, headers=auth(1)).status_code == 200
    # Viewers can only talk to the host, with their own session
    bad = {"to": 5, "session": session, "kind": "answer", "sdp": "x"}
    assert client.post(f"/api/v1/live/{sid}/signal", json=bad, headers=auth(2)).status_code == 403
    assert client.post(f"/api/v1/live/{sid}/signal", json={**offer, "session": "old"}, headers=auth(1)).status_code == 409

    got = client.get(f"/api/v1/live/{sid}/events", params={"since": viewer_cursor, "wait": 0}, headers=auth(2)).json()["data"]
    signals = [e for e in got["events"] if e["type"] == "signal"]
    assert signals == [{"type": "signal", "data": {"from": 1, "session": session, "kind": "offer", "sdp": "v=0 offer"}}]
    viewer_cursor = got["cursor"]
    answer = {"to": 1, "session": session, "kind": "answer", "sdp": "v=0 answer"}
    assert client.post(f"/api/v1/live/{sid}/signal", json=answer, headers=auth(2)).status_code == 200

    # Chat and reactions reach everyone; signals reach only the addressee
    assert client.post(f"/api/v1/live/{sid}/chat", json={"text": "  salom  "}, headers=auth(2)).json()["data"]["text"] == "salom"
    assert client.post(f"/api/v1/live/{sid}/chat", json={"text": "again"}, headers=auth(2)).status_code == 429
    assert client.post(f"/api/v1/live/{sid}/reaction", json={"emoji": "🔥"}, headers=auth(2)).json()["data"]["ok"]
    assert client.post(f"/api/v1/live/{sid}/reaction", json={"emoji": "💩"}, headers=auth(2)).status_code == 400
    host_events = client.get(f"/api/v1/live/{sid}/events", params={"since": host_cursor, "wait": 0}, headers=auth(1)).json()["data"]
    assert [e["type"] for e in host_events["events"]] == ["signal", "chat", "reaction"]
    assert host_events["events"][0]["data"]["sdp"] == "v=0 answer"
    host_cursor = host_events["cursor"]

    # Second viewer fits, a third does not
    assert client.post(f"/api/v1/live/{sid}/join", headers=auth(5)).status_code == 200
    full = client.post("/api/v1/live/{}/join".format(sid), headers=auth(3))
    assert full.status_code == 409 and full.json()["error"]["code"] == "LIVE_FULL"
    assert client.get("/api/v1/live", headers=auth(2)).json()["data"][0]["isFull"] is True

    # The host removes a viewer, who is told and can't come back
    assert client.post(f"/api/v1/live/{sid}/remove", json={"userId": 5}, headers=auth(1)).status_code == 200
    assert client.post(f"/api/v1/live/{sid}/remove", json={"userId": 5}, headers=auth(2)).status_code == 404
    removed = client.get(f"/api/v1/live/{sid}/events", params={"since": "x:0", "wait": 0}, headers=auth(5)).json()["data"]
    assert removed["events"][0]["type"] == "removed"
    again = client.post(f"/api/v1/live/{sid}/join", headers=auth(5))
    assert again.status_code == 403 and again.json()["error"]["code"] == "LIVE_REMOVED"

    # Viewer leaves, host sees it; an old cursor asks for a reset
    client.post(f"/api/v1/live/{sid}/leave", headers=auth(2))
    left = client.get(f"/api/v1/live/{sid}/events", params={"since": host_cursor, "wait": 0}, headers=auth(1)).json()["data"]
    assert [e["type"] for e in left["events"]][-1] == "left" and left["viewers"] == 0
    assert client.get(f"/api/v1/live/{sid}/events", params={"since": "zzz:1", "wait": 0}, headers=auth(1)).json()["data"]["reset"]

    # After a restart the host's poll brings the stream back; viewers are asked to join again
    live.reset_rooms()
    assert client.get(f"/api/v1/live/{sid}/events", params={"since": host_cursor, "wait": 0}, headers=auth(1)).json()["data"]["reset"]
    assert client.post(f"/api/v1/live/{sid}/join", headers=auth(2)).status_code == 200

    # Ending tells the viewer and closes the stream
    viewer = client.post(f"/api/v1/live/{sid}/join", headers=auth(2)).json()["data"]
    assert client.post(f"/api/v1/live/{sid}/end", headers=auth(2)).status_code == 404
    assert client.post(f"/api/v1/live/{sid}/end", headers=auth(1)).json()["data"]["ok"]
    over = client.get(f"/api/v1/live/{sid}/events", params={"since": viewer["cursor"], "wait": 0}, headers=auth(2)).json()["data"]
    assert over["ended"]
    assert client.post(f"/api/v1/live/{sid}/join", headers=auth(2)).status_code == 410
    assert sid not in [s["id"] for s in client.get("/api/v1/live", headers=auth(2)).json()["data"]]


def test_live_long_poll_wakes_on_news(client):
    started = client.post("/api/v1/live/start", json={"title": "x"}, headers=auth(1)).json()["data"]
    sid = started["id"]

    async def wait_and_join():
        import asyncio
        import httpx
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as http:
            poll = asyncio.create_task(http.get(f"/api/v1/live/{sid}/events",
                                                params={"since": started["cursor"], "wait": 10}, headers=auth(1)))
            await asyncio.sleep(0.3)
            join = await http.post(f"/api/v1/live/{sid}/join", headers=auth(2))
            assert join.status_code == 200
            response = await asyncio.wait_for(poll, timeout=5)
            return response.json()["data"]

    data = client.portal.call(wait_and_join)
    assert [e["type"] for e in data["events"]] == ["joined"]
