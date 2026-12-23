import os
from urllib.parse import urlparse

from fastapi import APIRouter

router = APIRouter(prefix="/live", tags=["live"])


@router.get("/config")
async def live_config():
    """Public: the LiveKit address the app connects to (never the API key or secret)."""
    url = os.getenv("LIVEKIT_URL", "")
    parsed = urlparse(url)
    configured = bool(url and os.getenv("LIVEKIT_API_KEY") and os.getenv("LIVEKIT_API_SECRET"))
    return {"data": {"enabled": configured, "url": f"{parsed.scheme}://{parsed.netloc}" if parsed.netloc else None}}
