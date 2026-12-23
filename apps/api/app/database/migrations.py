"""Additive schema changes, applied when the API starts.

Every statement only adds (IF NOT EXISTS), so an older API image keeps working
against the new schema and a failed start can be rolled back without touching data.
"""
import asyncio
import logging

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

logger = logging.getLogger("spotchat.migrations")

STATEMENTS = [
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "type" VARCHAR(16) NOT NULL DEFAULT \'text\'',
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "replyToId" INTEGER REFERENCES "Message" (id) ON DELETE SET NULL',
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "editedAt" TIMESTAMP WITHOUT TIME ZONE',
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITHOUT TIME ZONE',
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP WITHOUT TIME ZONE',
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT timezone(\'utc\', now())',
    'ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "attachment" JSONB',
    '''CREATE TABLE IF NOT EXISTS "MessageReaction" (
        "messageId" INTEGER NOT NULL REFERENCES "Message" (id) ON DELETE CASCADE,
        "userId" INTEGER NOT NULL REFERENCES "User" (id) ON DELETE CASCADE,
        emoji VARCHAR(16) NOT NULL,
        "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT timezone('utc', now()),
        PRIMARY KEY ("messageId", "userId")
    )''',
    'ALTER TABLE "MessageReaction" ENABLE ROW LEVEL SECURITY',
    'CREATE INDEX IF NOT EXISTS "ix_Message_conversation_id" ON "Message" ("conversationId", id)',
    'CREATE INDEX IF NOT EXISTS "ix_Message_conversation_updated" ON "Message" ("conversationId", "updatedAt")',
    'CREATE INDEX IF NOT EXISTS "ix_Message_unread" ON "Message" ("conversationId") WHERE "readAt" IS NULL',
    'ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "notifyMessages" BOOLEAN NOT NULL DEFAULT true',
    '''CREATE TABLE IF NOT EXISTS "LiveStream" (
        id SERIAL PRIMARY KEY,
        "hostId" INTEGER NOT NULL REFERENCES "User" (id) ON DELETE CASCADE,
        title VARCHAR(100) NOT NULL DEFAULT '',
        "roomName" VARCHAR(64) NOT NULL UNIQUE,
        status VARCHAR(16) NOT NULL DEFAULT 'LIVE',
        "startedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT timezone('utc', now()),
        "endedAt" TIMESTAMP WITHOUT TIME ZONE,
        "lastHeartbeatAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT timezone('utc', now()),
        viewers INTEGER NOT NULL DEFAULT 0,
        "peakViewers" INTEGER NOT NULL DEFAULT 0
    )''',
    'ALTER TABLE "LiveStream" ENABLE ROW LEVEL SECURITY',
    'CREATE INDEX IF NOT EXISTS "ix_LiveStream_status" ON "LiveStream" (status, "lastHeartbeatAt")',
    'CREATE INDEX IF NOT EXISTS "ix_LiveStream_host" ON "LiveStream" ("hostId", status)',
    '''CREATE TABLE IF NOT EXISTS "LiveStreamBan" (
        "streamId" INTEGER NOT NULL REFERENCES "LiveStream" (id) ON DELETE CASCADE,
        "userId" INTEGER NOT NULL REFERENCES "User" (id) ON DELETE CASCADE,
        "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT timezone('utc', now()),
        PRIMARY KEY ("streamId", "userId")
    )''',
    'ALTER TABLE "LiveStreamBan" ENABLE ROW LEVEL SECURITY',
]

# Optional: Supabase's pg_net lets notifications reach Telegram from Supabase's network,
# because this server cannot. Failing here only disables that route.
OPTIONAL_STATEMENTS = [
    "CREATE EXTENSION IF NOT EXISTS pg_net",
]

ATTEMPTS = 3


async def _apply(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        # One instance at a time; released at commit, so it also works behind a transaction pooler
        await conn.execute(text("SELECT pg_advisory_xact_lock(hashtext('spotchat_schema'))"))
        # Never queue behind long queries and block the whole table
        await conn.execute(text("SET LOCAL lock_timeout = '5s'"))
        for statement in STATEMENTS:
            await conn.execute(text(statement))


async def _apply_optional(engine: AsyncEngine) -> None:
    for statement in OPTIONAL_STATEMENTS:
        try:
            async with engine.begin() as conn:
                await conn.execute(text("SET LOCAL lock_timeout = '5s'"))
                await conn.execute(text(statement))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Optional schema step skipped (%s): %s", statement, type(exc).__name__)


async def run_migrations(engine: AsyncEngine) -> None:
    """Raises after the last attempt, so a broken start fails the health check and is rolled back."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            await _apply(engine)
            logger.info("Database schema is up to date")
            await _apply_optional(engine)
            return
        except Exception:
            if attempt == ATTEMPTS:
                logger.exception("Database schema update failed")
                raise
            logger.warning("Database schema update attempt %s failed, retrying", attempt, exc_info=True)
            await asyncio.sleep(2 * attempt)
