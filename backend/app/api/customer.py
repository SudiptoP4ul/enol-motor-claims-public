"""Customer endpoints: profile, insured vehicles (one policy each), claims, and reporting a claim."""

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Path, Response, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import func
from sqlmodel import Session, select

from app.auth import require_role
from app.db import get_session
from app.models import Claim, ClaimFile, Customer, Policy, Profile, UserRole
from app.schemas import (
    ClaimCreate,
    ClaimReport,
    CustomerFile,
    ClaimSummary,
    CustomerDetails,
    CustomerProfileOut,
    PolicyOut,
    ProfileUpdate,
    VehicleDetails,
)
from app.services.suggestions import assess_claim_in_background
from app.services.files import MAX_FILE_BYTES, MAX_FILES, AttachmentRejected, clean_upload
from app.services.live import hub
from app.services.customers import (
    AlreadySetUp,
    ClaimLocked,
    ClaimNotFound,
    SetupRequired,
    VehicleLimitReached,
    VehicleNotFound,
    add_vehicle,
    complete_setup,
    customer_policies,
    is_set_up,
    submit_claim,
    update_profile,
    update_vehicle,
    own_claim,
    remove_vehicle,
    withdraw_claim,
)

def claim_summary(claim: Claim, attachments: int = 0) -> ClaimSummary:
    """The short version of a claim the customer sees in their list."""
    fields = claim.model_dump(include=set(ClaimSummary.model_fields) - {"vehicle", "attachments"})
    vehicle = " ".join(p for p in [claim.vehicle_make, claim.vehicle_model] if p)
    return ClaimSummary(**fields, vehicle=vehicle, attachments=attachments)


router = APIRouter(prefix="/api", tags=["customer"])
customer_only = require_role(UserRole.CUSTOMER)

# Turn the service's errors into HTTP answers; their messages are safe to show.
_ERROR_STATUS = {
    SetupRequired: status.HTTP_409_CONFLICT,
    AlreadySetUp: status.HTTP_409_CONFLICT,
    VehicleLimitReached: status.HTTP_409_CONFLICT,
    VehicleNotFound: status.HTTP_404_NOT_FOUND,
    ClaimNotFound: status.HTTP_404_NOT_FOUND,
    ClaimLocked: status.HTTP_409_CONFLICT,
}
_KNOWN_ERRORS = tuple(_ERROR_STATUS)


def _http_error(error: Exception) -> HTTPException:
    return HTTPException(_ERROR_STATUS[type(error)], str(error))


def _customer_profile(session: Session, profile: Profile) -> CustomerProfileOut:
    customer = session.get(Customer, profile.customer_id) if profile.customer_id else None
    policies = customer_policies(session, customer.customer_id) if customer else []
    return CustomerProfileOut(
        full_name=customer.full_name if customer else None,
        email=profile.email,
        avatar_url=profile.avatar_url,
        customer_id=profile.customer_id,
        member_since=profile.created_at,
        setup_complete=is_set_up(customer, policies),
        # Only vehicles that have been entered (older accounts may hold an empty policy).
        policies=[PolicyOut.model_validate(p, from_attributes=True) for p in policies if p.vehicle_make],
    )


# profile
@router.get("/my-profile", response_model=CustomerProfileOut)
def read_my_profile(customer: Profile = Depends(customer_only), session: Session = Depends(get_session)):
    return _customer_profile(session, customer)


@router.post("/my-profile/setup", response_model=CustomerProfileOut)
def set_up_my_profile(
    details: CustomerDetails,
    customer: Profile = Depends(customer_only),
    session: Session = Depends(get_session),
):
    """First visit: the customer's name and their first insured vehicle."""
    try:
        complete_setup(session, customer, details)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    return _customer_profile(session, customer)


@router.put("/my-profile", response_model=CustomerProfileOut)
def edit_my_profile(
    update: ProfileUpdate,
    customer: Profile = Depends(customer_only),
    session: Session = Depends(get_session),
):
    try:
        update_profile(session, customer, update)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    return _customer_profile(session, customer)


# vehicles
@router.post("/my-vehicles", response_model=CustomerProfileOut, status_code=status.HTTP_201_CREATED)
def add_my_vehicle(
    details: VehicleDetails,
    customer: Profile = Depends(customer_only),
    session: Session = Depends(get_session),
):
    """Add another insured vehicle (it gets its own policy)."""
    try:
        add_vehicle(session, customer, details)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    return _customer_profile(session, customer)


@router.put("/my-vehicles/{policy_number}", response_model=CustomerProfileOut)
def edit_my_vehicle(
    details: VehicleDetails,
    policy_number: str = Path(max_length=20),
    customer: Profile = Depends(customer_only),
    session: Session = Depends(get_session),
):
    try:
        update_vehicle(session, customer, policy_number, details)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    return _customer_profile(session, customer)


@router.delete("/my-vehicles/{policy_number}", response_model=CustomerProfileOut)
def remove_my_vehicle(
    policy_number: str = Path(max_length=20),
    customer: Profile = Depends(customer_only),
    session: Session = Depends(get_session),
):
    """Remove a vehicle that has no claims (the account keeps at least one)."""
    try:
        remove_vehicle(session, customer, policy_number)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    return _customer_profile(session, customer)


# claims
@router.get("/my-claims", response_model=list[ClaimSummary])
def list_my_claims(customer: Profile = Depends(customer_only), session: Session = Depends(get_session)):
    # A claim belongs to a customer through its policy.
    statement = (
        select(Claim)
        .join(Policy, Policy.policy_number == Claim.policy_number)
        .where(Policy.customer_id == customer.customer_id)
        .order_by(Claim.enol_timestamp.desc())
    )
    claims = session.exec(statement).all()
    counts = dict(session.exec(
        select(ClaimFile.claim_id, func.count()).where(ClaimFile.claim_id.in_([c.claim_id for c in claims]))
        .group_by(ClaimFile.claim_id)
    ).all()) if claims else {}
    return [claim_summary(c, counts.get(c.claim_id, 0)) for c in claims]


@router.post("/my-claims", response_model=ClaimSummary, status_code=status.HTTP_201_CREATED)
def report_claim(
    background: BackgroundTasks,
    claim: str = Form(..., description="The claim form, as JSON"),
    files: list[UploadFile] = File(default=[]),
    customer: Profile = Depends(customer_only),
    session: Session = Depends(get_session),
):
    """Report a claim, with up to 5 photos or documents, in one request."""
    try:
        form = ClaimCreate.model_validate_json(claim)
    except ValidationError as error:
        first = error.errors()[0]
        field = ".".join(str(part) for part in first["loc"]) or "form"
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Please check {field}: {first['msg']}") from None
    if len(files) > MAX_FILES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"You can attach up to {MAX_FILES} files.")
    try:
        # Read one byte more than allowed, so an oversized file is noticed without reading it all.
        cleaned = [clean_upload(f.filename, f.file.read(MAX_FILE_BYTES + 1)) for f in files]
    except AttachmentRejected as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
    try:
        saved = submit_claim(session, customer, form, cleaned)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    # Handlers see the new claim straight away; its AI recommendation follows shortly.
    hub.publish({"type": "claim.created", "claim_id": saved.claim_id})
    background.add_task(assess_claim_in_background, saved.claim_id)
    return claim_summary(saved, len(cleaned))


@router.get("/my-claims/{claim_id}", response_model=ClaimReport)
def view_my_claim(claim_id: str = Path(max_length=30), customer: Profile = Depends(customer_only),
                  session: Session = Depends(get_session)):
    """The full report the customer submitted (read-only)."""
    try:
        claim = own_claim(session, customer, claim_id)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    files = session.exec(
        select(ClaimFile.id, ClaimFile.file_name, ClaimFile.kind, ClaimFile.size_bytes)
        .where(ClaimFile.claim_id == claim_id, ClaimFile.data.is_not(None)).order_by(ClaimFile.id)
    ).all()
    return ClaimReport(
        **claim.model_dump(include=set(ClaimReport.model_fields) - {"vehicle", "attachments"}),
        vehicle=" ".join(str(p) for p in [claim.vehicle_year, claim.vehicle_make, claim.vehicle_model] if p),
        attachments=[CustomerFile(id=i, file_name=n, kind=k, size_bytes=b) for i, n, k, b in files],
    )


@router.get("/my-claims/{claim_id}/files/{file_id}")
def my_claim_file(claim_id: str = Path(max_length=30), file_id: int = Path(), customer: Profile = Depends(customer_only),
                  session: Session = Depends(get_session)):
    """One of the customer's own attachments."""
    try:
        own_claim(session, customer, claim_id)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    file = session.get(ClaimFile, file_id)
    if file is None or file.claim_id != claim_id or file.data is None or not file.content_type:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return Response(content=file.data, media_type=file.content_type, headers={
        "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    })


@router.delete("/my-claims/{claim_id}", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_my_claim(claim_id: str = Path(max_length=30), customer: Profile = Depends(customer_only),
                      session: Session = Depends(get_session)):
    """Withdraw a claim that hasn't been decided: it is removed, with its attachments."""
    try:
        withdraw_claim(session, customer, claim_id)
    except _KNOWN_ERRORS as error:
        raise _http_error(error) from None
    hub.publish({"type": "claim.withdrawn", "claim_id": claim_id})  # handler pages drop it at once
    return Response(status_code=status.HTTP_204_NO_CONTENT)
