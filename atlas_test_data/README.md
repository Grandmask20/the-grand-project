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

Map node states checked by hand (`tools/node_state_sheet.py`) are in a `states.json` next to the screenshots:
`map_state_change/*/` (the state namer's pictures come from these). The hand-labelled `screenshots/random_samples/`
and `screenshots/ocean/` get theirs once those are checked; `detect score` scores the states there and never takes
pictures from them.

It is stored with Git LFS and is NOT downloaded by a normal clone (see `.lfsconfig`). To get it:

    git lfs pull --include="atlas_test_data/**"

Training needs more data (tower shots, painted walls, the arborist rounds); that is not included.
