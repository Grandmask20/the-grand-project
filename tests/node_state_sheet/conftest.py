"""Shared setup of the node state sheet tests (the project-wide fixtures are in ``tests/conftest.py``)."""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np
import pytest

from grand_project.detect import constants as DK
from tests.node_states.drawing import screenshot

SPOTS = [(300, 300, "blue"), (500, 300, "green"), (700, 300, "grey"), (900, 300, "blue")]  # every screenshot's


def labelled_folder(root: Path, name: str, seeds: tuple[int, ...]) -> Path:
    """A folder of screenshots (one per seed, the SPOTS map nodes on noise) and their hand-checked states.json."""
    folder = root / name
    folder.mkdir()
    states = {}
    for seed in seeds:
        shot = f"2694490_202611212000{seed:02d}_1.png"
        cv2.imwrite(str(folder / shot), screenshot(np.random.default_rng(seed), SPOTS))
        states[shot] = [{"x": x, "y": y, "state": s} for x, y, s in SPOTS]
    (folder / DK.NODE_STATE_TRUTH).write_text(json.dumps(states))
    return folder


@pytest.fixture
def folders(tmp_path, monkeypatch) -> tuple[Path, Path]:
    """Two hand-checked folders (two screenshots each) as the NODE_STATE_SETS, no decider file yet."""
    a, b = labelled_folder(tmp_path, "a", (0, 1)), labelled_folder(tmp_path, "b", (2, 3))
    monkeypatch.setattr(DK, "NODE_STATES_FILE", tmp_path / "decider.npz")
    monkeypatch.setattr(DK, "NODE_STATE_SETS", [a, b])
    return a, b
