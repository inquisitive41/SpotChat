import hmac
import os
import time
from typing import Any, Dict, Optional
from fastapi import APIRouter, Body, Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.security import JWTBearer
from app.database.connection import get_db
from app.models.models import User

router = APIRouter(prefix="/telegram", tags=["telegram"])

START_MESSAGE = (
    "👋 Добро пожаловать в SpotChat!\n\n"
    "Находите людей рядом, знакомьтесь и общайтесь."
)
DEFAULT_BOT_USERNAME = "Spot_Chat_bot"
OPEN_BUTTON_TEXT = "🚀 Открыть SpotChat"
INLINE_BUTTON_TEXT = "Открыть SpotChat"

@router.get("/bot")
async def bot_info():
    """Public: the web client links here when it is opened outside Telegram."""
    username = os.getenv("TELEGRAM_BOT_USERNAME", "").lstrip("@") or DEFAULT_BOT_USERNAME
    return {"data": {"username": username}}

@router.get("/notify-status", include_in_schema=False)
async def notify_status():
    """Which way chat notifications can reach Telegram from this server (no secrets)."""
    from app.services import notifications

    return {"data": {**notifications.status, "enabled": notifications.is_configured()}}

_test_sent: Dict[int, float] = {}


@router.post("/notify-test")
async def notify_test(user_id: int = Depends(JWTBearer()), db: AsyncSession = Depends(get_db)):
    """Sends the signed-in person a test notification from the bot (once a minute)."""
    from app.services import notifications

    now = time.time()
    if now - _test_sent.get(user_id, 0) < 60:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"error": {"code": "TOO_SOON", "message": "Try again in a minute"}},
        )
    _test_sent[user_id] = now
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
    sent = await notifications.deliver({
        "chat_id": user.telegramId,
        "text": "🔔 Проверка: уведомления SpotChat работают.",
        "button_text": "Открыть SpotChat",
        "url": notifications.web_app_url(0).split("#")[0],
    })
    return {"data": {"queued": sent, "via": (notifications.status.get("lastDelivery") or {}).get("via")}}

@router.post("/webhook", include_in_schema=False)
async def telegram_webhook(
    update: Dict[str, Any] = Body(...),
    secret_token: Optional[str] = Header(None, alias="X-Telegram-Bot-Api-Secret-Token"),
):
    # Telegram repeats the secret passed to setWebhook; without it anyone could post updates
    expected = os.getenv("TELEGRAM_WEBHOOK_SECRET", "")
    if not expected or not hmac.compare_digest(expected.encode(), (secret_token or "").encode()):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "WEBHOOK_FORBIDDEN", "message": "Invalid webhook secret"}},
        )

    web_app = {"url": os.getenv("WEB_APP_URL", "https://spotchat.uz/")}

    # Inline mode: "@bot" typed in any chat shows the open button above the results.
    # Telegram executes the method returned in the webhook response.
    inline_query = update.get("inline_query")
    if inline_query:
        return {
            "method": "answerInlineQuery",
            "inline_query_id": inline_query["id"],
            "results": [],
            "cache_time": 300,
            "button": {"text": INLINE_BUTTON_TEXT, "web_app": web_app},
        }

    message = update.get("message") or {}
    chat = message.get("chat") or {}
    words = (message.get("text") or "").split()
    # Web App buttons are only allowed in private chats
    if chat.get("type") != "private" or not words or words[0].split("@")[0] != "/start":
        return {}

    # The reply is returned in the webhook response, because the production server
    # cannot open connections to api.telegram.org.
    return {
        "method": "sendMessage",
        "chat_id": chat["id"],
        "text": START_MESSAGE,
        "reply_markup": {
            "inline_keyboard": [[{"text": OPEN_BUTTON_TEXT, "web_app": web_app}]]
        },
    }
