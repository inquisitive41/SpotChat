"""Telegram notifications about new chat messages for people who are not in the app.

Ways to reach Telegram, tried in this order, so nothing has to be set up by hand:
1. Straight to the Bot API with TELEGRAM_BOT_TOKEN (TELEGRAM_API_BASE and the usual
   HTTPS_PROXY variables are honoured). The production server may not be able to open
   connections to api.telegram.org, so this is probed at startup and after failures.
2. Through the database: Supabase's pg_net extension sends the request from Supabase's
   network. Used only if the extension is already installed; the API never installs it.
3. Through the Supabase function (supabase/functions/telegram-webhook) when NOTIFY_URL and
   NOTIFY_SECRET are set.

A burst of messages gives one notification: the API waits a little, then counts what is
still unread, and stays quiet about the same chat until the person reads it or a while
passes. The text never contains the messages themselves.
"""
import asyncio
import json
import logging
import os
import time
from datetime import datetime
from typing import Dict, Optional, Set, Tuple

import httpx
from sqlalchemy import func, select, text

logger = logging.getLogger("spotchat.notifications")

BATCH_DELAY_SECONDS = float(os.getenv("NOTIFY_DELAY_SECONDS", "20"))
ACTIVE_SECONDS = 45
REPEAT_SECONDS = 10 * 60
REQUEST_TIMEOUT = 10.0

# user id -> time of the last authenticated request (the app polls while it is open)
last_activity: Dict[int, float] = {}
# (recipient, conversation) -> when we last notified
last_notified: Dict[Tuple[int, int], float] = {}
_pending: Set[Tuple[int, int]] = set()
_tasks: Set[asyncio.Task] = set()



def mark_active(user_id: int) -> None:
    last_activity[user_id] = time.time()
    if len(last_activity) > 50_000:
        cutoff = time.time() - ACTIVE_SECONDS
        for key, stamp in list(last_activity.items()):
            if stamp < cutoff:
                last_activity.pop(key, None)


def is_active(user_id: int) -> bool:
    return time.time() - last_activity.get(user_id, 0) <= ACTIVE_SECONDS


def bot_token() -> str:
    return os.getenv("TELEGRAM_BOT_TOKEN", "")


def api_base() -> str:
    return os.getenv("TELEGRAM_API_BASE", "https://api.telegram.org").rstrip("/")


def relay_configured() -> bool:
    return bool(os.getenv("NOTIFY_URL") and os.getenv("NOTIFY_SECRET"))


def is_configured() -> bool:
    return os.getenv("CHAT_NOTIFICATIONS", "on").lower() != "off" and bool(bot_token() or relay_configured())


# What we know about each way out; shown by GET /api/v1/telegram/notify-status
status: Dict[str, object] = {
    "direct": "unknown",
    "directCheckedAt": None,
    "pgNet": "unknown",
    "relay": False,
    "lastDelivery": None,
}
DIRECT_RETRY_SECONDS = 10 * 60
_direct_down_until = 0.0


def _now_iso() -> str:
    return datetime.utcnow().replace(microsecond=0).isoformat() + "Z"


async def probe() -> None:
    """Logs once whether the Bot API and pg_net can be used. Never raises."""
    global _direct_down_until
    status["relay"] = relay_configured()
    if bot_token():
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                response = await client.get(f"{api_base()}/bot{bot_token()}/getMe")
            status["direct"] = "ok" if response.status_code == 200 else f"http {response.status_code}"
        except httpx.HTTPError as exc:
            status["direct"] = "unreachable"
            _direct_down_until = time.time() + DIRECT_RETRY_SECONDS
            logger.warning("api.telegram.org is not reachable from this server: %s", type(exc).__name__)
        status["directCheckedAt"] = _now_iso()
    else:
        status["direct"] = "no token"
    try:
        from app.database.connection import AsyncSessionLocal

        async with AsyncSessionLocal() as db:
            installed = (await db.execute(
                text("SELECT 1 FROM pg_extension WHERE extname = 'pg_net'")
            )).scalar_one_or_none()
        status["pgNet"] = "installed" if installed else "not installed"
    except Exception as exc:  # noqa: BLE001
        status["pgNet"] = f"error {type(exc).__name__}"
    logger.info(
        "Chat notifications: direct=%s pg_net=%s relay=%s",
        status["direct"], status["pgNet"], status["relay"],
    )


def telegram_body(payload: dict) -> dict:
    return {
        "chat_id": payload["chat_id"],
        "text": payload["text"],
        "reply_markup": {
            "inline_keyboard": [[{"text": payload["button_text"], "web_app": {"url": payload["url"]}}]]
        },
    }


async def _send_direct(payload: dict) -> Optional[bool]:
    """True sent, False refused by Telegram, None could not connect."""
    global _direct_down_until
    if not bot_token() or time.time() < _direct_down_until:
        return None
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
            response = await client.post(f"{api_base()}/bot{bot_token()}/sendMessage", json=telegram_body(payload))
    except httpx.HTTPError as exc:
        _direct_down_until = time.time() + DIRECT_RETRY_SECONDS
        status["direct"] = "unreachable"
        status["directCheckedAt"] = _now_iso()
        logger.warning("Direct Telegram send failed: %s", type(exc).__name__)
        return None
    status["direct"] = "ok"
    status["directCheckedAt"] = _now_iso()
    if response.status_code == 200:
        return True
    # 403: the person never started the bot or blocked it
    if response.status_code not in (400, 403):
        logger.warning("Telegram answered %s", response.status_code)
    return False


async def _send_pg_net(payload: dict) -> Optional[bool]:
    """Queues the request in Supabase's pg_net; Supabase sends it within a second or two."""
    if not bot_token() or status.get("pgNet") != "installed":
        return None
    from app.database.connection import AsyncSessionLocal

    try:
        async with AsyncSessionLocal() as db:
            request_id = (await db.execute(
                text("SELECT net.http_post(url := :url, body := CAST(:body AS jsonb), timeout_milliseconds := 10000)"),
                {"url": f"{api_base()}/bot{bot_token()}/sendMessage", "body": json.dumps(telegram_body(payload))},
            )).scalar_one()
            await db.commit()
    except Exception as exc:  # noqa: BLE001
        logger.warning("pg_net send failed: %s", type(exc).__name__)
        return None
    task = asyncio.create_task(_check_pg_net(request_id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return True


async def _check_pg_net(request_id: int) -> None:
    """Records Telegram's answer to a queued request, for the status endpoint."""
    from app.database.connection import AsyncSessionLocal

    await asyncio.sleep(5)
    try:
        async with AsyncSessionLocal() as db:
            row = (await db.execute(
                text("SELECT status_code, error_msg FROM net._http_response WHERE id = :id"), {"id": request_id}
            )).first()
        status["pgNetLastResponse"] = (
            {"status": row[0], "error": (row[1] or "")[:120] or None, "at": _now_iso()} if row else "pending"
        )
    except Exception as exc:  # noqa: BLE001
        status["pgNetLastResponse"] = f"error {type(exc).__name__}"


async def _send_relay(payload: dict) -> Optional[bool]:
    if not relay_configured():
        return None
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
            response = await client.post(
                os.environ["NOTIFY_URL"],
                json=payload,
                headers={"X-SpotChat-Notify-Secret": os.environ["NOTIFY_SECRET"]},
            )
        return response.status_code == 200
    except httpx.HTTPError as exc:
        logger.warning("Notification relay unreachable: %s", type(exc).__name__)
        return None


async def deliver(payload: dict) -> bool:
    for name, send in (("direct", _send_direct), ("pg_net", _send_pg_net), ("relay", _send_relay)):
        result = await send(payload)
        if result is not None:
            status["lastDelivery"] = {"via": name, "ok": result, "at": _now_iso()}
            return result
    status["lastDelivery"] = {"via": None, "ok": False, "at": _now_iso()}
    return False


def web_app_url(conversation_id: int) -> str:
    base = os.getenv("WEB_APP_URL", "https://spotchat.uz/").rstrip("/") + "/"
    return f"{base}#/chats/{conversation_id}"


def plural_messages(count: int) -> str:
    if count % 10 == 1 and count % 100 != 11:
        return f"{count} новое сообщение"
    if count % 10 in (2, 3, 4) and count % 100 not in (12, 13, 14):
        return f"{count} новых сообщения"
    return f"{count} новых сообщений"


def schedule(recipient_id: int, conversation_id: int, sender_id: int) -> None:
    """Called after a message is saved. Never raises and never delays the request."""
    if not is_configured() or recipient_id == sender_id:
        return
    key = (recipient_id, conversation_id)
    if key in _pending:
        return
    _pending.add(key)
    task = asyncio.create_task(_run(key, sender_id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def _run(key: Tuple[int, int], sender_id: int) -> None:
    try:
        await asyncio.sleep(BATCH_DELAY_SECONDS)
        await _notify(key, sender_id)
    except Exception:  # noqa: BLE001 - a failed notification must not affect chats
        logger.exception("Notification failed")
    finally:
        _pending.discard(key)


async def _notify(key: Tuple[int, int], sender_id: int) -> None:
    from app.database.connection import AsyncSessionLocal
    from app.models.models import Block, Message, Profile, User
    from sqlalchemy import and_, or_

    recipient_id, conversation_id = key
    if is_active(recipient_id):
        return

    async with AsyncSessionLocal() as db:
        since: Optional[datetime] = None
        previous = last_notified.get(key)
        if previous and time.time() - previous < REPEAT_SECONDS:
            # Already told them about this chat recently: only speak again if they have
            # read it since, and only about what came after
            last_read = (await db.execute(
                select(func.max(Message.readAt)).where(
                    Message.conversationId == conversation_id, Message.senderId != recipient_id
                )
            )).scalar_one_or_none()
            notified_at = datetime.utcfromtimestamp(previous)
            if not last_read or last_read < notified_at:
                return
            since = notified_at

        conditions = [
            Message.conversationId == conversation_id,
            Message.senderId != recipient_id,
            Message.readAt.is_(None),
            Message.deletedAt.is_(None),
        ]
        if since:
            conditions.append(Message.createdAt > since)
        rows = (await db.execute(select(Message.type, Message.content).where(*conditions))).all()
        if not rows:
            return

        blocked = (await db.execute(
            select(Block.userId).where(
                or_(
                    and_(Block.userId == recipient_id, Block.blockedUserId == sender_id),
                    and_(Block.userId == sender_id, Block.blockedUserId == recipient_id),
                )
            ).limit(1)
        )).scalar_one_or_none()
        if blocked is not None:
            return

        recipient = (await db.execute(select(User).where(User.id == recipient_id))).scalar_one_or_none()
        if not recipient:
            return
        enabled = (await db.execute(
            select(Profile.notifyMessages).where(Profile.userId == recipient_id)
        )).scalar_one_or_none()
        if enabled is False:
            return

        sender_name = (await db.execute(
            select(func.coalesce(Profile.displayName, User.firstName))
            .select_from(User)
            .outerjoin(Profile, Profile.userId == User.id)
            .where(User.id == sender_id)
        )).scalar_one_or_none() or "Собеседник"

    sender_name = sender_name.strip()[:60] or "Собеседник"
    waves = [content for kind, content in rows if kind == "reaction"]
    if len(waves) == len(rows):
        text = f"{waves[-1]} {sender_name} отправил(а) вам реакцию с карты"
    elif len(rows) == 1:
        text = f"💬 Новое сообщение от {sender_name}"
    else:
        text = f"💬 {plural_messages(len(rows))} от {sender_name}"

    last_notified[key] = time.time()
    await deliver({
        "chat_id": recipient.telegramId,
        "text": text,
        "button_text": "Открыть чат",
        "url": web_app_url(conversation_id),
    })
