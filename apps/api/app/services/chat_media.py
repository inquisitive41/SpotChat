"""Attachments of chat messages, stored on disk next to profile photos.

nginx serves /media/ straight from disk in production, so every stored file must
be safe to serve as-is: images are re-encoded JPEGs (no EXIF, no GPS), voice notes
keep a checked audio container, and any other file is stored as .bin so it is
always sent as application/octet-stream and never rendered by the browser.
"""
import io
import re
import secrets
import warnings
from pathlib import Path
from typing import Optional

from PIL import Image, ImageOps

from app.services.photo_service import MEDIA_DIR, MEDIA_URL

CHAT_DIR = "chat"

MAX_IMAGE_INPUT_BYTES = 12 * 1024 * 1024
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_VOICE_BYTES = 3 * 1024 * 1024
MAX_VOICE_SECONDS = 5 * 60
# Disk on the server is small: cap what one user can store per day
DAILY_UPLOAD_BYTES = 60 * 1024 * 1024

IMAGE_MAX_SIDE = 1600
THUMB_MAX_SIDE = 360
MAX_IMAGE_PIXELS = 40_000_000

Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS


class MediaError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _new_path(conversation_id: int, extension: str) -> tuple[Path, str]:
    folder = MEDIA_DIR / CHAT_DIR / str(conversation_id)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(16)}.{extension}"
    return folder / name, f"{MEDIA_URL}{CHAT_DIR}/{conversation_id}/{name}"


def _to_jpeg(image: Image.Image, max_side: int, quality: int) -> bytes:
    copy = image.copy()
    copy.thumbnail((max_side, max_side), Image.LANCZOS)
    out = io.BytesIO()
    copy.save(out, format="JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue()


def _open_image(data: bytes) -> Image.Image:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            image = Image.open(io.BytesIO(data))
            image.load()
    except Exception as exc:  # noqa: BLE001 - any decoder error means "not an image we accept"
        raise MediaError("IMAGE_INVALID", "File is not a supported image") from exc
    if image.format not in {"JPEG", "PNG", "WEBP", "GIF", "BMP"}:
        raise MediaError("IMAGE_INVALID", "File is not a supported image")

    image = ImageOps.exif_transpose(image)
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    return image.convert("RGB")


def save_image(conversation_id: int, data: bytes) -> dict:
    if len(data) > MAX_IMAGE_INPUT_BYTES:
        raise MediaError("FILE_TOO_LARGE", "Image must be 12 MB or smaller")
    image = _open_image(data)

    full = _to_jpeg(image, IMAGE_MAX_SIDE, 82)
    thumb = _to_jpeg(image, THUMB_MAX_SIDE, 70)
    width, height = image.size
    scale = min(1.0, IMAGE_MAX_SIDE / max(width, height))

    full_path, full_url = _new_path(conversation_id, "jpg")
    thumb_path, thumb_url = _new_path(conversation_id, "jpg")
    full_path.write_bytes(full)
    thumb_path.write_bytes(thumb)
    return {
        "url": full_url,
        "thumbUrl": thumb_url,
        "mime": "image/jpeg",
        "size": len(full) + len(thumb),
        "width": max(1, round(width * scale)),
        "height": max(1, round(height * scale)),
    }


def _audio_kind(data: bytes) -> Optional[tuple[str, str]]:
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return "webm", "audio/webm"
    if data.startswith(b"OggS"):
        return "ogg", "audio/ogg"
    if data[4:8] == b"ftyp":
        return "m4a", "audio/mp4"
    return None


def save_voice(conversation_id: int, data: bytes, duration: Optional[float]) -> dict:
    if len(data) > MAX_VOICE_BYTES:
        raise MediaError("FILE_TOO_LARGE", "Voice message is too long")
    kind = _audio_kind(data)
    if not kind:
        raise MediaError("VOICE_INVALID", "Unsupported audio format")
    seconds = 0.0 if duration is None else float(duration)
    if not 0 <= seconds <= MAX_VOICE_SECONDS:
        raise MediaError("VOICE_INVALID", "Voice message is too long")

    path, url = _new_path(conversation_id, kind[0])
    path.write_bytes(data)
    return {"url": url, "mime": kind[1], "size": len(data), "duration": round(seconds, 1)}


_UNSAFE_NAME = re.compile(r"[\x00-\x1f\x7f/\\\\:*?\"<>|]+")


def clean_file_name(name: Optional[str]) -> str:
    cleaned = _UNSAFE_NAME.sub("_", (name or "").strip()).strip(" .")
    return (cleaned or "file")[:120]


def save_file(conversation_id: int, data: bytes, name: Optional[str], mime: Optional[str]) -> dict:
    if not data:
        raise MediaError("FILE_EMPTY", "File is empty")
    if len(data) > MAX_FILE_BYTES:
        raise MediaError("FILE_TOO_LARGE", "File must be 10 MB or smaller")
    path, url = _new_path(conversation_id, "bin")
    path.write_bytes(data)
    safe_mime = (mime or "").split(";")[0].strip().lower()
    if not re.fullmatch(r"[a-z0-9.+-]+/[a-z0-9.+-]+", safe_mime):
        safe_mime = "application/octet-stream"
    return {"url": url, "mime": safe_mime, "size": len(data), "name": clean_file_name(name)}


def delete_attachment(attachment: Optional[dict]) -> None:
    if not attachment:
        return
    prefix = f"{MEDIA_URL}{CHAT_DIR}/"
    for key in ("url", "thumbUrl"):
        url = attachment.get(key)
        if isinstance(url, str) and url.startswith(prefix):
            relative = Path(url[len(MEDIA_URL):])
            if ".." in relative.parts:
                continue
            (MEDIA_DIR / relative).unlink(missing_ok=True)
