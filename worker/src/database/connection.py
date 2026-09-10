from contextlib import contextmanager
from typing import Generator, Optional
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from src.config import settings
from src.database.models import Base

_engine: Optional[Engine] = None
_SessionFactory: Optional[sessionmaker[Session]] = None


from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

def normalize_database_url(raw_url: str) -> str:
    """
    Normalizes PostgreSQL connection URLs to ensure compatibility with psycopg v3 driver.
    Converts 'postgresql://' or 'postgres://' to 'postgresql+psycopg://' and handles query params.
    """
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://") and not url.startswith("postgresql+"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]

    # Clean up Prisma-style schema param if present as it is not a direct libpq param
    try:
        parsed = urlparse(url)
        if parsed.query:
            query_params = parse_qs(parsed.query, keep_blank_values=True)
            # Remove schema param if present (e.g. ?schema=public)
            query_params.pop("schema", None)
            new_query = urlencode(query_params, doseq=True)
            url = urlunparse(parsed._replace(query=new_query))
    except Exception:
        pass

    return url


def get_engine(database_url: Optional[str] = None) -> Engine:
    global _engine
    if _engine is None or database_url is not None:
        raw_url = database_url or settings.database_url
        url = normalize_database_url(raw_url)
        engine_kwargs = {
            "pool_pre_ping": True,
            "pool_size": 10,
            "max_overflow": 20,
        }
        # SQLite doesn't support pool_size / max_overflow
        if url.startswith("sqlite"):
            engine_kwargs = {"connect_args": {"check_same_thread": False}}
            
        _engine = create_engine(url, **engine_kwargs)
    return _engine


def get_session_factory(engine: Optional[Engine] = None) -> sessionmaker[Session]:
    global _SessionFactory
    if _SessionFactory is None or engine is not None:
        eng = engine or get_engine()
        _SessionFactory = sessionmaker(bind=eng, autoflush=False, expire_on_commit=False)
    return _SessionFactory


def init_db(engine: Optional[Engine] = None) -> None:
    """Create tables in the target database."""
    eng = engine or get_engine()
    Base.metadata.create_all(bind=eng)


@contextmanager
def get_session(database_url: Optional[str] = None) -> Generator[Session, None, None]:
    """Context manager for obtaining a database session."""
    factory = get_session_factory(get_engine(database_url) if database_url else None)
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
