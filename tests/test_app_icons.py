"""The icon types' names, search aliases, colours, row positions and pictures (app.icons)."""

from __future__ import annotations

import io

import numpy as np
from PIL import Image

from grand_project.app import icons
from grand_project.app.constants import ICON_DRAW_REV, ICON_INFO, ICON_ROW_DY, ICON_ROW_STEP

UNKNOWN = "NoSuchIconTypeForTests"


def test_hex_and_bgr_colours_convert_both_ways():
    assert icons.hex_bgr("#ffcc00", None) == (0, 204, 255)
    assert icons.hex_bgr("ffcc00", None) == (0, 204, 255)  # the # is optional
    for bad in ("", None, "#fff", "#zzzzzz", "#12345678"):
        assert icons.hex_bgr(bad, "default") == "default"
    assert icons.bgr_hex((0, 204, 255)) == "#ffcc00"
    assert icons.bgr_hex(icons.hex_bgr("#3a7bd5", None)) == "#3a7bd5"


def test_icons_of_a_map_stand_in_a_row_above_it():
    nodes = [{"x": 100.0, "y": 200.0}, {"x": 500.0, "y": 500.0}]
    icons_ = [{"x": 130.0, "y": 170.0}, {"x": 90.0, "y": 180.0}, {"x": 101.0, "y": 175.0}, {"x": 7.0, "y": 8.0}]
    pts = icons.icon_rows(nodes, icons_, {0: 0, 1: 0, 2: 0})
    y = 200 - ICON_ROW_DY
    # left to right by where they were seen, centred on the map, ICON_ROW_STEP apart
    assert np.allclose(pts[1], (100 - ICON_ROW_STEP, y))
    assert np.allclose(pts[2], (100, y))
    assert np.allclose(pts[0], (100 + ICON_ROW_STEP, y))
    assert np.allclose(pts[3], (7, 8))  # no map: where it was seen


def test_icon_rows_of_no_icons_is_empty():
    assert icons.icon_rows([], [], {}).shape == (0, 2)


def test_names_aliases_labels_and_colours():
    raw = "MapBoss"
    name, colour, aliases = ICON_INFO[raw]
    assert icons.icon_name(raw) == name
    assert icons.icon_aliases(raw) == f"{name} {aliases} {raw}".lower()
    assert icons.icon_col(raw) == colour
    assert icons.icon_name("MapBossThing") == "Map boss thing"  # unknown: the raw name in words
    assert icons.icon_aliases("MapBossThing") == "mapbossthing"
    assert icons.icon_col(UNKNOWN) == (230, 140, 255)  # unknown: violet
    assert icons.icon_label({"name": raw, "label": "Big one"}) == "Big one"
    assert icons.icon_label({"name": raw}) == name


def test_flat_and_outline_pictures_are_drawn_in_the_type_colour():
    b, g, r = icons.icon_col("MapBoss")
    for style in ("flat colour", "outline"):
        img = icons.icon_picture("MapBoss", 32, style)
        assert img.size == (32, 32) and img.mode == "RGBA"
        px = np.array(img)
        solid = px[px[..., 3] > 250][:, :3].astype(int)
        assert len(solid) and np.abs(solid - (r, g, b)).sum(axis=1).min() < 30
    flat = np.array(icons.icon_picture("MapBoss", 32, "flat colour"))
    ring = np.array(icons.icon_picture("MapBoss", 32, "outline"))
    assert flat[16, 16, 3] == 255 and ring[16, 16, 3] == 0  # the outline is hollow


def test_a_type_without_any_art_is_a_dot_in_its_colour(monkeypatch):
    monkeypatch.setattr(icons, "_content_art", lambda raw, size: None)
    monkeypatch.setattr(icons, "_tree_art", lambda raw, size: None)
    monkeypatch.setattr(icons, "_zip_art", lambda raw: None)
    monkeypatch.setattr(icons, "_poe2db_art", lambda raw, size: (None, False))
    for style in ("game art", "poe2db art", "from screenshots"):
        img = icons.icon_picture(UNKNOWN, 40, style)
        px = np.array(img)
        assert img.size == (40, 40)
        assert px[20, 20, 3] == 255 and tuple(px[20, 20, :3]) == (255, 140, 230)  # violet, RGB
        assert px[0, 0, 3] == 0  # round: the corners are clear


def test_game_art_comes_from_the_icon_zip():
    art = icons._zip_art("MapBoss")
    assert art is not None and art.mode == "RGBA"
    img = icons.icon_picture("MapBoss", 48)
    assert img.size == (48, 48)
    assert icons._zip_art(UNKNOWN) is None


def _ring_alpha(img: Image.Image) -> tuple[int, int, int]:
    """(centre, just inside the edge, corner) alpha of a square picture."""
    a = np.array(img.getchannel("A"))
    n = a.shape[0]
    return int(a[n // 2, n // 2]), int(a[n // 2, round(n * 0.06)]), int(a[0, 0])


def test_game_art_is_the_atlas_icon_in_its_ring():
    # (user: the lists and the map showed boxed pictures for some types; the atlas's own pictures, ringed)
    img = icons.icon_picture("Corruption", 64)  # (boxed in poe2db's art)
    assert img == icons._content_art("Corruption", 64) and img.size == (64, 64)
    centre, edge, corner = _ring_alpha(img)
    assert centre == 255 and edge > 200 and corner == 0  # the ring reaches the edge, the corners are clear
    assert icons._content_art("GrandMirror", 32) is not None  # (the game calls its picture "gigamirror")
    assert icons._content_art("AffluentArmies", 32) is None  # (square art only: ringed below)
    assert icons._content_art(UNKNOWN, 32) is None
    assert icons._content_art("HideoutRed", 32) is not None  # (poe2db's AtlasIconContentArchon: user's pick)


def test_square_art_is_the_game_s_own_skill_icon_in_the_plain_ring():
    # (user: the game's native files; for the types that had only on-screen crops too, the user's picks)
    for raw in ("AffluentArmies", "SacredSpirit", "AzmeriBloodline", "ZealousReverence"):
        img = icons.icon_picture(raw, 64)
        assert img == icons._tree_art(raw, 64), raw
        centre, edge, corner = _ring_alpha(img)
        assert centre == 255 and edge > 200 and corner == 0, raw
    assert icons._tree_art(UNKNOWN, 64) is None


def test_a_few_types_have_their_own_ring_kept_whole():
    # (user's rule: abyss goo, the advanced ring with spikes, corruption's vines, the special ring; kept whole, as in
    # the game: their pictures reach further and the page draws them that much bigger, icon_rooms)
    from grand_project.app.constants import ICON_FRAME_OF

    art = Image.new("RGBA", (104, 104), (90, 90, 90, 255))
    plain = np.array(icons._in_frame(art, "MapBoss", 64))
    for raw in ("MapBossSpecial", "AbyssalDepths", "Hideout", "CorruptionNexus"):
        assert ICON_FRAME_OF[raw] and not np.array_equal(np.array(icons._in_frame(art, raw, 64)), plain), raw
        assert icons.icon_room(raw) > 1.15, raw
    assert np.array_equal(np.array(icons._in_frame(art, "Breach", 64)), plain)  # (the rest: the plain ring)
    assert icons.icon_room("Breach") == icons.icon_room(UNKNOWN) == 1.0
    assert icons._frame("nosuchring") is None
    # drawn that much bigger, a special type's art is as big as a plain one's: the grey disc spans the same share
    k = icons.icon_room("MapBossSpecial")
    big = np.array(icons._in_frame(art, "MapBossSpecial", round(64 * k)))
    grey = lambda a: int((np.abs(a[a.shape[0] // 2, :, :3].astype(int) - 90).sum(axis=1) < 12).sum())  # noqa: E731
    assert abs(grey(big) - grey(plain)) <= 3


def test_the_page_is_told_which_types_are_drawn_bigger_in_each_style():
    # asked of the drawing: a type is drawn bigger only where its picture is set in its own ring (from which files
    # there were, poe2db's whole icons were drawn bigger too: self review)
    from grand_project.app.constants import ICON_FRAME_OF, ICON_ROOM_PROBE, ICON_STYLES

    rooms = icons.icon_rooms()
    assert set(rooms) == set(ICON_STYLES)
    game = rooms["game art"]
    assert set(game) <= set(ICON_FRAME_OF) and game["MapBossSpecial"] == round(icons.icon_room("MapBossSpecial"), 3)
    for style in ICON_STYLES:
        assert all(k > 1 for k in rooms[style].values()), style
        for raw in ICON_FRAME_OF:
            assert (raw in rooms[style]) == icons._draw(raw, ICON_ROOM_PROBE, style)[1], (style, raw)
    assert rooms["flat colour"] == rooms["outline"] == {}


def test_a_taught_crop_is_set_in_the_plain_ring(monkeypatch):
    # (types with no game art: their on-screen crop drew bigger than the rest, its rim cut off: app check)
    from grand_project import icon_refs

    monkeypatch.setattr(icons, "_content_art", lambda raw, size: None)
    monkeypatch.setattr(icons, "_tree_art", lambda raw, size: None)
    monkeypatch.setattr(icons, "_zip_art", lambda raw: None)
    monkeypatch.setattr(icons, "_poe2db_art", lambda raw, size: (None, False))
    monkeypatch.setattr(icon_refs, "load", lambda raw: [("crop", np.full((34, 34, 3), 120, np.uint8))])
    img = icons.icon_picture(UNKNOWN, 64, "game art")
    centre, edge, corner = _ring_alpha(img)
    assert centre == 255 and edge > 200 and corner == 0
    assert np.array_equal(np.array(img)[32, 32, :3], [120, 120, 120])  # (the crop's own colour inside)
    crop = np.array(icons.icon_picture(UNKNOWN, 64, "from screenshots"))  # (that style: the crop as it is)
    assert np.array_equal(crop[32, 2, :3], [120, 120, 120])


def test_inner_art_is_cut_round_inside_the_plain_ring():
    img, in_ring = icons._poe2db_art("AffluentArmies", 64)
    assert img is not None and img.size == (64, 64) and in_ring
    centre, edge, corner = _ring_alpha(img)
    assert centre == 255 and edge > 200 and corner == 0


def test_png_pictures_are_cached_per_type_size_and_style():
    icons._PICTURES.clear()
    a = icons.icon_png("MapBoss", 24, "flat colour")
    assert a[:8] == b"\x89PNG\r\n\x1a\n"
    assert Image.open(io.BytesIO(a)).size == (24, 24)
    assert icons.icon_png("MapBoss", 24, "flat colour") is a  # from the cache
    assert icons.icon_png("MapBoss", 32, "flat colour") is not a
    assert len(icons._PICTURES.values) == 2


def test_art_version_names_the_drawing_and_is_kept_a_while(monkeypatch):
    v = icons.icon_art_version()
    assert v.startswith(f"{ICON_DRAW_REV}-")
    calls = []
    monkeypatch.setattr(icons, "_art_version", lambda: calls.append(1) or "changed")
    assert icons.icon_art_version() == v and not calls  # within ICON_ART_RECHECK: not worked out again
    monkeypatch.setattr(icons, "_ART_VERSION", (-1e9, v))
    assert icons.icon_art_version() == "changed" and calls


def test_a_citys_deadly_map_boss_icon_is_named_after_its_citadel():
    """Once the City's type is known (user: "Deadly Map Boss (Copper Citadel)"); a type guessed by look keeps its "?";
    a City of unknown type, a Hall's icon and other icons keep their label."""
    boss = {"name": "MapBossSpecial", "label": "Deadly Map Boss (City)", "x": 500.0, "y": 470.0, "bx": 500.0, "by": 494}
    landmarks = [
        {"kind": "City", "x": 505.0, "y": 500.0, "status": "kept"},
        {"kind": "City", "x": 3000.0, "y": 500.0, "status": "kept"},
        {"kind": "Hall", "x": 1500.0, "y": 500.0, "status": "kept"},
    ]
    assert icons.citadel_label(boss, landmarks, {0: ("Faridun", "rf-detr")}) == "Deadly Map Boss (Copper Citadel)"
    assert icons.citadel_label(boss, landmarks, {0: ("Ezomyte", "look-alike")}) == "Deadly Map Boss (Iron Citadel?)"
    assert icons.citadel_label(boss, landmarks, {0: ("Vaal", "set")}) == "Deadly Map Boss (Stone Citadel)"
    assert icons.citadel_label(boss, landmarks, {}) == "Deadly Map Boss (City)"
    far = dict(boss, bx=2500.0, x=2500.0)  # (no City in reach: the check's label stays)
    assert icons.citadel_label(far, landmarks, {1: ("Vaal", "set")}) == "Deadly Map Boss (City)"
    hall = dict(boss, label="Deadly Map Boss (Hall)", bx=1500.0)
    assert icons.citadel_label(hall, landmarks, {0: ("Vaal", "set")}) == "Deadly Map Boss (Hall)"
    other = {"name": "MapBoss", "x": 500.0, "y": 470.0}
    assert icons.citadel_label(other, landmarks, {0: ("Vaal", "set")}) == "Powerful Map Boss"


def test_a_ring_is_measured_from_its_hole():
    """Goo reaching further on one side moved the solid part's box, and the picture sat 2-3 px off the hole's middle
    (self review): the centre is the hole's."""
    n = 168
    yy, xx = np.mgrid[:n, :n]
    d = np.hypot(xx + 0.5 - 80, yy + 0.5 - 80)
    a = ((d >= 60) & (d <= 70)) * 255
    a[140:165, 60:100] = 255  # (goo hanging below the ring)
    im = Image.fromarray(np.dstack([np.full((n, n, 3), 120, np.uint8), a.astype(np.uint8)]), "RGBA")
    _im, cx, cy, out_r, hole_r = icons._measure_ring(im)
    assert abs(cx - 80) < 1 and abs(cy - 80) < 1
    assert 59 < hole_r < 61 and out_r > 80  # (the goo's reach: the picture is drawn that much bigger)


def test_a_ring_measured_on_two_threads_at_once_is_there_for_both(monkeypatch):
    """The second request took a ring not measured yet and drew the plain one, kept a year (self review)."""
    import threading
    import time

    from PIL import Image as PilImage

    icons._FRAMES.clear()
    opened = PilImage.open

    def slow(*a, **k):
        time.sleep(0.05)
        return opened(*a, **k)

    monkeypatch.setattr(icons.Image, "open", slow)
    got: list = []
    start = threading.Barrier(2)

    def ask():
        start.wait()
        got.append(icons._frame("special"))

    ts = [threading.Thread(target=ask) for _ in range(2)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    assert len(got) == 2 and all(g is not None for g in got)
    icons._FRAMES.clear()


def test_the_ring_cache_keeps_only_the_current_art_versions_rings():
    """Each art change measured the rings anew and kept every earlier version's for good (CodeRabbit)."""
    icons._FRAMES.clear()
    icons._FRAMES.values[("an older version", "special")] = None
    icons._frame("special")
    assert ("an older version", "special") not in icons._FRAMES.values
    assert (icons.icon_art_version(), "special") in icons._FRAMES.values
    icons._FRAMES.clear()


def test_a_ring_let_go_between_looking_and_reading_is_measured_again(monkeypatch):
    """Another request letting a ring go between a look and a read raised KeyError (CodeRabbit): one read."""

    class GoneOnRead(dict):
        def __contains__(self, key) -> bool:  # (it looks there, then it is gone)
            return True

    monkeypatch.setattr(icons._FRAMES, "values", GoneOnRead())
    assert icons._frame("special") is not None


def test_the_pictures_rings_and_rooms_are_kept_one_way():
    """Each kept its values and let old art go its own way (one cleared past 4000, one dropped other versions, one kept
    the newest), and the same bug was found in two of them (CodeRabbit): one cache for all three (user's rule)."""
    assert all(isinstance(c, icons._ArtCache) for c in (icons._PICTURES, icons._FRAMES, icons._ROOMS))
    c = icons._ArtCache(limit=3)
    c.values[("an older version", "x")] = 1
    assert c.get(("x",), lambda: 2) == 2
    assert ("an older version", "x") not in c.values  # (older art's values let go)
    assert c.get(("x",), lambda: 3) == 2  # (kept)
    assert c.get(("none",), lambda: None) is None and c.get(("none",), lambda: 1) is None  # (None is a value too)
    c.get(("y",), lambda: 0)
    assert len(c.values) == 3
    c.get(("z",), lambda: 0)
    assert len(c.values) == 1  # (past its limit: started again)
