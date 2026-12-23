import re
import tempfile
import time
from pathlib import Path
from datetime import datetime, timedelta
from typing import Dict, Iterable, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, func, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import JWTBearer
from app.database.connection import get_db
from app.models.models import (
    Block,
    Conversation,
    ConversationParticipant,
    Message,
    MessageReaction,
    Profile,
    User,
    UserStatus,
)
from app.schemas.schemas import (
    CreateConversationDto,
    EditMessageDto,
    MarkReadDto,
    ReactionDto,
    SendMessageDto,
    WaveDto,
    MAX_MESSAGE_LENGTH,
)
from app.services import chat_media, notifications
from app.services.chats_service import check_conversation_participation, check_mutual_blocks

router = APIRouter(prefix="/chats", tags=["chats"])

ONLINE_THRESHOLD_SECONDS = 300
PAGE_SIZE = 50
MAX_PAGE_SIZE = 100
EDIT_WINDOW = timedelta(hours=48)
TYPING_SECONDS = 6
# Updates are re-sent for this long before the cursor, so a write that commits
# just after a poll started is never missed. The client merges by id.
SYNC_OVERLAP = timedelta(seconds=3)

REACTION_EMOJIS = {"👍", "❤️", "😂", "😮", "😢", "🔥", "👎", "🎉", "🙏", "👏", "😍", "🤝"}
WAVE_EMOJIS = {"👋", "❤️", "🔥", "😊", "👍", "✨"}
WAVE_PER_TARGET_INTERVAL = timedelta(hours=1)
WAVES_PER_DAY = 30

# (conversation id, user id) -> last "typing" signal, kept in memory: it is only worth a few seconds
typing_state: Dict[Tuple[int, int], float] = {}


def iso(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat() + "Z" if value else None


def error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"error": {"code": code, "message": message}})


def is_online(user: User) -> bool:
    return (datetime.utcnow() - user.lastSeenAt).total_seconds() <= ONLINE_THRESHOLD_SECONDS


def participant_json(user: User, profile: Optional[Profile]) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "firstName": user.firstName,
        "lastName": user.lastName,
        "avatarUrl": user.avatarUrl,
        "displayName": profile.displayName if profile else user.firstName,
        "isOnline": is_online(user),
        "lastSeenAt": iso(user.lastSeenAt),
    }


def preview_text(message: Message) -> str:
    """Short plain text for quotes and the chat list."""
    if message.deletedAt:
        return ""
    return (message.content or "")[:200]


def message_json(message: Message, reply: Optional[Message], reactions: List[dict]) -> dict:
    deleted = message.deletedAt is not None
    return {
        "id": message.id,
        "conversationId": message.conversationId,
        "senderId": message.senderId,
        "type": message.type or "text",
        "content": "" if deleted else message.content,
        "attachment": None if deleted else message.attachment,
        "createdAt": iso(message.createdAt),
        "updatedAt": iso(message.updatedAt),
        "editedAt": iso(message.editedAt),
        "deletedAt": iso(message.deletedAt),
        "deliveredAt": iso(message.deliveredAt),
        "readAt": iso(message.readAt),
        "replyTo": {
            "id": reply.id,
            "senderId": reply.senderId,
            "type": reply.type or "text",
            "content": preview_text(reply),
            "deleted": reply.deletedAt is not None,
            "attachment": None if reply.deletedAt else reply.attachment,
        } if reply else None,
        "reactions": [] if deleted else reactions,
    }


async def serialize_messages(db: AsyncSession, messages: Iterable[Message], user_id: int) -> List[dict]:
    messages = list(messages)
    if not messages:
        return []
    ids = [m.id for m in messages]

    reply_ids = {m.replyToId for m in messages if m.replyToId}
    replies: Dict[int, Message] = {}
    if reply_ids:
        rows = await db.execute(select(Message).where(Message.id.in_(reply_ids)))
        replies = {m.id: m for m in rows.scalars().all()}

    reaction_rows = await db.execute(
        select(MessageReaction.messageId, MessageReaction.emoji, MessageReaction.userId)
        .where(MessageReaction.messageId.in_(ids))
        .order_by(MessageReaction.createdAt)
    )
    grouped: Dict[int, Dict[str, dict]] = {}
    for message_id, emoji, reactor_id in reaction_rows.all():
        entry = grouped.setdefault(message_id, {}).setdefault(emoji, {"emoji": emoji, "count": 0, "mine": False})
        entry["count"] += 1
        entry["mine"] = entry["mine"] or reactor_id == user_id

    return [
        message_json(m, replies.get(m.replyToId) if m.replyToId else None, list(grouped.get(m.id, {}).values()))
        for m in messages
    ]


async def get_other_participant(db: AsyncSession, conversation_id: int, user_id: int) -> ConversationParticipant:
    row = await db.execute(
        select(ConversationParticipant).where(
            ConversationParticipant.conversationId == conversation_id,
            ConversationParticipant.userId != user_id,
        )
    )
    other = row.scalars().first()
    if not other:
        raise error(status.HTTP_404_NOT_FOUND, "CHAT_NOT_FOUND", "Conversation partner not found")
    return other


async def mark_delivered(db: AsyncSession, user_id: int, conversation_id: Optional[int] = None) -> None:
    """Messages to this user count as delivered once their app has fetched chat data."""
    now = datetime.utcnow()
    my_conversations = select(ConversationParticipant.conversationId).where(ConversationParticipant.userId == user_id)
    conditions = [
        Message.readAt.is_(None),
        Message.deliveredAt.is_(None),
        Message.senderId != user_id,
        Message.conversationId.in_(my_conversations),
    ]
    if conversation_id is not None:
        conditions.append(Message.conversationId == conversation_id)
    await db.execute(
        update(Message).where(*conditions).values(deliveredAt=now, updatedAt=now)
        .execution_options(synchronize_session=False)
    )
    await db.commit()


async def require_chat(db: AsyncSession, conversation_id: int, user_id: int) -> ConversationParticipant:
    await check_conversation_participation(db, conversation_id, user_id)
    return await get_other_participant(db, conversation_id, user_id)


async def get_own_message(db: AsyncSession, conversation_id: int, message_id: int, user_id: int) -> Message:
    row = await db.execute(select(Message).where(Message.id == message_id, Message.conversationId == conversation_id))
    message = row.scalar_one_or_none()
    if not message or message.deletedAt:
        raise error(status.HTTP_404_NOT_FOUND, "MESSAGE_NOT_FOUND", "Message not found")
    if message.senderId != user_id:
        raise error(status.HTTP_403_FORBIDDEN, "MESSAGE_NOT_OWN", "Only your own messages can be changed")
    return message


async def validate_reply(db: AsyncSession, conversation_id: int, reply_to_id: Optional[int]) -> Optional[int]:
    if not reply_to_id:
        return None
    row = await db.execute(
        select(Message.id).where(Message.id == reply_to_id, Message.conversationId == conversation_id)
    )
    if row.scalar_one_or_none() is None:
        raise error(status.HTTP_400_BAD_REQUEST, "REPLY_NOT_FOUND", "The message you reply to is not in this chat")
    return reply_to_id


async def insert_message(
    db: AsyncSession,
    conversation_id: int,
    user_id: int,
    content: str,
    message_type: str = "text",
    reply_to_id: Optional[int] = None,
    attachment: Optional[dict] = None,
    recipient_id: Optional[int] = None,
) -> Message:
    now = datetime.utcnow()
    message = Message(
        conversationId=conversation_id,
        senderId=user_id,
        content=content,
        type=message_type,
        replyToId=reply_to_id,
        attachment=attachment,
        createdAt=now,
        updatedAt=now,
    )
    db.add(message)
    await db.execute(update(Conversation).where(Conversation.id == conversation_id).values(updatedAt=now))
    typing_state.pop((conversation_id, user_id), None)
    await db.commit()
    if recipient_id is not None:
        notifications.schedule(recipient_id, conversation_id, user_id)
    return message


async def find_or_create_conversation(db: AsyncSession, user_id: int, target_id: int) -> int:
    existing = await db.execute(
        select(ConversationParticipant.conversationId).where(
            ConversationParticipant.conversationId.in_(
                select(ConversationParticipant.conversationId).where(ConversationParticipant.userId == user_id)
            ),
            ConversationParticipant.userId == target_id,
        )
    )
    conversation_id = existing.scalars().first()
    if conversation_id:
        return conversation_id

    conversation = Conversation()
    db.add(conversation)
    await db.flush()
    db.add_all([
        ConversationParticipant(conversationId=conversation.id, userId=user_id),
        ConversationParticipant(conversationId=conversation.id, userId=target_id),
    ])
    await db.commit()
    return conversation.id


# ---------------------------------------------------------------- chat list


@router.get("")
async def get_conversations(user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    await mark_delivered(db, user_id)

    rows = (await db.execute(text('''
        SELECT p."conversationId" AS cid,
               p."joinedAt" AS joined_at,
               o."userId" AS other_id,
               (SELECT m.id FROM "Message" m WHERE m."conversationId" = p."conversationId"
                ORDER BY m.id DESC LIMIT 1) AS latest_id,
               (SELECT count(*) FROM "Message" m WHERE m."conversationId" = p."conversationId"
                  AND m."readAt" IS NULL AND m."senderId" <> :uid AND m."deletedAt" IS NULL) AS unread
        FROM "ConversationParticipant" p
        JOIN "ConversationParticipant" o ON o."conversationId" = p."conversationId" AND o."userId" <> :uid
        WHERE p."userId" = :uid
          AND NOT EXISTS (
            SELECT 1 FROM "Block" b
            WHERE (b."userId" = :uid AND b."blockedUserId" = o."userId")
               OR (b."userId" = o."userId" AND b."blockedUserId" = :uid))
    '''), {"uid": user_id})).mappings().all()
    if not rows:
        return {"data": []}

    other_ids = {r["other_id"] for r in rows}
    users = {u.id: u for u in (await db.execute(select(User).where(User.id.in_(other_ids)))).scalars().all()}
    profiles = {
        p.userId: p for p in (await db.execute(select(Profile).where(Profile.userId.in_(other_ids)))).scalars().all()
    }
    latest_ids = [r["latest_id"] for r in rows if r["latest_id"]]
    latest = {
        m.id: m for m in (await db.execute(select(Message).where(Message.id.in_(latest_ids)))).scalars().all()
    } if latest_ids else {}

    now = time.time()
    formatted = []
    for r in rows:
        other = users.get(r["other_id"])
        if not other:
            continue
        message = latest.get(r["latest_id"]) if r["latest_id"] else None
        formatted.append({
            "id": r["cid"],
            "otherParticipant": participant_json(other, profiles.get(other.id)),
            "latestMessage": {
                "id": message.id,
                "type": message.type or "text",
                "content": preview_text(message),
                "attachment": None if message.deletedAt else message.attachment,
                "deleted": message.deletedAt is not None,
                "createdAt": iso(message.createdAt),
                "senderId": message.senderId,
                "deliveredAt": iso(message.deliveredAt),
                "readAt": iso(message.readAt),
            } if message else None,
            "unreadCount": int(r["unread"] or 0),
            "isTyping": now - typing_state.get((r["cid"], other.id), 0) <= TYPING_SECONDS,
            "updatedAt": iso(message.createdAt) if message else iso(r["joined_at"]),
        })

    formatted.sort(key=lambda x: x["updatedAt"] or "", reverse=True)
    return {"data": formatted}


@router.get("/unread")
async def get_unread_total(user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    await mark_delivered(db, user_id)
    row = await db.execute(text('''
        SELECT count(*) AS messages, count(DISTINCT m."conversationId") AS chats
        FROM "Message" m
        JOIN "ConversationParticipant" p ON p."conversationId" = m."conversationId" AND p."userId" = :uid
        JOIN "ConversationParticipant" o ON o."conversationId" = m."conversationId" AND o."userId" <> :uid
        WHERE m."readAt" IS NULL AND m."senderId" <> :uid AND m."deletedAt" IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM "Block" b
            WHERE (b."userId" = :uid AND b."blockedUserId" = o."userId")
               OR (b."userId" = o."userId" AND b."blockedUserId" = :uid))
    '''), {"uid": user_id})
    counts = row.mappings().one()
    return {"data": {"messages": int(counts["messages"]), "chats": int(counts["chats"])}}


@router.post("")
async def create_conversation(
    dto: CreateConversationDto, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)
):
    if user_id == dto.targetUserId:
        raise error(status.HTTP_400_BAD_REQUEST, "CHAT_SELF", "Cannot create conversation with yourself")
    target = (await db.execute(select(User).where(User.id == dto.targetUserId))).scalar_one_or_none()
    if not target:
        raise error(status.HTTP_404_NOT_FOUND, "USER_NOT_FOUND", "Target user not found")
    await check_mutual_blocks(db, user_id, dto.targetUserId)
    return {"data": {"id": await find_or_create_conversation(db, user_id, dto.targetUserId)}}


@router.post("/wave")
async def send_wave(dto: WaveDto, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    """A quick reaction to someone found on the map, sent without writing a message."""
    if dto.emoji not in WAVE_EMOJIS:
        raise error(status.HTTP_400_BAD_REQUEST, "REACTION_INVALID", "Unsupported reaction")
    if user_id == dto.targetUserId:
        raise error(status.HTTP_400_BAD_REQUEST, "CHAT_SELF", "Cannot react to yourself")

    target = (await db.execute(
        select(User)
        .join(Profile, Profile.userId == User.id)
        .where(User.id == dto.targetUserId, User.status == UserStatus.ACTIVE, Profile.isVisible.is_(True))
    )).scalar_one_or_none()
    if not target:
        # Hidden profiles get the same answer as missing ones
        raise error(status.HTTP_404_NOT_FOUND, "USER_NOT_FOUND", "Target user not found")
    await check_mutual_blocks(db, user_id, dto.targetUserId)

    now = datetime.utcnow()
    sent_today = (await db.execute(
        select(func.count()).select_from(Message).where(
            Message.senderId == user_id, Message.type == "reaction", Message.createdAt > now - timedelta(days=1)
        )
    )).scalar_one()
    if sent_today >= WAVES_PER_DAY:
        raise error(status.HTTP_429_TOO_MANY_REQUESTS, "WAVE_LIMIT", "Too many reactions today")

    conversation_id = await find_or_create_conversation(db, user_id, dto.targetUserId)
    recent = (await db.execute(
        select(Message.id).where(
            Message.conversationId == conversation_id,
            Message.senderId == user_id,
            Message.type == "reaction",
            Message.createdAt > now - WAVE_PER_TARGET_INTERVAL,
        ).limit(1)
    )).scalar_one_or_none()
    if recent:
        raise error(status.HTTP_429_TOO_MANY_REQUESTS, "WAVE_TOO_SOON", "You already reacted to this person recently")

    message = await insert_message(
        db, conversation_id, user_id, dto.emoji, "reaction", recipient_id=dto.targetUserId
    )
    return {"data": {"conversationId": conversation_id, "messageId": message.id}}


# ---------------------------------------------------------------- one chat


@router.get("/{conversation_id}")
async def get_conversation_details(
    conversation_id: int, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)
):
    other_part = await require_chat(db, conversation_id, user_id)
    other_user = (await db.execute(select(User).where(User.id == other_part.userId))).scalar_one()
    other_profile = (await db.execute(select(Profile).where(Profile.userId == other_part.userId))).scalar_one_or_none()
    blocked = (await db.execute(
        select(Block.userId).where(
            or_(
                and_(Block.userId == user_id, Block.blockedUserId == other_user.id),
                and_(Block.userId == other_user.id, Block.blockedUserId == user_id),
            )
        ).limit(1)
    )).scalar_one_or_none() is not None
    return {
        "data": {
            "id": conversation_id,
            "otherParticipant": participant_json(other_user, other_profile),
            "isBlocked": blocked,
        }
    }


@router.get("/{conversation_id}/messages")
async def get_messages(
    conversation_id: int,
    before: Optional[int] = Query(None, ge=1),
    after: Optional[int] = Query(None, ge=0),
    limit: int = Query(PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """Newest page by default; `before` pages back in history, `after` reads forward."""
    await check_conversation_participation(db, conversation_id, user_id)
    started = datetime.utcnow()
    await mark_delivered(db, user_id, conversation_id)

    query = select(Message).where(Message.conversationId == conversation_id)
    if after is not None:
        query = query.where(Message.id > after).order_by(Message.id).limit(limit + 1)
    else:
        if before is not None:
            query = query.where(Message.id < before)
        query = query.order_by(Message.id.desc()).limit(limit + 1)

    rows = list((await db.execute(query)).scalars().all())
    has_more = len(rows) > limit
    rows = rows[:limit]
    if after is None:
        rows.reverse()

    return {
        "data": await serialize_messages(db, rows, user_id),
        "hasMore": has_more,
        "cursor": iso(started),
    }


def to_naive_utc(value: datetime) -> datetime:
    offset = value.utcoffset()
    if offset is None:
        return value
    return (value - offset).replace(tzinfo=None)


@router.get("/{conversation_id}/updates")
async def get_updates(
    conversation_id: int,
    since: datetime = Query(...),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """Everything that changed since the cursor: new, edited, deleted, read or reacted messages."""
    other_part = await require_chat(db, conversation_id, user_id)
    started = datetime.utcnow()
    await mark_delivered(db, user_id, conversation_id)

    rows = (await db.execute(
        select(Message)
        .where(Message.conversationId == conversation_id, Message.updatedAt > to_naive_utc(since) - SYNC_OVERLAP)
        .order_by(Message.id)
        .limit(MAX_PAGE_SIZE + 1)
    )).scalars().all()

    other_user = (await db.execute(select(User).where(User.id == other_part.userId))).scalar_one()
    return {
        "data": await serialize_messages(db, rows[:MAX_PAGE_SIZE], user_id),
        # Too many changes for one poll: the client reloads the newest page instead
        "reset": len(rows) > MAX_PAGE_SIZE,
        "cursor": iso(started),
        "isTyping": time.time() - typing_state.get((conversation_id, other_user.id), 0) <= TYPING_SECONDS,
        "otherIsOnline": is_online(other_user),
        "otherLastSeenAt": iso(other_user.lastSeenAt),
    }


@router.post("/{conversation_id}/messages")
async def send_message(
    conversation_id: int,
    dto: SendMessageDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    other = await require_chat(db, conversation_id, user_id)
    await check_mutual_blocks(db, user_id, other.userId)
    reply_to_id = await validate_reply(db, conversation_id, dto.replyToId)
    message = await insert_message(
        db, conversation_id, user_id, dto.content, "text", reply_to_id, recipient_id=other.userId
    )
    return {"data": (await serialize_messages(db, [message], user_id))[0]}


async def read_body(request: Request, limit: int) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise error(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "FILE_TOO_LARGE", "File is too large")
    chunks = bytearray()
    async for chunk in request.stream():
        chunks.extend(chunk)
        if len(chunks) > limit:
            raise error(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "FILE_TOO_LARGE", "File is too large")
    return bytes(chunks)


# Large files arrive in parts: the reverse proxy may refuse request bodies over 1 MB.
# Parts are kept outside the served media folder until the message is sent.
UPLOAD_DIR = Path(tempfile.gettempdir()) / "spotchat-uploads"
UPLOAD_PART_BYTES = 768 * 1024
UPLOAD_MAX_AGE_SECONDS = 3600
UPLOAD_ID = re.compile(r"^[a-f0-9]{32}$")
KIND_LIMITS = {
    "image": chat_media.MAX_IMAGE_INPUT_BYTES,
    "file": chat_media.MAX_FILE_BYTES,
    "voice": chat_media.MAX_VOICE_BYTES,
}


def upload_path(user_id: int, upload_id: str) -> Path:
    if not UPLOAD_ID.match(upload_id):
        raise error(status.HTTP_400_BAD_REQUEST, "UPLOAD_INVALID", "Invalid upload id")
    return UPLOAD_DIR / f"{user_id}-{upload_id}.part"


def remove_stale_uploads() -> None:
    if not UPLOAD_DIR.exists():
        return
    now = time.time()
    for part in UPLOAD_DIR.glob("*.part"):
        try:
            if now - part.stat().st_mtime > UPLOAD_MAX_AGE_SECONDS:
                part.unlink(missing_ok=True)
        except OSError:
            pass


@router.post("/{conversation_id}/uploads/{upload_id}")
async def upload_part(
    conversation_id: int,
    upload_id: str,
    request: Request,
    offset: int = Query(..., ge=0),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """Appends one part of a large attachment; `offset` must equal the bytes received so far."""
    await check_conversation_participation(db, conversation_id, user_id)
    path = upload_path(user_id, upload_id)
    if offset == 0:
        remove_stale_uploads()
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        path.unlink(missing_ok=True)
    current = path.stat().st_size if path.exists() else 0
    if current != offset:
        raise error(status.HTTP_409_CONFLICT, "UPLOAD_OFFSET", f"Expected offset {current}")

    data = await read_body(request, UPLOAD_PART_BYTES)
    if current + len(data) > chat_media.MAX_IMAGE_INPUT_BYTES:
        path.unlink(missing_ok=True)
        raise error(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "FILE_TOO_LARGE", "File is too large")
    with path.open("ab") as handle:
        handle.write(data)
    return {"data": {"received": current + len(data)}}


@router.post("/{conversation_id}/attachments")
async def send_attachment(
    conversation_id: int,
    request: Request,
    kind: str = Query(..., pattern="^(image|file|voice)$"),
    name: Optional[str] = Query(None, max_length=255),
    mime: Optional[str] = Query(None, max_length=100),
    duration: Optional[float] = Query(None, ge=0),
    caption: str = Query("", max_length=MAX_MESSAGE_LENGTH),
    replyToId: Optional[int] = Query(None, ge=1),
    uploadId: Optional[str] = Query(None),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """The file is the raw request body, or the parts sent earlier under `uploadId`."""
    other = await require_chat(db, conversation_id, user_id)
    await check_mutual_blocks(db, user_id, other.userId)
    reply_to_id = await validate_reply(db, conversation_id, replyToId)

    uploaded_today = (await db.execute(
        text('''SELECT coalesce(sum(("attachment"->>'size')::bigint), 0) FROM "Message"
                WHERE "senderId" = :uid AND "attachment" IS NOT NULL AND "createdAt" > :since'''),
        {"uid": user_id, "since": datetime.utcnow() - timedelta(days=1)},
    )).scalar_one()
    if uploaded_today >= chat_media.DAILY_UPLOAD_BYTES:
        raise error(status.HTTP_429_TOO_MANY_REQUESTS, "UPLOAD_LIMIT", "Daily upload limit reached")

    limit = KIND_LIMITS[kind]
    if uploadId:
        part = upload_path(user_id, uploadId)
        if not part.exists():
            raise error(status.HTTP_400_BAD_REQUEST, "UPLOAD_INVALID", "Upload not found")
        if part.stat().st_size > limit:
            part.unlink(missing_ok=True)
            raise error(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "FILE_TOO_LARGE", "File is too large")
        data = part.read_bytes()
        part.unlink(missing_ok=True)
    else:
        data = await read_body(request, limit)

    try:
        if kind == "image":
            attachment = chat_media.save_image(conversation_id, data)
        elif kind == "voice":
            attachment = chat_media.save_voice(conversation_id, data, duration)
        else:
            attachment = chat_media.save_file(
                conversation_id, data, name, mime or request.headers.get("content-type")
            )
    except chat_media.MediaError as exc:
        raise error(status.HTTP_400_BAD_REQUEST, exc.code, exc.message)

    content = "" if kind == "voice" else caption.strip()
    message = await insert_message(
        db, conversation_id, user_id, content, kind, reply_to_id, attachment, recipient_id=other.userId
    )
    return {"data": (await serialize_messages(db, [message], user_id))[0]}


@router.patch("/{conversation_id}/messages/{message_id}")
async def edit_message(
    conversation_id: int,
    message_id: int,
    dto: EditMessageDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    await check_conversation_participation(db, conversation_id, user_id)
    message = await get_own_message(db, conversation_id, message_id, user_id)
    if message.type not in {"text", "image", "file"}:
        raise error(status.HTTP_400_BAD_REQUEST, "MESSAGE_NOT_EDITABLE", "This message cannot be edited")
    if message.type == "text" and not dto.content.strip():
        raise error(status.HTTP_400_BAD_REQUEST, "MESSAGE_EMPTY", "Message cannot be empty")
    if datetime.utcnow() - message.createdAt > EDIT_WINDOW:
        raise error(status.HTTP_400_BAD_REQUEST, "EDIT_WINDOW_PASSED", "Messages can be edited for 48 hours")

    new_content = dto.content if message.type == "text" else dto.content.strip()
    if new_content != message.content:
        now = datetime.utcnow()
        message.content = new_content
        message.editedAt = now
        message.updatedAt = now
        await db.commit()
    return {"data": (await serialize_messages(db, [message], user_id))[0]}


@router.delete("/{conversation_id}/messages/{message_id}")
async def delete_message(
    conversation_id: int,
    message_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """Deletes your own message for both people; its files are removed from disk."""
    await check_conversation_participation(db, conversation_id, user_id)
    message = await get_own_message(db, conversation_id, message_id, user_id)
    now = datetime.utcnow()
    attachment = message.attachment
    message.content = ""
    message.attachment = None
    message.deletedAt = now
    message.updatedAt = now
    await db.execute(MessageReaction.__table__.delete().where(MessageReaction.messageId == message.id))
    await db.commit()
    chat_media.delete_attachment(attachment)
    return {"data": (await serialize_messages(db, [message], user_id))[0]}


@router.put("/{conversation_id}/messages/{message_id}/reaction")
async def set_reaction(
    conversation_id: int,
    message_id: int,
    dto: ReactionDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """One reaction per person per message; sending the same emoji again removes it."""
    other = await require_chat(db, conversation_id, user_id)
    await check_mutual_blocks(db, user_id, other.userId)
    if dto.emoji not in REACTION_EMOJIS:
        raise error(status.HTTP_400_BAD_REQUEST, "REACTION_INVALID", "Unsupported reaction")
    message = (await db.execute(
        select(Message).where(Message.id == message_id, Message.conversationId == conversation_id)
    )).scalar_one_or_none()
    if not message or message.deletedAt:
        raise error(status.HTTP_404_NOT_FOUND, "MESSAGE_NOT_FOUND", "Message not found")

    existing = (await db.execute(
        select(MessageReaction).where(MessageReaction.messageId == message_id, MessageReaction.userId == user_id)
    )).scalar_one_or_none()
    now = datetime.utcnow()
    if existing and existing.emoji == dto.emoji:
        await db.delete(existing)
    elif existing:
        existing.emoji = dto.emoji
        existing.createdAt = now
    else:
        db.add(MessageReaction(messageId=message_id, userId=user_id, emoji=dto.emoji, createdAt=now))
    message.updatedAt = now
    await db.commit()
    return {"data": (await serialize_messages(db, [message], user_id))[0]}


@router.post("/{conversation_id}/read")
async def mark_read(
    conversation_id: int,
    dto: MarkReadDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    await check_conversation_participation(db, conversation_id, user_id)
    now = datetime.utcnow()
    result = await db.execute(
        update(Message)
        .where(
            Message.conversationId == conversation_id,
            Message.senderId != user_id,
            Message.readAt.is_(None),
            Message.id <= dto.upToId,
        )
        .values(readAt=now, deliveredAt=func.coalesce(Message.deliveredAt, now), updatedAt=now)
        .execution_options(synchronize_session=False)
    )
    await db.commit()
    return {"data": {"read": result.rowcount or 0}}


@router.post("/{conversation_id}/typing", status_code=status.HTTP_204_NO_CONTENT)
async def set_typing(conversation_id: int, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    await check_conversation_participation(db, conversation_id, user_id)
    now = time.time()
    typing_state[(conversation_id, user_id)] = now
    if len(typing_state) > 5000:
        for key, stamp in list(typing_state.items()):
            if now - stamp > TYPING_SECONDS:
                typing_state.pop(key, None)
