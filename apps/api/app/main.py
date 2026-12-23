import asyncio
import os
import time
from contextlib import asynccontextmanager
from typing import Dict, List
from fastapi import FastAPI, Request, status, HTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from app.routers import auth, profiles, locations, discovery, social, chats, telegram
from fastapi.staticfiles import StaticFiles
from app.services.photo_service import MEDIA_DIR
from app.core.security import decode_access_token
from app.services import notifications
from dotenv import load_dotenv

load_dotenv()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.getenv("SKIP_DB_MIGRATIONS", "false").lower() != "true":
        from app.database.connection import engine
        from app.database.migrations import run_migrations

        await run_migrations(engine)
        # In the background: the health check must not wait for Telegram
        _app.state.notify_probe = asyncio.create_task(notifications.probe())
    yield

# Initialize FastAPI App
app = FastAPI(
    title="SPOT CHAT API",
    description="Python FastAPI implementation for SPOT CHAT Telegram Mini App Backend",
    version="1.0.0",
    docs_url="/api/v1/docs",      # Interactive swagger docs
    openapi_url="/api/v1/openapi.json",
    lifespan=lifespan,
)

# CORS Configuration
cors_origin = os.getenv("CORS_ORIGIN", "http://localhost:5173")
origins = [origin.strip() for origin in cors_origin.split(",")]
if not origins or any(origin == "*" for origin in origins):
    raise RuntimeError("CORS_ORIGIN must contain explicit origins when credentials are enabled")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Rate limiting: per signed-in user, or per client IP for anonymous requests.
# Behind nginx every request comes from 127.0.0.1, so a pure IP key would make one
# shared limit for all users.
rate_limit_records: Dict[str, List[float]] = {}
LIMIT = 100
USER_LIMIT = 300
WINDOW_SECONDS = 60.0
LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost"}


def rate_limit_key(request: Request) -> tuple:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        user_id = decode_access_token(auth[7:].strip())
        if user_id is not None:
            notifications.mark_active(user_id)
            return f"user:{user_id}", USER_LIMIT

    client_ip = request.client.host if request.client else "unknown"
    # Trust proxy headers only from the local reverse proxy
    if client_ip in LOOPBACK_HOSTS:
        forwarded = request.headers.get("x-real-ip") or request.headers.get("x-forwarded-for", "").split(",")[-1]
        if forwarded.strip():
            client_ip = forwarded.strip()
    return f"ip:{client_ip}", LIMIT


@app.middleware("http")
async def rate_limiting_middleware(request: Request, call_next):
    key, limit = rate_limit_key(request)
    now = time.time()

    timestamps = [t for t in rate_limit_records.get(key, []) if now - t < WINDOW_SECONDS]
    if len(rate_limit_records) > 10_000:
        rate_limit_records.pop(next(iter(rate_limit_records)), None)

    if len(timestamps) >= limit:
        rate_limit_records[key] = timestamps
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={
                "error": {
                    "code": "TOO_MANY_REQUESTS",
                    "message": "Too many requests. Please try again later."
                }
            }
        )

    timestamps.append(now)
    rate_limit_records[key] = timestamps
    return await call_next(request)

# Custom Exception Handler for HTTPException (matches Node.js unified error schema)
@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    # If the exception detail already has the standard error structure
    if isinstance(exc.detail, dict) and "error" in exc.detail:
        return JSONResponse(status_code=exc.status_code, content=exc.detail)
        
    # Formatting generic HTTPExceptions
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": "HTTP_EXCEPTION",
                "message": exc.detail if isinstance(exc.detail, str) else str(exc.detail)
            }
        }
    )

# Generic Unhandled Exception Handler
@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    import traceback
    tb = traceback.format_exc()
    print(f"Unhandled Server Error:\n{tb}")
    
    is_prod = os.getenv("ENV") == "production" or os.getenv("NODE_ENV") == "production"
    
    error_content = {
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected error occurred on the server"
        }
    }
    
    if not is_prod:
        error_content["error"]["message"] = f"An unexpected error occurred: {str(exc)}"
        error_content["error"]["traceback"] = tb.split("\n")
        
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content=error_content
    )

# Include Routers under the api/v1 global prefix
v1_prefix = "/api/v1"
app.include_router(auth.router, prefix=v1_prefix)
app.include_router(profiles.router, prefix=v1_prefix)
app.include_router(locations.router, prefix=v1_prefix)
app.include_router(discovery.router, prefix=v1_prefix)
app.include_router(social.router, prefix=v1_prefix)
app.include_router(chats.router, prefix=v1_prefix)
app.include_router(telegram.router, prefix=v1_prefix)

# nginx serves /media/ itself in production
app.mount("/media", StaticFiles(directory=MEDIA_DIR, check_dir=False), name="media")

@app.get("/")
async def root():
    return {
        "status": "online",
        "service": "SPOT CHAT API",
        "engine": "Python/FastAPI"
    }
