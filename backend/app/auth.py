"""Checks the Supabase sign-in token on every request and loads the user's profile."""

import ssl
from functools import lru_cache
from uuid import UUID

import certifi
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlmodel import Session

from app.config import get_settings
from app.db import get_session
from app.models import Profile, UserRole

_bearer = HTTPBearer(auto_error=False)
_AUDIENCE = "authenticated"


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    """Fetches (and caches) Supabase's public signing keys.

    Uses certifi's certificate bundle so HTTPS works on every machine; some
    Python installs (e.g. the python.org macOS/Windows installers) ship without one.
    """
    return jwt.PyJWKClient(
        f"{get_settings().supabase_url}/auth/v1/.well-known/jwks.json",
        ssl_context=ssl.create_default_context(cafile=certifi.where()),
    )


def _decode_token(token: str) -> dict:
    settings = get_settings()
    issuer = f"{settings.supabase_url}/auth/v1"
    algorithm = jwt.get_unverified_header(token).get("alg")

    if algorithm == "HS256":
        # Legacy projects: shared secret. Refuse if we have not been given one.
        if not settings.supabase_jwt_secret:
            raise jwt.InvalidTokenError("HS256 tokens are not accepted")
        return jwt.decode(
            token, settings.supabase_jwt_secret, algorithms=["HS256"], audience=_AUDIENCE, issuer=issuer
        )

    # Current projects: asymmetric keys published by Supabase.
    signing_key = _jwks_client().get_signing_key_from_jwt(token).key
    return jwt.decode(token, signing_key, algorithms=["RS256", "ES256"], audience=_AUDIENCE, issuer=issuer)


def user_id_from_token(token: str) -> UUID | None:
    """The signed-in user's id, or None if the token is not valid (for WebSockets)."""
    try:
        return UUID(_decode_token(token)["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def get_current_user_id(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> UUID:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    try:
        claims = _decode_token(credentials.credentials)
        return UUID(claims["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        # Deliberately vague: don't tell an attacker *why* the token failed.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired sign-in") from None


def get_current_profile(
    user_id: UUID = Depends(get_current_user_id),
    session: Session = Depends(get_session),
) -> Profile:
    profile = session.get(Profile, user_id)
    if profile is None:
        # The database trigger creates profiles on first sign-in, so this is rare.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No profile found for this account")
    return profile


def require_role(role: UserRole):
    """Use as a dependency: `profile = Depends(require_role(UserRole.HANDLER))`."""

    def _check(profile: Profile = Depends(get_current_profile)) -> Profile:
        if profile.role != role:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have access to this area")
        return profile

    return _check
