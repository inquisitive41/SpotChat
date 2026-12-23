from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from app.database.connection import get_db
from app.models.models import Profile, Language, Interest, Goal, User
from app.schemas.schemas import UpdateProfileDto
from app.core.security import JWTBearer
from app.services.photo_service import MAX_PHOTO_BYTES, delete_photo, is_jpeg, save_photo
from app.services.profile_service import load_profile, serialize_profile
from datetime import datetime

router = APIRouter(prefix="/profiles", tags=["profiles"])

@router.get("/languages")
async def get_languages(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Language).order_by(Language.name))
    items = res.scalars().all()
    return {"data": [{"id": i.id, "code": i.code, "name": i.name} for i in items]}

@router.get("/interests")
async def get_interests(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Interest).order_by(Interest.name))
    items = res.scalars().all()
    return {"data": [{"id": i.id, "name": i.name, "category": i.category} for i in items]}

@router.get("/goals")
async def get_goals(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Goal).order_by(Goal.name))
    items = res.scalars().all()
    return {"data": [{"id": i.id, "code": i.code, "name": i.name} for i in items]}

@router.patch("/me")
async def update_profile(
    dto: UpdateProfileDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # Fetch user profile
    profile = await load_profile(db, user_id)
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "PROFILE_NOT_FOUND", "message": "Profile not found"}}
        )

    # 1. Update basic profile info
    if dto.displayName is not None:
        profile.displayName = dto.displayName
    if dto.bio is not None:
        profile.bio = dto.bio
    if dto.birthDate is not None:
        if dto.birthDate:
            try:
                # Support ISO formats
                profile.birthDate = datetime.fromisoformat(dto.birthDate.replace("Z", "+00:00"))
            except ValueError:
                profile.birthDate = datetime.strptime(dto.birthDate, "%Y-%m-%d")
        else:
            profile.birthDate = None
    if dto.country is not None:
        profile.country = dto.country
    if dto.city is not None:
        profile.city = dto.city
    if dto.locationVisibility is not None:
        profile.locationVisibility = dto.locationVisibility
    if dto.isVisible is not None:
        profile.isVisible = dto.isVisible
    if dto.notifyMessages is not None:
        profile.notifyMessages = dto.notifyMessages

    # 2. Sync Languages if provided
    if dto.languageIds is not None:
        # Load languages
        lang_res = await db.execute(select(Language).where(Language.id.in_(dto.languageIds)))
        languages = lang_res.scalars().all()
        profile.languages = languages

    # 3. Sync Interests if provided
    if dto.interestIds is not None:
        # Load interests
        int_res = await db.execute(select(Interest).where(Interest.id.in_(dto.interestIds)))
        interests = int_res.scalars().all()
        profile.interests = interests

    # 4. Sync Goals if provided
    if dto.goalIds is not None:
        # Load goals
        goal_res = await db.execute(select(Goal).where(Goal.id.in_(dto.goalIds)))
        goals = goal_res.scalars().all()
        profile.goals = goals

    await db.commit()
    
    # Reload to pick up database-side values and the new relations
    profile = await load_profile(db, user_id)
    return {"data": serialize_profile(profile)}

@router.put("/me/photo")
async def upload_photo(
    request: Request,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # The client sends an already cropped JPEG as the raw request body
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail={"error": {"code": "PHOTO_TOO_LARGE", "message": "Photo must be 1 MB or smaller"}}
            )
    if not is_jpeg(bytes(data)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "PHOTO_INVALID", "message": "Photo must be a JPEG image"}}
        )

    user = await get_user_or_404(db, user_id)
    old_url = user.avatarUrl
    user.avatarUrl = save_photo(user_id, bytes(data))
    await db.commit()
    delete_photo(old_url)
    return {"data": {"avatarUrl": user.avatarUrl}}

@router.delete("/me/photo")
async def remove_photo(
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # The Telegram photo, if any, comes back at the next login
    user = await get_user_or_404(db, user_id)
    old_url = user.avatarUrl
    user.avatarUrl = None
    await db.commit()
    delete_photo(old_url)
    return {"data": {"avatarUrl": None}}

async def get_user_or_404(db: AsyncSession, user_id: int) -> User:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "USER_NOT_FOUND", "message": "User not found"}}
        )
    return user
