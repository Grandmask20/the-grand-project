"""Fitting and scoring the state decider (tools/node_state_sheet/decider.py)."""

import json
import re

import pytest

from grand_project.detect import constants as DK
from grand_project.detect import node_states
from tools import node_state_sheet as T

from .conftest import SPOTS


def _scored(out: str) -> int:
    """How many map nodes a score printed (right + wrong + unsure)."""
    return sum(int(n) for row in re.findall(r"(\d+) right, (\d+) wrong, (\d+) unsure", out) for n in row)


def test_freeze_learns_from_every_folder_but_those_left_out(folders, tmp_path, capsys):
    a, b = folders
    assert T.main(["freeze"]) == 0
    assert node_states.state_decider()["states"] == ["blue", "green", "grey"]
    assert "fitted on 16 map nodes" in capsys.readouterr().out
    assert {shot for _c, _s, shot in T.training_rows([b])} == {p.name for p in a.glob("*.png")}
    assert T.main(["freeze", "--leave-out", str(b), "--to", str(tmp_path / "a_only.npz")]) == 0
    assert "fitted on 8 map nodes" in capsys.readouterr().out
    with pytest.raises(SystemExit, match="no hand-checked"):
        T.main(["freeze", "--leave-out", str(a), "--leave-out", str(b)])


def test_score_fits_a_decider_that_never_saw_the_folder(folders, capsys):
    a, _b = folders
    assert not DK.NODE_STATES_FILE.exists()  # no file needed: fitted on the other folder
    assert T.main(["score", str(a)]) == 0
    out = capsys.readouterr().out
    assert "fitted without a, on 8 map nodes" in out and _scored(out) == 2 * len(SPOTS)
    assert "blue   4 right, 0 wrong, 0 unsure" in out


def test_score_takes_a_decider_file(folders, tmp_path, capsys):
    a, _b = folders
    with pytest.raises(SystemExit, match="no decider"):
        T.main(["score", str(a), "--decider", str(tmp_path / "missing.npz")])
    assert T.main(["freeze", "--to", str(tmp_path / "d.npz")]) == 0
    capsys.readouterr()
    assert T.main(["score", str(a), "--decider", str(tmp_path / "d.npz")]) == 0
    out = capsys.readouterr().out
    assert "fitted" not in out and _scored(out) == 2 * len(SPOTS)


def test_an_excluded_map_node_is_never_learned_from_nor_scored(folders, capsys):
    a, _b = folders
    states = json.loads((a / DK.NODE_STATE_TRUTH).read_text())
    states[min(states)][0]["excluded"] = True
    (a / DK.NODE_STATE_TRUTH).write_text(json.dumps(states))
    assert len(T.training_rows()) == 15
    assert T.main(["score", str(a)]) == 0
    assert _scored(capsys.readouterr().out) == 7
