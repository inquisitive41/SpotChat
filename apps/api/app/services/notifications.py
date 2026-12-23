"""Telegram notifications about new chat messages for people who are not in the app.

The production server cannot open connections to api.telegram.org, so the API hands
each notification to the Supabase function (supabase/functions/telegram-webhook), which
sends it with the bot. Both sides share NOTIFY_SECRET. Without NOTIFY_URL and
NOTIFY_SECRET nothing is sent.

A burst of messages gives one notification: the API waits a little, then counts what is
still unread, and stays quiet about the same chat until the person reads it or a while
passes. The text never contains the messages themselves.
"""
import asyncio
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

# Set after the schema update: lets people turn notifications off in Settings
settings_column_ready = False


def mark_active(user_id: int) -> None:
    last_activity[user_id] = time.time()
    if len(last_activity) > 50_000:
        cutoff = time.time() - ACTIVE_SECONDS
        for key, stamp in list(last_activity.items()):
            if stamp < cutoff:
                last_activity.pop(key, None)


def is_active(user_id: int) -> bool:
    return time.time() - last_activity.get(user_id, 0) <= ACTIVE_SECONDS


def is_configured() -> bool:
    return bool(os.getenv("NOTIFY_URL") and os.getenv("NOTIFY_SECRET"))


def web_app_url(conversation_id: int) -> str:
    base = os.getenv("WEB_APP_URL", "https://spotchat.uz/").rstrip("/") + "/"
    return f"{base}#/chats/{conversation_id}"


def plural_messages(count: int) -> str:
    if count % 10 == 1 and count % 100 != 11:
        return f"{count} новое сообщение"
    if count % 10 in (2, 3, 4) and count % 100 not in (12, 13, 14):
        return f"{count} новых сообщения"
    return f"{count} новых сообщений"


async def deliver(payload: dict) -> bool:
    """Posts one notification to the Supabase function. Returns True when Telegram accepted it."""
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
            response = await client.post(
                os.environ["NOTIFY_URL"],
                json=payload,
                headers={"X-SpotChat-Notify-Secret": os.environ["NOTIFY_SECRET"]},
            )
        if response.status_code != 200:
            logger.warning("Notification relay answered %s: %s", response.status_code, response.text[:200])
            return False
        return True
    except httpx.HTTPError as exc:
        logger.warning("Notification relay unreachable: %s", exc)
        return False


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
        if settings_column_ready:
            enabled = (await db.execute(
                text('SELECT "notifyMessages" FROM "Profile" WHERE "userId" = :uid'), {"uid": recipient_id}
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
