"""Database tables as Python classes.

These mirror supabase/migrations/*.sql, which is the source of truth for the
schema. If you change a table, change the migration first, then this file.
"""

from datetime import datetime
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID

from sqlalchemy import Column, LargeBinary, Text
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB
from sqlmodel import Field, SQLModel


class UserRole(str, Enum):
    CUSTOMER = "customer"
    HANDLER = "handler"


class ClaimStatus(str, Enum):
    NEW = "new"
    IN_REVIEW = "in_review"
    DECIDED = "decided"


class Liability(str, Enum):
    FAULT = "fault"  # our customer caused it (e.g. the striking vehicle)
    NONFAULT = "nonfault"  # our customer is the victim (e.g. the struck vehicle)
    SPLIT = "split"  # both drivers partly responsible


def _pg_enum(enum_cls: type[Enum], name: str) -> ENUM:
    """Map a Python Enum onto an enum type that already exists in Postgres."""
    return ENUM(
        enum_cls,
        name=name,
        create_type=False,
        values_callable=lambda members: [m.value for m in members],
    )


class Profile(SQLModel, table=True):
    __tablename__ = "profiles"

    id: UUID = Field(primary_key=True)
    email: str
    full_name: str | None = None
    avatar_url: str | None = None
    role: UserRole | None = Field(default=None, sa_column=Column(_pg_enum(UserRole, "user_role")))
    # The account's readable ID: the customer ID (CUST-1050) or a handler ID (H-0001).
    account_id: str | None = None
    created_at: datetime | None = None

    @property
    def customer_id(self) -> str | None:
        """The customer record this account belongs to (customers only, never a handler ID)."""
        return self.account_id if self.role == UserRole.CUSTOMER else None


class Customer(SQLModel, table=True):
    __tablename__ = "customers"

    customer_id: str = Field(primary_key=True)
    full_name: str | None = None
    vulnerability_flag: bool = False


class Policy(SQLModel, table=True):
    __tablename__ = "policies"

    policy_number: str = Field(primary_key=True)
    customer_id: str = Field(foreign_key="customers.customer_id")
    cover_type: str
    # the insured vehicle
    vehicle_make: str | None = None
    vehicle_model: str | None = None
    vehicle_year: int | None = None
    vehicle_commercial_use: bool = False


class Claim(SQLModel, table=True):
    __tablename__ = "claims"

    claim_id: str = Field(primary_key=True)
    policy_number: str = Field(foreign_key="policies.policy_number")  # the policy says whose claim it is
    status: ClaimStatus = Field(
        default=ClaimStatus.NEW, sa_column=Column(_pg_enum(ClaimStatus, "claim_status"), nullable=False)
    )

    enol_timestamp: datetime
    loss_datetime: datetime | None = None

    location: str | None = None
    circumstances_text: str
    police_reported: bool = False

    vehicle_make: str | None = None
    vehicle_model: str | None = None
    vehicle_year: int | None = None
    vehicle_commercial_use: bool = False
    vehicle_drivable: bool = True

    tp_present: bool = False
    tp_represented: bool = False
    tp_insurer: str | None = None
    tp_number_of_vehicles: int = 0
    tp_injury_indicated: bool = False

    injury_present: bool = False
    injury_details: str | None = None
    injury_medical_attention: bool = False

    damage_areas: list[str] = Field(default_factory=list, sa_column=Column(ARRAY(Text), nullable=False))
    estimated_repair_cost_gbp: Decimal | None = None

    source: str = "online_enol"  # "online_enol" or "customer_portal"


class ClaimFile(SQLModel, table=True):
    """A photo or document attached to a claim, and what the AI read from it."""

    __tablename__ = "claim_files"

    id: int | None = Field(default=None, primary_key=True)
    claim_id: str = Field(foreign_key="claims.claim_id")
    file_name: str
    kind: str  # "image" or "document"
    content_type: str | None = None  # None: listed in the ENOL data, but no file received
    size_bytes: int = 0
    data: bytes | None = Field(default=None, sa_column=Column(LargeBinary))
    ai_text: str | None = None  # a photo description, or the document's text
    uploaded_at: datetime | None = None


class AuditEvent(SQLModel, table=True):
    __tablename__ = "audit_events"

    id: int | None = Field(default=None, primary_key=True)
    actor_id: UUID | None = None
    actor_email: str | None = None
    action: str
    entity_type: str
    entity_id: str
    details: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSONB, nullable=False))


class ClaimAssessment(SQLModel, table=True):
    """The AI's recommendation and the handler's decision for one claim."""

    __tablename__ = "claim_assessments"

    claim_id: str = Field(primary_key=True, foreign_key="claims.claim_id")

    ai_liability: Liability | None = Field(default=None, sa_column=Column(_pg_enum(Liability, "liability")))
    ai_cause_code: str | None = None
    ai_confidence: Decimal | None = None
    ai_rationale: str | None = None
    ai_model: str | None = None  # empty when the suggestion came from the rules
    ai_assessed_at: datetime | None = None

    final_liability: Liability | None = Field(default=None, sa_column=Column(_pg_enum(Liability, "liability")))
    final_cause_code: str | None = None
    final_note: str | None = None
    reviewed_by_email: str | None = None
    reviewed_at: datetime | None = None
