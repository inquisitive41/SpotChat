import hmac
import os
from typing import Any, Dict, Optional
from fastapi import APIRouter, Body, Header, HTTPException, status

router = APIRouter(prefix="/telegram", tags=["telegram"])

START_MESSAGE = (
    "👋 Добро пожаловать в SpotChat!\n\n"
    "Находите людей рядом, знакомьтесь и общайтесь."
)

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
            "inline_keyboard": [[{
                "text": "🚀 Открыть SpotChat",
                "web_app": {"url": os.getenv("WEB_APP_URL", "https://spotchat.uz/")},
            }]]
        },
    }
