"""Live streams ("Прямой эфир"), peer to peer.

Video and sound go straight from the host's phone to each viewer over WebRTC; this API
only keeps track of who is live, passes the connection offers and answers between them
("signaling") and carries the live chat and reactions. No media passes through the server,
so a stream has room for a handful of viewers (LIVE_MAX_VIEWERS, 8 by default, at most 10),
which is what one phone's upload can feed.

What happens inside a stream (who is watching, signals, chat, reactions) lives in memory
in this single process and is never stored; the database keeps the stream itself, so the
list of streams and the host's own stream survive a restart, and the people the host
removed. After a restart the clients see "reset" from /events and join again.
"""
import asyncio
import os
import secrets
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Deque, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import JWTBearer
from app.database.connection import get_db
from app.models.models import Block, LiveStream, LiveStreamBan, Profile, User, UserStatus

router = APIRouter(prefix="/live", tags=["live"])

MAX_TITLE = 100
MAX_CHAT = 300
MAX_SIGNAL_BYTES = 24_000
HEARTBEAT_TIMEOUT = timedelta(seconds=60)  # the host stopped polling: the stream is over
VIEWER_TIMEOUT = 40.0  # seconds without polling before a viewer counts as gone
DB_HEARTBEAT_EVERY = 20.0
EVENT_TTL = 120.0
MAX_EVENTS = 2000
MAX_WAIT = 20
REACTIONS = ["❤️", "🔥", "👏", "😂", "😮", "👍"]
CHAT_INTERVAL = 0.8
REACTION_INTERVAL = 0.25


def max_viewers() -> int:
    try:
        value = int(os.getenv("LIVE_MAX_VIEWERS", "8"))
    except ValueError:
        value = 8
    return max(1, min(value, 10))


def ice_servers() -> List[dict]:
    """Public STUN servers only: they tell each phone its public address and carry no media."""
    return [
        {"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]},
        {"urls": "stun:stun.cloudflare.com:3478"},
    ]


class StartLiveDto(BaseModel):
    title: str = Field("", max_length=MAX_TITLE)


class SignalDto(BaseModel):
    to: int
    session: str = Field(..., min_length=1, max_length=40)
    kind: str = Field(..., pattern="^(offer|answer|bye)$")
    sdp: Optional[str] = Field(None, max_length=MAX_SIGNAL_BYTES)


class ChatDto(BaseModel):
    text: str = Field(..., min_length=1, max_length=MAX_CHAT)

    @field_validator("text")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message is empty")
        return value


class ReactionDto(BaseModel):
    emoji: str


class RemoveViewerDto(BaseModel):
    userId: int


def error(code: int, key: str, message: str) -> HTTPException:
    return HTTPException(status_code=code, detail={"error": {"code": key, "message": message}})


def iso(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat() + "Z" if value else None


@dataclass
class Viewer:
    user_id: int
    session: str
    name: str
    avatar: Optional[str]
    seen: float


@dataclass
class Room:
    stream_id: int
    host_id: int
    host_name: str
    epoch: str = field(default_factory=lambda: secrets.token_hex(4))
    seq: int = 0
    events: Deque[dict] = field(default_factory=deque)
    viewers: Dict[int, Viewer] = field(default_factory=dict)
    host_seen: float = field(default_factory=time.monotonic)
    host_db_seen: float = 0.0
    ended: bool = False
    changed: asyncio.Event = field(default_factory=asyncio.Event)
    last_chat: Dict[int, float] = field(default_factory=dict)
    last_reaction: Dict[int, float] = field(default_factory=dict)
    removed: set = field(default_factory=set)

    def publish(self, kind: str, data: dict, to: Optional[int] = None) -> None:
        self.seq += 1
        self.events.append({"seq": self.seq, "at": time.monotonic(), "type": kind, "to": to, "data": data})
        cutoff = time.monotonic() - EVENT_TTL
        while self.events and (len(self.events) > MAX_EVENTS or self.events[0]["at"] < cutoff):
            self.events.popleft()
        waiting, self.changed = self.changed, asyncio.Event()
        waiting.set()

    def cursor(self) -> str:
        return f"{self.epoch}:{self.seq}"

    def viewer_list(self) -> List[dict]:
        return [
            {"userId": v.user_id, "session": v.session, "displayName": v.name, "avatarUrl": v.avatar}
            for v in self.viewers.values()
        ]

    def drop_viewer(self, user_id: int) -> None:
        viewer = self.viewers.pop(user_id, None)
        if viewer:
            self.publish("left", {"userId": user_id, "session": viewer.session, "viewers": len(self.viewers)})

    def sweep(self) -> None:
        now = time.monotonic()
        for viewer in [v for v in self.viewers.values() if now - v.seen > VIEWER_TIMEOUT]:
            self.drop_viewer(viewer.user_id)

    def end(self) -> None:
        if not self.ended:
            self.ended = True
            self.viewers.clear()
            self.publish("ended", {})


rooms: Dict[int, Room] = {}


def live_condition():
    return and_(LiveStream.status == "LIVE", LiveStream.lastHeartbeatAt > datetime.utcnow() - HEARTBEAT_TIMEOUT)


async def end_stale(db: AsyncSession) -> None:
    now = datetime.utcnow()
    result = await db.execute(
        update(LiveStream)
        .where(LiveStream.status == "LIVE", LiveStream.lastHeartbeatAt <= now - HEARTBEAT_TIMEOUT)
        .values(status="ENDED", endedAt=now)
        .returning(LiveStream.id)
        .execution_options(synchronize_session=False)
    )
    for (stream_id,) in result.all():
        room = rooms.pop(stream_id, None)
        if room:
            room.end()
    await db.commit()
    for stream_id in [sid for sid, room in rooms.items() if room.ended]:
        rooms.pop(stream_id, None)


async def blocked_ids(db: AsyncSession, user_id: int) -> set:
    rows = await db.execute(
        select(Block.blockedUserId).where(Block.userId == user_id)
        .union(select(Block.userId).where(Block.blockedUserId == user_id))
    )
    return {r[0] for r in rows.all()}


async def blocked_between(db: AsyncSession, a: int, b: int) -> bool:
    row = await db.execute(
        select(Block.userId).where(
            or_(and_(Block.userId == a, Block.blockedUserId == b), and_(Block.userId == b, Block.blockedUserId == a))
        ).limit(1)
    )
    return row.scalar_one_or_none() is not None


def host_json(host: User, profile: Optional[Profile]) -> dict:
    return {
        "id": host.id,
        "displayName": profile.displayName if profile else host.firstName,
        "avatarUrl": host.avatarUrl,
        "username": host.username,
    }


def stream_json(stream: LiveStream, host: User, profile: Optional[Profile]) -> dict:
    room = rooms.get(stream.id)
    viewers = len(room.viewers) if room and not room.ended else 0
    return {
        "id": stream.id,
        "title": stream.title,
        "startedAt": iso(stream.startedAt),
        "viewers": viewers,
        "maxViewers": max_viewers(),
        "isFull": viewers >= max_viewers(),
        "host": host_json(host, profile),
    }


async def load_stream(db: AsyncSession, stream_id: int):
    return (await db.execute(
        select(LiveStream, User, Profile)
        .join(User, User.id == LiveStream.hostId)
        .outerjoin(Profile, Profile.userId == User.id)
        .where(LiveStream.id == stream_id)
    )).first()


async def visible_stream(db: AsyncSession, stream_id: int, user_id: int):
    """The stream, its host and the host's profile, if this person may see it at all."""
    await end_stale(db)
    row = await load_stream(db, stream_id)
    if not row:
        raise error(status.HTTP_404_NOT_FOUND, "LIVE_NOT_FOUND", "Stream not found")
    stream, host, profile = row
    if host.id != user_id:
        hidden = profile is None or not profile.isVisible or host.status != UserStatus.ACTIVE
        if hidden or await blocked_between(db, user_id, host.id):
            raise error(status.HTTP_404_NOT_FOUND, "LIVE_NOT_FOUND", "Stream not found")
    if stream.status != "LIVE":
        raise error(status.HTTP_410_GONE, "LIVE_ENDED", "Stream has ended")
    return stream, host, profile


def room_for(stream: LiveStream, host: User, profile: Optional[Profile]) -> Room:
    room = rooms.get(stream.id)
    if room is None or room.ended:
        room = Room(stream_id=stream.id, host_id=host.id, host_name=host_json(host, profile)["displayName"])
        rooms[stream.id] = room
    return room


async def person(db: AsyncSession, user_id: int) -> tuple:
    row = (await db.execute(
        select(User, Profile).outerjoin(Profile, Profile.userId == User.id).where(User.id == user_id)
    )).first()
    if not row:
        raise error(status.HTTP_404_NOT_FOUND, "USER_NOT_FOUND", "User not found")
    user, profile = row
    return (profile.displayName if profile else user.firstName), user.avatarUrl


def active_room(stream_id: int, user_id: int) -> Room:
    """The room of a stream this person is in right now, as its host or a viewer."""
    room = rooms.get(stream_id)
    if room is None or room.ended or (user_id != room.host_id and user_id not in room.viewers):
        raise error(status.HTTP_409_CONFLICT, "LIVE_NOT_JOINED", "Join the stream first")
    return room


@router.get("/config")
async def live_config():
    """How the app connects: peer to peer, through these public STUN servers."""
    return {"data": {"enabled": True, "media": "p2p", "iceServers": ice_servers(), "maxViewers": max_viewers(),
                     "reactions": REACTIONS}}


@router.get("")
async def list_streams(user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    """Streams live right now, without hidden hosts and people blocked either way."""
    await end_stale(db)
    rows = (await db.execute(
        select(LiveStream, User, Profile)
        .join(User, User.id == LiveStream.hostId)
        .outerjoin(Profile, Profile.userId == User.id)
        .where(live_condition(), User.status == UserStatus.ACTIVE)
        .order_by(LiveStream.startedAt.desc())
        .limit(100)
    )).all()
    blocked = await blocked_ids(db, user_id)
    data = [
        stream_json(stream, host, profile)
        for stream, host, profile in rows
        if host.id not in blocked and (host.id == user_id or (profile is not None and profile.isVisible))
    ]
    data.sort(key=lambda s: (s["host"]["id"] != user_id, -s["viewers"]))
    return {"data": data}


@router.post("/start")
async def start_stream(dto: StartLiveDto, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    now = datetime.utcnow()
    # One stream per person: starting again ends the previous one
    previous = (await db.execute(
        update(LiveStream).where(LiveStream.hostId == user_id, LiveStream.status == "LIVE")
        .values(status="ENDED", endedAt=now).returning(LiveStream.id).execution_options(synchronize_session=False)
    )).all()
    for (stream_id,) in previous:
        room = rooms.pop(stream_id, None)
        if room:
            room.end()
    stream = LiveStream(
        hostId=user_id,
        title=dto.title.strip()[:MAX_TITLE],
        roomName=f"live-{user_id}-{secrets.token_hex(8)}",
        status="LIVE",
        startedAt=now,
        lastHeartbeatAt=now,
        viewers=0,
        peakViewers=0,
    )
    db.add(stream)
    await db.commit()
    stream, host, profile = await load_stream(db, stream.id)
    room = room_for(stream, host, profile)
    return {"data": {
        **stream_json(stream, host, profile),
        "isHost": True,
        "cursor": room.cursor(),
        "viewerList": [],
        "iceServers": ice_servers(),
    }}


@router.post("/{stream_id}/join")
async def join_stream(stream_id: int, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    """Enter a stream. The host is told, and sends this viewer a connection offer."""
    stream, host, profile = await visible_stream(db, stream_id, user_id)
    room = room_for(stream, host, profile)
    room.sweep()
    base = {**stream_json(stream, host, profile), "iceServers": ice_servers()}
    if host.id == user_id:
        room.host_seen = time.monotonic()
        return {"data": {**base, "isHost": True, "cursor": room.cursor(), "viewerList": room.viewer_list()}}

    banned = (await db.execute(
        select(LiveStreamBan.userId).where(LiveStreamBan.streamId == stream_id, LiveStreamBan.userId == user_id)
    )).scalar_one_or_none()
    if banned is not None:
        raise error(status.HTTP_403_FORBIDDEN, "LIVE_REMOVED", "The host removed you from this stream")
    if user_id not in room.viewers and len(room.viewers) >= max_viewers():
        raise error(status.HTTP_409_CONFLICT, "LIVE_FULL", "The stream is full")

    name, avatar = await person(db, user_id)
    cursor = room.cursor()
    if user_id in room.viewers:  # a second join (reload, new phone): the old connection is dropped
        room.drop_viewer(user_id)
    viewer = Viewer(user_id=user_id, session=secrets.token_hex(6), name=name, avatar=avatar, seen=time.monotonic())
    room.viewers[user_id] = viewer
    count = len(room.viewers)
    room.publish("joined", {"userId": user_id, "session": viewer.session, "displayName": name,
                            "avatarUrl": avatar, "viewers": count})
    if count > (stream.peakViewers or 0):
        stream.peakViewers = count
    stream.viewers = count
    await db.commit()
    return {"data": {**base, "viewers": count, "isFull": count >= max_viewers(), "isHost": False,
                     "cursor": cursor, "session": viewer.session}}


@router.get("/{stream_id}/events")
async def stream_events(
    stream_id: int,
    since: str = Query(""),
    wait: int = Query(15, ge=0, le=MAX_WAIT),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db),
):
    """What happened in the stream since the cursor; waits up to `wait` seconds for news.

    Also keeps the stream (host) or the seat (viewer) alive. "reset" means the cursor is
    from before a restart or too old: join again.
    """
    room = rooms.get(stream_id)
    if room is None:
        # After a restart the stream may still be live in the database
        row = await load_stream(db, stream_id)
        if row and row[0].status == "LIVE" and row[0].lastHeartbeatAt > datetime.utcnow() - HEARTBEAT_TIMEOUT \
                and row[1].id == user_id:
            room = room_for(*row)
        else:
            return {"data": {"events": [], "cursor": since, "reset": True, "ended": row is None or row[0].status != "LIVE"}}
    if room.ended:
        return {"data": {"events": [{"type": "ended", "data": {}}], "cursor": since, "reset": False, "ended": True}}

    is_host = user_id == room.host_id
    if not is_host and user_id in room.removed:
        return {"data": {"events": [{"type": "removed", "data": {}}], "cursor": since, "reset": False, "ended": False}}
    if not is_host and user_id not in room.viewers:
        return {"data": {"events": [], "cursor": since, "reset": True, "ended": False}}

    now = time.monotonic()
    if is_host:
        room.host_seen = now
        if now - room.host_db_seen > DB_HEARTBEAT_EVERY:
            room.host_db_seen = now
            await db.execute(
                update(LiveStream).where(LiveStream.id == stream_id, LiveStream.status == "LIVE")
                .values(lastHeartbeatAt=datetime.utcnow(), viewers=len(room.viewers))
                .execution_options(synchronize_session=False)
            )
            await db.commit()
    else:
        room.viewers[user_id].seen = now
    room.sweep()

    epoch, _, raw_seq = since.partition(":")
    try:
        seq = int(raw_seq)
    except ValueError:
        seq = -1
    if epoch != room.epoch or seq < 0 or seq > room.seq or (room.events and seq < room.events[0]["seq"] - 1):
        return {"data": {"events": [], "cursor": room.cursor(), "reset": True, "ended": False}}

    def pending() -> List[dict]:
        return [
            {"type": e["type"], "data": e["data"]}
            for e in room.events
            if e["seq"] > seq and (e["to"] is None or e["to"] == user_id)
        ]

    deadline = now + wait
    events = pending()
    last_seq = room.seq
    while not events and not room.ended and time.monotonic() < deadline:
        changed = room.changed
        try:
            await asyncio.wait_for(changed.wait(), timeout=max(0.0, deadline - time.monotonic()))
        except asyncio.TimeoutError:
            break
        events = pending()
        last_seq = room.seq
    if not events:
        last_seq = room.seq
    return {"data": {
        "events": events,
        "cursor": f"{room.epoch}:{last_seq}",
        "reset": False,
        "ended": room.ended,
        "viewers": len(room.viewers),
    }}


@router.post("/{stream_id}/signal")
async def send_signal(stream_id: int, dto: SignalDto, user_id: int = Depends(JWTBearer())):
    """Passes a WebRTC offer, answer or hang-up between the host and one viewer."""
    room = active_room(stream_id, user_id)
    if user_id == room.host_id:
        viewer = room.viewers.get(dto.to)
        if not viewer or viewer.session != dto.session:
            raise error(status.HTTP_409_CONFLICT, "LIVE_PEER_GONE", "This viewer has left")
    else:
        viewer = room.viewers[user_id]
        if dto.to != room.host_id or viewer.session != dto.session:
            raise error(status.HTTP_403_FORBIDDEN, "LIVE_SIGNAL_DENIED", "Viewers only talk to the host")
    if dto.kind in ("offer", "answer") and not dto.sdp:
        raise error(status.HTTP_400_BAD_REQUEST, "LIVE_SIGNAL_EMPTY", "Missing session description")
    room.publish("signal", {"from": user_id, "session": dto.session, "kind": dto.kind, "sdp": dto.sdp}, to=dto.to)
    return {"data": {"ok": True}}


@router.post("/{stream_id}/chat")
async def send_chat(
    stream_id: int, dto: ChatDto, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)
):
    room = active_room(stream_id, user_id)
    now = time.monotonic()
    if now - room.last_chat.get(user_id, 0.0) < CHAT_INTERVAL:
        raise error(status.HTTP_429_TOO_MANY_REQUESTS, "LIVE_TOO_FAST", "Slow down")
    room.last_chat[user_id] = now
    viewer = room.viewers.get(user_id)
    if viewer:
        name, avatar = viewer.name, viewer.avatar
    else:
        name, avatar = await person(db, user_id)
    message = {"id": f"{room.epoch}-{room.seq + 1}", "userId": user_id, "displayName": name, "avatarUrl": avatar,
               "text": dto.text[:MAX_CHAT], "isHost": user_id == room.host_id}
    room.publish("chat", message)
    return {"data": message}


@router.post("/{stream_id}/reaction")
async def send_reaction(stream_id: int, dto: ReactionDto, user_id: int = Depends(JWTBearer())):
    if dto.emoji not in REACTIONS:
        raise error(status.HTTP_400_BAD_REQUEST, "LIVE_BAD_REACTION", "Unknown reaction")
    room = active_room(stream_id, user_id)
    now = time.monotonic()
    if now - room.last_reaction.get(user_id, 0.0) < REACTION_INTERVAL:
        return {"data": {"ok": False}}
    room.last_reaction[user_id] = now
    room.publish("reaction", {"userId": user_id, "emoji": dto.emoji})
    return {"data": {"ok": True}}


@router.post("/{stream_id}/leave")
async def leave_stream(stream_id: int, user_id: int = Depends(JWTBearer())):
    room = rooms.get(stream_id)
    if room and not room.ended and user_id in room.viewers:
        room.drop_viewer(user_id)
    return {"data": {"ok": True}}


async def own_stream(db: AsyncSession, stream_id: int, user_id: int) -> LiveStream:
    stream = (await db.execute(select(LiveStream).where(LiveStream.id == stream_id))).scalar_one_or_none()
    if not stream or stream.hostId != user_id:
        raise error(status.HTTP_404_NOT_FOUND, "LIVE_NOT_FOUND", "Stream not found")
    return stream


@router.post("/{stream_id}/end")
async def end_stream(stream_id: int, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    stream = await own_stream(db, stream_id, user_id)
    room = rooms.pop(stream_id, None)
    if stream.status == "LIVE":
        stream.status = "ENDED"
        stream.endedAt = datetime.utcnow()
        if room:
            stream.viewers = len(room.viewers)
        await db.commit()
    if room:
        room.end()
    return {"data": {"ok": True, "peakViewers": stream.peakViewers or 0}}


@router.post("/{stream_id}/remove")
async def remove_viewer(
    stream_id: int, dto: RemoveViewerDto, user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)
):
    """The host removes a viewer, who can't come back to this stream."""
    await own_stream(db, stream_id, user_id)
    if dto.userId == user_id:
        raise error(status.HTTP_400_BAD_REQUEST, "LIVE_SELF", "You can't remove yourself")
    exists = (await db.execute(
        select(LiveStreamBan.userId).where(LiveStreamBan.streamId == stream_id, LiveStreamBan.userId == dto.userId)
    )).scalar_one_or_none()
    if exists is None:
        db.add(LiveStreamBan(streamId=stream_id, userId=dto.userId, createdAt=datetime.utcnow()))
        await db.commit()
    room = rooms.get(stream_id)
    if room:
        room.removed.add(dto.userId)
        room.publish("removed", {}, to=dto.userId)
        room.drop_viewer(dto.userId)
    return {"data": {"removed": True}}


def reset_rooms() -> None:
    """For tests."""
    rooms.clear()


__all__: List[Any] = ["router", "reset_rooms"]
