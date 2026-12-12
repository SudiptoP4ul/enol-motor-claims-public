"""Matching rules for Sketchfab 3D models (no network: results are made up here)."""

import pytest

from app.services.car_models import is_good_match, model_family, pick_best, search_queries


def result(name, licence="CC Attribution", likes=10, age_restricted=False, uid=None):
    return {"uid": uid or name, "name": name, "likeCount": likes, "isAgeRestricted": age_restricted,
            "license": {"label": licence}, "user": {"displayName": "someone"},
            "viewerUrl": "https://sketchfab.com/3d-models/x", "embedUrl": "https://sketchfab.com/models/x/embed"}


@pytest.mark.parametrize("make, model, family", [
    ("Mercedes-Benz", "E220 SE CDI", "E-Class"),
    ("Mercedes-Benz", "A-Class", "A-Class"),
    ("BMW", "320d M Sport", "3 Series"),
    ("BMW", "3 Series", "3 Series"),
    ("Volkswagen", "Golf GTI", "Golf"),
    ("Peugeot", "208", "208"),
])
def test_trim_names_become_model_families(make, model, family):
    assert model_family(make, model) == family


def test_queries_try_full_name_then_family():
    assert search_queries("Mercedes-Benz", "E220 SE CDI") == ["Mercedes-Benz E220 SE CDI", "Mercedes-Benz E-Class"]


def test_correct_model_matches():
    assert is_good_match(result("2018 Nissan Qashqai"), "Nissan", "Qashqai")


def test_brand_alias_is_accepted():
    assert is_good_match(result("Opel Corsa E 2014-2019"), "Vauxhall", "Corsa")


def test_other_brand_with_same_model_name_is_rejected():
    assert not is_good_match(result("1995 Chevrolet Corsa GSi"), "Vauxhall", "Corsa")


@pytest.mark.parametrize("title", ["Kia Sportage Interior 2019", "Burnt out Kia Sportage", "Traffic Pack Sportage"])
def test_interiors_wrecks_and_packs_are_skipped(title):
    assert not is_good_match(result(title), "Kia", "Sportage")


def test_wrong_model_is_rejected():
    assert not is_good_match(result("Mercedes-Benz W212"), "Mercedes-Benz", "E220")


def test_age_restricted_models_are_skipped():
    assert not is_good_match(result("Nissan Qashqai", age_restricted=True), "Nissan", "Qashqai")


def test_reusable_licence_beats_more_likes():
    best = pick_best([
        result("Nissan Qashqai A", licence="CC Attribution-NonCommercial", likes=500, uid="nc"),
        result("Nissan Qashqai B", licence="CC Attribution", likes=20, uid="cc"),
    ], "Nissan", "Qashqai")
    assert best["uid"] == "cc"


def test_nothing_suitable_returns_none():
    assert pick_best([result("Ford Focus")], "Nissan", "Qashqai") is None


def test_closest_generation_is_preferred():
    best = pick_best([
        result("1976 Volkswagen Golf Mk1", likes=900, uid="old"),
        result("2020 Volkswagen Golf 8", likes=50, uid="new"),
    ], "Volkswagen", "Golf", year=2021)
    assert best["uid"] == "new"
