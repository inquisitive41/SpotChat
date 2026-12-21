import os
import secrets
from pathlib import Path
from typing import Optional

# Uploaded photos live on disk: nginx serves them in production, the API in development
MEDIA_DIR = Path(os.getenv("MEDIA_DIR", "media"))
MEDIA_URL = "/media/"
MAX_PHOTO_BYTES = 1024 * 1024

def is_uploaded_photo(url: Optional[str]) -> bool:
    return bool(url) and url.startswith(MEDIA_URL)

def is_jpeg(data: bytes) -> bool:
    return data.startswith(b"\xff\xd8\xff") and data.rstrip(b"\x00").endswith(b"\xff\xd9")

def save_photo(user_id: int, data: bytes) -> str:
    """Stores the photo under a new unguessable name, so browsers can cache it forever."""
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{user_id}-{secrets.token_hex(16)}.jpg"
    (MEDIA_DIR / name).write_bytes(data)
    return MEDIA_URL + name

def delete_photo(url: Optional[str]) -> None:
    if is_uploaded_photo(url):
        (MEDIA_DIR / Path(url).name).unlink(missing_ok=True)
