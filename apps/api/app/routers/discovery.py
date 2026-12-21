from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text
from app.database.connection import get_db
from app.core.security import JWTBearer
from app.services.discovery_service import score_and_format_candidates
from typing import Optional

router = APIRouter(prefix="/discovery", tags=["discovery"])

@router.get("/users")
async def get_viewport_users(
    minLat: float = Query(...),
    maxLat: float = Query(...),
    minLng: float = Query(...),
    maxLng: float = Query(...),
    onlineOnly: bool = Query(False),
    languageId: Optional[int] = Query(None),
    goalId: Optional[int] = Query(None),
    interestId: Optional[int] = Query(None),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # Viewport selection: Fetch latest location coordinates of users inside the viewport bounding box.
    # We exclude user blocks in both directions.
    sql = text("""
        WITH LatestLocations AS (
            SELECT DISTINCT ON (l."userId")
                l."userId" as "userId",
                l.latitude,
                l.longitude,
                u.username,
                u."avatarUrl" as "avatarUrl",
                u."lastSeenAt" as "lastSeenAt",
                p.id as "profileId"
            FROM "Location" l
            JOIN "User" u ON u.id = l."userId"
            JOIN "Profile" p ON p."userId" = l."userId"
            WHERE p."isVisible" = true 
              AND p."locationVisibility" != 'HIDDEN'
              AND u.status = 'ACTIVE' 
              AND u.id != :user_id
              -- Exclude mutual blocks
              AND NOT EXISTS (
                  SELECT 1 FROM "Block" b 
                  WHERE (b."userId" = :user_id AND b."blockedUserId" = u.id)
                     OR (b."userId" = u.id AND b."blockedUserId" = :user_id)
              )
            ORDER BY l."userId", l."recordedAt" DESC
        )
        -- The bounds apply to the latest location only, not to places visited earlier
        SELECT * FROM LatestLocations
        WHERE latitude >= :minLat AND latitude <= :maxLat
          AND longitude >= :minLng AND longitude <= :maxLng
    """)

    params = {
        "user_id": user_id,
        "minLat": minLat,
        "maxLat": maxLat,
        "minLng": minLng,
        "maxLng": maxLng,
    }

    result = await db.execute(sql, params)
    candidates = result.all()

    formatted_candidates = await score_and_format_candidates(
        db=db,
        current_user_id=user_id,
        candidates=candidates,
        online_only=onlineOnly,
        language_id=languageId,
        goal_id=goalId,
        interest_id=interestId
    )

    return {"data": formatted_candidates}

@router.get("/nearby")
async def get_nearby_users(
    radius: float = Query(10.0), # Radius in kilometers
    onlineOnly: bool = Query(False),
    languageId: Optional[int] = Query(None),
    goalId: Optional[int] = Query(None),
    interestId: Optional[int] = Query(None),
    user_id: int = Depends(JWTBearer()),
    db: AsyncSession = Depends(get_db)
):
    # PostGIS distance-based nearby search query. Coordinates are stored in degrees
    # (SRID 4326), so they are cast to geography to measure in meters.
    sql = text("""
        WITH CurrentUserLocation AS (
            SELECT geom FROM "Location"
            WHERE "userId" = :user_id
            ORDER BY "recordedAt" DESC
            LIMIT 1
        ),
        LatestLocations AS (
            SELECT DISTINCT ON (l."userId")
                l."userId" as "userId",
                l.latitude,
                l.longitude,
                l.geom,
                u.username,
                u."avatarUrl" as "avatarUrl",
                u."lastSeenAt" as "lastSeenAt",
                p.id as "profileId"
            FROM "Location" l
            JOIN "User" u ON u.id = l."userId"
            JOIN "Profile" p ON p."userId" = l."userId"
            WHERE p."isVisible" = true 
              AND p."locationVisibility" != 'HIDDEN'
              AND u.status = 'ACTIVE' 
              AND u.id != :user_id
              -- Exclude mutual blocks
              AND NOT EXISTS (
                  SELECT 1 FROM "Block" b 
                  WHERE (b."userId" = :user_id AND b."blockedUserId" = u.id)
                     OR (b."userId" = u.id AND b."blockedUserId" = :user_id)
              )
            ORDER BY l."userId", l."recordedAt" DESC
        )
        SELECT 
            ll."userId",
            ll.latitude,
            ll.longitude,
            ll.username,
            ll."avatarUrl",
            ll."lastSeenAt",
            ll."profileId",
            ST_Distance(CAST(ll.geom AS geography), CAST(cul.geom AS geography)) as distance
        FROM LatestLocations ll, CurrentUserLocation cul
        WHERE ST_DWithin(CAST(ll.geom AS geography), CAST(cul.geom AS geography), :radius_meters)
    """)

    params = {
        "user_id": user_id,
        "radius_meters": radius * 1000,
    }

    result = await db.execute(sql, params)
    candidates = result.all()

    formatted_candidates = await score_and_format_candidates(
        db=db,
        current_user_id=user_id,
        candidates=candidates,
        online_only=onlineOnly,
        language_id=languageId,
        goal_id=goalId,
        interest_id=interestId
    )

    return {"data": formatted_candidates}
