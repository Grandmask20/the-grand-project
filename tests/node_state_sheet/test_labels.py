"""The hand-checked states: corrections.txt and `save` (tools/node_state_sheet/labels.py)."""

import json

import pytest

from grand_project.detect import constants as DK
from tools.node_state_sheet import labels


def test_a_correction_names_a_state_or_none_and_may_exclude(tmp_path):
    f = tmp_path / "corrections.txt"
    f.write_text("# checked\nS1 red # failed hall\n\ns2 NONE\nS3 grey exclude\n")
    assert labels.read_corrections(f) == {"S1": ("red", False), "S2": (None, False), "S3": ("grey", True)}
    for bad in ("S1 purple\n", "S3 none exclude\n", "S3 grey maybe\n"):
        f.write_text(bad)
        with pytest.raises(ValueError, match="line 1"):
            labels.read_corrections(f)
    f.write_text("# only comments\n")
    assert not labels.holds_corrections(f) and not labels.holds_corrections(tmp_path / "missing.txt")


def _sheet(out, folder, states):
    out.mkdir()
    proposals = {f"S{k + 1}": {"shot": "a.png", "x": 10.0 * k, "y": 5.0, "state": s} for k, s in enumerate(states)}
    (out / "proposals.json").write_text(json.dumps({"folder": str(folder), "proposals": proposals}))


def test_save_applies_the_corrections(tmp_path):
    folder, out = tmp_path / "shots", tmp_path / "sheet"
    folder.mkdir()
    (folder / DK.NODE_STATE_TRUTH).write_text(json.dumps({"b.png": [{"x": 1, "y": 2, "state": "red"}]}))
    _sheet(out, folder, ["blue", "green", "grey", None, None, "blue"])
    (out / "corrections.txt").write_text("S2 grey\nS3 none\nS5 green\nS6 blue exclude\n")
    assert labels.save(folder, out) == 0
    saved = labels.read_states(folder)
    assert saved["b.png"] == [{"x": 1, "y": 2, "state": "red"}]  # other screenshots' states stay
    assert [(s["x"], s["state"], s.get("excluded", False)) for s in saved["a.png"]] == [
        (0.0, "blue", False),
        (10.0, "grey", False),  # corrected
        (40.0, "green", False),  # unsure, corrected; S3 (none) and S4 (unsure, never corrected) are left out
        (50.0, "blue", True),  # labelled, but covered
    ]


def test_save_refuses_other_folders_sheets_and_unknown_ids(tmp_path):
    folder, out = tmp_path / "shots", tmp_path / "sheet"
    folder.mkdir()
    _sheet(out, folder, ["blue"])
    (out / "corrections.txt").write_text("S9 grey\n")
    with pytest.raises(SystemExit, match="no such crop"):
        labels.save(folder, out)
    other = tmp_path / "other" / folder.name  # two folders of one name share the default output
    other.mkdir(parents=True)
    with pytest.raises(SystemExit, match="are of"):
        labels.save(other, out)
    assert not (other / DK.NODE_STATE_TRUTH).exists()


@pytest.mark.parametrize("now", [True, False])
def test_save_keeps_exclusions_as_states_json_has_them_now(tmp_path, now):
    folder, out = tmp_path / "shots", tmp_path / "sheet"
    folder.mkdir()
    _sheet(out, folder, ["blue"])
    data = json.loads((out / "proposals.json").read_text())
    if not now:
        data["proposals"]["S1"]["excluded"] = True  # excluded when the sheet was made, taken back since
        (out / "proposals.json").write_text(json.dumps(data))
    entry = {"x": 0.0, "y": 5.0, "state": "blue", **({"excluded": True} if now else {})}
    (folder / DK.NODE_STATE_TRUTH).write_text(json.dumps({"a.png": [entry]}))
    (out / "corrections.txt").write_text("S1 green\n")
    assert labels.save(folder, out) == 0
    assert labels.read_states(folder)["a.png"] == [{**entry, "state": "green"}]
