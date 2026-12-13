"""The signed-in person's own account: who they are, and choosing Claimant or Handler.

The web address stays /api/me, the usual name for "the current user".
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session

from app.auth import get_current_profile
from app.db import get_session
from app.models import Profile
from app.schemas import ProfileOut, RoleRequest
from app.services.roles import RoleNotAllowed, assign_role

router = APIRouter(prefix="/api/me", tags=["account"])


@router.get("", response_model=ProfileOut)
def my_account(profile: Profile = Depends(get_current_profile)) -> Profile:
    return profile


@router.post("/role", response_model=ProfileOut)
def choose_role(
    body: RoleRequest,
    profile: Profile = Depends(get_current_profile),
    session: Session = Depends(get_session),
) -> Profile:
    try:
        return assign_role(session, profile, body.role)
    except RoleNotAllowed as error:
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(error)) from None
