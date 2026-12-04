"""The command line of tools.node_state_sheet (the commands are described in its package docstring)."""

from __future__ import annotations

import argparse
from pathlib import Path

from grand_project.detect import constants as DK

from . import constants as K
from .decider import freeze, score
from .labels import read_proposals, save
from .sheets import draw_master, sheet


def main(argv: list[str] | None = None) -> int:
    """Parse the command line and run the command.

    Returns:
        The command's exit code.
    """
    from . import __doc__ as usage

    ap = argparse.ArgumentParser(description=usage, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("sheet", help="sheets of a folder's map nodes by proposed state, and the master sheet")
    p.add_argument("folder", type=Path)
    p.add_argument("--shots", nargs="*", default=[], help="only these screenshots (file names or stems)")
    p.add_argument("--every", type=int, default=1, help="every Nth screenshot")
    p.add_argument("--out", type=Path, help="default SHEET_OUT/<folder name>")
    for name, text in (
        ("master", "draw the master sheet again (after editing corrections.txt)"),
        ("save", "write the folder's states.json from the proposals and corrections.txt"),
    ):
        p = sub.add_parser(name, help=text)
        p.add_argument("folder", type=Path)
        p.add_argument("--out", type=Path, help="default SHEET_OUT/<folder name>")
    p = sub.add_parser("freeze", help="fit the decider on the NODE_STATE_SETS folders")
    p.add_argument("--leave-out", type=Path, action="append", help="a folder not to learn from (repeatable)")
    p.add_argument("--to", type=Path, help="default NODE_STATES_FILE")
    p = sub.add_parser("score", help="score a decider at a folder's hand-checked positions")
    p.add_argument("folder", type=Path)
    p.add_argument("--decider", type=Path, help="the decider file to score (default: one fitted without the folder)")
    a = ap.parse_args(argv)
    if a.cmd == "freeze":
        return freeze(a.leave_out, a.to or Path(DK.NODE_STATES_FILE))
    if a.cmd == "score":
        return score(a.folder, a.decider)
    out = a.out or K.SHEET_OUT / a.folder.name
    if a.cmd == "sheet":
        return sheet(a.folder, out, a.shots, a.every)
    if a.cmd == "master":
        read_proposals(a.folder, out)  # refuses another folder's sheets
        draw_master(out)
        return 0
    return save(a.folder, out)
