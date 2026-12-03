"""Find, details, the screenshots of a spot and the route graph (app.query: the AtlasSession part)."""

from __future__ import annotations

import cv2
import numpy as np
import pytest

from grand_project.app.session import AtlasSession
from tests.webmap_data import make_atlas


@pytest.fixture
def opened(tmp_path):
    s = AtlasSession(settings={}, worker=False)
    path, pts, _img = make_atlas(tmp_path)
    s.open_atlas(path)
    # opening starts the locked-stronghold search, which ends with a model rebuild: waited for, as the server tests
    # do (a test changed the model before it, and a read of the tiles' source, put in place at its end, missed it)
    t = getattr(s, "_lock_thread", None)
    if t:
        t.join(60)
        assert not t.is_alive(), "the locked-stronghold search didn't end"
    yield s, path, pts
    s.shutdown()


def test_search_needs_an_atlas_and_text(tmp_path):
    s = AtlasSession(settings={}, worker=False)
    try:
        assert s.search("vaal") == {"results": []}
    finally:
        s.shutdown()


def test_search_coordinates_go_there(opened):
    s, _path, _pts = opened
    assert s.search("") == {"results": []}
    assert s.search(" 120, -45.5 ") == {"goto": [120.0, -45.5]}
    assert s.search("120 -45") == {"goto": [120.0, -45.0]}


def test_search_finds_bookmarks_landmarks_and_map_numbers(opened):
    s, _path, _pts = opened
    rows = s.search("farm")["results"]
    assert [(r["kind"], r["id"]) for r in rows] == [("bookmark", 0)]
    assert all({"label", "x", "y"} <= r.keys() for r in rows)
    assert [r["kind"] for r in s.search("vaal")["results"]] == ["landmark"]
    assert [(r["kind"], r["id"], r["label"]) for r in s.search("#3")["results"]] == [("node", 3, "Map #3")]
    assert s.search("#99999")["results"] == []  # no such map
    assert s.search("nothing like this")["results"] == []
    assert [r["id"] for r in s.search("map 3")["results"]] == [3]  # (as "#3")


def test_search_scores_each_icon_name_once(opened, monkeypatch):
    """Every map with the same icon: its name is scored once, not once per map (self review: thousands of maps)."""
    from grand_project.app import query
    from grand_project.app.icons import icon_name

    s, _path, _pts = opened
    for n in s.V["nodes"]:
        n["icons"] = ["Abyss"]
    calls = []
    real = query.find_score
    monkeypatch.setattr(query, "find_score", lambda q, name, more="": calls.append(name) or real(q, name, more))
    rows = s.search("abyss")["results"]
    assert {r["id"] for r in rows if r["kind"] == "node"} == {
        v for v, n in enumerate(s.V["nodes"]) if n["status"] != "removed"
    }
    assert calls.count(icon_name("Abyss")) == 1


def test_search_rows_are_named_as_the_page_names_them(opened):
    s, _path, _pts = opened
    farm = s.search("farm")["results"][0]
    assert (
        farm["label"] == "farm <here>" and farm["note"] and farm["map"] is None
    )  # (no "[bookmark]", its group under it)
    vaal = s.search("vaal")["results"][0]
    assert "seen" not in vaal["label"] and vaal["icon"]  # (its place picture)
    assert all({"icon", "map", "icons", "note", "bookmarked"} <= r.keys() for r in s.search("a")["results"])


def test_a_landmarks_row_has_its_map_and_its_icons(opened):
    s, _path, _pts = opened
    vaal = next(r for r in s.search("vaal")["results"] if r["kind"] == "landmark")
    v = next(k for k, n in enumerate(s.V["nodes"]) if n.get("icons"))
    s.D.setdefault("landmark_node", {})[vaal["id"]] = v  # (item_node has none for a landmark: CodeRabbit)
    row = next(r for r in s.search("vaal")["results"] if r["kind"] == "landmark")
    assert row["map"] == v and row["icons"] and row["note"].startswith(f"on map #{v}")


def test_find_score_is_loose_and_ranks():
    from grand_project.app.query import find_score

    assert find_score("abyss", "Abyss") > find_score("abyss", "Abyssal Depths") > find_score("abyss", "", "abyss")
    assert find_score("depths abys", "Abyssal Depths") is not None  # words in any order, each a word's start
    assert find_score("abysal", "Abyssal Depths") is not None  # a typo
    assert find_score("abydep", "Abyssal Depths") is not None  # letters in order
    assert find_score("tower", "Abyssal Depths") is None
    assert find_score("ab", "Lab") is not None and find_score("xb", "Lab") is None  # (short: as typed)
    assert find_score("東京", "東京") == 110 and find_score("東", "東京 farm") == 100  # any letters (CodeRabbit)
    assert find_score("!!", "boss !!") is not None and find_score("!!", "boss") is None  # punctuation as typed


def test_find_score_in_order_stops_at_a_matchs_reach():
    from grand_project.app.query import _in_order

    assert _in_order("abz", "a" * 10000) is None  # (a long note: each start scans 6 letters, not the rest)
    assert _in_order("abd", "xxabcdxx") == 40.0 and _in_order("abd", "a" + "x" * 10 + "bd") is None


def test_type_list_and_list_of_one_type(opened):
    s, _path, pts = opened
    s.set_landmark(pts[6][0], pts[6][1], "Tower", on="map")
    sections = {sec["title"]: sec["rows"] for sec in s.types()["sections"]}
    places = {r["label"]: r for r in sections["Places"]}
    assert places["Tower"]["count"] == 1 and places["Tower"]["shown"]
    rows = s.list_type("Tower")
    assert [r["kind"] for r in rows] == ["landmark"]
    assert abs(rows[0]["x"] - pts[6][0]) < 50 and abs(rows[0]["y"] - pts[6][1]) < 50
    assert s.list_type("No such type") == []


def test_a_path_is_picked_along_the_line_drawn_even_where_it_stops_short_of_its_map(opened):
    # (its ends were moved onto its maps, so a long first leg ending away from its map was looked for along another
    # line: user, map #257 - #11923 on the crawl atlas couldn't be clicked)
    s, _path, _pts = opened
    k, p = next((k, p) for k, p in enumerate(s.V["paths"]) if p["a"] != p["b"])
    a, b = s.V["nodes"][p["a"]], s.V["nodes"][p["b"]]
    # a bent line: from beside map a (30 units off) straight out sideways, then to map b
    off = (a["x"] - 30, a["y"])
    bend = (off[0], (a["y"] + b["y"]) / 2 + 200)
    p["line"] = [list(off), list(bend), [b["x"], b["y"]]]
    mid = (off[0], off[1] + (bend[1] - off[1]) * 0.6)  # on its first leg, as drawn
    assert s._pick_path(mid[0], mid[1], 2.0, s._flags()) == ("path", k)


def test_a_bookmark_on_a_map_is_that_map(opened):
    # (its pin and the map were two selections on one spot: user)
    s, _path, pts = opened
    n = s.V["nodes"][1]
    on_map = s.add_bookmark(n["x"] + 5, n["y"] - 5, "on the map")
    alone = s.add_bookmark(n["x"] + 900, n["y"] + 900, "on its own")
    d = s.info("bookmark", on_map)
    assert (d["kind"], d["id"]) == ("node", 1) and d["bookmark"] == on_map
    assert s.info("bookmark", alone)["kind"] == "bookmark"
    assert s.bookmark_node(alone) is None


def test_details_of_a_map(opened):
    s, _path, _pts = opened
    d = s.info("node", 1)
    assert isinstance(d, dict) and d
    # (the selected box's details: screenshots that show it, why it is a map, the last re-check's version)
    assert d["seen"] is None or len(d["seen"]) == 2
    assert d["reason"] and d["lines"][2 : 2 + len(d["reason"])] == d["reason"]  # (its position line follows)
    assert "detected" in d


def test_route_graph_holds_shown_maps_and_their_paths(opened):
    s, _path, _pts = opened
    g = s.graph()
    ids = {n["id"] for n in g["nodes"]}
    assert ids and all({"x", "y", "icons", "status", "state", "count"} <= n.keys() for n in g["nodes"])
    assert all(n["count"] >= len(n["icons"]) for n in g["nodes"])  # (each icon, not each type)
    assert all(set(n["landmark"]) == {"kind", "name"} for n in g["nodes"] if "landmark" in n)
    assert all(e["a"] in ids and e["b"] in ids for e in g["edges"])
    assert all(s.V["paths"][e["id"]]["a"] == e["a"] for e in g["edges"])  # (the path's own id)
    assert any("line" in e for e in g["edges"])  # a bent path keeps its line


def test_screenshots_of_a_spot(opened, tmp_path):
    s, _path, pts = opened
    x, y = pts[1]
    found = s.sources(x, y)
    assert [f["name"] for f in found] == ["a"] and not found[0]["exists"]  # the test atlas has no picture yet
    assert found[0]["box"] is None  # (no saved detection)
    assert s.screenshot_jpeg("a") is None
    cv2.imwrite(str(tmp_path / "a.png"), np.full((1080, 1920, 3), 120, np.uint8))
    assert s.sources(x, y)[0]["exists"]
    jpeg = s.screenshot_jpeg("a", width=480)
    img = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    assert img.shape[:2] == (270, 480)
    assert s.screenshot_jpeg("missing") is None
    assert s.sources(10**7, 10**7) == []  # off every screenshot


def test_a_maps_details_name_its_connected_maps_and_their_paths(opened):
    s, _path, pts = opened
    info = s.info("node", 2)
    # paths 1-2, 2-3 and the Abyss link 2-7 (its own line: three points)
    assert info["connected"] == [1, 3, 7]
    assert len(info["links"]) == 3 and any(len(line) == 3 for line in info["links"])
    assert info["heading"] == "Map #2" and info["icons"] == [{"name": "Ritual", "label": "Ritual"}]
    assert "Ritual" in info["title"] and "Ritual" not in info["heading"]  # (the box shows the icons as pictures)
    assert s.info("node", 0)["connected"] == [1]  # (not the removed map 15: the map doesn't draw that path)


def test_a_crop_of_the_ground_is_for_its_atlas_only(opened):
    s, _path, pts = opened
    x, y = pts[0]
    data = s.crop_jpeg(x, y, s.generation)
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    assert img.shape[:2] == (64, 64)
    assert s.crop_jpeg(x, y, s.generation + 1) is None  # asked for another atlas: none made
    assert s.crop_jpeg(-1e6, -1e6, s.generation) is None  # no ground there


def test_a_crop_is_cut_from_one_map_image(opened, monkeypatch):
    """A map image put in while a crop is cut (its grid and tiles changed, its version not yet: set_terrain's order):
    the crop still comes from the one map image it started on (it read the grid and the tiles at different moments:
    CodeRabbit)."""
    s, _path, pts = opened
    whole = s.crop_jpeg(*pts[0], s.generation)
    assert whole is not None
    s._tiles.clear()  # (each tile made again below, from the tiling the crop holds)
    real = s._tile_from

    def mid_change(*a, **k):
        s.grid, s._raster, s._sharp = None, None, None  # (the new map image half put in)
        return real(*a, **k)

    monkeypatch.setattr(s, "_tile_from", mid_change)
    assert s.crop_jpeg(*pts[0], s.generation) == whole


def test_crops_are_not_kept_by_the_browser(opened):
    """Their address starts over with each run of the app: another atlas's could match it later (CodeRabbit)."""
    from grand_project.app import server

    sent = []

    class FakeHandler:
        S = opened[0]

        def _bytes(self, data, ctype, cache=True):
            sent.append(cache)

    x, y = opened[2][0]
    server.Handler.get_crop(FakeHandler(), {"x": [str(x)], "y": [str(y)], "g": [str(opened[0].generation)]})
    assert sent == [False]


def test_a_rows_picture_is_cut_at_its_map_not_at_the_icon(opened):
    s, _path, pts = opened
    rows = s.search("ritual")["results"]
    on_map = [r for r in rows if r["kind"] == "node"]
    assert on_map and on_map[0]["at"] is None  # (a map: where it is)
    vaal = next(r for r in s.search("vaal")["results"] if r["kind"] == "landmark")
    v = next(k for k, n in enumerate(s.V["nodes"]) if not n.get("tower") and n["status"] != "removed")
    s.D.setdefault("landmark_node", {})[vaal["id"]] = v
    row = next(r for r in s.search("vaal")["results"] if r["kind"] == "landmark")
    assert row["at"] == [s.V["nodes"][v]["x"], s.V["nodes"][v]["y"]]
    s.V["nodes"][v]["tower"] = True  # on a tower: cut where it is (user)
    row = next(r for r in s.search("vaal")["results"] if r["kind"] == "landmark")
    assert row["at"] is None


def test_a_screenshot_of_a_spot_frames_the_map_node_with_its_rf_detr_box(opened):
    """Its saved detection's box of the map node there (in its px), where it found one with RF-DETR."""
    import json

    from grand_project.detect.constants import DETECTOR_ID
    from grand_project.finalize import traces

    s, _path, pts = opened
    f = s.atlas.frames[0]
    f["sha"] = "cd" * 32
    (px, py) = (s.sources(*pts[1])[0][k] for k in ("px", "py"))
    box = [round(px - 19.4, 1), round(py - 19.4, 1), round(px + 19.4, 1), round(py + 19.4, 1)]
    record = {"nodes": [{"x": px, "y": py, "box": box}], "edges": [], "dash_pts": [], "amber_pts": [],
              "seen_grid": ["1"], "wall_grid": ["0"]}  # fmt: skip
    s.atlas.frames_dir.mkdir(parents=True, exist_ok=True)
    (s.atlas.frames_dir / f"{f['sha'][:16]}_{DETECTOR_ID}.json").write_text(json.dumps(record))
    traces._SAVED.pop(f["sha"], None)
    try:
        assert s.sources(*pts[1])[0]["box"] == box
        assert s.sources(*pts[2])[0]["box"] is None  # (another map: outside the box)
    finally:
        traces._SAVED.pop(f["sha"], None)


def test_a_maps_screenshots_split_into_clear_ones_and_the_rest_of_its_area(tmp_path):
    # (user's split: clear = detection saw the map there and the HUD doesn't cover its spot; the area = every
    # screenshot of the spot, detection or not. The box said detection's count, its window every screenshot: 5 and 7)
    import json

    from grand_project import core

    path, pts, _img = make_atlas(tmp_path)
    data = json.loads(path.read_text(encoding="utf-8"))
    frame = data["frames"][0]
    H = core.screen_to_atlas(np.array(frame["M"], float), core.Atlas.frame_R(frame))
    grid = np.array([[x, y] for y in range(20, 1080, 40) for x in range(20, 1920, 40)], float)
    on_hud = grid[core.on_hud_mask(grid, frame["w"], frame["h"])]
    assert len(on_hud)  # (the game's HUD has a place on a 1920 x 1080 screenshot)
    hx, hy = core.persp(H, on_hud[:1])[0]
    nodes = data["final"]["nodes"]
    nodes[1]["frames"] = ["a"]  # detection saw it in "a", nothing over it
    nodes[2]["frames"] = []  # covered by "a", detection didn't see it there
    nodes.append({**nodes[1], "id": len(nodes), "x": float(hx), "y": float(hy), "frames": ["a"]})  # under the HUD
    path.write_text(json.dumps(data), encoding="utf-8")
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(path)
        hud = len(nodes) - 1
        assert [(f["name"], f["found"], f["clear"]) for f in s.sources(0, 0, 1)] == [("a", True, True)]  # (its spot)
        assert [(f["found"], f["clear"]) for f in s.sources(0, 0, 2)] == [(False, False)]
        assert [(f["found"], f["clear"]) for f in s.sources(0, 0, hud)] == [(True, False)]
        # a spot on no map (or a map no longer there): its area alone
        x, y = pts[1]
        assert [set(f) for f in s.sources(x, y)] == [{"name", "w", "h", "px", "py", "box", "exists"}]
        assert s.sources(x, y, 10**6) == s.sources(x, y)
        # the box's numbers ("Screenshots: 1/1"), and its details' line, from the same split
        assert [s.info("node", i)["seen"] for i in (1, 2, hud)] == [[1, 1], [0, 1], [0, 1]]
        assert "seen clearly in 1 of the 1 screenshot(s) of its area" in s.info("node", 1)["lines"]
        # a map added by hand: none found it, its area counted as any map's
        s.edit_map(1500.0, 1000.0, "add")
        mine = next(i for i, n in enumerate(s.V["nodes"]) if n.get("origin") == "by you")
        info = s.info("node", mine)
        assert info["seen"] == [0, len(s.sources(1500.0, 1000.0))] and info["added"]
    finally:
        s.shutdown()


def _hud_atlas(tmp_path):
    """make_atlas with two screenshots of the same view, and three maps: one both show clearly (#1), one under the HUD
    in both (found there by detection anyway), one under the HUD detection missed; its Vaal city found in 1 of 1."""
    import json

    from grand_project import core

    path, pts, _img = make_atlas(tmp_path)
    data = json.loads(path.read_text(encoding="utf-8"))
    frame = data["frames"][0]
    data["frames"].append({**frame, "name": "b", "path": str(tmp_path / "b.png")})
    H = core.screen_to_atlas(np.array(frame["M"], float), core.Atlas.frame_R(frame))
    grid = np.array([[x, y] for y in range(20, 1080, 40) for x in range(20, 1920, 40)], float)
    hx, hy = core.persp(H, grid[core.on_hud_mask(grid, frame["w"], frame["h"])][:1])[0]
    nodes = data["final"]["nodes"]
    nodes[1]["frames"] = ["a", "b"]
    nodes.append({**nodes[1], "id": len(nodes), "x": float(hx), "y": float(hy), "frames": ["a", "b"]})
    nodes.append({**nodes[1], "id": len(nodes), "x": float(hx) + 1, "y": float(hy), "frames": []})
    data["final"]["landmarks"][0].update(n=1, could=1)
    path.write_text(json.dumps(data), encoding="utf-8")
    return path, len(nodes) - 2, len(nodes) - 1


def test_finds_2_plus_filter_and_a_maps_reasons_count_the_screenshots_that_show_it_clearly(tmp_path):
    # (app check: Find's "only what 2+ screenshots show" and "confirmed by several screenshots" counted detection's own,
    # the HUD over the map too, while its box said "Screenshots: 0/2"; one count, user's rule)
    path, hud, _missed = _hud_atlas(tmp_path)
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(path)
        assert s.D["clear"][1] == 2 and s.D["clear"][hud] == 0
        assert s.info("node", hud)["seen"] == [0, 2]
        s.set_ui_settings({"multi_only": True})
        shown = {n["id"] for n in s.graph()["nodes"]}
        assert 1 in shown and hud not in shown  # (found in 2, under the HUD in both: shows clearly in none)
        assert "confirmed by several screenshots" in s.info("node", 1)["reason"]
        assert "confirmed by detection, though no screenshot shows it clearly" in s.info("node", hud)["reason"]
        # its city's own line: how often detection found it, not "of" the check's own count ("1 of 1" by "Seen: 1 of 2")
        lines = s.info("landmark", 0)["lines"]
        assert "found in 1 screenshot(s)" in lines and not any(" of 1 screenshot" in ln for ln in lines)
    finally:
        s.shutdown()


def test_a_maps_screenshots_say_the_hud_whenever_it_covers_its_spot(tmp_path):
    # (app check: detection missed a map under the HUD, and the window said "not found": the HUD is why)
    path, hud, missed = _hud_atlas(tmp_path)
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(path)
        assert {(f["found"], f["hud"], f["clear"]) for f in s.sources(0, 0, hud)} == {(True, True, False)}
        assert {(f["found"], f["hud"], f["clear"]) for f in s.sources(0, 0, missed)} == {(False, True, False)}
        assert {(f["found"], f["hud"], f["clear"]) for f in s.sources(0, 0, 1)} == {(True, False, True)}
    finally:
        s.shutdown()


@pytest.mark.parametrize("ask", ["graph", "pick_path"])
def test_a_rebuild_while_the_graph_or_a_path_pick_is_read_never_mixes_two_models(opened, monkeypatch, ask):
    # (they read the session's model part by part: a rebuild with fewer maps in between had a map looked up past its
    # end, a 500: CodeRabbit)
    s, _path, pts = opened
    real = type(s).node_shown

    def rebuilt(self, i, fl, src=None):
        if s.V["nodes"] and len(s.V["nodes"]) > 1:  # a rebuild lands as the first map is looked at: one map left
            small = {**s.V, "nodes": s.V["nodes"][:1], "paths": []}
            s.V = small
            s._source = s._source.with_(V=small, D={**s.D, "clear": s.D["clear"][:1]})
        return real(self, i, fl, src)

    monkeypatch.setattr(type(s), "node_shown", rebuilt)
    if ask == "graph":
        assert len(s.graph()["nodes"]) > 1  # (the model it began with, whole)
    else:
        (ax, ay), (bx, by) = pts[0], pts[1]  # (path 0-1)
        assert s._pick_path((ax + bx) / 2, (ay + by) / 2, 1.0, s._flags()) == ("path", 0)
