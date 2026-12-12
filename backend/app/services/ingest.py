"""Turn one raw ENOL record (as found in enol_claims.json) into database rows.

Used by the seed script today, and by the live claim feed later, so both
paths store claims in exactly the same way.
"""

from datetime import datetime
from decimal import Decimal
from typing import Any

from app.models import Claim, ClaimFile, Customer, Policy


def _parse_time(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


def rows_from_enol_record(record: dict[str, Any]) -> tuple[Customer, Policy, Claim, list[ClaimFile]]:
    policy = record["policy"]
    customer = record["customer"]
    incident = record["incident"]
    vehicle = record["vehicle"]
    third_party = record["third_party"]
    injury = record["bodily_injury"]
    damage = record["damage"]
    metadata = record.get("metadata", {})

    repair_cost = damage.get("estimated_repair_cost_gbp")

    customer_row = Customer(
        customer_id=customer["customer_id"],
        full_name=customer.get("name"),
        vulnerability_flag=bool(customer.get("vulnerability_flag")),
    )
    policy_row = Policy(
        policy_number=policy["policy_number"],
        customer_id=customer["customer_id"],
        cover_type=policy["cover_type"],
        vehicle_make=vehicle.get("make"),
        vehicle_model=vehicle.get("model"),
        vehicle_year=vehicle.get("year"),
        vehicle_commercial_use=bool(vehicle.get("commercial_use")),
    )
    claim_row = Claim(
        claim_id=record["claim_id"],
        policy_number=policy["policy_number"],
        enol_timestamp=_parse_time(record["enol_timestamp"]),
        loss_datetime=_parse_time(incident.get("loss_datetime")),
        location=incident.get("location"),
        circumstances_text=incident["circumstances_text"],
        police_reported=bool(incident.get("police_reported")),
        vehicle_make=vehicle.get("make"),
        vehicle_model=vehicle.get("model"),
        vehicle_year=vehicle.get("year"),
        vehicle_commercial_use=bool(vehicle.get("commercial_use")),
        vehicle_drivable=bool(vehicle.get("drivable", True)),
        tp_present=bool(third_party.get("present")),
        tp_represented=bool(third_party.get("represented")),
        tp_insurer=third_party.get("insurer"),
        tp_number_of_vehicles=third_party.get("number_of_vehicles") or 0,
        tp_injury_indicated=bool(third_party.get("injury_indicated")),
        injury_present=bool(injury.get("present")),
        injury_details=injury.get("details") or None,
        injury_medical_attention=bool(injury.get("medical_attention_sought")),
        damage_areas=list(damage.get("areas") or []),
        estimated_repair_cost_gbp=Decimal(str(repair_cost)) if repair_cost is not None else None,
        source=metadata.get("source", "online_enol"),
    )
    # ENOL records list their attachments (e.g. a "Damage evidence" photo) without the files.
    listed_files = [
        ClaimFile(claim_id=record["claim_id"], file_name=a.get("description") or "Attachment",
                  kind="image" if a.get("type") == "photo" else "document")
        for a in record.get("attachments") or []
    ]
    return customer_row, policy_row, claim_row, listed_files
