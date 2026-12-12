"""Time in questions: "latest" and "new" sort by when claims arrived;
"today", "last 24 hours" and similar become exact windows in UK time.
"""

import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

UK = ZoneInfo("Europe/London")

RECENT = re.compile(r"\b(latest|newest|most recent|recent(ly)?|new|just (came|arrived|in)|last (one|claim|case)|fresh)\b", re.I)
OLDEST = re.compile(r"\b(oldest|earliest|first (one|claim|case))\b", re.I)
# Clear signs the handler means the review status "ready for review", not "recently received".
STATUS_NEW = re.compile(r"ready for review|not (yet )?(been )?reviewed|unreviewed|untouched|awaiting review|"
                        r"status (is )?new|no one has (looked|reviewed)", re.I)

_UNITS = {"minute": "minutes", "min": "minutes", "hour": "hours", "hr": "hours", "day": "days", "week": "weeks"}
_NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "ten": 10,
                 "twelve": 12, "twenty-four": 24, "a": 1, "an": 1}


def wants_newest(question: str) -> bool:
    return bool(RECENT.search(question)) and not STATUS_NEW.search(question)


def wants_oldest(question: str) -> bool:
    return bool(OLDEST.search(question))


def means_status_new(question: str) -> bool:
    return bool(STATUS_NEW.search(question))


def time_window(question: str, now: datetime) -> tuple[datetime, datetime] | None:
    """The period a question refers to, as (from, to) in UTC-aware datetimes, or None."""
    q = question.lower()
    local = now.astimezone(UK)
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)

    found = re.search(r"\b(?:last|past|previous)\s+(\d+|[a-z-]+)?\s*(minute|min|hour|hr|day|week)s?\b", q)
    if found:
        amount_text = found.group(1) or "1"
        amount = int(amount_text) if amount_text.isdigit() else _NUMBER_WORDS.get(amount_text, 1)
        return now - timedelta(**{_UNITS[found.group(2)]: amount}), now
    if re.search(r"\btoday\b|\bthis morning\b|\bthis afternoon\b|\bthis evening\b|\btonight\b", q):
        start = midnight
        if "this morning" in q:
            return start, start.replace(hour=12)
        if "this afternoon" in q:
            return start.replace(hour=12), start.replace(hour=18)
        if "this evening" in q or "tonight" in q:
            return start.replace(hour=18), now
        return start, now
    if re.search(r"\byesterday\b", q):
        return midnight - timedelta(days=1), midnight
    if re.search(r"\bthis week\b", q):
        return midnight - timedelta(days=local.weekday()), now
    if re.search(r"\blast week\b", q):
        start = midnight - timedelta(days=local.weekday() + 7)
        return start, start + timedelta(days=7)
    if re.search(r"\bthis month\b", q):
        return midnight.replace(day=1), now
    return None
