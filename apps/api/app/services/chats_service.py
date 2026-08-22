from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, or_, and_
from app.models.models import ConversationParticipant, Block

async def check_mutual_blocks(db: AsyncSession, user_id: int, target_user_id: int):
    """
    Checks if there is a block between user_id and target_user_id.
    Raises HTTPException (403 Forbidden) if blocked.
    """
    block_query = await db.execute(
        select(Block)
        .where(
            or_(
                and_(Block.userId == user_id, Block.blockedUserId == target_user_id),
                and_(Block.userId == target_user_id, Block.blockedUserId == user_id)
            )
        )
    )
    block_record = block_query.scalar_one_or_none()
    if block_record:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error": {
                    "code": "CHAT_BLOCKED",
                    "message": "Cannot interact. A user block is in effect."
                }
            }
        )

async def check_conversation_participation(db: AsyncSession, conversation_id: int, user_id: int):
    """
    Verifies if the user is part of the conversation.
    Raises HTTPException (403 Forbidden) if not.
    """
    participant_query = await db.execute(
        select(ConversationParticipant)
        .where(
            ConversationParticipant.conversationId == conversation_id,
            ConversationParticipant.userId == user_id
        )
    )
    participant = participant_query.scalar_one_or_none()
    if not participant:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error": {
                    "code": "ACCESS_DENIED",
                    "message": "You are not a participant in this conversation"
                }
            }
        )
