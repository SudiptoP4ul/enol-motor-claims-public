"""Customer or Liability Handler: chosen once per Google account and never changed.
Handlers need an approved work email, unless HANDLER_SIGNUP_OPEN is true (testing).
"""

from sqlalchemy import text
from sqlmodel import Session

from app.config import get_settings
from app.models import AuditEvent, Profile, UserRole
from app.services.customers import create_customer_account

ROLE_LABELS = {UserRole.CUSTOMER: "Customer", UserRole.HANDLER: "Liability Handler"}


class RoleNotAllowed(Exception):
    """Raised when a user asks for a role they may not have. The message is shown to them."""


def can_register_as_handler(email: str, allowed_domains: set[str], signup_open: bool) -> bool:
    if signup_open:
        return True
    domain = email.rsplit("@", 1)[-1].lower()
    return domain in allowed_domains


def decide_role(requested: UserRole, current: UserRole | None, handler_allowed: bool) -> UserRole:
    """Return the role to save for this user, or raise RoleNotAllowed."""
    if current is not None:
        if requested != current:
            raise RoleNotAllowed(
                f"This Google account is registered as a {ROLE_LABELS[current]}. "
                f"Please log in using the {ROLE_LABELS[current]} option."
            )
        return current

    if requested == UserRole.HANDLER and not handler_allowed:
        raise RoleNotAllowed("Liability Handler accounts need an approved work email address.")

    return requested


def next_handler_id(session: Session) -> str:
    """Handler IDs count up: H-0001, H-0002, ... (four digits, more if ever needed)."""
    latest = session.execute(text(
        "select coalesce(max(substring(account_id from 3)::int), 0) from public.profiles where account_id ~ '^H-[0-9]+$'"
    )).scalar_one()
    return f"H-{latest + 1:04d}"


def assign_role(session: Session, profile: Profile, requested: UserRole) -> Profile:
    """Apply the role rules to a profile, create a customer record if needed, and audit it."""
    settings = get_settings()
    handler_allowed = can_register_as_handler(profile.email, settings.handler_domains, settings.handler_signup_open)

    new_role = decide_role(requested, profile.role, handler_allowed)
    if new_role == profile.role:
        return profile  # returning user, nothing to change

    profile.role = new_role

    # Every account gets a readable ID: a new customer record (CUST-1051 ...) or a handler ID (H-0001 ...).
    if new_role == UserRole.CUSTOMER and profile.account_id is None:
        profile.account_id = create_customer_account(session, profile).customer_id
    elif new_role == UserRole.HANDLER and profile.account_id is None:
        profile.account_id = next_handler_id(session)

    session.add(profile)
    session.add(
        AuditEvent(
            actor_id=profile.id,
            actor_email=profile.email,
            action="role.assigned",
            entity_type="profile",
            entity_id=str(profile.id),
            details={"role": new_role.value, "account_id": profile.account_id},
        )
    )
    session.commit()
    session.refresh(profile)
    return profile
