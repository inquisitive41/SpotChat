from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, or_, and_
from app.database.connection import get_db
from app.core.security import JWTBearer
from app.models.models import Favorite, Block, User, Profile, Report, ReportReason, ReportStatus, Language, Goal, Interest
from app.schemas.schemas import CreateReportDto
from app.services.chats_service import check_mutual_blocks
from sqlalchemy.orm import selectinload

router = APIRouter(prefix="/social", tags=["social"])

@router.get("/favorites")
async def get_favorites(
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # Fetch favorites, excluding blocked users
    sql = select(Favorite).where(Favorite.userId == user_id)
    res = await db.execute(sql)
    fav_links = res.scalars().all()
    
    target_ids = [f.targetUserId for f in fav_links]
    if not target_ids:
        return {"data": []}

    # Fetch targets, excluding any that blocked us or we blocked
    blocks_query = await db.execute(
        select(Block)
        .where(
            or_(
                and_(Block.userId == user_id, Block.blockedUserId.in_(target_ids)),
                and_(Block.userId.in_(target_ids), Block.blockedUserId == user_id)
            )
        )
    )
    blocks = blocks_query.scalars().all()
    blocked_user_ids = set()
    for b in blocks:
        blocked_user_ids.add(b.userId)
        blocked_user_ids.add(b.blockedUserId)
        
    filtered_targets = [tid for tid in target_ids if tid not in blocked_user_ids]
    if not filtered_targets:
        return {"data": []}

    users_res = await db.execute(
        select(User)
        .where(User.id.in_(filtered_targets))
        .options(
            selectinload(User.profile).selectinload(Profile.languages),
            selectinload(User.profile).selectinload(Profile.interests),
            selectinload(User.profile).selectinload(Profile.goals)
        )
    )
    users = users_res.scalars().all()

    formatted = []
    for u in users:
        p = u.profile
        langs = []
        goals = []
        ints = []
        if p:
            langs = [{"id": l.id, "name": l.name} for l in p.languages]
            goals = [{"id": g.id, "name": g.name} for g in p.goals]
            ints = [{"id": i.id, "name": i.name, "category": i.category} for i in p.interests]

        formatted.append({
            "id": u.id,
            "username": u.username,
            "firstName": u.firstName,
            "lastName": u.lastName,
            "avatarUrl": u.avatarUrl,
            "displayName": p.displayName if p else u.firstName,
            "bio": p.bio if p else None,
            "country": p.country if p else None,
            "city": p.city if p else None,
            "languages": langs,
            "goals": goals,
            "interests": ints,
        })

    return {"data": formatted}

@router.post("/favorites/{target_user_id}")
async def add_favorite(
    target_user_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    if user_id == target_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "FAVORITE_SELF", "message": "Cannot add yourself to favorites"}}
        )

    # Check target exists
    target_query = await db.execute(select(User).where(User.id == target_user_id))
    target = target_query.scalar_one_or_none()
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "USER_NOT_FOUND", "message": "Target user not found"}}
        )

    # Check blocks
    await check_mutual_blocks(db, user_id, target_user_id)

    # Upsert favorite link
    fav_query = await db.execute(
        select(Favorite)
        .where(Favorite.userId == user_id, Favorite.targetUserId == target_user_id)
    )
    fav = fav_query.scalar_one_or_none()
    
    if not fav:
        fav = Favorite(userId=user_id, targetUserId=target_user_id)
        db.add(fav)
        await db.commit()

    return {"data": {"favorited": True}}

@router.delete("/favorites/{target_user_id}")
async def remove_favorite(
    target_user_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    await db.execute(
        delete(Favorite)
        .where(Favorite.userId == user_id, Favorite.targetUserId == target_user_id)
    )
    await db.commit()
    return {"data": {"favorited": False}}

@router.post("/blocks/{blocked_user_id}")
async def block_user(
    blocked_user_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    if user_id == blocked_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "BLOCK_SELF", "message": "Cannot block yourself"}}
        )

    # Check target exists
    target_query = await db.execute(select(User).where(User.id == blocked_user_id))
    target = target_query.scalar_one_or_none()
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "USER_NOT_FOUND", "message": "User to block not found"}}
        )

    # Block and clean favorites in transaction
    block_query = await db.execute(
        select(Block)
        .where(Block.userId == user_id, Block.blockedUserId == blocked_user_id)
    )
    block = block_query.scalar_one_or_none()
    
    if not block:
        block = Block(userId=user_id, blockedUserId=blocked_user_id)
        db.add(block)
        
    # Delete favorites in both directions
    await db.execute(
        delete(Favorite)
        .where(
            or_(
                and_(Favorite.userId == user_id, Favorite.targetUserId == blocked_user_id),
                and_(Favorite.userId == blocked_user_id, Favorite.targetUserId == user_id)
            )
        )
    )
    
    await db.commit()
    return {"data": {"blocked": True}}

@router.delete("/blocks/{blocked_user_id}")
async def unblock_user(
    blocked_user_id: int,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    await db.execute(
        delete(Block)
        .where(Block.userId == user_id, Block.blockedUserId == blocked_user_id)
    )
    await db.commit()
    return {"data": {"blocked": False}}

@router.post("/reports")
async def create_report(
    dto: CreateReportDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # Check target exists
    target_query = await db.execute(select(User).where(User.id == dto.targetUserId))
    target = target_query.scalar_one_or_none()
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "USER_NOT_FOUND", "message": "Target user not found"}}
        )

    # Convert string reason to enum
    try:
        report_reason = ReportReason[dto.reason.upper()]
    except KeyError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "REPORT_INVALID_REASON", "message": f"Invalid report reason. Choose from: {[r.name for r in ReportReason]}"}}
        )

    report = Report(
        reporterId=user_id,
        targetUserId=dto.targetUserId,
        reason=report_reason,
        description=dto.description,
        status=ReportStatus.PENDING
    )
    db.add(report)
    await db.commit()

    return {"data": {"success": True}}
