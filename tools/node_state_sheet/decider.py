"""Fitting the map node state decider on the hand-checked states (``freeze``) and scoring it (``score``).

A folder is scored unseen: ``score FOLDER`` fits a decider without it (leave-one-folder-out) unless a decider file is
given, so the score says how the decider does on an area (or kind of map) it never learned from.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import numpy as np

from grand_project import core, icon_refs
from grand_project.detect import constants as DK
from grand_project.detect import node_states

from .labels import read_states


def training_rows(leave_out: list[Path] | None = None) -> list[tuple[np.ndarray, str, str]]:
    """The hand-checked map nodes the decider learns from: every NODE_STATE_SETS folder but those left out, as (crop
    of node_states.WIDE px centred on the map node, state, screenshot file); excluded ones never.

    Raises:
        SystemExit: No hand-checked map node in the folders.
    """
    left = {Path(f).resolve() for f in leave_out or []}
    folders = [Path(f) for f in DK.NODE_STATE_SETS if Path(f).resolve() not in left]
    rows = []
    for folder in folders:
        for shot, items in read_states(folder).items():
            img = core.read_screenshot(folder / shot)
            if img is None:
                continue
            for s in items:
                crop = None if s.get("excluded") else icon_refs.crop(img, s["x"], s["y"], node_states.WIDE)
                if crop is not None:
                    rows.append((crop, s["state"], shot))
    if not rows:
        raise SystemExit("no hand-checked map node states in " + ", ".join(str(f) for f in folders))
    return rows


def _fit(rows: list[tuple[np.ndarray, str, str]]) -> dict:
    try:
        return node_states.fit_decider([r[0] for r in rows], [r[1] for r in rows])
    except ValueError as e:
        raise SystemExit(str(e)) from e


def freeze(leave_out: list[Path] | None, to: Path) -> int:
    """Fit the decider on the NODE_STATE_SETS folders (but those left out) and save it to `to`."""
    rows = training_rows(leave_out)
    node_states.save_state_decider(to, _fit(rows))
    counts = Counter(r[1] for r in rows)
    print(f"decider fitted on {len(rows)} map nodes ({', '.join(f'{s} {counts[s]}' for s in DK.NODE_STATES)}) -> {to}")
    return 0


def score(folder: Path, decider_file: Path | None = None) -> int:
    """Name the states at a folder's hand-checked positions and print right / wrong / unsure per state.

    Args:
        folder: The screenshots folder (with its states.json).
        decider_file: The decider to score; None: one fitted without this folder (it never saw its screenshots).
    """
    if decider_file is None:
        rows = training_rows([folder])
        decider = _fit(rows)
        print(f"decider fitted without {Path(folder).name}, on {len(rows)} map nodes")
    else:
        decider = node_states.state_decider(decider_file)
        if not decider["states"]:
            raise SystemExit(f"no decider in {decider_file}")
    per: dict[str, Counter] = {}
    confusion: Counter = Counter()
    for shot, items in read_states(folder).items():
        img = core.read_screenshot(Path(folder) / shot)
        if img is None:
            continue
        for s in items:
            if s.get("excluded"):
                continue
            got = node_states.name_state(img, s["x"], s["y"], decider)[0]
            c = per.setdefault(s["state"], Counter())
            c["right" if got == s["state"] else "unsure" if got is None else "wrong"] += 1
            if got not in (None, s["state"]):
                confusion[f"{s['state']} called {got}"] += 1
    for state, c in per.items():
        print(f"{state:6s} {c['right']} right, {c['wrong']} wrong, {c['unsure']} unsure")
    for k, v in confusion.most_common(12):
        print(f"   {v} x {k}")
    return 0
