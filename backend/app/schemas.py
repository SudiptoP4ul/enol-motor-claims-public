"""The shapes of data going in and out of the API."""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import ClaimStatus, Liability, UserRole


class ProfileOut(BaseModel):
    email: str
    full_name: str | None
    avatar_url: str | None
    role: UserRole | None
    account_id: str | None  # CUST-1050 for customers, H-0001 for handlers
    created_at: datetime | None


class RoleRequest(BaseModel):
    role: UserRole


# The cover types that appear in the ENOL data.
CoverType = Literal["Comprehensive", "Third Party, Fire & Theft"]


class PolicyOut(BaseModel):
    policy_number: str
    cover_type: str
    vehicle_make: str | None
    vehicle_model: str | None
    vehicle_year: int | None
    vehicle_commercial_use: bool


class Vehicle3DOut(BaseModel):
    """A Sketchfab 3D model to show in the embedded viewer, with its credit."""

    uid: str
    name: str
    author: str
    author_url: str | None
    license: str | None
    viewer_url: str | None
    embed_url: str | None


class CustomerProfileOut(BaseModel):
    """Everything the customer portal shows about the signed-in customer."""

    full_name: str | None
    email: str
    avatar_url: str | None
    customer_id: str | None
    member_since: datetime | None
    setup_complete: bool  # True once their name and first insured vehicle are saved
    policies: list[PolicyOut]  # one policy per insured vehicle, as in the ENOL data


class ProfileUpdate(BaseModel):
    """'Edit profile': the customer's own details."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=100)


class VehicleDetails(BaseModel):
    """One insured vehicle and its cover. Each vehicle has its own policy, as in the ENOL data."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    cover_type: CoverType
    vehicle_make: str = Field(min_length=1, max_length=50)
    vehicle_model: str = Field(min_length=1, max_length=50)
    vehicle_year: int = Field(ge=1950, le=2100)
    vehicle_commercial_use: bool = False

    @field_validator("vehicle_year")
    @classmethod
    def not_a_future_model(cls, year: int) -> int:
        if year > datetime.now(timezone.utc).year + 1:
            raise ValueError("Please check the vehicle year")
        return year


class CustomerDetails(VehicleDetails):
    """First-visit set-up: the customer's name plus their first insured vehicle."""

    full_name: str = Field(min_length=2, max_length=100)


class ClaimSummary(BaseModel):
    claim_id: str
    policy_number: str
    status: ClaimStatus
    enol_timestamp: datetime
    location: str | None
    circumstances_text: str
    vehicle: str
    vehicle_make: str | None
    vehicle_model: str | None
    vehicle_year: int | None
    tp_insurer: str | None
    injury_present: bool
    vehicle_drivable: bool
    police_reported: bool
    tp_present: bool
    damage_areas: list[str]
    estimated_repair_cost_gbp: Decimal | None
    attachments: int  # photos and documents on the claim


class CustomerFile(BaseModel):
    id: int
    file_name: str
    kind: str  # "image" or "document"
    size_bytes: int


class ClaimReport(BaseModel):
    """Everything the customer submitted for one claim (read-only)."""

    claim_id: str
    policy_number: str
    status: ClaimStatus
    enol_timestamp: datetime
    loss_datetime: datetime | None
    location: str | None
    circumstances_text: str
    police_reported: bool
    vehicle: str
    vehicle_drivable: bool
    tp_present: bool
    tp_insurer: str | None
    tp_represented: bool
    tp_number_of_vehicles: int
    tp_injury_indicated: bool
    injury_present: bool
    injury_details: str | None
    injury_medical_attention: bool
    damage_areas: list[str]
    estimated_repair_cost_gbp: Decimal | None
    attachments: list[CustomerFile]


class ClaimCreate(BaseModel):
    """What a customer fills in on the 'Report a claim' form.

    Only fields that exist in the ENOL record (see data/enol_claims.json).
    The vehicle itself comes from the customer's policy, so it is not asked again.
    """

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    # Which of the customer's vehicles (each vehicle has its own policy)
    policy_number: str = Field(min_length=1, max_length=20)

    # What happened
    loss_datetime: datetime
    location: str = Field(min_length=2, max_length=200)
    circumstances_text: str = Field(min_length=10, max_length=2000)
    police_reported: bool = False

    # Your vehicle after the accident
    vehicle_drivable: bool = True

    # Who was involved
    tp_present: bool = False
    tp_insurer: str | None = Field(default=None, max_length=60)
    tp_represented: bool = False
    tp_number_of_vehicles: int = Field(default=0, ge=0, le=10)
    tp_injury_indicated: bool = False

    # Injuries
    injury_present: bool = False
    injury_details: str | None = Field(default=None, max_length=500)
    injury_medical_attention: bool = False

    # Damage
    damage_areas: list[str] = Field(default_factory=list, max_length=10)
    estimated_repair_cost_gbp: Decimal | None = Field(default=None, ge=0, le=1_000_000)

    @field_validator("loss_datetime")
    @classmethod
    def not_in_future(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        if value > datetime.now(timezone.utc):
            raise ValueError("The accident date cannot be in the future")
        return value

    @field_validator("damage_areas")
    @classmethod
    def tidy_damage_areas(cls, areas: list[str]) -> list[str]:
        cleaned = [a.strip()[:40] for a in areas if a.strip()]
        return list(dict.fromkeys(cleaned))  # drop duplicates, keep order


# Liability handlers
class Recommendation(BaseModel):
    """What the AI (or the rules, as a fallback) recommends. Not final."""

    liability: Liability
    cause_code: str
    confidence: float
    rationale: str | None
    source: str  # "llm" or "rules"
    assessed_at: datetime | None


class AttachmentOut(BaseModel):
    """A photo or document on a claim (the file itself is fetched separately)."""

    id: int
    file_name: str
    kind: str  # "image" or "document"
    content_type: str | None
    size_bytes: int
    available: bool  # False: listed in the ENOL data, but no file was received
    read: bool  # the AI has read it
    ai_note: str | None  # what the AI read: a photo description or the start of the document


class Decision(BaseModel):
    """The handler's review: a draft while the claim is 'in_review', final once 'decided'."""

    liability: Liability
    cause_code: str
    note: str | None
    reviewed_by_email: str | None
    reviewed_at: datetime | None


class HandlerClaim(BaseModel):
    """One claim as the handler sees it, with priority, recommendation and decision."""

    claim_id: str
    status: ClaimStatus
    enol_timestamp: datetime
    loss_datetime: datetime | None
    location: str | None
    area: str  # town, city or motorway, for grouping
    circumstances_text: str
    source: str
    policy_number: str
    cover_type: str
    customer_id: str
    customer_name: str | None  # None when the sample data has it redacted
    avatar_url: str | None
    vulnerable_customer: bool
    vehicle: str
    vehicle_drivable: bool
    vehicle_commercial_use: bool
    police_reported: bool
    tp_present: bool
    tp_insurer: str | None
    tp_represented: bool
    tp_number_of_vehicles: int
    tp_injury_indicated: bool
    injury_present: bool
    injury_details: str | None
    injury_medical_attention: bool
    damage_areas: list[str]
    estimated_repair_cost_gbp: Decimal | None
    attachments: list[AttachmentOut]
    ai_status: str  # "reading" attachments, "assessing", or "ready"
    priority_score: int
    priority_band: str
    priority_reasons: list[str]
    recommendation: Recommendation | None
    rules_liability: Liability
    uncertain: bool  # low confidence (e.g. attachments that conflict), or the AI and the rules disagree
    decision: Decision | None


class FreshSuggestion(BaseModel):
    """The claim after asking the AI again. refreshed=False: the AI was busy, the last suggestion is kept."""

    claim: HandlerClaim
    refreshed: bool


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    liability: Liability
    cause_code: str = Field(min_length=3, max_length=60)
    note: str | None = Field(default=None, max_length=1000)
    submit: bool = False  # False = save as draft ("in review"), True = final decision


class JarvisTurn(BaseModel):
    """One earlier message in the conversation, so follow-up questions make sense."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    role: Literal["handler", "jarvis"]
    text: str = Field(max_length=2500)


class JarvisQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    question: str = Field(min_length=2, max_length=500)
    history: list[JarvisTurn] = Field(default_factory=list, max_length=12)


class SpeakRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    text: str = Field(min_length=1, max_length=400)
    voice: str | None = Field(default=None, max_length=20)


class JarvisAnswer(BaseModel):
    answer: str
    spoken: str | None = None  # a one- or two-sentence version for reading aloud
    claim_ids: list[str]  # the claims the answer is based on, for the page to show
    interpreted_as: str | None  # a readable summary of the search that was run


class VoiceAnswer(BaseModel):
    """A spoken question: what was heard, and Jarvis's answer to it."""

    transcript: str
    answer: JarvisAnswer
