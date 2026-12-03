"""Hand-check map node states and fit the state decider (grand_project/detect/node_states.py).

    python -m tools.node_state_sheet sheet FOLDER [--shots NAME ...] [--every N] [--out DIR]
    python -m tools.node_state_sheet master FOLDER [--out DIR]
    python -m tools.node_state_sheet save FOLDER [--out DIR]
    python -m tools.node_state_sheet freeze [--leave-out FOLDER ...] [--to FILE]
    python -m tools.node_state_sheet score FOLDER [--decider FILE]

sheet   crops of the map nodes of a folder's screenshots grouped by the state proposed for each (the decider's), every
        crop with an id (S1, S2 ...): sheet_<state>_<page>.png, master_sheet.png (every crop by id), proposals.json and
        an empty corrections.txt in DIR (default SHEET_OUT/<folder name>).
master  draws master_sheet.png again with the corrections so far (each crop framed in its corrected state).
save    applies corrections.txt (only what the sheet got wrong, one per line: "S12 green", "S40 none" for no map node
        or a state that can't be told, "S7 grey exclude" for a covered map node: labelled but never fitted nor scored)
        and writes the folder's states.json ({screenshot file: [{x, y, state}]}, screen px at 1080p).
freeze  fits the decider (node_states.fit_decider) on the states.json of every NODE_STATE_SETS folder (--leave-out a
        folder, repeatable) and saves it to NODE_STATES_FILE (or --to).
score   names the states at a folder's states.json positions and prints right / wrong / unsure per state, with a
        decider fitted without that folder (unseen), or --decider a file.

Modules: labels (states.json, corrections.txt, save), sheets (the sheets and the master sheet), decider (the
training rows, freeze, score), cli (the command line), constants.
"""

from .cli import main
from .decider import freeze, score, training_rows
from .labels import read_corrections, read_states, save
from .sheets import draw_master, sheet

__all__ = [
    "draw_master",
    "freeze",
    "main",
    "read_corrections",
    "read_states",
    "save",
    "score",
    "sheet",
    "training_rows",
]
