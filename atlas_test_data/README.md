# Test data (trimmed)

A small part of the author's own test set, so the tests and `python -m grand_project.detect score` can run on any computer:

| Folder | What |
|---|---|
| `screenshots/random_samples/`, `truth/` | 10 hand-labelled screenshots and their truth (+ `cities_truth.json`) |
| `screenshots/ocean/`, `truth_ocean/` | 10 hand-labelled ocean (Expedition) screenshots |
| `screenshots/crawl/` | the first 110 screenshots of a crawl across the atlas, plus the small atlas's 5 |
| `crawl_atlas/`, `small_atlas/` | finished atlases of those screenshots, with their cached detections |
| `res_atlases/` | 3 screenshots at 8 resolution / render scales, as atlases; `score_atlases.py` + baseline |
| `map_state_change/` | one area of the roa atlas before running maps (`pre-change/`), after (`post-change/`) and once per map run (`single-map/`), with the atlas of all three; map node states over time |

Map node states checked by hand (`tools/node_state_sheet`) are in a `states.json` next to the screenshots:
`map_state_change/*/` and `screenshots/random_samples/`, `screenshots/ocean/`: the state decider learns from all of
them (`freeze`); `score FOLDER` scores a folder with a decider fitted without it, and
`tests/node_states/test_map_state_change.py` fits its own without the `map_state_change` folders. The sheets they were
checked on are `map_state_change/node_state_sheets/<folder>/`: `proposals.json`, `corrections.txt` and
`master_sheet.png` (every map node's crop by id, framed in its checked state; pink: no map node). `sheet` / `master`
draw the pictures again.

It is stored with Git LFS and is NOT downloaded by a normal clone (see `.lfsconfig`). To get it:

    git lfs pull --include="atlas_test_data/**"

Training needs more data (tower shots, painted walls, the arborist rounds); that is not included.
