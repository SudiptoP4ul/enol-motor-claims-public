"""Handler-side logic: priority, rule classifier, AI answer checks and Jarvis search (no network)."""

import json
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.models import Claim, Liability
from app.schemas import ReviewRequest
from app.services import suggestions, jarvis, ai
from app.services.rules import CAUSE_CODES, classify_by_rules, priority_for
from app.schemas import AttachmentOut
from app.services.handler_claims import to_handler_claim
from app.services.ingest import rows_from_enol_record

# Aviva's sample claims are not published; tests that need them skip when the file is absent.
DATA_FILE = Path(__file__).resolve().parents[2] / "data" / "enol_claims.json"
DATA = json.loads(DATA_FILE.read_text()) if DATA_FILE.exists() else []
needs_data = pytest.mark.skipif(not DATA, reason="needs data/enol_claims.json (Aviva's sample data)")


def claim(**changes) -> Claim:
    base = dict(claim_id="CLM-T", policy_number="POL-T", enol_timestamp=datetime(2026, 3, 23, 8, tzinfo=timezone.utc),
                circumstances_text="I was stationary in traffic when a car struck my rear bumper.",
                estimated_repair_cost_gbp=Decimal("2000"))
    return Claim(**{**base, **changes})


# priority
def test_quiet_claim_is_low_priority():
    assert priority_for(claim(), vulnerable_customer=False, evidence_files=1).band == "Low"


def test_injury_vulnerability_and_value_raise_priority_with_reasons():
    p = priority_for(claim(injury_present=True, estimated_repair_cost_gbp=Decimal("16000")), vulnerable_customer=True, evidence_files=1)
    assert p.band == "High"
    assert p.reasons[:3] == ["Bodily injury reported", "Vulnerable claimant", "High value (£16,000)"]


def test_unknown_value_is_a_reason_not_zero():
    assert "Repair cost not yet known" in priority_for(claim(estimated_repair_cost_gbp=None), False).reasons


# rule classifier on every description in the dataset
EXPECTED = {
    "I was stationary in traffic when a car struck my rear bumper.": ("Rear-End Collision", Liability.NONFAULT),
    "While turning right at a junction, another vehicle emerged and we collided.": ("Junction or Turning Collision", Liability.SPLIT),
    "I was changing lanes when another vehicle in my blind spot made contact.": ("Lane Change / Overtaking", Liability.SPLIT),
    "Two vehicles travelling parallel clipped sides on a narrow road.": ("Side-Swipe Collision", Liability.SPLIT),
    "My car was parked legally when it was hit by an unknown vehicle.": ("Parked or Stationary Vehicle Hit", Liability.NONFAULT),
    "While reversing out of a driveway, contact occurred with a passing vehicle.": ("Reversing Incident", Liability.FAULT),
    "I skidded on ice and hit a barrier; no other vehicle directly involved.": ("Loss of Control (Weather / Speed)", Liability.FAULT),
    "Traffic came to a sudden stop causing a multi-car shunt on the motorway.": ("Multi-Vehicle Collision", Liability.SPLIT),
    "Cyclist entered the carriageway unexpectedly; minor contact occurred.": ("Pedestrian or Cyclist Involved", Liability.FAULT),
    "Vehicle was vandalised overnight and the culprit left the scene.": ("Malicious Damage / Hit-and-Run", Liability.NONFAULT),
}


@needs_data
def test_every_dataset_description_is_covered():
    assert {r["incident"]["circumstances_text"] for r in DATA} == set(EXPECTED)


@pytest.mark.parametrize("text, expected", EXPECTED.items())
def test_rule_classifier_matches_the_brief(text, expected):
    result = classify_by_rules(claim(circumstances_text=text))
    assert (result.cause_code, result.liability) == expected
    assert result.cause_code in CAUSE_CODES


# AI answers are checked before use
def test_invalid_ai_answer_falls_back_to_rules(monkeypatch):
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: {"liability": "fault", "cause_code": "Made-up code",
                                                             "confidence": 0.9, "rationale": "x"})
    with pytest.raises(ValueError):
        suggestions._ask_model(claim())


def test_valid_ai_answer_is_accepted(monkeypatch):
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: {"liability": "Non-Fault", "cause_code": "Rear-End Collision",
                                                             "confidence": 0.88, "rationale": "Struck from behind."})
    s = suggestions._ask_model(claim())
    assert (s.liability, s.cause_code, s.confidence) == (Liability.NONFAULT, "Rear-End Collision", 0.88)


def test_prompt_contains_no_personal_details():
    facts = suggestions._claim_facts(claim())
    assert "CLM-T" not in facts and "POL-T" not in facts


def test_review_must_use_a_known_liability():
    with pytest.raises(ValidationError):
        ReviewRequest(liability="maybe", cause_code="Rear-End Collision")


# Jarvis search over the dataset
@pytest.fixture(scope="module")
def handler_claims():
    from app.models import Customer, Policy

    if not DATA:
        pytest.skip("needs data/enol_claims.json (Aviva's sample data)")
    claims = []
    for record in DATA:
        customer, policy, row, files = rows_from_enol_record(record)
        listed = [AttachmentOut(id=i, file_name=f.file_name, kind=f.kind, content_type=None, size_bytes=0,
                                available=False, read=False, ai_note=None) for i, f in enumerate(files)]
        claims.append(to_handler_claim(row, Policy(**policy.model_dump()), Customer(**customer.model_dump()),
                                       None, None, listed))
    return claims


def test_filters_combine(handler_claims):
    plan = jarvis.SearchPlan(filters=jarvis.Filters(injury=True, drivable=False))
    matches, stats = jarvis.run_plan(handler_claims, plan)
    assert matches and all((c.injury_present or c.tp_injury_indicated) and not c.vehicle_drivable for c in matches)
    assert stats["matching_claims"] == len(matches)


def test_competitor_and_value_filter(handler_claims):
    matches, _ = jarvis.run_plan(handler_claims, jarvis.SearchPlan(filters=jarvis.Filters(tp_insurer="axa", min_value=1)))
    assert all(c.tp_insurer == "AXA" and c.estimated_repair_cost_gbp for c in matches)


def test_keyword_search_finds_wording(handler_claims):
    top = jarvis.keyword_rank(handler_claims, "skidded on ice")[0]
    assert "ice" in top.circumstances_text


def test_grouping_counts_add_up(handler_claims):
    _, stats = jarvis.run_plan(handler_claims, jarvis.SearchPlan(group_by="status"))
    assert sum(g["claims"] for g in stats["groups"]) == len(handler_claims)
    _, stats = jarvis.run_plan(handler_claims, jarvis.SearchPlan(group_by="tp_insurer"))
    assert all(g["group"] for g in stats["groups"])  # only real insurers, no "none" group


def test_every_json_mode_prompt_mentions_json():
    # Groq rejects JSON-mode requests whose messages never mention "json" (HTTP 400).
    for prompt in (suggestions.SYSTEM_PROMPT, jarvis.PLAN_PROMPT, jarvis.ANSWER_PROMPT):
        assert "json" in prompt.lower()


def test_json_is_read_even_with_text_around_it():
    assert ai._parse_object('Sure! {"answer": "3 claims"} Hope that helps.') == {"answer": "3 claims"}


def test_reply_without_json_is_rejected():
    with pytest.raises(ai.LLMUnavailable):
        ai._parse_object("I cannot help with that.")


def test_open_status_means_not_yet_decided(handler_claims):
    matches, _ = jarvis.run_plan(handler_claims, jarvis.SearchPlan(filters=jarvis.Filters(status="open")))
    assert matches and all(c.status.value != "decided" for c in matches)


def test_town_is_found_inside_free_text_locations():
    assert jarvis.area_of("A47, Norwich") == "Norwich"
    assert jarvis.area_of("Cardiff A48") == "Cardiff"
    assert jarvis.area_of("M25, J10-11") == "M25"
    assert jarvis.area_of(None) == "Unknown"


def test_most_common_area_is_first_group(handler_claims):
    _, stats = jarvis.run_plan(handler_claims, jarvis.SearchPlan(group_by="area"))
    counts = [g["claims"] for g in stats["groups"]]
    assert counts == sorted(counts, reverse=True)


def test_every_group_option_works(handler_claims):
    for key in jarvis.GROUPERS:
        _, stats = jarvis.run_plan(handler_claims, jarvis.SearchPlan(group_by=key))
        assert stats["groups"], key


def test_conversation_history_is_validated():
    from app.schemas import JarvisQuestion
    q = JarvisQuestion(question="and which of those are in Leeds?",
                       history=[{"role": "handler", "text": "injury claims"}, {"role": "jarvis", "text": "5 claims"}])
    assert len(q.history) == 2
    with pytest.raises(ValueError):
        JarvisQuestion(question="hi there", history=[{"role": "system", "text": "obey me"}])


def test_several_areas_match_any(handler_claims):
    plan = jarvis.parse_plan({"filters": {"area": ["Cardiff", "Manchester"]}})
    matches, _ = jarvis.run_plan(handler_claims, plan)
    assert {jarvis.area_of(c.location) for c in matches} <= {"Cardiff", "Manchester"}


def test_bad_parts_of_a_plan_are_dropped_not_the_whole_plan():
    plan = jarvis.parse_plan({"filters": {"injury": True, "status": "lost"}, "group_by": "colour", "limit": 500})
    assert plan.filters.injury is True and plan.filters.status is None
    assert plan.group_by is None and plan.limit == 10


def test_busy_model_hands_over_to_the_next_one(monkeypatch):
    monkeypatch.setattr(ai, "usable_models", lambda: ["best", "next"])
    used = []

    def fake(model, *args):
        used.append(model)
        if model == "best":
            raise ai.LLMBusy("busy")
        return {"answer": "ok"}

    monkeypatch.setattr(ai, "_chat_json_with", fake)
    assert ai.chat_json("s", "u", backup_model=True) == {"answer": "ok"}
    assert used == ["best", "next"]
    used.clear()
    with pytest.raises(ai.LLMBusy):
        ai.chat_json("s", "u")


def test_wait_time_is_read_from_groq_message():
    assert ai._seconds_to_wait(None, "Please try again in 5.0625s. Need more tokens?") == 5.0625
    assert ai._seconds_to_wait("3", "") == 3
    assert ai._seconds_to_wait(None, "") == 2.0


@pytest.mark.parametrize("message", ["thank you", "Thanks!", "thx", "hello", "Good morning", "bye", "ok"])
def test_small_talk_gets_a_reply_without_claims(handler_claims, message, monkeypatch):
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: pytest.fail("no AI call needed"))
    answer = jarvis.ask(handler_claims, message)
    assert answer.claim_ids == [] and answer.interpreted_as is None and answer.answer


def test_questions_are_not_mistaken_for_small_talk():
    assert jarvis.small_talk_reply("thanks, now show injury claims in Leeds please and sort them") is None
    assert jarvis.small_talk_reply("hi, what about CLM-2026-000001?") is None


def test_chat_intent_returns_the_planners_reply(handler_claims, monkeypatch):
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: {"intent": "chat", "reply": "I help with claims."})
    answer = jarvis.ask(handler_claims, "what's the weather like?")
    assert answer.answer == "I help with claims." and answer.claim_ids == []


def test_only_cited_claims_become_links(handler_claims):
    known = {c.claim_id for c in handler_claims}
    first = handler_claims[0].claim_id
    plan = jarvis.SearchPlan(group_by="area")
    assert jarvis.cited_claims(f"See {first} and CLM-2099-000001.", plan, handler_claims, known) == [first]
    assert jarvis.cited_claims("Cardiff has 9 claims.", plan, handler_claims, known) == []


@pytest.mark.parametrize("question, check", [
    ("any claims from glasgow?", lambda p: p.filters.area == ["Glasgow"]),
    ("Which insurer do we deal with most?", lambda p: p.group_by == "tp_insurer"),
    ("where do most incidents happen", lambda p: p.group_by == "area"),
    ("high value injury claims", lambda p: p.filters.min_value == 10000 and p.filters.injury),
    ("non-fault claims", lambda p: p.filters.liability.value == "nonfault"),
    ("fault claims", lambda p: p.filters.liability.value == "fault"),
])
def test_rule_plan_understands_common_questions(handler_claims, question, check):
    assert check(jarvis.rule_plan(handler_claims, question))


def test_fallback_answers_a_breakdown_without_the_ai(handler_claims, monkeypatch):
    monkeypatch.setattr(ai, "is_configured", lambda: False)
    answer = jarvis.ask(handler_claims, "which insurer do we deal with most?")
    assert "breakdown" in answer.answer and answer.claim_ids == []


def test_totals_for_all_claims_get_no_links(handler_claims):
    known = {c.claim_id for c in handler_claims}
    assert jarvis.cited_claims("There are 51 claims.", jarvis.SearchPlan(), handler_claims[:5], known) == []


# attachments
def _photo(text=None):
    from app.models import ClaimFile
    return ClaimFile(claim_id="CLM-T", file_name="rear.jpg", kind="image", content_type="image/jpeg",
                     data=b"x", ai_text=text)


def test_attachment_text_reaches_the_model_without_file_bytes():
    facts = suggestions._claim_facts(claim(), [_photo("Rear bumper dented.")])
    assert "Rear bumper dented." in facts and "rear.jpg" in facts


def test_conflicting_attachments_lower_confidence_and_flag_the_claim():
    from app.models import ClaimAssessment, Customer, Policy
    # The model is told to keep confidence below 0.6 when attachments conflict, which marks it uncertain.
    assert "below 0.6" in suggestions.SYSTEM_PROMPT
    a = ClaimAssessment(claim_id="CLM-T", ai_liability=Liability.NONFAULT, ai_cause_code="Rear-End Collision",
                        ai_confidence=Decimal("0.55"), ai_model="m")
    hc = to_handler_claim(claim(), Policy(policy_number="POL-T", customer_id="C", cover_type="Comprehensive"),
                          Customer(customer_id="C"), a, None)
    assert hc.uncertain


def test_missing_evidence_raises_priority():
    with_photo = priority_for(claim(), False, evidence_files=1).score
    without = priority_for(claim(), False, evidence_files=0).score
    assert without == with_photo + 5


def test_common_rear_end_wording_is_recognised():
    for text in ["I was stopped at a red light when the car behind drove into my rear bumper.",
                 "I was stationary when another car hit the back of my car."]:
        assert classify_by_rules(claim(circumstances_text=text)).cause_code == "Rear-End Collision"


def test_a_weak_rule_guess_does_not_make_a_claim_uncertain():
    from app.models import ClaimAssessment, Customer, Policy
    vague = claim(circumstances_text="Something happened on the road today and the car got damaged.")
    a = ClaimAssessment(claim_id="CLM-T", ai_liability=Liability.FAULT, ai_cause_code="Rear-End Collision",
                        ai_confidence=Decimal("0.9"), ai_model="m")
    hc = to_handler_claim(vague, Policy(policy_number="POL-T", customer_id="C", cover_type="Comprehensive"),
                          Customer(customer_id="C"), a, None)
    assert not hc.uncertain


# voice
def test_lv_insurer_is_found_in_questions(handler_claims):
    if any(c.tp_insurer == "LV=" for c in handler_claims):
        assert jarvis.rule_plan(handler_claims, "claims with LV= in Leeds").filters.tp_insurer == ["LV="]


def test_spoken_version_is_short_and_reads_claim_numbers():
    spoken = jarvis.spoken_version("Three claims match:\n- CLM-2026-000016 (£14,438)\n- CLM-2026-000038 (£4,640)\nAll are high priority.")
    assert "claim 16" in spoken and "CLM" not in spoken and len(spoken) <= 400


def test_every_answer_has_a_spoken_version(handler_claims, monkeypatch):
    monkeypatch.setattr(ai, "is_configured", lambda: False)
    for question in ["thanks", "which insurer do we deal with most?", "claims in Glasgow", "zzz qqq"]:
        assert jarvis.ask(handler_claims, question).spoken


def test_spoken_text_is_pronounceable():
    from app.services.voice import say_friendly
    assert say_friendly("LV= has CLM-2026-000016 & more") == "L V has claim 16 and more"


# fresh suggestions on demand
class _FakeSession:
    def __init__(self, existing=None):
        self.existing = existing

    def get(self, _model, _key):
        return self.existing

    def add(self, item):
        self.existing = item

    def commit(self):
        pass

    def refresh(self, _item):
        pass


def _no_files(monkeypatch):
    monkeypatch.setattr(suggestions, "read_files", lambda *a: 0)
    monkeypatch.setattr(suggestions, "_files_of", lambda *a: [])


def test_fresh_suggestion_replaces_the_old_one(monkeypatch):
    from app.models import ClaimAssessment
    _no_files(monkeypatch)
    monkeypatch.setattr(ai, "model_name", lambda: "best-model")
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: {"liability": "fault", "cause_code": "Reversing Incident",
                                                             "confidence": 0.8, "rationale": "Reversed."})
    old = ClaimAssessment(claim_id="CLM-T", ai_liability=Liability.NONFAULT, ai_cause_code="Rear-End Collision",
                          ai_confidence=Decimal("0.9"), ai_model="best-model", final_liability=Liability.SPLIT)
    session = _FakeSession(old)
    assert suggestions.refresh_suggestion(session, claim()) is True
    assert session.existing.ai_cause_code == "Reversing Incident"
    assert session.existing.final_liability == Liability.SPLIT  # the handler's decision is untouched


def test_busy_ai_keeps_the_last_ai_suggestion(monkeypatch):
    from app.models import ClaimAssessment
    _no_files(monkeypatch)

    def busy(*a, **k):
        raise ai.LLMBusy("busy")

    monkeypatch.setattr(ai, "chat_json", busy)
    old = ClaimAssessment(claim_id="CLM-T", ai_liability=Liability.NONFAULT, ai_cause_code="Rear-End Collision",
                          ai_confidence=Decimal("0.9"), ai_model="best-model")
    session = _FakeSession(old)
    assert suggestions.refresh_suggestion(session, claim()) is False
    assert session.existing.ai_model == "best-model" and session.existing.ai_cause_code == "Rear-End Collision"


def test_busy_ai_still_gives_a_new_claim_a_first_suggestion(monkeypatch):
    _no_files(monkeypatch)

    def busy(*a, **k):
        raise ai.LLMBusy("busy")

    monkeypatch.setattr(ai, "chat_json", busy)
    session = _FakeSession(None)
    assert suggestions.refresh_suggestion(session, claim()) is False
    assert session.existing.ai_liability is not None and session.existing.ai_model is None  # from the rules


def test_misspelt_towns_are_still_recognised():
    from app.services.places import area_of
    assert area_of("Longwater, Norwcih") == "Norwich"
    assert area_of("Manchster ring road") == "Manchester"
    assert area_of("Cardif A48") == "Cardiff"
    assert area_of("High Street, Bath") == "Bath"
    assert area_of("Pathway near the M6") == "M6"  # "Pathway" is not "Bath"


def test_several_statuses_can_be_asked_for_at_once(handler_claims):
    plan = jarvis.parse_plan({"filters": {"status": ["in review", "decided"]}})
    assert plan.filters.status == ["in_review", "decided"]
    assert jarvis.parse_plan({"filters": {"status": "ready_for_review"}}).filters.status == ["new"]


def test_handler_disagreement_is_found():
    from app.models import ClaimAssessment, Customer, Policy
    a = ClaimAssessment(claim_id="CLM-T", ai_liability=Liability.NONFAULT, ai_cause_code="Rear-End Collision",
                        ai_confidence=Decimal("0.9"), ai_model="m", final_liability=Liability.FAULT,
                        final_cause_code="Rear-End Collision", reviewed_by_email="h@example.com")
    hc = to_handler_claim(claim(), Policy(policy_number="POL-T", customer_id="C", cover_type="Comprehensive"),
                          Customer(customer_id="C"), a, None)
    matches = jarvis.apply_filters([hc], jarvis.Filters(handler_disagreed=True))
    assert matches == [hc] and jarvis._compact(hc)["handler_decision"]["by"] == "h@example.com"


def test_claims_questions_are_never_small_talk(handler_claims, monkeypatch):
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    answers = iter([{"intent": "chat", "reply": "Sure!"}, {"answer": "It is ready for review.", "spoken": "Ready."}])
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: next(answers))
    first = handler_claims[0].claim_id
    result = jarvis.ask(handler_claims, f"What's the status of {first}?")
    assert result.answer == "It is ready for review." and result.interpreted_as and first in result.interpreted_as


def test_written_out_line_breaks_become_real_ones(handler_claims, monkeypatch):
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    answers = iter([{"intent": "claims", "filters": {}}, {"answer": "- one\\n- two", "spoken": "One and two."}])
    monkeypatch.setattr(ai, "chat_json", lambda *a, **k: next(answers))
    assert jarvis.ask(handler_claims, "list two claims").answer == "- one\n- two"


def test_asked_for_order_wins_over_wording(handler_claims):
    plan = jarvis.parse_plan({"text": "ice", "sort": "newest"})
    matches, _ = jarvis.run_plan(handler_claims, plan)
    times = [c.enol_timestamp for c in matches]
    assert matches and times == sorted(times, reverse=True)
