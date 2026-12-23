import secrets
import time
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from datetime import datetime
from typing import Optional
from app.database.connection import get_db
from app.models.models import User, Profile, UserStatus
from app.schemas.schemas import TelegramLoginDto
from app.core.client_ip import client_ip
from app.core.security import JWTBearer, verify_telegram_init_data, create_access_token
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
    
    return {"data": await session_payload(db, user.id)}


async def session_payload(db: AsyncSession, user_id: int) -> dict:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
    profile = await load_profile(db, user.id)
    return {
        "token": create_access_token(user.id),
        "user": {
            "id": user.id,
            "telegramId": str(user.telegramId),
            "username": user.username,
            "firstName": user.firstName,
            "lastName": user.lastName,
            "avatarUrl": user.avatarUrl,
            "displayName": profile.displayName if profile else user.firstName,
            "profile": serialize_profile(profile) if profile else None,
        },
    }


@router.get("/me")
async def current_session(user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    """Restores a saved session on the website, where there is no Telegram initData."""
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user or user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"code": "AUTH_INVALID", "message": "Session is no longer valid"}},
        )
    user.lastSeenAt = datetime.utcnow()
    await db.commit()
    return {"data": await session_payload(db, user_id)}


# ---------------------------------------------------------------- website sign-in
#
# app.spotchat.uz runs in an ordinary browser, without Telegram's initData. The site asks
# for a short code, the person confirms it inside the SpotChat Mini App (already signed in
# with Telegram), and the site receives a session for the same account. Pending requests
# live in memory for a few minutes: the API runs as one process.

WEB_LOGIN_TTL = 300
WEB_LOGIN_MAX = 5000
WEB_LOGIN_PER_IP = 5
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

web_logins: dict = {}  # request id -> {code, created, ip, ua, user_id}
web_codes: dict = {}   # code -> request id


def _expire_web_logins() -> None:
    now = time.time()
    for request_id, item in list(web_logins.items()):
        if now - item["created"] > WEB_LOGIN_TTL:
            web_logins.pop(request_id, None)
            web_codes.pop(item["code"], None)


def _normalize_code(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch in CODE_ALPHABET)


def _web_login_error(code: str, message: str, http_status: int = status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=http_status, detail={"error": {"code": code, "message": message}})


@router.post("/web/start")
async def web_login_start(request: Request):
    _expire_web_logins()
    ip = client_ip(request)
    if len(web_logins) >= WEB_LOGIN_MAX or sum(1 for i in web_logins.values() if i["ip"] == ip) >= WEB_LOGIN_PER_IP:
        raise _web_login_error("TOO_MANY_REQUESTS", "Too many sign-in requests", status.HTTP_429_TOO_MANY_REQUESTS)
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    while code in web_codes:
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    request_id = secrets.token_hex(24)
    web_logins[request_id] = {
        "code": code,
        "created": time.time(),
        "ip": ip,
        "ua": (request.headers.get("user-agent") or "")[:200],
        "user_id": None,
    }
    web_codes[code] = request_id
    return {"data": {"requestId": request_id, "code": f"{code[:4]}-{code[4:]}", "expiresIn": WEB_LOGIN_TTL}}


def _find_by_code(code: str) -> tuple:
    _expire_web_logins()
    request_id = web_codes.get(_normalize_code(code))
    item = web_logins.get(request_id) if request_id else None
    if not item or item["user_id"] is not None:
        raise _web_login_error("CODE_INVALID", "The code is wrong or has expired", status.HTTP_404_NOT_FOUND)
    return request_id, item


@router.post("/web/lookup")
async def web_login_lookup(body: dict, user_id: int = Depends(JWTBearer())):
    """Shows the person which browser asks to sign in before they confirm."""
    _, item = _find_by_code(str(body.get("code", "")))
    return {"data": {"userAgent": item["ua"], "createdAt": datetime.utcfromtimestamp(item["created"]).isoformat() + "Z"}}


@router.post("/web/approve")
async def web_login_approve(body: dict, user_id: int = Depends(JWTBearer())):
    _, item = _find_by_code(str(body.get("code", "")))
    item["user_id"] = user_id
    return {"data": {"approved": True}}


@router.post("/web/poll")
async def web_login_poll(body: dict, db: AsyncSession = Depends(get_db)):
    _expire_web_logins()
    request_id = str(body.get("requestId", ""))
    item = web_logins.get(request_id)
    if not item:
        raise _web_login_error("REQUEST_EXPIRED", "Sign-in request expired", status.HTTP_404_NOT_FOUND)
    if item["user_id"] is None:
        return {"data": {"status": "pending"}}
    # One session per confirmation
    web_logins.pop(request_id, None)
    web_codes.pop(item["code"], None)
    return {"data": {"status": "approved", **(await session_payload(db, item["user_id"]))}}
