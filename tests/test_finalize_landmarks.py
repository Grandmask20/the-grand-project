"""Cities and Halls atlas-wide (finalize.landmarks._settlements): a City / Hall without its Deadly Map Boss icon, and
the city type RF-DETR's citadel boxes voted for."""

import pytest

from grand_project import core
from grand_project.finalize.landmarks import _recheck_settlements, _settlements


def _decide(kind: str, state: str | None, icons: list[dict] | None = None) -> dict:
    """One City / Hall seen in 3 screenshots, no Deadly Map Boss icon near it; its map node's state is `state`."""
    landmarks = [{"kind": kind, "x": 500.0, "y": 400.0, "n": 3, "conf": 0.9, "status": "kept"}]
    (out,) = _settlements(core.Atlas(), [], landmarks, icons or [], lambda x, y: state)
    return out


@pytest.mark.parametrize(("kind", "state", "word"), [("City", "green", "completed"), ("Hall", "red", "failed")])
def test_a_completed_or_failed_one_keeps_its_place_without_its_icon(kind, state, word):
    out = _decide(kind, state)
    assert out["kind"] == kind and out["status"] == "kept"
    assert out["beam"] == f"no Deadly Map Boss badge: {word} ({state} map)"


@pytest.mark.parametrize("state", ["blue", "grey", None])
def test_one_on_a_map_that_can_still_be_run_is_none_without_its_icon(state):
    """The false Cities of #33 came from the old "completed city?" guess: now the map must be green or red."""
    assert _decide("City", state)["status"].startswith("removed: no Deadly Map Boss badge and its map is not green")


def test_a_completed_one_on_another_types_map_is_none():
    """A green map carrying another exclusive type's icon (here a hideout) is no City, badge or not."""
    hideout = [{"name": "Hideout", "x": 500.0, "y": 376.0, "bx": 500.0, "by": 400.0}]
    out = _decide("City", "green", hideout)
    assert out["status"].startswith("removed: its map is a hideout map")


@pytest.mark.parametrize(("state", "kept"), [("green", True), ("red", True), ("blue", False), (None, False)])
def test_one_whose_badge_went_over_time_must_be_green_or_red(state, kept):
    """_settlements kept it for its badge; the icons over time then found the badge gone (the map was run): it is
    judged again as one without a badge."""
    badge = {"name": "MapBossSpecial", "x": 500.0, "y": 376.0}
    landmarks = [
        {"kind": "City", "x": 500.0, "y": 400.0, "status": "kept"},
        {"kind": "Hall", "x": 900.0, "y": 400.0, "status": "kept"},  # its badge stays
    ]
    icons = [badge, dict(badge, x=900.0)]
    _recheck_settlements(landmarks, icons, {0}, lambda x, y: state)
    assert (landmarks[0]["status"] == "kept") is kept
    assert landmarks[1]["status"] == "kept"


def test_a_badge_of_the_map_next_door_keeps_no_city():
    """Only its own badge (the nearest, as _settlements chose it) counts: the badge of a neighbouring map that stays
    does not keep a City whose own badge is gone."""
    landmarks = [{"kind": "City", "x": 500.0, "y": 400.0, "status": "kept"}]
    icons = [
        {"name": "MapBossSpecial", "x": 500.0, "y": 376.0},  # its own: gone
        {"name": "MapBossSpecial", "x": 590.0, "y": 400.0},  # the next map's, within SETTLE_BADGE: stays
    ]
    _recheck_settlements(landmarks, icons, {0}, lambda x, y: "blue")
    assert landmarks[0]["status"].startswith("removed: its Deadly Map Boss badge is gone")


def _city(x: float, n: int, types: list[str] | None = None) -> dict:
    return {
        "kind": "City",
        "x": x,
        "y": 500.0,
        "n": n,
        "conf": 0.9,
        "source": "atlas_detect",
        "status": "kept",
        **({"city_types": types} if types else {}),
    }


def test_a_city_gets_the_type_most_of_its_citadel_boxes_gave():
    """(On green maps: completed Cities, kept without their Deadly Map Boss icon.)"""
    landmarks = [
        _city(500.0, 3, ["Faridun", "Vaal", "Faridun"]),
        _city(520.0, 1, ["Faridun"]),  # (the same building: its votes count with the others)
        _city(3000.0, 2),  # found by the classical detector: no type
    ]
    kept = {lm["x"]: lm for lm in _settlements(core.Atlas(), [], landmarks, [], lambda x, y: "green")}
    assert kept[505.0]["kind"] == "City" and kept[505.0]["status"] == "kept"
    assert kept[505.0]["city_type"] == "Faridun"
    assert "city_type" not in kept[3000.0]
