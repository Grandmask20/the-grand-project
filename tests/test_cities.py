"""City types on one screenshot (grand_project/cities.py: screenshot_city_types), the square reveal buttons
(square_buttons, name_button), and what RF-DETR's classes decide atlas-wide (city_types, predicted_biomes, biomes)."""

from __future__ import annotations

import cv2
import numpy as np
import pytest

from grand_project import cities

# Two cities 300 px apart (closer than TRIO_GAP: never the same type), both with whole ground windows.
POINTS = [(600.0, 500.0), (900.0, 500.0)]


def _types(monkeypatch: pytest.MonkeyPatch, looks: list[list[float]]) -> list[tuple[str, bool]]:
    """screenshot_city_types with the given look-alike distances (TYPES order), one per city."""
    found = iter(looks)
    monkeypatch.setattr(cities, "look_distances", lambda feats: next(found))
    return cities.screenshot_city_types(np.zeros((1080, 1920, 3), np.uint8), POINTS)


def test_a_neighbours_doubt_carries_over(monkeypatch: pytest.MonkeyPatch) -> None:
    """The second city is clear only because its neighbour's type was ruled out: as unsure as that neighbour."""
    # A: Vaal by a small margin (0.05, unsure). B alone would be Ezomyte by 0.01; without Vaal by 0.60.
    assert _types(monkeypatch, [[0.50, 0.45, 0.60], [0.30, 0.31, 0.90]]) == [("Vaal", False), ("Ezomyte", False)]


def test_a_sure_neighbour_keeps_the_city_sure(monkeypatch: pytest.MonkeyPatch) -> None:
    """The same second city next to a clearly Vaal neighbour is sure."""
    assert _types(monkeypatch, [[0.50, 0.30, 0.60], [0.30, 0.31, 0.90]]) == [("Vaal", True), ("Ezomyte", True)]


def _button_shot(kind: str, left: int = 800, top: int = 400) -> tuple[np.ndarray, tuple[float, float]]:
    """A dark screenshot with one square button ("lock": the hand, "ship": the Expedition ship) and its middle."""
    refs = cities._button_refs()
    h, w = refs["frame"].shape
    if kind == "lock":
        picture = refs["frame"]
    else:
        ship = cv2.imdecode(np.fromfile(str(cities.SHIP_BUTTON), np.uint8), cv2.IMREAD_GRAYSCALE)
        picture = cv2.resize(ship, (w, h))
    grey = np.zeros((1080, 1920), np.uint8)
    grey[top : top + h, left : left + w] = picture
    return cv2.cvtColor(grey, cv2.COLOR_GRAY2BGR), (left + w / 2, top + h / 2)


@pytest.mark.parametrize("kind", ["lock", "ship"])
def test_square_buttons_are_found_by_their_frame_and_named_by_their_symbol(kind: str) -> None:
    img, (x, y) = _button_shot(kind)
    assert [(b["kind"], b["x"], b["y"]) for b in cities.square_buttons(img)] == [(kind, x, y)]
    assert cities.name_button(img, x, y)[0] == kind


@pytest.mark.parametrize("kind", ["lock", "ship"])
def test_a_wider_search_names_a_button_found_off_its_middle(kind: str) -> None:
    """User: RF-DETR finds the reveal buttons and the classical code names them; the model's middle can be a few px
    off, so its buttons are named with a wider search (RF_DETR_BUTTON_SHIFT, 16 px: measured on the dataset)."""
    from grand_project.detect import constants as DK

    img, (x, y) = _button_shot(kind)
    assert cities.name_button(img, x + 10, y - 6, margin=DK.RF_DETR_BUTTON_SHIFT)[0] == kind
    assert cities.name_button(img, x + 10, y - 6)[0] == "unknown"  # the finder's own search: its frame is exact


def test_no_button_is_unknown() -> None:
    rng = np.random.default_rng(3)
    noise = rng.integers(0, 256, (1080, 1920, 3), np.uint8)
    assert cities.name_button(noise, 960, 540, margin=16)[0] == "unknown"
    assert cities.name_button(noise, 5, 5) == ("unknown", -1.0)  # too near the edge for a symbol


def test_a_typed_city_rules_its_type_out_for_its_neighbours(monkeypatch: pytest.MonkeyPatch) -> None:
    """A city whose type is known (its citadel's own label) keeps it, sure, and a city closer than TRIO_GAP never takes
    it: here B looks clearly Vaal, but its typed Vaal neighbour leaves it the best other type."""
    looks = [[0.40, 0.10, 0.80]]
    found = iter(looks)
    monkeypatch.setattr(cities, "look_distances", lambda feats: next(found))
    image = np.zeros((1080, 1920, 3), np.uint8)
    assert cities.screenshot_city_types(image, POINTS, {0: "Vaal"}) == [("Vaal", True), ("Ezomyte", True)]
    found = iter(looks)
    landmarks = [
        {"kind": "City", "x": 600.0, "y": 500.0, "city_type": "Vaal"},
        {"kind": "Hall", "x": 750.0, "y": 800.0},
        {"kind": "City", "x": 900.0, "y": 500.0},
    ]
    assert cities.landmark_city_types(image, landmarks) == {0: ("Vaal", True), 2: ("Ezomyte", True)}


def test_a_city_whose_neighbours_took_every_type_is_unsure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Three typed cities of each type closer than TRIO_GAP to a fourth contradict each other (close cities always
    differ): whatever type it gets, clear as its look may be, is a guess."""
    monkeypatch.setattr(cities, "look_distances", lambda feats: [0.10, 0.80, 0.90])
    points = [(600.0, 500.0), (900.0, 500.0), (750.0, 300.0), (750.0, 450.0)]
    known = {0: "Ezomyte", 1: "Vaal", 2: "Faridun"}
    found = cities.screenshot_city_types(np.zeros((1080, 1920, 3), np.uint8), points, known)
    assert found[:3] == [("Ezomyte", True), ("Vaal", True), ("Faridun", True)]
    assert found[3] == ("Ezomyte", False)


def _at(**kw):
    """A stand-in atlas with nothing set by hand unless given."""
    from types import SimpleNamespace

    base = {"locks": [], "landmark_edits": [], "biome_edits": [], "biome_kept": [], "city_types": [], "city_auto": []}
    return SimpleNamespace(**{**base, **kw})


def test_rf_detrs_citadel_type_wins_over_the_trio_and_the_look_but_not_over_a_hand_set_type() -> None:
    trio = [
        {"x": 0.0, "y": 0.0, "city_type": "Faridun"},  # set to Vaal by hand
        {"x": 800.0, "y": 0.0, "city_type": "Ezomyte"},
        {"x": 400.0, "y": 600.0},  # (the classical detector's: the trio rule gives it the type left)
    ]
    at = _at(city_types=[{"x": 0.0, "y": 0.0, "type": "Vaal"}])
    assert cities.city_types(at, trio, compute_missing=False) == [
        ("Vaal", "set"),
        ("Ezomyte", "rf-detr"),
        ("Faridun", "trio"),
    ]


def _line(classes: list[str | None]) -> tuple[list[dict], list[dict]]:
    """Map nodes 200 apart in a row, each with its class (None: no class), and a path between neighbours."""
    nodes = [
        {"x": 200.0 * k, "y": 0.0, "status": "confirmed", **({"node_class": c} if c else {})}
        for k, c in enumerate(classes)
    ]
    return nodes, [{"a": k, "b": k + 1} for k in range(len(nodes) - 1)]


def test_rf_detrs_classes_give_the_city_areas_and_the_ground_biomes() -> None:
    """A map of a city's class is in its area (steps from its citadel's map through the area; 1 when no path of the
    area reaches it), unless it is never a city map (a Tower: user's rule); ground classes are ground biomes."""
    f = "map_node_faridun"
    nodes, paths = _line([f, f, f, f, "map_node_grass", None, "map_node"])
    area, ground, classed = cities.predicted_biomes(nodes, paths, [(0.0, 10.0, "Faridun city")], {2: "Tower"})
    assert area == {0: ("Faridun city", 0), 1: ("Faridun city", 1), 3: ("Faridun city", 1)}
    assert ground == {4: "grass"}
    assert classed == {0, 1, 2, 3, 4, 6}


def test_a_unique_map_may_lie_in_a_vaal_citys_area_only() -> None:
    nodes, paths = _line(["map_node_vaal", "map_node_vaal"])
    assert cities.predicted_biomes(nodes, paths, [(0.0, 0.0, "Vaal city")], {1: "Unique map"})[0] == {
        0: ("Vaal city", 0),
        1: ("Vaal city", 1),
    }
    nodes, paths = _line(["map_node_ezomyte", "map_node_ezomyte"])
    assert cities.predicted_biomes(nodes, paths, [(0.0, 0.0, "Ezomyte city")], {1: "Unique map"})[0] == {
        0: ("Ezomyte city", 0)
    }


def test_rf_detrs_classes_replace_the_guessed_city_area_where_it_saw_the_map() -> None:
    """The classical guess grows the city's area along the paths; where RF-DETR classed a map its class decides
    (a ground class takes it out), a map it did not class keeps the guess, and a hand-painted biome still wins."""
    nodes, paths = _line(["map_node_vaal", "map_node_vaal", "map_node_grass", None])
    city = {"kind": "City", "x": 0.0, "y": 0.0, "status": "kept", "city_type": "Vaal"}
    V = {"nodes": nodes, "paths": paths, "icons": [], "landmarks": [city]}
    guessed = cities.biomes(_at(), {**V, "nodes": [{k: v for k, v in n.items() if k != "node_class"} for n in nodes]})
    assert {2, 3} <= set(guessed["potential"]) and not guessed["predicted"]
    found = cities.biomes(_at(), V)
    assert found["city_type"] == {0: ("Vaal", "rf-detr")}
    assert found["potential"][0] == ("Vaal city", 0) and found["potential"][1] == ("Vaal city", 1)
    assert 2 not in found["potential"] and found["potential"][3] == guessed["potential"][3]
    assert found["predicted"] == {0, 1} and found["ground"] == {2: "grass"}
    painted = cities.biomes(_at(biome_edits=[{"biome": "", "maps": [[200.0, 0.0]]}]), V)
    assert 1 not in painted["potential"] and painted["predicted"] == {0}
