"""The handler's view of claims: claim + policy + customer + recommendation + decision.

Used by the handler page and by Jarvis, so both always see the same thing.
"""

from collections import defaultdict

from sqlmodel import Session, select

from app.models import Claim, ClaimAssessment, ClaimFile, Customer, Policy, Profile
from app.schemas import AttachmentOut, Decision, HandlerClaim, Recommendation
from app.services.rules import classify_by_rules, priority_for
from app.services.places import area_of

# Below this confidence, a recommendation is shown as uncertain.
UNCERTAIN_BELOW = 0.65
RULES_CLEAR_MATCH = 0.7  # the rules' confidence when a keyword clearly matched

_PLACEHOLDER_NAMES = {"", "redacted"}


def _recommendation(a: ClaimAssessment | None) -> Recommendation | None:
    if a is None or a.ai_liability is None:
        return None
    return Recommendation(
        liability=a.ai_liability, cause_code=a.ai_cause_code or "", confidence=float(a.ai_confidence or 0),
        rationale=a.ai_rationale, source="llm" if a.ai_model else "rules", assessed_at=a.ai_assessed_at,
    )


def _decision(a: ClaimAssessment | None) -> Decision | None:
    if a is None or a.final_liability is None:
        return None
    return Decision(
        liability=a.final_liability, cause_code=a.final_cause_code or "", note=a.final_note,
        reviewed_by_email=a.reviewed_by_email, reviewed_at=a.reviewed_at,
    )


def _ai_status(recommendation: Recommendation | None, files: list[AttachmentOut]) -> str:
    if any(f.available and not f.read for f in files):
        return "reading"
    return "ready" if recommendation else "assessing"


def to_handler_claim(claim: Claim, policy: Policy, customer: Customer, assessment: ClaimAssessment | None,
                     avatar_url: str | None, files: list[AttachmentOut] | None = None) -> HandlerClaim:
    files = files or []
    priority = priority_for(claim, customer.vulnerability_flag, evidence_files=len(files))
    rules = classify_by_rules(claim)
    recommendation = _recommendation(assessment)
    # The rule check only counts as a disagreement when it matched clear keywords.
    rules_disagree = rules.confidence >= RULES_CLEAR_MATCH and recommendation is not None \
        and recommendation.liability != rules.liability
    uncertain = bool(recommendation and (
        recommendation.confidence < UNCERTAIN_BELOW or rules_disagree
    ))
    name = (customer.full_name or "").strip()
    return HandlerClaim(
        claim_id=claim.claim_id,
        status=claim.status,
        enol_timestamp=claim.enol_timestamp,
        loss_datetime=claim.loss_datetime,
        location=claim.location,
        area=area_of(claim.location),
        circumstances_text=claim.circumstances_text,
        source=claim.source,
        policy_number=policy.policy_number,
        cover_type=policy.cover_type,
        customer_id=customer.customer_id,
        customer_name=None if name.lower() in _PLACEHOLDER_NAMES else name,
        avatar_url=avatar_url,
        vulnerable_customer=customer.vulnerability_flag,
        vehicle=" ".join(str(p) for p in [claim.vehicle_year, claim.vehicle_make, claim.vehicle_model] if p),
        vehicle_drivable=claim.vehicle_drivable,
        vehicle_commercial_use=claim.vehicle_commercial_use,
        police_reported=claim.police_reported,
        tp_present=claim.tp_present,
        tp_insurer=claim.tp_insurer,
        tp_represented=claim.tp_represented,
        tp_number_of_vehicles=claim.tp_number_of_vehicles,
        tp_injury_indicated=claim.tp_injury_indicated,
        injury_present=claim.injury_present,
        injury_details=claim.injury_details,
        injury_medical_attention=claim.injury_medical_attention,
        damage_areas=claim.damage_areas,
        estimated_repair_cost_gbp=claim.estimated_repair_cost_gbp,
        attachments=files,
        ai_status=_ai_status(recommendation, files),
        priority_score=priority.score,
        priority_band=priority.band,
        priority_reasons=priority.reasons,
        recommendation=recommendation,
        rules_liability=rules.liability,
        uncertain=uncertain,
        decision=_decision(assessment),
    )


def _query(session: Session, claim_id: str | None = None):
    statement = (
        select(Claim, Policy, Customer, ClaimAssessment, Profile.avatar_url)
        .join(Policy, Policy.policy_number == Claim.policy_number)
        .join(Customer, Customer.customer_id == Policy.customer_id)
        .join(ClaimAssessment, ClaimAssessment.claim_id == Claim.claim_id, isouter=True)
        .join(Profile, Profile.account_id == Customer.customer_id, isouter=True)
    )
    if claim_id is not None:
        statement = statement.where(Claim.claim_id == claim_id)
    return session.exec(statement).all()


def _files_by_claim(session: Session, claim_id: str | None = None) -> dict[str, list[AttachmentOut]]:
    """Each claim's attachments, without the file contents (those are fetched one at a time)."""
    statement = select(ClaimFile.id, ClaimFile.claim_id, ClaimFile.file_name, ClaimFile.kind, ClaimFile.content_type,
                       ClaimFile.size_bytes, ClaimFile.ai_text).order_by(ClaimFile.id)
    if claim_id is not None:
        statement = statement.where(ClaimFile.claim_id == claim_id)
    grouped: dict[str, list[AttachmentOut]] = defaultdict(list)
    for file_id, owner, name, kind, content_type, size, ai_text in session.exec(statement).all():
        available = content_type is not None
        grouped[owner].append(AttachmentOut(
            id=file_id, file_name=name, kind=kind, content_type=content_type, size_bytes=size, available=available,
            read=bool(available and ai_text), ai_note=(ai_text or None) and ai_text[:600],
        ))
    return grouped


def all_handler_claims(session: Session) -> list[HandlerClaim]:
    """Every claim, highest priority first (newest first within the same score)."""
    files = _files_by_claim(session)
    claims = [to_handler_claim(*row, files.get(row[0].claim_id)) for row in _query(session)]
    claims.sort(key=lambda c: (-c.priority_score, -c.enol_timestamp.timestamp()))
    return claims


def one_handler_claim(session: Session, claim_id: str) -> HandlerClaim | None:
    rows = _query(session, claim_id)
    return to_handler_claim(*rows[0], _files_by_claim(session, claim_id).get(claim_id)) if rows else None
