from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from datetime import datetime
from typing import Optional
from app.database.connection import get_db
from app.models.models import User, Profile, UserStatus
from app.schemas.schemas import TelegramLoginDto
from app.core.security import verify_telegram_init_data, create_access_token
from app.services.photo_service import is_uploaded_photo
from app.services.profile_service import load_profile, serialize_profile

router = APIRouter(prefix="/auth", tags=["auth"])

def default_display_name(username: Optional[str], first_name: Optional[str]) -> str:
    return username or first_name or "User"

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
    display_name = default_display_name(tg_user.get("username"), tg_user.get("first_name"))

    # Upsert user record
    user_query = await db.execute(select(User).where(User.telegramId == tg_id))
    user = user_query.scalar_one_or_none()

    if user:
        # Update user metadata
        old_display_name = default_display_name(user.username, user.firstName)
        user.username = tg_user.get("username")
        user.firstName = tg_user.get("first_name", "")
        user.lastName = tg_user.get("last_name")
        # A photo uploaded in the app takes precedence over the Telegram one
        if not is_uploaded_photo(user.avatarUrl):
            user.avatarUrl = tg_user.get("photo_url")
        user.lastSeenAt = datetime.utcnow()
        
        # Auto-recover profile if missing
        prof_query = await db.execute(select(Profile).where(Profile.userId == user.id))
        existing_profile = prof_query.scalar_one_or_none()
        if not existing_profile:
            new_profile = Profile(
                userId=user.id,
                displayName=display_name,
            )
            db.add(new_profile)
        elif existing_profile.displayName == old_display_name:
            # Follow Telegram until the user picks a name of their own
            existing_profile.displayName = display_name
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
            displayName=display_name,
        )
        db.add(profile)

    await db.commit()
    
    # Reload profile relation
    user_query = await db.execute(
        select(User)
        .where(User.id == user.id)
    )
    user = user_query.scalar_one()
    profile = await load_profile(db, user.id)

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
                "profile": serialize_profile(profile) if profile else None,
            }
        }
    }
