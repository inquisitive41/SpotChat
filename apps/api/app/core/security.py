import os
import hmac
import hashlib
import json
from datetime import datetime, timedelta
from typing import Optional, Dict, Any
from fastapi import Request, HTTPException, Security, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt
from dotenv import load_dotenv

load_dotenv()

# Secrets
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "")
JWT_SECRET = os.getenv("JWT_SECRET") or os.getenv("SESSION_SECRET") or "spotchat-super-secure-jwt-key-2026"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_DAYS = 7

# Custom HTTP Bearer scheme
security_scheme = HTTPBearer()

def is_demo_auth_enabled() -> bool:
    is_prod = os.getenv("ENV") == "production" or os.getenv("NODE_ENV") == "production"
    return not is_prod and os.getenv("DEMO_AUTH_ENABLED", "false").lower() == "true"

def verify_telegram_init_data(init_data: str) -> Dict[str, Any]:
    """
    Validates Telegram Web App initData signature using HMAC-SHA256.
    Allows 'mocked_hash_value' only when demo auth is explicitly enabled outside production.
    """
    try:
        # Split init data query string into search params
        params = {}
        for part in init_data.split("&"):
            if "=" in part:
                key, val = part.split("=", 1)
                import urllib.parse
                params[urllib.parse.unquote(key)] = urllib.parse.unquote(val)

        received_hash = params.get("hash")
        if not received_hash:
            return {"is_valid": False}

        # Development bypass: anyone can forge this hash, so it must never work in production
        if received_hash == "mocked_hash_value":
            if not is_demo_auth_enabled():
                return {"is_valid": False}
            user_json = params.get("user")
            user_data = json.loads(user_json) if user_json else {}
            return {"is_valid": True, "user": user_data}

        # Check signature expiration (replay attack protection - 24 hours)
        import time
        try:
            auth_date = int(params.get("auth_date", 0))
            if time.time() - auth_date > 86400:
                return {"is_valid": False}
        except ValueError:
            return {"is_valid": False}

        if not TELEGRAM_BOT_TOKEN:
            raise ValueError("TELEGRAM_BOT_TOKEN is not configured on the server")

        # Sort keys alphabetically and prepare data check string
        sorted_keys = sorted([k for k in params.keys() if k != "hash"])
        data_check_string = "\n".join([f"{k}={params[k]}" for k in sorted_keys])

        # Generate HMAC-SHA256 secret key from Bot Token
        secret_key = hmac.new(
            b"WebAppData",
            TELEGRAM_BOT_TOKEN.encode("utf-8"),
            hashlib.sha256
        ).digest()

        # Compute check string hash
        computed_hash = hmac.new(
            secret_key,
            data_check_string.encode("utf-8"),
            hashlib.sha256
        ).hexdigest()

        is_valid = hmac.compare_digest(computed_hash, received_hash)
        
        user_data = {}
        if is_valid and "user" in params:
            user_data = json.loads(params["user"])

        return {"is_valid": is_valid, "user": user_data}
    except Exception as e:
        print(f"Telegram signature validation error: {e}")
        return {"is_valid": False}

def create_access_token(subject: int, expires_delta: Optional[timedelta] = None) -> str:
    """
    Generates a secure JWT token for a given user id subject.
    """
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(days=ACCESS_TOKEN_EXPIRE_DAYS)
        
    payload = {
        "sub": str(subject),  # PyJWT >= 2.10 rejects non-string subjects
        "exp": expire,
        "iat": datetime.utcnow()
    }
    
    encoded_jwt = jwt.encode(payload, JWT_SECRET, algorithm=ALGORITHM)
    return encoded_jwt

def decode_access_token(token: str) -> Optional[int]:
    """
    Decodes and verifies a JWT token. Returns user_id or None.
    """
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[ALGORITHM])
        return int(payload.get("sub"))
    except (jwt.PyJWTError, ValueError, TypeError):
        return None

class JWTBearer(HTTPBearer):
    def __init__(self, auto_error: bool = True):
        super(JWTBearer, self).__init__(auto_error=auto_error)

    async def __call__(self, request: Request) -> Optional[int]:
        credentials: Optional[HTTPAuthorizationCredentials] = await super(JWTBearer, self).__call__(request)
        if credentials:
            if not credentials.scheme == "Bearer":
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail={
                        "error": {
                            "code": "AUTH_INVALID_SCHEME",
                            "message": "Invalid authentication scheme, bearer required"
                        }
                    }
                )
            
            user_id = decode_access_token(credentials.credentials)
            if not user_id:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail={
                        "error": {
                            "code": "AUTH_EXPIRED_OR_INVALID",
                            "message": "Token has expired or is invalid"
                        }
                    }
                )
            return user_id
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "error": {
                        "code": "AUTH_REQUIRED",
                        "message": "Authorization header is required"
                    }
                }
            )
