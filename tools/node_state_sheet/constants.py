"""Settings of the map node state sheets (tools.node_state_sheet)."""

from __future__ import annotations

from grand_project.detect import constants as DK

# where a folder's sheets, proposals.json and corrections.txt go (SHEET_OUT / <folder name>), next to the test data
# whose states.json they make; of the sheets' pictures only the master sheets are committed (.gitignore)
SHEET_OUT = DK.TESTS / "map_state_change" / "node_state_sheets"
SHEET_STATES = (*DK.NODE_STATES, None)  # one sheet per proposed state, None: unsure
SHEET_CROP = 48  # px around a map node in a tile (1080p)
SHEET_ZOOM = 2  # tiles are shown this many times bigger
SHEET_PER_ROW = 12  # tiles per row of a state sheet
SHEET_ROWS = 9  # rows per state sheet page
MASTER_PER_ROW = 20  # tiles per row of the master sheet (every crop of a folder, by id)
# the master sheet's tile frame per final state (BGR); "none" (not a map node, pink: apart from grey) and "unsure"
# (proposed unsure and never corrected: left out at save)
MASTER_COLOURS = {
    "grey": (160, 160, 160),
    "blue": (255, 140, 0),
    "green": (0, 200, 0),
    "red": (0, 0, 230),
    "none": (203, 170, 255),
    "unsure": (0, 200, 255),
}
MASTER_CORRECTED = (0, 230, 255)  # the "proposed>corrected" text under a crop corrections.txt changed (yellow)
