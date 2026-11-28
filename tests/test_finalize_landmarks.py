"""The City / Hall check (finalize/landmarks._settlements) keeps the city type RF-DETR's citadel boxes voted for."""

from grand_project import core
from grand_project.finalize.landmarks import _settlements


def _city(x: float, n: int, types: list[str] | None = None, kind: str = "City") -> dict:
    return {
        "kind": kind,
        "x": x,
        "y": 500.0,
        "n": n,
        "conf": 0.9,
        "source": "atlas_detect",
        "status": "kept",
        **({"city_types": types} if types else {}),
    }


def test_a_city_gets_the_type_most_of_its_citadel_boxes_gave():
    landmarks = [
        _city(500.0, 3, ["Faridun", "Vaal", "Faridun"]),
        _city(520.0, 1, ["Faridun"]),  # (the same building: its votes count with the others)
        _city(3000.0, 2),  # found by the classical detector: no type
    ]
    kept = {lm["x"]: lm for lm in _settlements(core.Atlas(), [], landmarks, [])}
    assert kept[505.0]["kind"] == "City" and kept[505.0]["city_type"] == "Faridun"
    assert "city_type" not in kept[3000.0]
