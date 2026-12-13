"""Rule-based parts of claim handling: cause codes, a simple liability classifier and priority.

These are deterministic and explainable. The AI recommendation (suggestions.py) is
checked against the rule classifier: if they disagree, the claim is marked uncertain.
"""

from dataclasses import dataclass
from decimal import Decimal

from app.models import Claim, Liability

# The cause codes from the problem statement, with the liability usually expected.
CAUSE_CODES: dict[str, str] = {
    "Rear-End Collision": "Vehicle strikes or is struck from behind. FAULT if ours struck, NONFAULT if ours was struck.",
    "Junction or Turning Collision": "Collision at a junction or during a turn. FAULT or SPLIT.",
    "Lane Change / Overtaking": "Collision during a lane change or overtaking. Often SPLIT.",
    "Side-Swipe Collision": "Sideways contact between moving vehicles. Often SPLIT.",
    "Parked or Stationary Vehicle Hit": "A parked or legally stopped vehicle was struck. Usually NONFAULT.",
    "Reversing Incident": "Collision while reversing. FAULT or SPLIT.",
    "Loss of Control (Weather / Speed)": "Driver lost control due to conditions. Typically FAULT.",
    "Multi-Vehicle Collision": "Three or more vehicles involved. Mixed, SPLIT common.",
    "Pedestrian or Cyclist Involved": "A vulnerable road user was hit. Often FAULT or SPLIT.",
    "Malicious Damage / Hit-and-Run": "Intentional damage or an unknown third party. Usually NONFAULT.",
}


@dataclass(frozen=True)
class RuleResult:
    cause_code: str
    liability: Liability
    confidence: float
    rationale: str


# Checked in order; the first matching group wins. Words are matched in lower case.
_RULES: list[tuple[tuple[str, ...], str, Liability, str]] = [
    (("parked", "while stationary at", "car was stationary when"),
     "Parked or Stationary Vehicle Hit", Liability.NONFAULT, "Our claimant's vehicle was parked or stopped."),
    (("vandal", "hit and run", "hit-and-run", "culprit", "unknown vehicle", "keyed", "deliberately"),
     "Malicious Damage / Hit-and-Run", Liability.NONFAULT, "Damage by an unknown or deliberate third party."),
    (("cyclist", "pedestrian", "bike", "walking"),
     "Pedestrian or Cyclist Involved", Liability.FAULT, "A vulnerable road user was involved."),
    (("multi-car", "multi car", "pile-up", "pile up", "shunt", "three cars", "several cars"),
     "Multi-Vehicle Collision", Liability.SPLIT, "Several vehicles were involved."),
    (("skid", "ice", "icy", "aquaplan", "lost control", "spun", "slipped"),
     "Loss of Control (Weather / Speed)", Liability.FAULT, "The driver lost control of the vehicle."),
    (("revers", "backing out", "backed into"),
     "Reversing Incident", Liability.FAULT, "Our claimant was reversing."),
    (("changing lanes", "changed lanes", "lane change", "overtak", "blind spot", "merging"),
     "Lane Change / Overtaking", Liability.SPLIT, "Contact during a lane change or overtake."),
    (("clipped", "side-swipe", "sideswipe", "parallel", "scraped along", "scratched the side", "side door",
      "right-side door", "left-side door", "side of my car", "while i was driving"),
     "Side-Swipe Collision", Liability.SPLIT, "Sideways contact between moving vehicles."),
    (("junction", "turning", "roundabout", "emerged", "pulled out"),
     "Junction or Turning Collision", Liability.SPLIT, "Collision at a junction or while turning."),
    (("struck my rear", "hit my rear", "into my rear", "into the back of me", "into the back of my",
      "the back of my car", "hit me from behind", "rear-ended me", "stationary in traffic", "behind hit",
      "car behind", "behind drove", "behind did not stop", "behind didn't stop"),
     "Rear-End Collision", Liability.NONFAULT, "Our claimant was struck from behind."),
    (("into the back of", "rear-ended", "hit the car in front", "ran into the back"),
     "Rear-End Collision", Liability.FAULT, "Our claimant struck the vehicle in front."),
]


def classify_by_rules(claim: Claim) -> RuleResult:
    """Best guess from keywords in the customer's description (plus vehicle count)."""
    text = (claim.circumstances_text or "").lower()
    for keywords, cause, liability, why in _RULES:
        if any(word in text for word in keywords):
            return RuleResult(cause, liability, 0.7, why)  # a clear keyword match
    if (claim.tp_number_of_vehicles or 0) >= 2:
        return RuleResult("Multi-Vehicle Collision", Liability.SPLIT, 0.45, "Several other vehicles were involved.")
    return RuleResult("Junction or Turning Collision", Liability.SPLIT, 0.3, "No clear pattern in the description.")


@dataclass(frozen=True)
class Priority:
    score: int  # 0-100
    band: str  # "High", "Medium" or "Low"
    reasons: list[str]


def _money(amount: Decimal) -> str:
    return f"£{amount:,.0f}"


def priority_for(claim: Claim, vulnerable_customer: bool, evidence_files: int = 0) -> Priority:
    """How urgently a claim needs a handler, with the reasons, from the brief's factors."""
    points: list[tuple[int, str]] = []
    if claim.injury_present:
        points.append((30, "Bodily injury reported"))
        if claim.injury_medical_attention:
            points.append((10, "Medical attention sought"))
    if claim.tp_injury_indicated:
        points.append((15, "Third party injury indicated"))
    if vulnerable_customer:
        points.append((25, "Vulnerable claimant"))

    cost = claim.estimated_repair_cost_gbp
    if cost is None:
        points.append((8, "Repair cost not yet known"))
    elif cost >= 15000:
        points.append((20, f"High value ({_money(cost)})"))
    elif cost >= 8000:
        points.append((12, f"Significant value ({_money(cost)})"))
    elif cost >= 3000:
        points.append((5, f"Moderate value ({_money(cost)})"))

    if not claim.vehicle_drivable:
        points.append((15, "Vehicle not drivable (hire and storage costs)"))
    if claim.tp_represented:
        points.append((15, "Third party has legal representation"))
    if (claim.tp_number_of_vehicles or 0) >= 2:
        points.append((8, "Several vehicles involved"))
    if claim.vehicle_commercial_use:
        points.append((5, "Commercial vehicle"))
    if not evidence_files:
        points.append((5, "No photos or evidence attached"))

    score = min(100, sum(p for p, _ in points))
    band = "High" if score >= 60 else "Medium" if score >= 30 else "Low"
    reasons = [why for _, why in sorted(points, key=lambda p: -p[0])]
    return Priority(score, band, reasons)
