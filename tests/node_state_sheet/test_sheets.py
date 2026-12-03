"""The state sheets and the master sheet (tools/node_state_sheet/sheets.py)."""

import json

import cv2
import pytest

from grand_project.detect import constants as DK
from tools import node_state_sheet as T
from tools.node_state_sheet import constants as K

from .conftest import SPOTS

TILE = K.SHEET_CROP * K.SHEET_ZOOM + 8  # a master sheet tile's width: the crop and its frame


def _frame(master, k: int) -> tuple:
    """The frame colour of the master sheet's k-th tile (BGR)."""
    row, col = divmod(k, K.MASTER_PER_ROW)
    return tuple(int(v) for v in master[row * (TILE + 32) + 1, col * TILE + 1])


def test_a_sheet_proposes_the_checked_states_and_the_master_sheet_shows_the_corrections(folders, tmp_path):
    a, _b = folders
    out = tmp_path / "sheet"
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    proposals = json.loads((out / "proposals.json").read_text())["proposals"]
    assert [p["state"] for p in proposals.values()] == [s for _x, _y, s in SPOTS] * 2
    assert sorted(f.name for f in out.glob("sheet_*.png")) == [
        "sheet_blue_1.png",
        "sheet_green_1.png",
        "sheet_grey_1.png",
    ]
    master = cv2.imread(str(out / "master_sheet.png"))
    assert master.shape[:2] == (TILE + 32, K.MASTER_PER_ROW * TILE)  # 8 crops: one row
    assert _frame(master, 1) == K.MASTER_COLOURS["green"]
    (out / "corrections.txt").write_text("S2 none\nS3 blue exclude\n")
    assert T.main(["master", str(a), "--out", str(out)]) == 0
    master = cv2.imread(str(out / "master_sheet.png"))
    assert _frame(master, 1) == K.MASTER_COLOURS["none"] and _frame(master, 2) == K.MASTER_COLOURS["blue"]


def test_unchecked_map_nodes_get_the_deciders_state_or_none_without_one(folders, tmp_path, monkeypatch):
    a, b = folders
    truth = tmp_path / "truth.json"  # positions from the folder's truth maps, no states.json
    maps = {"maps": [{"x": x, "y": y, "flags": []} for x, y, _s in SPOTS]}
    truth.write_text(json.dumps({p.name: maps for p in a.glob("*.png")}))
    (a / DK.NODE_STATE_TRUTH).rename(tmp_path / "checked.json")
    monkeypatch.setattr(DK, "TRUTH_SETS", [(truth, a)])
    monkeypatch.setattr(DK, "NODE_STATE_SETS", [b])
    out = tmp_path / "sheet"
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    assert {p["state"] for p in json.loads((out / "proposals.json").read_text())["proposals"].values()} == {None}
    assert [f.name for f in out.glob("sheet_*.png")] == ["sheet_unsure_1.png"]
    assert T.main(["freeze"]) == 0  # on b
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    proposals = json.loads((out / "proposals.json").read_text())["proposals"]
    assert [p["state"] for p in proposals.values()] == [s for _x, _y, s in SPOTS] * 2


def test_new_sheets_never_take_corrections_meant_for_the_sheets_there(folders, tmp_path):
    """New sheets number their crops anew: corrections of the sheets there now would land on other crops."""
    a, _b = folders
    out = tmp_path / "sheet"
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    (out / "corrections.txt").write_text("# checked\nS4 none\n")
    with pytest.raises(SystemExit, match="holds corrections"):
        T.main(["sheet", str(a), "--out", str(out)])
    (out / "corrections.txt").write_text("# checked, nothing wrong\n")
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0


@pytest.mark.parametrize("correction", ["", "S2 grey\n"])
def test_an_excluded_map_node_stays_excluded_through_new_sheets(folders, tmp_path, correction):
    a, _b = folders
    states = json.loads((a / DK.NODE_STATE_TRUTH).read_text())
    states[min(states)][1]["excluded"] = True  # S2
    (a / DK.NODE_STATE_TRUTH).write_text(json.dumps(states))
    out = tmp_path / "sheet"
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    (out / "corrections.txt").write_text(correction)
    assert T.main(["save", str(a), "--out", str(out)]) == 0
    saved = T.read_states(a)[min(states)]
    assert [s.get("excluded", False) for s in saved] == [False, True, False, False]
    assert saved[1]["state"] == ("grey" if correction else "green")


def test_a_sheet_without_map_nodes_leaves_no_master_sheet(folders, tmp_path):
    a, _b = folders
    out = tmp_path / "sheet"
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    assert (out / "master_sheet.png").exists()
    assert T.main(["sheet", str(a), "--shots", "none_such", "--out", str(out)]) == 0
    assert not (out / "master_sheet.png").exists()
    assert T.main(["master", str(a), "--out", str(out)]) == 0
    assert not (out / "master_sheet.png").exists()


def test_the_master_sheet_is_not_drawn_for_another_folder(folders, tmp_path):
    a, b = folders
    out = tmp_path / "sheet"
    assert T.main(["sheet", str(a), "--out", str(out)]) == 0
    with pytest.raises(SystemExit, match="are of"):
        T.main(["master", str(b), "--out", str(out)])
