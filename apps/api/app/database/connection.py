import os
from dotenv import load_dotenv
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

load_dotenv()

# Get raw database URL
database_url = os.getenv("DATABASE_URL")
if not database_url:
    raise ValueError("DATABASE_URL is not set in the environment variables")

# SQLAlchemy asyncpg requires postgresql+asyncpg:// scheme instead of postgresql://
if database_url.startswith("postgresql://"):
    database_url = database_url.replace("postgresql://", "postgresql+asyncpg://", 1)

# Clean query parameters: asyncpg does not accept 'schema' (used by Prisma), and
# SQLAlchemy forwards 'sslmode' (used by libpq/Supabase URLs) to asyncpg, which
# only knows it as the 'ssl' connect argument.
import urllib.parse
parsed_url = urllib.parse.urlparse(database_url)
query_params = urllib.parse.parse_qs(parsed_url.query)
connect_args = {}
if "schema" in query_params or "sslmode" in query_params:
    query_params.pop("schema", None)
    sslmode = query_params.pop("sslmode", None)
    if sslmode:
        connect_args["ssl"] = sslmode[-1]
    new_query = urllib.parse.urlencode(query_params, doseq=True)
    database_url = urllib.parse.urlunparse(parsed_url._replace(query=new_query))

# Create asynchronous engine
engine = create_async_engine(
    database_url,
    echo=False,
    future=True,
    pool_pre_ping=True,
    connect_args=connect_args,
)

# Async session factory
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

# FastAPI dependency for getting DB session
async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
