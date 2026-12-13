"""Application settings, read from environment variables (or a local .env file).

Nothing secret is hard-coded here. See backend/.env.example for the full list.
"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # backend/.env, found from this file, so it works whichever folder the app starts in.
    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parents[1] / ".env", extra="ignore")

    # Postgres connection string from Supabase (use the *Session pooler* URL
    # on Render: the direct connection is IPv6-only).
    database_url: str

    # e.g. https://abcdefghijkl.supabase.co  (used to verify sign-in tokens)
    supabase_url: str

    # Only needed for older Supabase projects that still sign tokens with a
    # shared secret (HS256). Newer projects use public signing keys instead.
    supabase_jwt_secret: str | None = None

    # The web address of the React app, allowed by CORS.
    frontend_origin: str = "http://localhost:5173"  # one address, or several separated by commas

    # Who may register as a Liability Handler.
    # In live use, only work emails from these domains (comma-separated), e.g. "aviva.com".
    handler_email_domains: str = ""
    # Testing phase only: when true, any Google account may register as a handler.
    handler_signup_open: bool = False

    # AI recommendations and the Jarvis assistant (Groq). Without a key, the rule-based
    # classifier is used instead and Jarvis falls back to keyword search.
    groq_api_key: str | None = None
    groq_model: str | None = None  # optional: force a specific model

    @property
    def handler_domains(self) -> set[str]:
        return {d.strip().lower() for d in self.handler_email_domains.split(",") if d.strip()}


@lru_cache
def get_settings() -> Settings:
    """Load settings once and reuse them."""
    return Settings()
