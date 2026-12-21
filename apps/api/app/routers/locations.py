from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, desc, update
from app.database.connection import get_db
from app.models.models import Location, Profile, User
from app.schemas.schemas import UpdateLocationDto, UpdateLocationSettingsDto
from app.core.security import JWTBearer
from datetime import datetime, timedelta

router = APIRouter(prefix="/me", tags=["locations"])

@router.post("/presence", status_code=status.HTTP_204_NO_CONTENT)
async def update_presence(
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    """The app calls this while it is open. Must be more often than ONLINE_THRESHOLD_SECONDS."""
    await db.execute(update(User).where(User.id == user_id).values(lastSeenAt=datetime.utcnow()))
    await db.commit()

@router.post("/location")
async def update_location(
    dto: UpdateLocationDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # Spam check: Check if user has uploaded location in the last 60 seconds
    last_loc_query = await db.execute(
        select(Location)
        .where(Location.userId == user_id)
        .order_by(desc(Location.recordedAt))
        .limit(1)
    )
    last_loc = last_loc_query.scalar_one_or_none()
    
    if last_loc:
        time_diff = (datetime.utcnow() - last_loc.recordedAt).total_seconds()
        if time_diff < 60:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error": {
                        "code": "LOCATION_UPDATE_TOO_FREQUENT",
                        "message": f"Please wait {int(60 - time_diff)}s before updating your location again."
                    }
                }
            )

    # Save coordinate record. geom will be generated automatically by the DB trigger.
    new_location = Location(
        userId=user_id,
        latitude=dto.latitude,
        longitude=dto.longitude,
        recordedAt=datetime.utcnow()
    )
    db.add(new_location)
    await db.commit()

    return {"data": {"success": True}}

@router.patch("/location-settings")
async def update_location_settings(
    dto: UpdateLocationSettingsDto,
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    profile_query = await db.execute(select(Profile).where(Profile.userId == user_id))
    profile = profile_query.scalar_one_or_none()
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "PROFILE_NOT_FOUND", "message": "Profile not found"}}
        )

    if dto.trackingEnabled is not None:
        if dto.trackingEnabled and not profile.trackingEnabled:
            profile.trackingStartedAt = datetime.utcnow()
        elif not dto.trackingEnabled and profile.trackingEnabled:
            profile.trackingStoppedAt = datetime.utcnow()
        profile.trackingEnabled = dto.trackingEnabled

    if dto.trackingInterval is not None:
        profile.trackingInterval = dto.trackingInterval

    if dto.locationVisibility is not None:
        profile.locationVisibility = dto.locationVisibility

    await db.commit()
    return {"data": {"success": True}}

@router.delete("/location/history")
async def delete_location_history(
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    await db.execute(delete(Location).where(Location.userId == user_id))
    await db.commit()
    return {"data": {"success": True}}
