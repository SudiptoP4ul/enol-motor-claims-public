"""Application settings, read from environment variables (or a local .env file).

Nothing secret is hard-coded here. See backend/.env.example for the full list.
"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # backend/.env, found from this file, so it works whichever folder the app starts in.
    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parents[1] / ".env", extra="ignore")

    # Supabase Postgres connection string (the "Session pooler" one: Render has no IPv6).
    database_url: str

    # e.g. https://abcdefghijkl.supabase.co, used to check sign-in tokens.
    supabase_url: str

    # Only for older Supabase projects that sign tokens with a shared secret.
    supabase_jwt_secret: str | None = None

    # The website's address (or several, comma-separated), allowed to call the API.
    frontend_origin: str = "http://localhost:5173"

    # Work email domains allowed to register as handlers, e.g. "aviva.com".
    handler_email_domains: str = ""
    # Testing only: any Google account may register as a handler.
    handler_signup_open: bool = False

    # Groq AI for suggestions and Jarvis. Without a key, keyword rules and search are used.
    groq_api_key: str | None = None
    groq_model: str | None = None  # optional: force a specific model

    @property
    def handler_domains(self) -> set[str]:
        return {d.strip().lower() for d in self.handler_email_domains.split(",") if d.strip()}


@lru_cache
def get_settings() -> Settings:
    """Load settings once and reuse them."""
    # The required values come from .env or the environment, which the editor can't see.
    return Settings()  # type: ignore[call-arg]
