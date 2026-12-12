"""Where a claim happened, from the free-text location ("A47, Norwich" -> "Norwich")."""

import difflib
import re

# Towns and cities we recognise inside free-text locations ("A47, Norwich", "Cardiff A48").
UK_PLACES = ["London", "Birmingham", "Manchester", "Leeds", "Glasgow", "Liverpool", "Bristol", "Sheffield",
             "Edinburgh", "Cardiff", "Leicester", "Coventry", "Bradford", "Belfast", "Nottingham", "Newcastle",
             "Norwich", "Oxford", "Cambridge", "Southampton", "Portsmouth", "Brighton", "Plymouth", "Reading",
             "York", "Hull", "Derby", "Stoke", "Wolverhampton", "Walsall", "Swansea", "Aberdeen", "Dundee",
             "Exeter", "Bath", "Milton Keynes", "Luton", "Ipswich", "Peterborough", "Sunderland", "Middlesbrough"]
_ROAD = re.compile(r"\b(M\d{1,3}|A\d{1,4})\b", re.I)


_BY_LOWER = {place.lower(): place for place in UK_PLACES}


def _closest_place(word: str) -> str | None:
    """A known town for a misspelt word ("Norwcih" -> "Norwich"), if one is clearly meant."""
    if len(word) < 4:
        return None  # short words are too easy to mistake
    match = difflib.get_close_matches(word.lower(), _BY_LOWER, n=1, cutoff=0.8)
    return _BY_LOWER[match[0]] if match else None


def area_of(location: str | None) -> str:
    """The town or city in a location (allowing small typos), else its motorway or main road,
    else the text itself."""
    if not location:
        return "Unknown"
    for place in UK_PLACES:
        if re.search(rf"\b{place}\b", location, re.I):
            return place
    for word in re.findall(r"[A-Za-z]+", location):
        place = _closest_place(word)
        if place:
            return place
    road = _ROAD.search(location)
    return road.group(1).upper() if road else location.strip()
