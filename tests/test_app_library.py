"""Saved atlases, their cards and the computer's folders (app.library and its AtlasSession part)."""

from __future__ import annotations

import json
import os
import time
import types

import numpy as np
import pytest

from grand_project.app import library
from grand_project.app.constants import ATLAS_THUMB
from grand_project.app.session import AtlasSession
from tests.webmap_data import make_atlas


@pytest.fixture
def session():
    s = AtlasSession(settings={}, worker=False)
    yield s
    s.shutdown()


class _RunsAtOnce:
    """A thread that runs its target as it starts, in the test's own thread (the card reader's)."""

    def __init__(self, target, args=(), daemon=None):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


@pytest.fixture
def at_once(monkeypatch):
    """The card reader runs before atlases_payload returns (a thread of its own raced the test's checks); its retry
    timers are kept, unstarted, for the test to run (returned)."""
    timers = []

    class Later:
        def __init__(self, delay, fn):
            self.delay, self.fn, self.daemon = delay, fn, False
            timers.append(self)

        def start(self):
            pass

    monkeypatch.setattr(library, "threading", types.SimpleNamespace(Thread=_RunsAtOnce, Timer=Later))
    return timers


def test_same_file_and_card_picture_path(tmp_path):
    (tmp_path / "a").mkdir()
    assert library.same_file(tmp_path / "a" / ".." / "x.json", tmp_path / "x.json")
    assert not library.same_file(tmp_path / "x.json", tmp_path / "y.json")
    assert library.thumb_file(tmp_path / "run.json") == tmp_path / "run_files" / "run_thumb.png"


@pytest.mark.parametrize("shape", [(100, 1000, 3), (1000, 100, 3), (5, 5, 3)])
def test_card_picture_is_the_map_image_shrunk_and_centred(shape):
    canvas = np.full(shape, 200, np.uint8)
    out = library.make_thumb(canvas)
    tw, th = ATLAS_THUMB
    assert out.shape == (th, tw, 3)
    inside = np.argwhere(out[..., 0] == 200)
    (y0, x0), (y1, x1) = inside.min(0), inside.max(0)
    assert abs(y0 - (th - 1 - y1)) <= 1 and abs(x0 - (tw - 1 - x1)) <= 1  # centred
    assert out[0, 0, 0] == 24 or (y0 == 0 and x0 == 0)  # the background is dark where the map isn't


def test_atlas_numbers_count_what_the_map_shows():
    # as the top bar counts them once it is open, never the check's own count: its saved stats said 4 maps where the
    # map shows 3, one deleted by hand since (user's rule: one count everywhere, no duplicates)
    nodes = [{"id": i, "x": 300.0 * i, "y": 0.0, "status": "confirmed"} for i in range(4)]
    nodes.append({"id": 4, "x": 2000.0, "y": 0.0, "status": "removed"})  # (a duplicate joined: never a map)
    icons = [{"name": "Breach", "x": 0.0, "y": -20.0}, {"name": "Ritual", "x": 900.0, "y": -20.0}]
    final = {"nodes": nodes, "paths": [], "landmarks": [], "icons": icons, "stats": {"nodes_kept": 4}}
    data = {"final": final, "map_edits": [{"x": 0.0, "y": 0.0, "op": "remove"}], "frames": [{}] * 4}
    assert library.atlas_numbers(data) == {"maps": 3, "icons": 1, "shots": 4}  # (its Breach went with it)
    # not checked yet (made before the check existed): its own map nodes, as the map shows them
    raw = [{"id": i, "x": 300.0 * i, "y": 0.0, "frames": [0], "tower": False} for i in range(2)]
    old = {"nodes": raw, "edges": [], "landmarks": [], "frames": [{}], "icons": [{"name": "Breach", "x": 0, "y": 0}]}
    assert library.atlas_numbers(old) == {"maps": 2, "icons": 1, "shots": 1}


def test_atlas_data_paths_never_hold_the_screenshots(tmp_path):
    j = tmp_path / "atlas.json"
    j.write_text("{}")
    (tmp_path / "atlas_frames").mkdir()
    (tmp_path / "atlas_files").mkdir()
    (tmp_path / "shot.png").write_bytes(b"x")
    got = {p.name for p in library.atlas_data_paths(j)}
    assert got == {"atlas.json", "atlas_frames", "atlas_files"}


def test_screenshot_folder_of_an_atlas(tmp_path):
    shots = tmp_path / "shots"
    shots.mkdir()
    (shots / "a.png").write_bytes(b"x")
    j = tmp_path / "atlas.json"
    j.write_text(json.dumps({"frames": [{"path": str(shots / "a.png")}]}))
    assert library.atlas_shot_dir(j).resolve() == shots.resolve()
    for bad in ("{}", '{"frames": []}', "not json", '{"frames": ["a.png"]}'):
        j.write_text(bad)
        assert library.atlas_shot_dir(j) is None
    assert library.atlas_shot_dir(tmp_path / "missing.json") is None


def test_list_dir_lists_folders_first_then_pictures_and_atlases(tmp_path):
    (tmp_path / "b_folder").mkdir()
    (tmp_path / "A_folder").mkdir()
    (tmp_path / ".hidden").mkdir()
    for name in ("z.png", "a.json", "notes.txt", "c.JPG"):
        (tmp_path / name).write_bytes(b"12345")
    got = library.list_dir(str(tmp_path))
    assert [e["name"] for e in got["entries"]] == ["A_folder", "b_folder", "a.json", "c.JPG", "z.png"]
    assert got["path"] == str(tmp_path.resolve()) and got["parent"] == str(tmp_path.resolve().parent)
    assert not got["truncated"]
    files = [e for e in got["entries"] if not e["dir"]]
    assert all(e["size"] == 5 for e in files)
    only_dirs = library.list_dir(str(tmp_path), files=False)
    assert [e["name"] for e in only_dirs["entries"]] == ["A_folder", "b_folder"]


def test_list_dir_cuts_long_folders_and_refuses_missing_ones(tmp_path, monkeypatch):
    for i in range(5):
        (tmp_path / f"d{i}").mkdir()
    monkeypatch.setattr(library, "FS_LIST_MAX", 3)
    got = library.list_dir(str(tmp_path))
    assert len(got["entries"]) == 3 and got["truncated"]
    with pytest.raises(ValueError):
        library.list_dir(str(tmp_path / "missing"))


def test_list_dir_defaults_to_the_home_folder(monkeypatch, tmp_path):
    monkeypatch.setattr(library.Path, "home", classmethod(lambda cls: tmp_path))
    assert library.list_dir(None)["path"] == str(tmp_path.resolve())
    assert library.list_dir("")["path"] == str(tmp_path.resolve())


def test_remembered_atlases_drop_missing_files_and_keep_names(session, tmp_path):
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.remember_atlas(path, "Mine")
    session.settings["atlases"].append({"name": "gone", "json": str(tmp_path / "gone" / "atlas.json")})
    assert [a["name"] for a in session.known_atlases()] == ["Mine"]
    session.rename_atlas(str(path), "   ")  # blank: kept
    assert session.known_atlases()[0]["name"] == "Mine"
    session.rename_atlas(str(path), "Main")
    assert session.known_atlases()[0]["name"] == "Main"
    assert session.events.log_lines[-1].endswith("saved atlas renamed to 'Main'")  # (its Log tab line: user's rule)


def test_cards_read_the_numbers_of_atlases_not_opened(session, tmp_path):
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.remember_atlas(path)
    assert "numbers" not in session.known_atlases()[0]
    session._read_numbers([str(path)])  # what the card reader does in the background
    assert session.known_atlases()[0]["numbers"] == {"maps": 15, "icons": 0, "shots": 1}  # (its removed one left out)


def test_cards_counted_another_way_are_counted_again(session, tmp_path, monkeypatch, at_once):
    # (numbers kept from before every count was the same one: never shown again, counted again from the file)
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.remember_atlas(path)
    session.known_atlases()[0]["numbers"] = {"maps": 16, "icons": 0, "shots": 1}  # (the removed map counted too)
    reads = []
    monkeypatch.setattr(session, "_read_numbers", reads.append)  # (the reader, started in the background)
    assert session.atlases_payload()[0]["numbers"] is None and reads == [[str(path)]]
    type(session)._read_numbers(session, [str(path)])
    assert session.atlases_payload()[0]["numbers"] == {"maps": 15, "icons": 0, "shots": 1}
    assert len(reads) == 1  # (counted: not read again)


def test_the_open_atlass_card_says_what_the_top_bar_says(session, tmp_path, app_settings):
    # (its card kept the numbers of when it was opened, counted the check's way: no maps at all here)
    path, pts, _img = make_atlas(tmp_path)
    session.open_atlas(path)

    def card() -> dict:
        return next(a for a in session.atlases_payload() if a["open"])["numbers"]

    top = session.atlas_summary()
    assert card() == {"maps": top["maps"], "icons": top["icons"], "shots": top["shots"]}
    assert top["maps"] == 15
    session.edit_map(*pts[3], "remove")  # a map deleted by hand: the top bar says 14...
    assert session.atlas_summary()["maps"] == 14 and card()["maps"] == 14  # ...and its card, at once
    saved = json.loads(app_settings.read_text(encoding="utf-8"))["atlases"]
    assert saved[0]["numbers"]["maps"] == 14  # (kept for when it isn't the open one)


def test_card_picture_written_from_the_map_image(session, tmp_path):
    j = tmp_path / "atlas.json"
    session.write_thumb(j, np.full((300, 600, 3), 90, np.uint8))
    assert session.thumb_exists(j)


def test_delete_atlas_removes_its_data_and_keeps_the_screenshots(session, tmp_path):
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    shot = tmp_path / "one" / "a.png"
    shot.write_bytes(b"screenshot")
    session.open_atlas(path)
    assert session.delete_atlas(str(path)) == []
    assert not path.exists() and shot.exists()
    assert session.atlas is None and session.known_atlases() == []


def test_open_folder_without_an_atlas(session, tmp_path):
    empty = tmp_path / "empty"
    empty.mkdir()
    with pytest.raises(ValueError):
        session.open_folder(empty)  # nothing to open or build
    with pytest.raises(ValueError):
        session.open_folder(tmp_path / "missing")
    shots = tmp_path / "shots"
    shots.mkdir()
    for n in ("1.png", "2.png"):
        (shots / n).write_bytes(b"x")
    assert session.open_folder(shots) == {"create": 2}


def test_create_from_folder_starts_an_atlas_and_adds_its_screenshots(session, tmp_path, monkeypatch):
    shots = tmp_path / "shots"
    shots.mkdir()
    for n in ("1.png", "2.png", "3.png"):
        (shots / n).write_bytes(b"x")
    added = []
    monkeypatch.setattr(session, "add_screenshots", lambda files: added.extend(files))
    assert session.create_from_folder(shots) == 3
    assert session.path == shots / "atlas.json" and sorted(p.name for p in added) == ["1.png", "2.png", "3.png"]


def test_the_best_atlas_of_a_folder_comes_first(session, tmp_path):
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    older = tmp_path / "one" / "old_atlas.json"
    older.write_text(path.read_text())
    os.utime(older, (1, 1))
    frames = tmp_path / "one" / "atlas_frames"
    frames.mkdir(exist_ok=True)
    (frames / "a.json").write_text("{}")
    assert session.atlases_for_folder(tmp_path / "one")[0] == path  # more cached screenshots, newer


def test_an_atlas_folder_opens_in_the_file_browser_only_for_a_listed_atlas(session, tmp_path, monkeypatch):
    path, _pts, _img = make_atlas(tmp_path)
    session.open_atlas(path)
    opened = []
    monkeypatch.setattr(library.sys, "platform", "linux")
    monkeypatch.setattr(library.subprocess, "Popen", lambda args: opened.append(args))
    session.show_atlas_folder(str(path))
    assert opened == [["xdg-open", str(path.parent)]]
    with pytest.raises(ValueError):
        session.show_atlas_folder(str(tmp_path / "elsewhere" / "atlas.json"))  # (no other folder: not in the list)
    assert len(opened) == 1


def test_on_windows_the_folder_opens_in_front_in_the_background(session, tmp_path, monkeypatch):
    # (Explorer opened behind the browser, or stayed on the other monitor: user) app.winfront does it, off the request
    from grand_project.app import winfront

    path, _pts, _img = make_atlas(tmp_path)
    session.open_atlas(path)
    opened = []
    monkeypatch.setattr(library.sys, "platform", "win32")
    monkeypatch.setattr(winfront, "open_folder_in_front", lambda f: opened.append(f))
    session.show_atlas_folder(str(path))
    for _ in range(50):
        if opened:
            break
        time.sleep(0.02)
    assert opened == [path.parent]


def test_deleting_an_atlas_waits_for_its_background_writes(session, tmp_path, monkeypatch):
    # (macOS CI: a background write still filling atlas_files made deleting it fail, "Directory not empty")
    import threading

    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.open_atlas(path)
    writing, release, retiring = threading.Event(), threading.Event(), threading.Event()
    real_thumb, real_retire = session.write_thumb, session.retire_files

    def slow_thumb(p, canvas):
        writing.set()
        release.wait(5)
        real_thumb(p, canvas)

    def retire(p):
        retiring.set()
        real_retire(p)

    monkeypatch.setattr(session, "write_thumb", slow_thumb)
    monkeypatch.setattr(session, "retire_files", retire)
    canvas = session.terrain[0]
    writer = threading.Thread(target=session._write_thumb_now, args=(path, canvas))
    writer.start()
    assert writing.wait(5)  # (a write is running)
    result = []
    deleter = threading.Thread(target=lambda: result.append(session.delete_atlas(str(path))))
    deleter.start()
    assert retiring.wait(5)
    deleter.join(0.3)
    assert deleter.is_alive()  # (Delete waits while the write is held...)
    release.set()
    deleter.join(10)
    writer.join(5)
    assert result == [[]]  # (...and then deletes everything)
    session._write_thumb_now(path, canvas)  # (one still waiting afterwards writes nothing)
    assert not (path.parent / "atlas_files").exists()


def test_a_card_whose_file_couldnt_be_read_is_read_again_later_never_zeros(session, tmp_path, monkeypatch, at_once):
    # (a file being saved as it was read: zeros were kept as its count, never read again: CodeRabbit)
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.remember_atlas(path)
    real, busy = library.atlas_io.read_json, [True]

    def read(p):
        if busy[0]:
            raise PermissionError("being saved")
        return real(p)

    clock = [1000.0]
    monkeypatch.setattr(library.atlas_io, "read_json", read)
    monkeypatch.setattr(library, "time", types.SimpleNamespace(monotonic=lambda: clock[0]))
    assert session.atlases_payload()[0]["numbers"] is None
    assert {"counted", "numbers"}.isdisjoint(session.known_atlases()[0])  # (no zeros kept as its count)
    busy[0] = False
    clock[0] += library.ATLAS_CARD_RETRY_S - 1
    session.atlases_payload()  # (too soon: not read again)
    assert "counted" not in session.known_atlases()[0]
    clock[0] += 1
    session.atlases_payload()  # read again
    assert session.atlases_payload()[0]["numbers"] == {"maps": 15, "icons": 0, "shots": 1}


def test_a_failed_card_is_read_again_by_itself_on_an_idle_page(session, tmp_path, monkeypatch, at_once):
    # (only a refresh of the cards read it again, and an idle page asks for none: it stayed blank, CodeRabbit)
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.remember_atlas(path)
    real, busy = library.atlas_io.read_json, [True]

    def read(p):
        if busy[0]:
            raise PermissionError("being saved")
        return real(p)

    clock = [1000.0]
    monkeypatch.setattr(library.atlas_io, "read_json", read)
    monkeypatch.setattr(library, "time", types.SimpleNamespace(monotonic=lambda: clock[0]))
    session.atlases_payload()  # its file read: it fails
    assert [t.delay for t in at_once] == [library.ATLAS_CARD_RETRY_S]  # read again by a timer of its own
    clock[0] += library.ATLAS_CARD_RETRY_S
    at_once[0].fn()  # still being saved: the wait doubles (a broken file isn't read every half minute)
    assert [t.delay for t in at_once] == [library.ATLAS_CARD_RETRY_S, 2 * library.ATLAS_CARD_RETRY_S]
    busy[0] = False
    published = []
    monkeypatch.setattr(session.events, "publish", lambda kind, data=None: published.append(kind))
    clock[0] += 2 * library.ATLAS_CARD_RETRY_S - 1
    at_once[1].fn()  # (too soon: not read)
    assert "counted" not in session.known_atlases()[0] and not published
    clock[0] += 1
    at_once[1].fn()  # its wait over: read, and the page told
    assert session.known_atlases()[0]["numbers"] == {"maps": 15, "icons": 0, "shots": 1}
    assert "atlases" in published and len(at_once) == 2  # (and no timer more)


def test_a_card_that_stays_unreadable_waits_at_most_the_cap_never_an_error(session, tmp_path, monkeypatch, at_once):
    # (its wait was a power of 2 of its failures: past ~1025, 3.5 days, it overflowed, and the retry timer and the
    # cards' list failed with it: CodeRabbit)
    (tmp_path / "one").mkdir()
    path, _pts, _img = make_atlas(tmp_path / "one")
    session.remember_atlas(path)

    def broken(p):
        raise ValueError("not an atlas")

    clock = [1000.0]
    monkeypatch.setattr(library.atlas_io, "read_json", broken)
    monkeypatch.setattr(library, "time", types.SimpleNamespace(monotonic=lambda: clock[0]))
    monkeypatch.setattr(session, "save_settings", lambda: None)  # (1100 reads: no file written each time)
    session.atlases_payload()
    for _ in range(1100):
        clock[0] += at_once[-1].delay
        at_once[-1].fn()
    expected, wait = [], library.ATLAS_CARD_RETRY_S
    for _ in range(8):
        expected.append(wait)
        wait = min(wait * 2, library.ATLAS_CARD_RETRY_MAX_S)
    waits = [t.delay for t in at_once]
    assert len(waits) == 1101 and waits[:8] == expected and set(waits[8:]) == {library.ATLAS_CARD_RETRY_MAX_S}
    assert session.atlases_payload()[0]["numbers"] is None  # (the cards' list still answers)
