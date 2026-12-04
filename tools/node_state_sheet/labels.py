"""The hand-checked map node states: a folder's states.json, a sheet's corrections.txt, and `save` joining them."""

from __future__ import annotations

import json
from pathlib import Path

from grand_project.detect import constants as DK

CORRECTIONS_HEADER = (
    "# one per line: <id> <grey|blue|green|red|none> [exclude], e.g. S12 green; exclude keeps the label but\n"
    "# leaves the crop out of the decider's fit and the scores (the map node is covered)\n"
)


def read_states(folder: Path) -> dict:
    """A folder's hand-checked states ({screenshot file: [{x, y, state, excluded?}]}; {} without the file)."""
    f = Path(folder) / DK.NODE_STATE_TRUTH
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}


def read_corrections(path: Path) -> dict[str, tuple[str | None, bool]]:
    """A sheet's corrections: id -> (state, None for "none"; excluded).

    "S12 green" corrects a state, "S40 none" says it is no map node (or its state can't be told), "S7 grey exclude"
    keeps the label but leaves the crop out of the fit and the scores (the map node is covered: chat text, terrain).

    Raises:
        ValueError: A line that is not "<id> <state>" with a known state, optionally followed by "exclude" (a state,
            not "none").
    """
    out = {}
    for k, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        parts = [w.lower() for w in line.split()]
        ok = len(parts) == 2 and parts[1] in (*DK.NODE_STATES, "none")
        ok = ok or (len(parts) == 3 and parts[1] in DK.NODE_STATES and parts[2] == "exclude")
        if not ok:
            raise ValueError(f"{Path(path).name} line {k}: {line!r} is not '<id> <grey|blue|green|red|none> [exclude]'")
        out[parts[0].upper()] = (None if parts[1] == "none" else parts[1], len(parts) == 3)
    return out


def holds_corrections(path: Path) -> bool:
    """Whether a corrections file has a correction in it (not only comments)."""
    return Path(path).exists() and bool(read_corrections(path))


def read_proposals(folder: Path, out: Path) -> dict[str, dict]:
    """The proposals of the sheets in out (id -> shot, x, y, state, excluded?).

    Raises:
        SystemExit: The sheets are of another folder (two folders of one name share the default out).
    """
    data = json.loads((out / "proposals.json").read_text(encoding="utf-8"))
    if Path(data["folder"]).resolve() != Path(folder).resolve():
        raise SystemExit(f"the sheets in {out} are of {data['folder']}, not {folder}")
    return data["proposals"]


def is_excluded(proposal: dict, states: dict) -> bool:
    """Whether a proposal's crop is excluded: as its entry in states.json says now (it may have been edited since the
    sheet was made), else, without an entry there, as the proposal says."""
    at = (proposal["x"], proposal["y"])
    for s in states.get(proposal["shot"], []):
        if (round(float(s["x"]), 1), round(float(s["y"]), 1)) == at:
            return bool(s.get("excluded"))
    return bool(proposal.get("excluded"))


def save(folder: Path, out: Path) -> int:
    """Apply a sheet's corrections.txt to its proposals and write the folder's states.json (replacing the
    screenshots of this sheet; unsure proposals nobody corrected are left out). A crop excluded in states.json (as it
    is at saving, is_excluded) stays excluded, also when its state is corrected: only editing states.json takes that
    back."""
    proposals = read_proposals(folder, out)
    fixes = read_corrections(out / "corrections.txt")
    unknown = sorted(set(fixes) - set(proposals))
    if unknown:
        raise SystemExit(f"no such crop on the sheet: {', '.join(unknown)}")
    states = read_states(folder)
    kept = {sid for sid, p in proposals.items() if is_excluded(p, states)}  # before the sheet's shots are replaced
    for shot in {p["shot"] for p in proposals.values()}:
        states[shot] = []
    unsure = 0
    for sid, p in proposals.items():
        state, excluded = fixes.get(sid, (p["state"], False))
        if state is None:
            unsure += sid not in fixes
            continue
        entry = {"x": p["x"], "y": p["y"], "state": state}
        if excluded or sid in kept:
            entry["excluded"] = True  # labelled, but never fitted nor scored: what shows there isn't the map node
        states[p["shot"]].append(entry)
    target = Path(folder) / DK.NODE_STATE_TRUTH
    target.write_text(json.dumps(dict(sorted(states.items())), indent=1), encoding="utf-8")
    total = sum(len(v) for v in states.values())
    print(f"{total} map node states -> {target} ({len(fixes)} corrected, {unsure} unsure left out)")
    return 0
