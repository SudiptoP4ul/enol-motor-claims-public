from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.models import Customer, Policy
from app.schemas import ClaimCreate, CustomerDetails, ProfileUpdate, VehicleDetails
from app.services.customers import build_enol_record
from app.services.ingest import rows_from_enol_record

VALID_FORM = {
    "policy_number": "POL-TEST",
    "loss_datetime": "2026-03-23T07:51:00Z",
    "location": "A47, Norwich",
    "circumstances_text": "I was stationary in traffic when a car struck my rear bumper.",
    "vehicle_drivable": False,
    "tp_present": True,
    "tp_insurer": "AXA",
    "tp_number_of_vehicles": 1,
    "damage_areas": ["rear bumper", "rear bumper", " boot lid "],
    "estimated_repair_cost_gbp": "1250.50",
}

VALID_DETAILS = {
    "full_name": "Georgia Williams",
    "cover_type": "Comprehensive",
    "vehicle_make": "Vauxhall",
    "vehicle_model": "Corsa",
    "vehicle_year": 2025,
}


def make_form(**changes) -> ClaimCreate:
    return ClaimCreate(**{**VALID_FORM, **changes})


def make_details(**changes) -> CustomerDetails:
    return CustomerDetails(**{**VALID_DETAILS, **changes})


# customer set-up / edit details
def test_valid_details_are_accepted():
    assert make_details().vehicle_model == "Corsa"


def test_cover_type_must_be_one_from_the_enol_data():
    with pytest.raises(ValidationError):
        make_details(cover_type="Gold Plus")


@pytest.mark.parametrize("missing", ["full_name", "cover_type", "vehicle_make", "vehicle_model", "vehicle_year"])
def test_details_must_be_entered_not_guessed(missing):
    data = {k: v for k, v in VALID_DETAILS.items() if k != missing}
    with pytest.raises(ValidationError):
        CustomerDetails(**data)


def test_future_vehicle_year_is_rejected():
    with pytest.raises(ValidationError):
        make_details(vehicle_year=datetime.now(timezone.utc).year + 5)


# multiple vehicles
def test_a_vehicle_needs_its_own_cover_and_details():
    vehicle = VehicleDetails(**{k: v for k, v in VALID_DETAILS.items() if k != "full_name"})
    assert vehicle.cover_type == "Comprehensive"


def test_adding_a_vehicle_does_not_accept_profile_fields():
    with pytest.raises(ValidationError):
        VehicleDetails(**VALID_DETAILS)  # full_name belongs to the profile, not a vehicle


def test_editing_the_profile_cannot_change_vehicles():
    with pytest.raises(ValidationError):
        ProfileUpdate(full_name="Georgia Williams", vehicle_make="Ford")


def test_claim_must_say_which_vehicle_it_is_for():
    with pytest.raises(ValidationError):
        ClaimCreate(**{k: v for k, v in VALID_FORM.items() if k != "policy_number"})


# claim form validation
def test_claim_form_does_not_ask_for_the_vehicle_again():
    with pytest.raises(ValidationError):
        make_form(vehicle_make="Ford")  # the vehicle comes from the customer's policy


def test_damage_areas_are_cleaned_and_deduplicated():
    assert make_form().damage_areas == ["rear bumper", "boot lid"]


def test_future_accident_date_is_rejected():
    tomorrow = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    with pytest.raises(ValidationError):
        make_form(loss_datetime=tomorrow)


def test_unknown_fields_are_rejected():
    with pytest.raises(ValidationError):
        make_form(status="decided")  # a customer must not be able to set the claim status


def test_too_short_description_is_rejected():
    with pytest.raises(ValidationError):
        make_form(circumstances_text="crash")


# form + policy -> ENOL record -> database row
def build_claim(form: ClaimCreate, vulnerable: bool = False):
    customer = Customer(customer_id="CUST-TEST", full_name="Test Person", vulnerability_flag=vulnerable)
    policy = Policy(policy_number="POL-TEST", customer_id="CUST-TEST", cover_type="Comprehensive",
                    vehicle_make="Vauxhall", vehicle_model="Corsa", vehicle_year=2025, vehicle_commercial_use=True)
    record = build_enol_record(
        form, claim_id="CLM-2026-000051", customer=customer, policy=policy,
        submitted_at=datetime(2026, 3, 23, 8, 0, tzinfo=timezone.utc),
    )
    return record, rows_from_enol_record(record)[2]


def test_customer_claim_is_stored_like_any_enol_claim():
    record, claim = build_claim(make_form())

    assert record["metadata"]["source"] == "customer_portal"
    assert claim.claim_id == "CLM-2026-000051"
    assert claim.policy_number == "POL-TEST"
    assert record["customer"]["customer_id"] == "CUST-TEST"  # kept in the original ENOL record
    assert claim.tp_insurer == "AXA"
    assert claim.estimated_repair_cost_gbp == Decimal("1250.5")
    # Same top-level shape as every record in data/enol_claims.json
    assert set(record) == {"claim_id", "enol_timestamp", "policy", "customer", "incident", "vehicle",
                           "third_party", "bodily_injury", "damage", "attachments", "metadata"}


def test_claim_uses_the_insured_vehicle_from_the_policy():
    _, claim = build_claim(make_form())
    assert (claim.vehicle_make, claim.vehicle_model, claim.vehicle_year) == ("Vauxhall", "Corsa", 2025)
    assert claim.vehicle_commercial_use is True
    assert claim.vehicle_drivable is False  # this one comes from the claim form


def test_vulnerable_customer_is_flagged_on_the_claim():
    record, _ = build_claim(make_form(), vulnerable=True)
    assert record["customer"]["vulnerability_flag"] is True


def test_third_party_details_are_dropped_when_no_third_party():
    _, claim = build_claim(make_form(tp_present=False, tp_represented=True))
    assert claim.tp_insurer is None
    assert claim.tp_represented is False
    assert claim.tp_number_of_vehicles == 0


def test_injury_details_are_dropped_when_no_injury():
    _, claim = build_claim(make_form(injury_present=False, injury_details="should not be kept"))
    assert claim.injury_details is None


def test_cover_type_options_are_exactly_those_in_the_enol_data():
    """The cover choices must match data/enol_claims.json: no more, no fewer."""
    import json
    from pathlib import Path
    from typing import get_args

    from app.schemas import CoverType

    data_file = Path(__file__).resolve().parents[2] / "data" / "enol_claims.json"
    if not data_file.exists():
        pytest.skip("needs data/enol_claims.json (Aviva's sample data)")
    records = json.loads(data_file.read_text())
    assert set(get_args(CoverType)) == {r["policy"]["cover_type"] for r in records}
