"""Database engine and session helpers."""

from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine
from sqlmodel import Session, create_engine

from app.config import get_settings


def _to_sqlalchemy_url(url: str) -> str:
    """Supabase gives 'postgresql://...'; tell SQLAlchemy to use the psycopg v3 driver."""
    if url.startswith("postgres://"):
        url = "postgresql://" + url.removeprefix("postgres://")
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url.removeprefix("postgresql://")
    return url


@lru_cache
def get_engine() -> Engine:
    # pool_pre_ping quietly replaces connections that the pooler has closed.
    return create_engine(_to_sqlalchemy_url(get_settings().database_url), pool_pre_ping=True)


def get_session() -> Iterator[Session]:
    """FastAPI dependency: one database session per request."""
    with Session(get_engine()) as session:
        yield session
