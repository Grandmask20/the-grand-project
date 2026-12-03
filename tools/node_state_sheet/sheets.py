"""Contact sheets of a folder's map nodes for checking their states by hand.

``sheet`` crops every map node of the folder's screenshots and gives each an id (S1, S2 ...): one sheet per proposed
state (``sheet_<state>_<page>.png``), ``proposals.json`` (id -> screenshot, x, y, state) and an empty
``corrections.txt``, then the master sheet. ``draw_master`` draws every crop by id on one ``master_sheet.png``, framed
in its state after the corrections (labels.read_corrections), so it can be drawn again after each round of
corrections without the screenshots being detected again.
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

from grand_project import core, icon_refs
from grand_project.detect import constants as DK
from grand_project.detect import node_states

from . import constants as K
from .labels import CORRECTIONS_HEADER, holds_corrections, is_excluded, read_corrections, read_states


def _truth_maps(folder: Path) -> dict:
    """The truth.json maps of a TRUTH_SETS screenshot folder ({screenshot file: [(x, y)]}), {} for other folders."""
    for truth, shots in DK.TRUTH_SETS:
        if Path(shots).resolve() == Path(folder).resolve() and truth.exists():
            return {
                name: [(m["x"], m["y"]) for m in t["maps"] if not {"ui", "hidden"} & set(m["flags"])]
                for name, t in json.loads(truth.read_text(encoding="utf-8")).items()
            }
    return {}


def _positions(path: Path, img: np.ndarray, known: dict, truth: dict) -> list[tuple[float, float, str | None, bool]]:
    """Where a screenshot's map nodes are, with their checked state and whether they are excluded when states.json has
    them: from states.json, else the folder's truth.json maps, else the detector (its map nodes that are not
    hidden)."""
    if path.name in known:
        return [(s["x"], s["y"], s["state"], bool(s.get("excluded"))) for s in known[path.name]]
    if path.name in truth:
        return [(x, y, None, False) for x, y in truth[path.name]]
    from grand_project.detect import detect

    return [(n["x"], n["y"], None, False) for n in detect(img)["nodes"] if not n.get("hidden")]


def _tile(crop: np.ndarray | None, lines: list[tuple[str, tuple]], frame: tuple | None = None) -> np.ndarray:
    """One crop shown SHEET_ZOOM times bigger with lines of text (text, BGR colour) under it, framed in a colour."""
    side, pad = K.SHEET_CROP * K.SHEET_ZOOM, 4 if frame else 0
    tile = np.full((side + 2 * pad + 16 * len(lines), side + 2 * pad, 3), 25, np.uint8)
    if frame:
        tile[: side + 2 * pad] = frame
    tile[pad : pad + side, pad : pad + side] = (
        0 if crop is None else cv2.resize(crop, (side, side), interpolation=cv2.INTER_NEAREST)
    )
    for k, (text, colour) in enumerate(lines):
        at = (4, side + 2 * pad + 13 + 16 * k)
        cv2.putText(tile, text, at, cv2.FONT_HERSHEY_SIMPLEX, 0.42, colour, 1, cv2.LINE_AA)
    return tile


def _grid(tiles: list[np.ndarray], per_row: int) -> np.ndarray:
    """Tiles in rows of per_row, the last row filled up with black."""
    tiles = tiles + [np.zeros_like(tiles[0])] * (-len(tiles) % per_row)
    return np.vstack([np.hstack(tiles[i : i + per_row]) for i in range(0, len(tiles), per_row)])


def sheet(folder: Path, out: Path, shots: list[str], every: int) -> int:
    """Write the state sheets, proposals.json, corrections.txt and the master sheet for a folder's screenshots.

    Positions come from the folder's states.json when it has the screenshot (with their checked state), else from its
    truth.json maps, else from the detector; states not checked yet are the decider's (unsure without one).
    """
    if holds_corrections(out / "corrections.txt"):
        # new sheets number their crops anew: the corrections would land on other crops
        raise SystemExit(
            f"{out / 'corrections.txt'} holds corrections for the sheets there now: save them (save), then empty it"
        )
    paths = core.screenshots_in(folder)
    if shots:
        want = set(shots)
        paths = [p for p in paths if p.name in want or p.stem in want]
    paths = paths[:: max(1, every)]
    known, truth = read_states(folder), _truth_maps(folder)
    decider = node_states.state_decider()
    proposals, tiles = {}, {s: [] for s in K.SHEET_STATES}
    for path in paths:
        img = core.read_screenshot(path)
        if img is None:
            continue
        for x, y, state, excluded in _positions(path, img, known, truth):
            if icon_refs.crop(img, x, y) is None:
                continue
            if state is None:
                state = node_states.name_state(img, x, y, decider)[0]
            sid = f"S{len(proposals) + 1}"
            proposals[sid] = {"shot": path.name, "x": round(float(x), 1), "y": round(float(y), 1), "state": state}
            if excluded:
                proposals[sid]["excluded"] = True  # save keeps it
            tiles[state].append(_tile(icon_refs.crop(img, x, y, K.SHEET_CROP), [(sid, (255, 255, 255))]))
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("sheet_*.png"):
        old.unlink()
    per = K.SHEET_PER_ROW * K.SHEET_ROWS
    for state, items in tiles.items():
        for page in range(0, len(items), per):
            name = f"sheet_{state or 'unsure'}_{page // per + 1}.png"
            core.write_png(out / name, _grid(items[page : page + per], K.SHEET_PER_ROW))
    (out / "proposals.json").write_text(json.dumps({"folder": str(folder), "proposals": proposals}), encoding="utf-8")
    if not (out / "corrections.txt").exists():
        (out / "corrections.txt").write_text(CORRECTIONS_HEADER, encoding="utf-8")
    counts = Counter(p["state"] or "unsure" for p in proposals.values())
    print(
        f"{len(proposals)} map nodes of {len(paths)} screenshots -> {out}: "
        + ", ".join(f"{k} {v}" for k, v in counts.items())
    )
    draw_master(out)
    return 0


def draw_master(out: Path) -> Path | None:
    """Draw master_sheet.png: every crop of a sheet by id, framed in its state after corrections.txt (MASTER_COLOURS),
    "proposed>corrected" in yellow under a crop the corrections changed ("excl" when it is excluded).

    Returns:
        The master sheet's path, or None without any crop (an older master sheet is removed).
    """
    data = json.loads((out / "proposals.json").read_text(encoding="utf-8"))
    folder, fixes = Path(data["folder"]), read_corrections(out / "corrections.txt")
    states = read_states(folder)
    target = out / "master_sheet.png"
    if not data["proposals"]:
        target.unlink(missing_ok=True)
        print(f"no crops on the sheets in {out}: no master sheet")
        return None
    images, tiles = {}, []
    for sid, p in sorted(data["proposals"].items(), key=lambda kv: int(kv[0][1:])):
        if p["shot"] not in images:
            images[p["shot"]] = core.read_screenshot(folder / p["shot"])
        img = images[p["shot"]]
        crop = None if img is None else icon_refs.crop(img, p["x"], p["y"], K.SHEET_CROP)
        proposed, kept = p["state"] or "unsure", is_excluded(p, states)
        if sid in fixes:
            state, excluded = fixes[sid]
            final = state or "none"
            excluded = state is not None and (excluded or kept)
            note = (f"{proposed}>{final}" + (" excl" if excluded else ""), K.MASTER_CORRECTED)
        else:
            final, note = proposed, (proposed + (" excl" if kept else ""), (200, 200, 200))
        tiles.append(_tile(crop, [(sid, (255, 255, 255)), note], K.MASTER_COLOURS[final]))
    core.write_png(target, _grid(tiles, K.MASTER_PER_ROW))
    print(f"master sheet of {len(tiles)} crops -> {target}")
    return target
