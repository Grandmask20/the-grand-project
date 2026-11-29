"""The atlas-wide check and RF-DETR's map nodes (finalize/check.py): a map stays where its boxes put it, and its class
is the vote of its screenshots."""

from grand_project import core
from grand_project.finalize import finalize


def _node(x: float, frames: list[str], boxed: int = 0, classes: list[str] | None = None) -> dict:
    return {
        "x": x,
        "y": 100.0,
        "n": len(frames),
        "frames": frames,
        "tower": False,
        "icon": "",
        "hidden": False,
        "sources": ["rf-detr" if boxed else "map finder"] * len(frames),
        **({"boxed": boxed} if boxed else {}),
        **({"node_classes": classes} if classes else {}),
    }


def test_a_joined_copy_without_boxes_does_not_move_a_map_rf_detr_placed():
    """Two half-merged copies of one map, 12 apart: the one placed by boxes keeps its spot (user: the box is where
    the map is), not the mean weighted by screenshots (107.2), and the classes of both are voted on."""
    at = core.Atlas()
    at.nodes = [
        _node(100.0, ["a", "b"], boxed=2, classes=["map_node_grass", "map_node_desert"]),
        _node(112.0, ["c", "d", "e"]),
        _node(600.0, ["a"], boxed=1, classes=["map_node", "map_node_vaal"]),
    ]
    nodes = finalize(at, log=lambda *_: None)["nodes"]
    assert (nodes[0]["x"], nodes[1]["why"]) == (100.0, "joined into 0")
    assert nodes[0]["node_class"] == "map_node_desert"  # (one each: the one seen last)
    assert nodes[2]["node_class"] == "map_node_vaal"  # (map_node: its ground not seen, no vote)


def test_maps_without_boxes_join_as_before():
    at = core.Atlas()
    at.nodes = [_node(100.0, ["a"]), _node(110.0, ["b"])]
    nodes = finalize(at, log=lambda *_: None)["nodes"]
    assert nodes[0]["x"] == 105.0 and nodes[0]["node_class"] == ""
