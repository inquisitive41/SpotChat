import math
from typing import List, Dict, Any, Optional
from datetime import datetime
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.models.models import User, Profile, Location, Block, Favorite, Language, Interest, Goal, LocationVisibility

# Scoring Weights
SCORING_WEIGHTS = {
    "SAME_CITY": 30,
    "SAME_COUNTRY": 15,
    "COMMON_LANGUAGE": 20,
    "COMMON_GOAL": 25,
    "COMMON_INTEREST": 15,
    "RECENTLY_ACTIVE": 10,
    "NEARBY": 15,
}

ONLINE_THRESHOLD_SECONDS = 300

def get_deterministic_shift(user_id: int, coord_type: str) -> float:
    """
    Computes a deterministic shift based on user ID to avoid averaging attacks.
    Yields offset within +/- 0.0045 degrees (~500 meters).
    """
    seed = user_id * 1337 if coord_type == "lat" else user_id * 7331
    val = math.sin(seed) * 0.0045
    return val

async def score_and_format_candidates(
    db: AsyncSession,
    current_user_id: int,
    candidates: List[Any],
    online_only: bool = False,
    language_id: Optional[int] = None,
    goal_id: Optional[int] = None,
    interest_id: Optional[int] = None
) -> List[Dict[str, Any]]:
    """
    Calculates compatibility scores, applies deterministic coordinate shifts,
    and formats candidates list.
    """
    # Fetch current user profile with relations
    profile_query = await db.execute(
        select(Profile)
        .where(Profile.userId == current_user_id)
    )
    current_profile = profile_query.scalar_one_or_none()
    
    user_langs = set()
    user_goals = set()
    user_interests = set()
    
    if current_profile:
        # Load relations explicitly
        lang_res = await db.execute(
            select(Language.id)
            .join(Profile.languages)
            .where(Profile.id == current_profile.id)
        )
        user_langs = {r[0] for r in lang_res.all()}
        
        goal_res = await db.execute(
            select(Goal.id)
            .join(Profile.goals)
            .where(Profile.id == current_profile.id)
        )
        user_goals = {r[0] for r in goal_res.all()}
        
        interest_res = await db.execute(
            select(Interest.id)
            .join(Profile.interests)
            .where(Profile.id == current_profile.id)
        )
        user_interests = {r[0] for r in interest_res.all()}

    scored_candidates = []
    
    for c in candidates:
        # Fetch candidate profile details
        prof_query = await db.execute(
            select(Profile)
            .where(Profile.userId == c.userId)
        )
        cand_profile = prof_query.scalar_one_or_none()
        if not cand_profile:
            continue
            
        # Get candidate languages, goals, interests
        cand_lang_res = await db.execute(
            select(Language.id, Language.name, Language.code)
            .join(Profile.languages)
            .where(Profile.id == cand_profile.id)
        )
        cand_langs = cand_lang_res.all()
        cand_lang_ids = {l[0] for l in cand_langs}
        
        cand_goal_res = await db.execute(
            select(Goal.id, Goal.name, Goal.code)
            .join(Profile.goals)
            .where(Profile.id == cand_profile.id)
        )
        cand_goals = cand_goal_res.all()
        cand_goal_ids = {g[0] for g in cand_goals}
        
        cand_interest_res = await db.execute(
            select(Interest.id, Interest.name, Interest.category)
            .join(Profile.interests)
            .where(Profile.id == cand_profile.id)
        )
        cand_interests = cand_interest_res.all()
        cand_interest_ids = {i[0] for i in cand_interests}

        # Apply filters
        if language_id and language_id not in cand_lang_ids:
            continue
        if goal_id and goal_id not in cand_goal_ids:
            continue
        if interest_id and interest_id not in cand_interest_ids:
            continue

        time_diff = (datetime.utcnow() - c.lastSeenAt).total_seconds()
        is_online = time_diff <= ONLINE_THRESHOLD_SECONDS

        if online_only and not is_online:
            continue

        # Score calculation
        score = 0
        if current_profile:
            if current_profile.city and cand_profile.city and current_profile.city.lower() == cand_profile.city.lower():
                score += SCORING_WEIGHTS["SAME_CITY"]
            elif current_profile.country and cand_profile.country and current_profile.country.lower() == cand_profile.country.lower():
                score += SCORING_WEIGHTS["SAME_COUNTRY"]

            # Intersections
            score += len(user_langs.intersection(cand_lang_ids)) * SCORING_WEIGHTS["COMMON_LANGUAGE"]
            score += len(user_goals.intersection(cand_goal_ids)) * SCORING_WEIGHTS["COMMON_GOAL"]
            score += len(user_interests.intersection(cand_interest_ids)) * SCORING_WEIGHTS["COMMON_INTEREST"]

        if is_online:
            score += SCORING_WEIGHTS["RECENTLY_ACTIVE"]
            
        if hasattr(c, 'distance') and c.distance <= 10000:
            score += SCORING_WEIGHTS["NEARBY"]

        # Shift coordinate if Visibility is APPROXIMATE
        lat = c.latitude
        lng = c.longitude
        if cand_profile.locationVisibility == LocationVisibility.APPROXIMATE:
            lat += get_deterministic_shift(c.userId, "lat")
            lng += get_deterministic_shift(c.userId, "lng")

        scored_candidates.append({
            "id": c.userId,
            "username": c.username,
            "displayName": cand_profile.displayName,
            "bio": cand_profile.bio,
            "birthDate": cand_profile.birthDate.isoformat() if cand_profile.birthDate else None,
            "country": cand_profile.country,
            "city": cand_profile.city,
            "avatarUrl": c.avatarUrl,
            "latitude": lat,
            "longitude": lng,
            "locationVisibility": cand_profile.locationVisibility,
            "distance": getattr(c, 'distance', 0),
            "isOnline": is_online,
            "score": score,
            "languages": [{"id": l[0], "name": l[1], "code": l[2]} for l in cand_langs],
            "interests": [{"id": i[0], "name": i[1], "category": i[2]} for i in cand_interests],
            "goals": [{"id": g[0], "name": g[1], "code": g[2]} for g in cand_goals],
        })

    # Sort scored candidates: Compatibility Score DESC, then Distance ASC
    scored_candidates.sort(key=lambda x: (-x["score"], x["distance"]))
    return scored_candidates
