"""Loads the sample ENOL claims into the database. Safe to run again.

    python dev.py seed
"""

import json
import sys
from pathlib import Path

from sqlmodel import Session

from app.db import get_engine
from app.models import AuditEvent, Claim
from app.services.ingest import rows_from_enol_record

DEFAULT_FILE = Path(__file__).resolve().parents[2] / "data" / "enol_claims.json"


def seed(json_path: Path) -> None:
    records = json.loads(json_path.read_text(encoding="utf-8"))
    created = updated = 0

    with Session(get_engine()) as session:
        for record in records:
            customer, policy, claim, listed_files = rows_from_enol_record(record)
            is_new = session.get(Claim, claim.claim_id) is None

            # merge() = insert if missing, update if present. Order matters for foreign keys.
            session.merge(customer)
            session.merge(policy)
            session.flush()
            session.merge(claim)

            if is_new:
                created += 1
                session.flush()
                session.add_all(listed_files)
                session.add(
                    AuditEvent(
                        action="claim.ingested",
                        entity_type="claim",
                        entity_id=claim.claim_id,
                        details={"source": "seed",
                                 "ingestion_event_id": record.get("metadata", {}).get("ingestion_event_id")},
                    )
                )
            else:
                updated += 1

        session.commit()

    print(f"Done: {created} claims created, {updated} updated (from {json_path.name}).")


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_FILE
    if not path.exists():
        sys.exit(f"{path} not found. The sample claims are Aviva's and not published: put the file there first.")
    seed(path)
