from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, or_, and_, desc, func
from datetime import datetime
from app.database.connection import get_db
from app.core.security import JWTBearer
from app.models.models import Conversation, ConversationParticipant, Message, User, Profile, Block
from app.schemas.schemas import CreateConversationDto, SendMessageDto
from app.services.chats_service import check_mutual_blocks, check_conversation_participation

router = APIRouter(prefix="/chats", tags=["chats"])

ONLINE_THRESHOLD_SECONDS = 300

@router.get("")
async def get_conversations(
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # Fetch all participant links for current user
    part_query = await db.execute(
        select(ConversationParticipant.conversationId)
        .where(ConversationParticipant.userId == user_id)
    )
    convo_ids = [r[0] for r in part_query.all()]
    if not convo_ids:
        return {"data": []}

    formatted = []
    for cid in convo_ids:
        # Get other participant
        other_query = await db.execute(
            select(ConversationParticipant)
            .where(
                ConversationParticipant.conversationId == cid,
                ConversationParticipant.userId != user_id
            )
        )
        other_part = other_query.scalar_one_or_none()
        if not other_part:
            continue
            
        other_user_id = other_part.userId
        
        # Check if either user blocked the other. If blocked, hide this conversation.
        block_query = await db.execute(
            select(Block)
            .where(
                or_(
                    and_(Block.userId == user_id, Block.blockedUserId == other_user_id),
                    and_(Block.userId == other_user_id, Block.blockedUserId == user_id)
                )
            )
        )
        block = block_query.scalar_one_or_none()
        if block:
            continue

        # Fetch other user details
        other_user = (await db.execute(select(User).where(User.id == other_user_id))).scalar_one()
        other_profile = (await db.execute(select(Profile).where(Profile.userId == other_user_id))).scalar_one_or_none()
        
        # Fetch latest message
        msg_query = await db.execute(
            select(Message)
            .where(Message.conversationId == cid)
            .order_by(desc(Message.createdAt))
            .limit(1)
        )
        latest_msg = msg_query.scalar_one_or_none()

        time_diff = (datetime.utcnow() - other_user.lastSeenAt).total_seconds()
        is_online = time_diff <= ONLINE_THRESHOLD_SECONDS

        formatted.append({
            "id": cid,
            "otherParticipant": {
                "id": other_user.id,
                "username": other_user.username,
                "firstName": other_user.firstName,
                "lastName": other_user.lastName,
                "avatarUrl": other_user.avatarUrl,
                "displayName": other_profile.displayName if other_profile else other_user.firstName,
                "isOnline": is_online,
            },
            "latestMessage": {
                "id": latest_msg.id,
                "content": latest_msg.content,
                "createdAt": latest_msg.createdAt.isoformat() + "Z",
                "senderId": latest_msg.senderId,
            } if latest_msg else None,
            "updatedAt": latest_msg.createdAt.isoformat() + "Z" if latest_msg else other_part.joinedAt.isoformat() + "Z",
        })

    # Sort conversations by updatedAt DESC
    formatted.sort(key=lambda x: x["updatedAt"], reverse=True)
    return {"data": formatted}

@router.post("")
async def create_conversation(
    dto: CreateConversationDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    if user_id == dto.targetUserId:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "CHAT_SELF", "message": "Cannot create conversation with yourself"}}
        )

    # Check target exists
    target_query = await db.execute(select(User).where(User.id == dto.targetUserId))
    target = target_query.scalar_one_or_none()
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "USER_NOT_FOUND", "message": "Target user not found"}}
        )

    # Check blocks
    await check_mutual_blocks(db, user_id, dto.targetUserId)

    # Check existing conversation
    existing_query = await db.execute(
        select(ConversationParticipant.conversationId)
        .where(
            ConversationParticipant.conversationId.in_(
                select(ConversationParticipant.conversationId).where(ConversationParticipant.userId == user_id)
            ),
            ConversationParticipant.userId == dto.targetUserId
        )
    )
    existing_cid = existing_query.scalar_one_or_none()
    if existing_cid:
        return {"data": {"id": existing_cid}}

    # Create new conversation in transaction
    convo = Conversation()
    db.add(convo)
    await db.flush() # Populate convo.id

    p1 = ConversationParticipant(conversationId=convo.id, userId=user_id)
    p2 = ConversationParticipant(conversationId=convo.id, userId=dto.targetUserId)
    db.add_all([p1, p2])
    await db.commit()

    return {"data": {"id": convo.id}}

@router.get("/{conversation_id}")
async def get_conversation_details(
    conversation_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # IDOR participant verification
    await check_conversation_participation(db, conversation_id, user_id)

    # Get other participant
    other_query = await db.execute(
        select(ConversationParticipant)
        .where(
            ConversationParticipant.conversationId == conversation_id,
            ConversationParticipant.userId != user_id
        )
    )
    other_part = other_query.scalar_one_or_none()
    if not other_part:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "CHAT_NOT_FOUND", "message": "Conversation partner not found"}}
        )

    other_user = (await db.execute(select(User).where(User.id == other_part.userId))).scalar_one()
    other_profile = (await db.execute(select(Profile).where(Profile.userId == other_part.userId))).scalar_one_or_none()
    
    time_diff = (datetime.utcnow() - other_user.lastSeenAt).total_seconds()
    is_online = time_diff <= ONLINE_THRESHOLD_SECONDS

    return {
        "data": {
            "id": conversation_id,
            "otherParticipant": {
                "id": other_user.id,
                "username": other_user.username,
                "firstName": other_user.firstName,
                "lastName": other_user.lastName,
                "avatarUrl": other_user.avatarUrl,
                "displayName": other_profile.displayName if other_profile else other_user.firstName,
                "isOnline": is_online,
            }
        }
    }

@router.get("/{conversation_id}/messages")
async def get_messages(
    conversation_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # IDOR participation check
    await check_conversation_participation(db, conversation_id, user_id)

    # Retrieve message log history order by date
    msg_query = await db.execute(
        select(Message)
        .where(Message.conversationId == conversation_id)
        .order_by(Message.createdAt)
    )
    msgs = msg_query.scalars().all()

    return {
        "data": [
            {
                "id": m.id,
                "content": m.content,
                "createdAt": m.createdAt.isoformat() + "Z",
                "senderId": m.senderId,
            }
            for m in msgs
        ]
    }

@router.post("/{conversation_id}/messages")
async def send_message(
    conversation_id: int,
    dto: SendMessageDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # IDOR participation check
    await check_conversation_participation(db, conversation_id, user_id)

    # Get target participant user id
    other_query = await db.execute(
        select(ConversationParticipant)
        .where(
            ConversationParticipant.conversationId == conversation_id,
            ConversationParticipant.userId != user_id
        )
    )
    other = other_query.scalar_one()

    # Block verification
    await check_mutual_blocks(db, user_id, other.userId)

    # Insert message
    msg = Message(
        conversationId=conversation_id,
        senderId=user_id,
        content=dto.content,
        createdAt=datetime.utcnow()
    )
    db.add(msg)
    
    # Update conversation timestamp
    convo_query = await db.execute(select(Conversation).where(Conversation.id == conversation_id))
    convo = convo_query.scalar_one()
    convo.updatedAt = datetime.utcnow()

    await db.commit()

    return {
        "data": {
            "id": msg.id,
            "content": msg.content,
            "createdAt": msg.createdAt.isoformat() + "Z",
            "senderId": msg.senderId,
        }
    }
