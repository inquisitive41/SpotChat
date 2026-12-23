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


async def run_migrations(engine: AsyncEngine) -> None:
    """Raises after the last attempt, so a broken start fails the health check and is rolled back."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            await _apply(engine)
            logger.info("Database schema is up to date")
            return
        except Exception:
            if attempt == ATTEMPTS:
                logger.exception("Database schema update failed")
                raise
            logger.warning("Database schema update attempt %s failed, retrying", attempt, exc_info=True)
            await asyncio.sleep(2 * attempt)
