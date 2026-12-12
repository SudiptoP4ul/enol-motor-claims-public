"""Customer accounts, vehicles (one policy each) and their claims.
IDs carry on from the sample data: CUST-1051, POL-100051, CLM-2026-000052.
"""

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import func, text
from sqlmodel import Session, select

from app.models import AuditEvent, Claim, ClaimFile, ClaimStatus, Customer, Policy, Profile
from app.schemas import ClaimCreate, CustomerDetails, ProfileUpdate, VehicleDetails
from app.services.files import CleanFile
from app.services.ingest import rows_from_enol_record


# Each of these carries a message that is safe to show to the customer.
class SetupRequired(Exception):
    """The customer has not finished set-up yet (name and first vehicle)."""


class AlreadySetUp(Exception):
    """Set-up was already completed; use 'Edit profile' or 'Add vehicle' instead."""


class VehicleNotFound(Exception):
    """No such vehicle on this customer's account."""


class ClaimLocked(Exception):
    """A claim (or what it depends on) can't be changed any more. The message is shown."""


class ClaimNotFound(Exception):
    pass


class VehicleLimitReached(Exception):
    """The customer already has the maximum number of vehicles."""


MAX_VEHICLES = 10


# # Accounts and details
def _next_number(session: Session, table: str, column: str, prefix: str) -> int:
    """Highest number used so far for IDs like CUST-1049 or POL-100049, plus one."""
    # table/column/prefix are fixed names from this file, never user input.
    start = len(prefix) + 1  # SQL substrings count from 1
    query = text(
        f"select coalesce(max(substring({column} from {start})::int), 0) from public.{table} "
        f"where {column} ~ :pattern"
    )
    return session.execute(query, {"pattern": f"^{prefix}[0-9]+$"}).scalar_one() + 1


def next_customer_id(session: Session) -> str:
    """Customer IDs continue the sample data's sequence: CUST-1049 -> CUST-1050."""
    return f"CUST-{_next_number(session, 'customers', 'customer_id', 'CUST-')}"


def next_policy_number(session: Session) -> str:
    """Policy numbers continue the sample data's sequence: POL-100049 -> POL-100050.
    Numbers of removed vehicles are never reused (they stay in audit_events)."""
    number = max(_next_number(session, "policies", "policy_number", "POL-"),
                 _next_number(session, "audit_events", "entity_id", "POL-"))
    return f"POL-{number:06d}"


def create_customer_account(session: Session, profile: Profile) -> Customer:
    """Create an empty customer record for a new customer sign-up (details come at set-up)."""
    customer = Customer(customer_id=next_customer_id(session))
    session.add(customer)
    session.flush()  # the profile will point at this record
    return customer


def customer_policies(session: Session, customer_id: str) -> list[Policy]:
    """All of a customer's policies (one per vehicle), oldest first."""
    statement = select(Policy).where(Policy.customer_id == customer_id).order_by(Policy.policy_number)
    return list(session.exec(statement).all())


def is_set_up(customer: Customer | None, policies: list[Policy]) -> bool:
    """Set-up is complete once the customer has a name and at least one insured vehicle."""
    return bool(customer and customer.full_name and any(p.vehicle_make for p in policies))


def _apply_vehicle(policy: Policy, details: VehicleDetails) -> None:
    policy.cover_type = details.cover_type
    policy.vehicle_make = details.vehicle_make
    policy.vehicle_model = details.vehicle_model
    policy.vehicle_year = details.vehicle_year
    policy.vehicle_commercial_use = details.vehicle_commercial_use


def _audit(session: Session, profile: Profile, action: str, entity_type: str, entity_id: str, details: dict) -> None:
    session.add(AuditEvent(actor_id=profile.id, actor_email=profile.email, action=action,
                           entity_type=entity_type, entity_id=entity_id, details=details))


def _own_customer(session: Session, profile: Profile) -> Customer:
    customer = session.get(Customer, profile.customer_id) if profile.customer_id else None
    if customer is None:
        raise SetupRequired("No customer record was found for this account")
    return customer


def complete_setup(session: Session, profile: Profile, details: CustomerDetails) -> None:
    """First visit: save the customer's name and their first insured vehicle."""
    customer = _own_customer(session, profile)
    policies = customer_policies(session, customer.customer_id)
    if is_set_up(customer, policies):
        raise AlreadySetUp("Your profile is already set up")

    customer.full_name = details.full_name
    session.add(customer)

    # Older accounts may already have an empty policy: fill that in rather than add another.
    policy = next((p for p in policies if not p.vehicle_make), None)
    if policy is None:
        policy = Policy(policy_number=next_policy_number(session), customer_id=customer.customer_id,
                        cover_type=details.cover_type)
    _apply_vehicle(policy, details)
    session.add(policy)

    _audit(session, profile, "customer.setup_completed", "customer", customer.customer_id,
           {**details.model_dump(), "policy_number": policy.policy_number})
    session.commit()


def _claim_count(session: Session, customer_id: str, policy_number: str | None = None) -> int:
    statement = select(func.count()).select_from(Claim).join(Policy, Policy.policy_number == Claim.policy_number) \
        .where(Policy.customer_id == customer_id)
    if policy_number is not None:
        statement = statement.where(Claim.policy_number == policy_number)
    return session.exec(statement).one()


def update_profile(session: Session, profile: Profile, update: ProfileUpdate) -> None:
    """'Edit profile': change the customer's own details (not while they have a claim)."""
    customer = _own_customer(session, profile)
    if _claim_count(session, customer.customer_id):
        raise ClaimLocked("Your details can't be changed while you have a claim with us.")
    customer.full_name = update.full_name
    session.add(customer)
    _audit(session, profile, "customer.details_updated", "customer", customer.customer_id, update.model_dump())
    session.commit()


def add_vehicle(session: Session, profile: Profile, details: VehicleDetails) -> Policy:
    """Add another insured vehicle, on its own new policy."""
    customer = _own_customer(session, profile)
    policies = customer_policies(session, customer.customer_id)
    if not is_set_up(customer, policies):
        raise SetupRequired("Please complete your profile first")
    if len(policies) >= MAX_VEHICLES:
        raise VehicleLimitReached(f"You can have up to {MAX_VEHICLES} vehicles on your account")

    policy = Policy(policy_number=next_policy_number(session), customer_id=customer.customer_id,
                    cover_type=details.cover_type)
    _apply_vehicle(policy, details)
    session.add(policy)
    _audit(session, profile, "vehicle.added", "policy", policy.policy_number, details.model_dump())
    session.commit()
    return policy


def remove_vehicle(session: Session, profile: Profile, policy_number: str) -> None:
    """Remove one of the customer's vehicles (and its policy). Not allowed if it has a claim,
    or if it is their only vehicle."""
    customer = _own_customer(session, profile)
    policy = session.get(Policy, policy_number)
    if policy is None or policy.customer_id != customer.customer_id:
        raise VehicleNotFound("That vehicle was not found on your account")
    if _claim_count(session, customer.customer_id, policy_number):
        raise ClaimLocked("This vehicle has a claim, so it can't be removed.")
    if len(customer_policies(session, customer.customer_id)) <= 1:
        raise ClaimLocked("Your account needs at least one vehicle. Add another before removing this one.")
    vehicle = {"make": policy.vehicle_make, "model": policy.vehicle_model, "year": policy.vehicle_year}
    session.delete(policy)
    _audit(session, profile, "vehicle.removed", "policy", policy_number, vehicle)
    session.commit()


def update_vehicle(session: Session, profile: Profile, policy_number: str, details: VehicleDetails) -> Policy:
    """Edit one of the customer's own vehicles (and its cover)."""
    customer = _own_customer(session, profile)
    policy = session.get(Policy, policy_number)
    if policy is None or policy.customer_id != customer.customer_id:
        raise VehicleNotFound("That vehicle was not found on your account")
    if _claim_count(session, customer.customer_id, policy_number):
        raise ClaimLocked("This vehicle has a claim, so its details can't be changed.")

    _apply_vehicle(policy, details)
    session.add(policy)
    _audit(session, profile, "vehicle.updated", "policy", policy.policy_number, details.model_dump())
    session.commit()
    return policy


# # Claims
def next_claim_id(session: Session, year: int) -> str:
    """Claim IDs follow the sample data: CLM-<year>-<6 digits>, counting up.
    Numbers of withdrawn claims are never reused (their history stays in audit_events)."""
    prefix = f"CLM-{year}-"
    used = [
        session.exec(select(func.max(Claim.claim_id)).where(Claim.claim_id.startswith(prefix))).one(),
        session.exec(select(func.max(AuditEvent.entity_id)).where(
            AuditEvent.entity_type == "claim", AuditEvent.entity_id.startswith(prefix))).one(),
    ]
    latest = max((u for u in used if u), default=None)
    number = int(latest.removeprefix(prefix)) + 1 if latest else 1
    return f"{prefix}{number:06d}"


def build_enol_record(form: ClaimCreate, *, claim_id: str, customer: Customer, policy: Policy,
                      submitted_at: datetime) -> dict[str, Any]:
    """Turn the customer's form (plus their policy's vehicle) into the shape of data/enol_claims.json."""
    timestamp = submitted_at.isoformat()
    return {
        "claim_id": claim_id,
        "enol_timestamp": timestamp,
        "policy": {
            "policy_number": policy.policy_number,
            "brand": "Aviva",
            "cover_type": policy.cover_type,
        },
        "customer": {
            "customer_id": customer.customer_id,
            "name": customer.full_name,
            "vulnerability_flag": customer.vulnerability_flag,
        },
        "incident": {
            "loss_datetime": form.loss_datetime.isoformat(),
            "location": form.location,
            "circumstances_text": form.circumstances_text,
            "police_reported": form.police_reported,
        },
        "vehicle": {
            "make": policy.vehicle_make,
            "model": policy.vehicle_model,
            "year": policy.vehicle_year,
            "commercial_use": policy.vehicle_commercial_use,
            "drivable": form.vehicle_drivable,
        },
        "third_party": {
            "present": form.tp_present,
            "represented": form.tp_present and form.tp_represented,
            "insurer": form.tp_insurer if form.tp_present else None,
            "number_of_vehicles": form.tp_number_of_vehicles if form.tp_present else 0,
            "injury_indicated": form.tp_present and form.tp_injury_indicated,
        },
        "bodily_injury": {
            "present": form.injury_present,
            "reported_by": "policyholder" if form.injury_present else "",
            "details": (form.injury_details or "") if form.injury_present else "",
            "medical_attention_sought": form.injury_present and form.injury_medical_attention,
        },
        "damage": {
            "areas": form.damage_areas,
            "estimated_repair_cost_gbp": float(form.estimated_repair_cost_gbp)
            if form.estimated_repair_cost_gbp is not None
            else None,
        },
        "attachments": [],
        "metadata": {
            "source": "customer_portal",
            "ingestion_event_id": f"evt-{uuid4().hex[:12]}",
            "created_at": timestamp,
        },
    }


def submit_claim(session: Session, profile: Profile, form: ClaimCreate,
                 files: list[CleanFile] | None = None) -> Claim:
    """Save the customer's claim and its attachments (already checked) in one go."""
    customer = session.get(Customer, profile.customer_id) if profile.customer_id else None
    if not is_set_up(customer, customer_policies(session, customer.customer_id) if customer else []):
        raise SetupRequired("Please complete your profile and vehicle details first")

    # The claim must be for one of this customer's own vehicles.
    policy = session.get(Policy, form.policy_number)
    if policy is None or policy.customer_id != customer.customer_id or not policy.vehicle_make:
        raise VehicleNotFound("That vehicle was not found on your account")

    now = datetime.now(timezone.utc)
    record = build_enol_record(
        form, claim_id=next_claim_id(session, now.year), customer=customer, policy=policy, submitted_at=now
    )
    _, _, claim, _ = rows_from_enol_record(record)

    session.add(claim)
    session.flush()
    for f in files or []:
        session.add(ClaimFile(claim_id=claim.claim_id, file_name=f.file_name, kind=f.kind,
                              content_type=f.content_type, size_bytes=len(f.data), data=f.data,
                              uploaded_at=now))
    session.add(
        AuditEvent(
            actor_id=profile.id,
            actor_email=profile.email,
            action="claim.submitted",
            entity_type="claim",
            entity_id=claim.claim_id,
            details={"source": "customer_portal", "attachments": [f.file_name for f in files or []]},
        )
    )
    session.commit()
    session.refresh(claim)
    return claim


def own_claim(session: Session, profile: Profile, claim_id: str) -> Claim:
    """One of the signed-in customer's own claims (raises ClaimNotFound otherwise)."""
    claim = session.get(Claim, claim_id)
    policy = session.get(Policy, claim.policy_number) if claim else None
    if claim is None or policy is None or profile.customer_id is None or policy.customer_id != profile.customer_id:
        raise ClaimNotFound("That claim was not found on your account")
    return claim


def withdraw_claim(session: Session, profile: Profile, claim_id: str) -> None:
    """Withdraw a claim: it is deleted with its attachments and AI suggestion.
    Only a short record that it was withdrawn stays in audit_events."""
    claim = own_claim(session, profile, claim_id)
    if claim.status == ClaimStatus.DECIDED:
        raise ClaimLocked("This claim has already been decided, so it can't be withdrawn. Please contact us.")
    session.delete(claim)  # claim_files and claim_assessments go with it (on delete cascade)
    _audit(session, profile, "claim.withdrawn", "claim", claim_id, {"policy_number": claim.policy_number})
    session.commit()
