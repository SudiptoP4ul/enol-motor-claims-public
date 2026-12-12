"""Finds a 3D model of the customer's car on Sketchfab.
Only a model of the same make and model is accepted; anything else falls back to the drawn car.
"""

import json
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

import certifi

SEARCH_URL = "https://api.sketchfab.com/v3/search"
_SSL = ssl.create_default_context(cafile=certifi.where())
_HEADERS = {"User-Agent": "ENOL-motor-claims/0.1"}

# Lower number = preferred. Anything else is allowed but ranked last.
LICENCE_PREFERENCE = {
    "CC Attribution": 0,
    "CC0 Public Domain": 0,
    "Free Standard": 1,
    "CC Attribution-ShareAlike": 1,
    "CC Attribution-NoDerivs": 2,
}

SKIP_WORDS = {"interior", "cockpit", "dashboard", "seat", "engine", "wheel", "rim", "tyre", "tire", "burnt",
              "burned", "wreck", "wrecked", "crash", "crashed", "destroyed", "damaged", "rusty", "pack", "npc",
              "traffic", "toy", "lego", "kit", "chassis", "drift", "rally", "race", "racing", "concept",
              "tuning", "tuned", "street", "stance", "stanced", "modified", "widebody", "custom",
              "lowpoly", "poly", "ps1", "pixel", "voxel", "cartoon"}

MAKE_ALIASES = {
    "vauxhall": {"vauxhall", "opel"},
    "opel": {"opel", "vauxhall"},
    "mercedes": {"mercedes", "benz", "amg"},
    "volkswagen": {"volkswagen", "vw"},
    "vw": {"volkswagen", "vw"},
    "land": {"land", "rover", "range"},
    "range": {"land", "rover", "range"},
    "alfa": {"alfa", "romeo"},
    "aston": {"aston", "martin"},
}

KNOWN_MAKES = {"abarth", "alfa", "audi", "bentley", "bmw", "byd", "cadillac", "chevrolet", "chrysler", "citroen",
               "cupra", "dacia", "dodge", "ds", "ferrari", "fiat", "ford", "genesis", "honda", "hyundai", "infiniti",
               "jaguar", "jeep", "kia", "lamborghini", "lancia", "land", "lexus", "lotus", "maserati", "mazda",
               "mclaren", "mercedes", "mg", "mini", "mitsubishi", "nissan", "opel", "peugeot", "polestar", "porsche",
               "renault", "rover", "seat", "skoda", "smart", "subaru", "suzuki", "tesla", "toyota", "vauxhall",
               "volkswagen", "volvo", "vw", "lada", "saab", "daewoo", "chevy"}


def _tokens(text: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9]+", text.lower()) if t]


def model_family(make: str, model: str) -> str:
    """Turn trim names into the model family people actually name models after.

    "E220 SE CDI" (Mercedes) -> "E-Class", "320d M Sport" (BMW) -> "3 Series",
    anything else -> its first word ("Golf GTI" -> "Golf").
    """
    make_l, model_l = make.lower(), model.strip().lower()
    if "mercedes" in make_l:
        found = re.match(r"^([abcegs])\s?-?\d{3}", model_l) or re.match(r"^([abcegs])[\s-]?class", model_l)
        if found:
            return f"{found.group(1).upper()}-Class"
    if make_l == "bmw":
        found = re.match(r"^(\d)\d{2}[a-z]*\b", model_l) or re.match(r"^(\d)\s?series", model_l)
        if found:
            return f"{found.group(1)} Series"
    words = model.split()
    return words[0] if words else model


def search_queries(make: str, model: str) -> list[str]:
    queries = [f"{make} {model}", f"{make} {model_family(make, model)}"]
    return list(dict.fromkeys(q.strip() for q in queries))  # unique, in order


def is_good_match(result: dict[str, Any], make: str, model: str) -> bool:
    if result.get("isAgeRestricted"):
        return False
    title = set(_tokens(result.get("name", "")))
    if title & SKIP_WORDS:
        return False

    # Every word of the model family must appear in the title.
    if not set(_tokens(model_family(make, model))) <= title:
        return False

    # Reject titles that name a different brand.
    make_first = (_tokens(make) or [""])[0]
    allowed = MAKE_ALIASES.get(make_first, {make_first})
    other_brands = (title & KNOWN_MAKES) - allowed
    return not other_brands


def _year_gap(title: str, year: int | None) -> int:
    """How far the model's year (if its title has one) is from the car's, in 5-year steps."""
    years = [int(y) for y in re.findall(r"\b(19[5-9]\d|20[0-4]\d)\b", title)]
    if year is None or not years:
        return 2  # unknown: rank between close and far generations
    return min(abs(y - year) for y in years) // 5


def _rank(result: dict[str, Any], year: int | None) -> tuple[int, int, int]:
    licence = (result.get("license") or {}).get("label", "")
    return (LICENCE_PREFERENCE.get(licence, 9), _year_gap(result.get("name", ""), year),
            -int(result.get("likeCount") or 0))


def _search(query: str) -> list[dict[str, Any]]:
    params = urllib.parse.urlencode({"type": "models", "q": query, "categories": "cars-vehicles", "count": 24})
    request = urllib.request.Request(f"{SEARCH_URL}?{params}", headers=_HEADERS)
    with urllib.request.urlopen(request, timeout=10, context=_SSL) as response:
        return json.load(response).get("results", [])


def pick_best(results: list[dict[str, Any]], make: str, model: str, year: int | None = None) -> dict[str, Any] | None:
    matches = [r for r in results if is_good_match(r, make, model)]
    if not matches:
        return None
    best = min(matches, key=lambda r: _rank(r, year))
    user = best.get("user") or {}
    return {
        "uid": best["uid"],
        "name": best.get("name", ""),
        "author": user.get("displayName") or user.get("username") or "Unknown",
        "author_url": user.get("profileUrl"),
        "license": (best.get("license") or {}).get("label"),
        "viewer_url": best.get("viewerUrl"),
        "embed_url": best.get("embedUrl"),
    }


_cache: dict[tuple[str, str, int | None], dict[str, Any] | None] = {}


def find_vehicle_model(make: str, model: str, year: int | None = None) -> dict[str, Any] | None:
    """Best 3D model for this car, or None if nothing suitable exists (or Sketchfab is unreachable)."""
    key = (make.strip().lower(), model.strip().lower(), year)
    if key in _cache:
        return _cache[key]

    try:
        found = None
        for query in search_queries(make, model):
            found = pick_best(_search(query), make, model, year)
            if found:
                break
    except (urllib.error.URLError, TimeoutError, ValueError):
        return None  # don't cache failures: try again next time

    _cache[key] = found
    return found
