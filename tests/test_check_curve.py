"""The atlas-wide check (finalize.check): the order its path check scores links in (_curve_keys: along the atlas, cell
by cell), the decoded screenshots it keeps, where its closing numbers go."""

import numpy as np

from grand_project.finalize.check import _curve_keys


def test_the_curve_walks_every_cell_once_each_next_to_the_last():
    cells = np.array([[x, y] for y in range(8) for x in range(8)], float) * 200 + [37.0, -12.0]
    keys = _curve_keys(cells, 200.0)
    assert sorted(keys.tolist()) == list(range(64))  # every cell, once
    walk = cells[np.argsort(keys)]
    steps = np.abs(np.diff(walk, axis=0)).sum(1)
    assert np.all(steps == 200)  # each cell next to the one before


def test_one_point_and_a_line():
    assert _curve_keys(np.array([[5.0, 5.0]]), 200.0).tolist() == [0]
    line = np.array([[x * 200.0, 0.0] for x in range(5)])
    walk = line[np.argsort(_curve_keys(line, 200.0), kind="stable")]
    assert np.all(np.abs(np.diff(walk[:, 0])) <= 3 * 200)  # (close along the curve stays close on the atlas)


def test_the_check_keeps_fewer_decoded_screenshots_while_it_runs(monkeypatch):
    # (its own caches keep what it works out; placing's 90 only held ~540 MB more at its peak - roa: the same result)
    from grand_project import core
    from grand_project.finalize import check

    seen = []
    monkeypatch.setattr(check, "_finalize", lambda atlas, log=None: seen.append(atlas.IMAGE_CACHE) or {})
    at = core.Atlas()
    check.finalize(at)
    assert seen == [check.FINAL_IMAGE_CACHE] and at.IMAGE_CACHE == core.Atlas.IMAGE_CACHE  # (placing's again after)
    assert "IMAGE_CACHE" not in vars(at)


def test_the_check_trims_a_cache_a_placement_just_filled(monkeypatch):
    # (lowered, it was trimmed only at the next new read: all 90 kept when every read was a hit - CodeRabbit)
    import numpy as np

    from grand_project import core
    from grand_project.finalize import check

    at = core.Atlas()
    for k in range(check.FINAL_IMAGE_CACHE + 10):
        at._images[f"s{k}.png"] = np.zeros((2, 2, 3), np.uint8)
    seen = []
    monkeypatch.setattr(check, "_finalize", lambda atlas, log=None: seen.append(len(atlas._images)) or {})
    check.finalize(at)
    assert seen == [check.FINAL_IMAGE_CACHE] and "s0.png" not in at._images  # (the oldest let go)


def test_the_checks_own_numbers_go_to_the_log_file_not_the_callers_log(monkeypatch):
    # (the app's Log tab said "final: nodes_kept 9064, ..." next to the top bar's 9063 maps, one deleted by hand:
    # developer detail, and one count everywhere - user's rule)
    from grand_project import core
    from grand_project.finalize import check

    in_file, said = [], []
    monkeypatch.setattr(check, "_log", in_file.append)
    check.finalize(core.Atlas(), log=said.append)
    assert said and not any(s.startswith("final:") for s in said)  # (its other lines still reach the caller)
    assert len(in_file) == 1 and in_file[0].startswith("final: nodes_kept 0")
    check.finalize(core.Atlas(), log=None)  # (a local re-check's sub-check: none asked for)
    assert len(in_file) == 1
