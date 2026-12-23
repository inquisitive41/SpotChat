from typing import Any, Dict, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from app.models.models import Profile

async def load_profile(db: AsyncSession, user_id: int) -> Optional[Profile]:
    """
    Loads a profile with its relations. They are loaded eagerly because async
    sessions do not support lazy loading, neither on read nor on replacement.
    """
    result = await db.execute(
        select(Profile)
        .where(Profile.userId == user_id)
        .options(
            selectinload(Profile.languages),
            selectinload(Profile.interests),
            selectinload(Profile.goals),
        )
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()

def serialize_profile(profile: Profile) -> Dict[str, Any]:
    """Own-profile payload shared by login and profile update responses."""
    return {
        "id": profile.id,
        "userId": profile.userId,
        "displayName": profile.displayName,
        "bio": profile.bio,
        "birthDate": profile.birthDate.isoformat() if profile.birthDate else None,
        "country": profile.country,
        "city": profile.city,
        "locationVisibility": profile.locationVisibility,
        "isVisible": profile.isVisible,
        "trackingEnabled": profile.trackingEnabled,
        "trackingInterval": profile.trackingInterval,
        "notifyMessages": profile.notifyMessages,
        "createdAt": profile.createdAt.isoformat() if profile.createdAt else None,
        "updatedAt": profile.updatedAt.isoformat() if profile.updatedAt else None,
        "languages": [{"id": l.id, "code": l.code, "name": l.name} for l in profile.languages],
        "interests": [{"id": i.id, "name": i.name, "category": i.category} for i in profile.interests],
        "goals": [{"id": g.id, "code": g.code, "name": g.name} for g in profile.goals],
    }
