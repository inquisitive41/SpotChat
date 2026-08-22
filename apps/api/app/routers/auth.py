from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from datetime import datetime
from app.database.connection import get_db
from app.models.models import User, Profile, UserStatus
from app.schemas.schemas import TelegramLoginDto
from app.core.security import verify_telegram_init_data, create_access_token

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/telegram")
async def telegram_login(payload: TelegramLoginDto, db: AsyncSession = Depends(get_db)):
    validation = verify_telegram_init_data(payload.initData)
    if not validation.get("is_valid") or not validation.get("user"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": {
                    "code": "AUTH_INVALID",
                    "message": "Invalid Telegram authentication signature",
                }
            }
        )

    tg_user = validation["user"]
    tg_id = int(tg_user["id"])

    # Upsert user record
    user_query = await db.execute(select(User).where(User.telegramId == tg_id))
    user = user_query.scalar_one_or_none()

    if user:
        # Update user metadata
        user.username = tg_user.get("username")
        user.firstName = tg_user.get("first_name", "")
        user.lastName = tg_user.get("last_name")
        user.avatarUrl = tg_user.get("photo_url")
        user.lastSeenAt = datetime.utcnow()
        
        # Auto-recover profile if missing
        prof_query = await db.execute(select(Profile).where(Profile.userId == user.id))
        existing_profile = prof_query.scalar_one_or_none()
        if not existing_profile:
            new_profile = Profile(
                userId=user.id,
                displayName=tg_user.get("username") or tg_user.get("first_name", "User"),
            )
            db.add(new_profile)
    else:
        # Create new user
        user = User(
            telegramId=tg_id,
            username=tg_user.get("username"),
            firstName=tg_user.get("first_name", ""),
            lastName=tg_user.get("last_name"),
            avatarUrl=tg_user.get("photo_url"),
        )
        db.add(user)
        await db.flush() # Populate user.id

        # Auto create default profile
        profile = Profile(
            userId=user.id,
            displayName=tg_user.get("username") or tg_user.get("first_name", "User"),
        )
        db.add(profile)

    await db.commit()
    
    # Reload profile relation
    user_query = await db.execute(
        select(User)
        .where(User.id == user.id)
    )
    user = user_query.scalar_one()
    profile_query = await db.execute(
        select(Profile)
        .where(Profile.userId == user.id)
    )
    profile = profile_query.scalar_one_or_none()

    # Generate JWT token
    token = create_access_token(user.id)

    return {
        "data": {
            "token": token,
            "user": {
                "id": user.id,
                "telegramId": str(user.telegramId),
                "username": user.username,
                "firstName": user.firstName,
                "lastName": user.lastName,
                "avatarUrl": user.avatarUrl,
                "displayName": profile.displayName if profile else user.firstName,
                "profile": {
                    "displayName": profile.displayName,
                    "bio": profile.bio,
                    "birthDate": profile.birthDate.isoformat() if profile.birthDate else None,
                    "country": profile.country,
                    "city": profile.city,
                    "locationVisibility": profile.locationVisibility,
                    "isVisible": profile.isVisible,
                } if profile else None,
            }
        }
    }
