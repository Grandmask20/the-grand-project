"""The terrain feature cache's descriptors (core.atlas._compact_descriptors): smaller, same values."""

import cv2
import numpy as np

from grand_project.core.atlas import _compact_descriptors


def test_sift_descriptors_are_kept_as_uint8_without_loss():
    rng = np.random.default_rng(3)
    img = cv2.GaussianBlur(rng.integers(0, 255, (600, 800)).astype(np.uint8), (0, 0), 1.5)
    _k, d = cv2.SIFT_create(2000).detectAndCompute(img, None)
    assert d is not None and len(d)
    kept = _compact_descriptors(d)
    assert kept.dtype == np.uint8
    assert np.array_equal(kept.astype(np.float32), d)


def test_descriptors_that_are_not_whole_numbers_stay_float16():
    d = np.array([[0.5, 1.0], [300.0, 2.0]], np.float32)
    kept = _compact_descriptors(d)
    assert kept.dtype == np.float16
    assert np.array_equal(kept, d.astype(np.float16))


def test_a_screenshot_read_without_keeping_it_is_not_kept(tmp_path):
    # (the zoomed-in ground keeps its own few: Atlas.image keep=False)
    import cv2 as _cv2
    import numpy as _np

    from grand_project import core as _core

    _cv2.imwrite(str(tmp_path / "a.png"), _np.full((1080, 1920, 3), 90, _np.uint8))
    at = _core.Atlas()
    assert at.image(str(tmp_path / "a.png"), keep=False) is not None and at._images == {}
    kept = at.image(str(tmp_path / "a.png"))
    assert at.image(str(tmp_path / "a.png"), keep=False) is kept  # (one kept is still given)


def _shot(name: str, nodes: list[dict], landmarks: list[dict] | None = None):
    """A flat (no camera tilt) 1000 x 700 screenshot's Frame with these map nodes ("x", "y", optional "box",
    "node_class", "hidden")."""
    from grand_project import core

    return core.Frame.from_json(
        {
            "name": name,
            "path": f"{name}.png",
            "sha256": name,
            "width": 1000,
            "height": 700,
            "nodes": [
                {"score": 0.9, "source": "t", "hidden": False, "unverified": False, "tower": False, "icon": "", **n}
                for n in nodes
            ],
            "edges": [],
            "landmarks": landmarks or [],
        },
        horizon=None,
    )


def _boxed(x: float, y: float, cls: str = "map_node_grass", half: float = 19.35) -> dict:
    """An RF-DETR map node: its box's middle at (x, y)."""
    return {"x": x, "y": y, "box": [x - half, y - half, x + half, y + half], "node_class": cls}


def _ingest(at, frame, dx: float = 0.0) -> None:
    from grand_project.core.register import Registration

    M = np.array([[1.0, 0.0, dx], [0.0, 1.0, 0.0]])
    at._ingest(frame, M, Registration(ok=True, reason="", M=M))


def test_an_rf_detr_map_node_is_the_atlas_map_inside_its_box():
    """15 units off, out of MERGE_TOL's reach (9): the box (38.7 units) still holds the atlas map, so it is that map;
    a map node without a box, as far off, is a map of its own."""
    from grand_project import core

    at = core.Atlas()
    _ingest(at, _shot("a", [_boxed(300, 300), {"x": 600, "y": 300}]))
    _ingest(at, _shot("b", [_boxed(315, 300), {"x": 615, "y": 300}]))
    assert len(at.nodes) == 3
    assert at.nodes[0]["frames"] == ["a", "b"] and at.nodes[0]["n"] == 2
    assert [n["frames"] for n in at.nodes[1:]] == [["a"], ["b"]]


def test_the_boxes_middles_place_the_map_and_a_sighting_without_a_box_never_moves_it():
    """User: once trained, RF-DETR's box is more precise than the classical finder, so the box is where the map is."""
    from grand_project import core

    at = core.Atlas()
    _ingest(at, _shot("a", [{"x": 300, "y": 300}]))  # the classical finder first
    _ingest(at, _shot("b", [_boxed(306, 300)]))  # the first box replaces its position
    assert (at.nodes[0]["x"], at.nodes[0]["boxed"]) == (306, 1)
    _ingest(at, _shot("c", [_boxed(310, 304)]))  # boxes average
    assert (at.nodes[0]["x"], at.nodes[0]["y"], at.nodes[0]["boxed"]) == (308, 302, 2)
    _ingest(at, _shot("d", [{"x": 301, "y": 301}]))  # no box: it is the map, but does not move it
    assert (at.nodes[0]["x"], at.nodes[0]["y"], at.nodes[0]["n"]) == (308, 302, 4)


def test_classes_and_city_types_are_kept_for_the_check_and_survive_saving(tmp_path):
    from grand_project import core

    city = {"kind": "City", "x": 300, "y": 300, "conf": 0.9, "source": "t", "city_type": "Faridun"}
    at = core.Atlas()
    _ingest(at, _shot("a", [_boxed(300, 300, "map_node_faridun"), {"x": 600, "y": 300}], [city]))
    _ingest(at, _shot("b", [_boxed(302, 300, "map_node")], [city]))
    assert at.nodes[0]["node_classes"] == ["map_node_faridun", "map_node"]
    assert "node_classes" not in at.nodes[1] and "boxed" not in at.nodes[1]  # (a classical map: nothing added)
    assert at.landmarks[0]["city_types"] == ["Faridun", "Faridun"]
    at.save(tmp_path / "atlas.json")
    again = core.Atlas.load(tmp_path / "atlas.json")
    assert again.nodes[0]["node_classes"] == ["map_node_faridun", "map_node"] and again.nodes[0]["boxed"] == 2
    assert again.landmarks[0]["city_types"] == ["Faridun", "Faridun"]


def test_box_corners_follow_the_screenshots_placement():
    from grand_project import core

    frame = _shot("a", [_boxed(100, 200, half=10), {"x": 50, "y": 50}])
    quads = core.box_corners(frame, np.array([[1.0, 0.0, 40.0], [0.0, 1.0, -5.0]]))
    assert list(quads) == [0]
    assert np.allclose(quads[0], [[130, 185], [150, 185], [150, 205], [130, 205]])
