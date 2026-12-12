from datetime import datetime, timezone

import pytest

from app.services import jarvis, time_words

NOW = datetime(2026, 12, 12, 21, 30, tzinfo=timezone.utc)  # a Saturday evening (UK time = UTC in December)


@pytest.mark.parametrize("question", ["Jarvis, tell me about the new case from Norwich.", "latest claims in Leeds",
                                      "most recent claim", "what just came in?"])
def test_new_and_latest_mean_most_recently_received(question):
    plan = jarvis.refine_plan(jarvis.parse_plan({"filters": {"status": "new"}}), question, NOW)
    assert plan.sort == "newest" and plan.filters.status is None


def test_ready_for_review_still_means_the_status():
    plan = jarvis.refine_plan(jarvis.parse_plan({"filters": {"status": "new"}}), "new claims not yet reviewed", NOW)
    assert plan.filters.status == ["new"]


@pytest.mark.parametrize("question, start, end", [
    ("claims today", datetime(2026, 12, 12, 0, 0), NOW),
    ("what came in yesterday", datetime(2026, 12, 11, 0, 0), datetime(2026, 12, 12, 0, 0)),
    ("claims in the last 24 hours", datetime(2026, 12, 11, 21, 30), NOW),
    ("past 3 days", datetime(2026, 12, 9, 21, 30), NOW),
    ("this week", datetime(2026, 12, 7, 0, 0), NOW),
])
def test_time_phrases_become_exact_windows(question, start, end):
    window = time_words.time_window(question, NOW)
    assert window is not None
    assert window[0].replace(tzinfo=None) == start.replace(tzinfo=None)
    assert window[1].replace(tzinfo=None) == end.replace(tzinfo=None)


def test_no_time_words_means_no_window():
    assert time_words.time_window("claims in Norwich", NOW) is None


def test_plurals_and_synonyms_match():
    assert jarvis._words("Doors and injuries in cases") == ["door", "injury"]
