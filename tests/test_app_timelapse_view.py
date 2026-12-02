"""The timelapse only shows the atlas (user: a view only mode): no edit changes it while it is in view. A direct edit
is refused then, unless it only changes how things look; work queued meanwhile waits and runs once it is closed; it
doesn't open while work runs (app.atlaslock.atlas_edit, app.replay_data, app.adding's worker)."""

import re
import threading
import time
from pathlib import Path

import pytest

from grand_project import cities
from grand_project.app.constants import TIMELAPSE_VIEW_ONLY
from grand_project.app.events import StaleAtlas
from grand_project.app.session import AtlasSession
from tests.test_app_session import timed_atlas


def wait_until(cond, timeout: float = 10.0) -> bool:
    """Wait for a background thread's result."""
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.02)
    return cond()


@pytest.fixture
def quiet_locks(monkeypatch):
    """The locked stronghold search finds nothing (it reads screenshots these atlases don't have)."""
    monkeypatch.setattr(cities, "find_locks", lambda atlas, todo: [])


def names(s: AtlasSession) -> list[str]:
    return [b["name"] for b in s.atlas.bookmarks]


@pytest.fixture
def viewing(quiet_locks, tmp_path):
    """A session on the hand-made atlas with screenshots, its timelapse open; a bookmark made before it opened."""
    s = AtlasSession(settings={}, worker=False)
    s.open_atlas(timed_atlas(tmp_path))
    kept = s.add_bookmark(10_000, 10_000, "kept", "Fog")
    s.replay_open()
    yield s, kept
    s.shutdown()


def test_an_edit_that_would_change_the_atlas_in_view_is_refused(viewing):
    s, kept = viewing
    for edit in (
        lambda: s.add_bookmark(20_000, 20_000, "new"),
        lambda: s.delete_bookmarks([kept]),
        lambda: s.edit_bookmark(kept, "renamed", "Fog", ""),
        lambda: s.new_group("Later"),
        lambda: s.set_landmark(0, 0, "City"),
        lambda: s.fix_seams(),
    ):
        with pytest.raises(ValueError, match=TIMELAPSE_VIEW_ONLY):
            edit()
    assert "kept" in names(s) and "new" not in names(s)  # (nothing changed)


def test_how_things_look_still_changes(viewing):
    s, kept = viewing
    s.toggle_bookmark(kept)  # hidden or shown: only its look
    s.fold_groups(["Fog"], True)  # the Bookmarks tab's folding
    s.set_replay_settings({"per_step": 2})  # the timelapse's own settings
    assert next(b for b in s.atlas.bookmarks if b["name"] == "kept").get("hidden") is True


def test_closed_again_the_atlas_takes_edits(viewing):
    s, _kept = viewing
    s.replay_close()
    s.add_bookmark(20_000, 20_000, "after")
    assert names(s)[-2:] == ["kept", "after"]


def test_it_doesnt_open_while_work_changes_the_atlas(quiet_locks, tmp_path, monkeypatch):
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(timed_atlas(tmp_path))
        monkeypatch.setattr(s, "working", lambda: True)
        with pytest.raises(ValueError, match="being added"):
            s.replay_open()
        monkeypatch.setattr(s, "working", lambda: False)
        monkeypatch.setattr(s, "seams_running", lambda: True)
        with pytest.raises(ValueError, match="Fix seams"):
            s.replay_open()
        assert not s.timelapse_open()
    finally:
        s.shutdown()


def test_work_queued_while_it_is_in_view_runs_once_it_is_closed(quiet_locks, tmp_path, monkeypatch):
    """Screenshots added (by hand or auto-add), a re-check: queued, applied after the timelapse viewed the atlas as it
    was (user: an edit queued for after it is fine; one changing it in view is not)."""
    s = AtlasSession(settings={}, worker=True)
    try:
        s.open_atlas(timed_atlas(tmp_path))
        ran = []
        monkeypatch.setattr(s, "run_job", lambda paths, mode: ran.append(mode))
        s.replay_open()
        s._queue_job([], "recheck_all")
        time.sleep(0.6)  # (more than a few of the worker's looks)
        assert ran == [] and s.working()  # waiting, not dropped
        s.replay_close()
        assert wait_until(lambda: ran == ["recheck_all"] and not s.working())
    finally:
        s.shutdown()


def test_a_job_queued_while_it_opens_waits_for_it_to_close(quiet_locks, tmp_path, monkeypatch):
    """A job admitted between the timelapse's check and its flag started and changed the atlas in view (CodeRabbit):
    the admission waits for the flag, and the job then for the timelapse to close."""
    s = AtlasSession(settings={}, worker=True)
    try:
        s.open_atlas(timed_atlas(tmp_path))
        ran = []
        monkeypatch.setattr(s, "run_job", lambda paths, mode: ran.append(mode))

        def working() -> bool:  # (no work yet; a job queued right after the check)
            t = threading.Thread(target=s._queue_job, args=([], "recheck_all"))
            t.start()
            t.join(0.3)
            return False

        monkeypatch.setattr(s, "working", working)
        s.replay_open()
        time.sleep(0.6)
        assert ran == []  # (held: the timelapse in view)
        s.replay_close()
        assert wait_until(lambda: ran == ["recheck_all"])
    finally:
        s.shutdown()


def test_a_close_made_for_the_atlas_before_leaves_the_new_ones_open(quiet_locks, tmp_path):
    """A close is its atlas's, as every change (user): made for A, it is refused once B is open, in the same locked
    step as the close; B's own timelapse stays open."""
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(timed_atlas(tmp_path / "a"))
        s.replay_open()
        gen_a = s.generation
        s.open_atlas(timed_atlas(tmp_path / "b"))
        assert not s.timelapse_open()  # (the switch closed A's)
        s.replay_open()
        with s._lock.expect(gen_a), pytest.raises(StaleAtlas):
            s.replay_close()
        assert s.timelapse_open()
        with s._lock.expect(s.generation):
            s.replay_close()
        assert not s.timelapse_open()
    finally:
        s.shutdown()


def test_it_doesnt_open_while_a_fix_seams_waits_to_start(quiet_locks, tmp_path):
    """A Fix seams queued to run after adding could start just as the timelapse opened: refused then, it was dropped
    (CodeRabbit). The timelapse waits for one queued as for one running."""
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(timed_atlas(tmp_path))
        s._jobs.put(([], "recheck_all", s.generation))  # (adding runs)
        assert s.fix_seams(after_adding=True) == "queued"
        s._jobs.get()
        s._jobs.task_done()  # (adding done, the queued Fix seams not started yet)
        with pytest.raises(ValueError, match="wait until Fix seams is done"):
            s.replay_open()
        assert not s.timelapse_open() and s.seams_waiting()
    finally:
        s.shutdown()


def test_a_page_loaded_while_it_is_open_is_told_so(viewing):
    """A page reloaded with the timelapse open showed none while the app refused every edit (app check): the app says
    what is open, for the page to bring it back (user); nothing once it is closed."""
    s, _kept = viewing
    p = s.replay_now()
    assert p is not None and p["n_steps"] > 0 and p["n_steps"] == s.replay_payload()["n_steps"]
    s.replay_close()
    assert s.replay_now() is None


def read_aside(s: AtlasSession, monkeypatch) -> tuple[threading.Thread, list, threading.Event]:
    """A page's read of what is open (replay_now), on its own thread as a request is; its answer lands in the list,
    and the event is set once it asks for the session lock: the point under test, not "still running" (a reader that
    only started late passed too, even without the lock: CodeRabbit)."""
    got: list = []
    at_lock = threading.Event()
    take = s._lock.acquire

    def acquire(*args, **kwargs):
        if threading.current_thread().name == "page read":
            at_lock.set()
        return take(*args, **kwargs)

    monkeypatch.setattr(s._lock, "acquire", acquire)
    t = threading.Thread(target=lambda: got.append(s.replay_now()), name="page read", daemon=True)
    t.start()
    return t, got, at_lock


def test_a_page_loaded_while_it_closes_waits_for_the_close(viewing, monkeypatch):
    """A page loaded while the timelapse closed could read half of it and get an error (CodeRabbit): read under the
    session lock while one is open, it waits for the close and is told none is open."""
    s, _kept = viewing
    with s._lock:  # (a close under way)
        t, got, at_lock = read_aside(s, monkeypatch)
        assert at_lock.wait(5)  # (it asked for the lock)
        t.join(0.2)
        assert t.is_alive()  # (and waits there)
        s.replay_close()
    t.join(5)
    assert got == [None]


def test_a_page_loaded_while_it_opens_waits_for_its_plan(quiet_locks, tmp_path, monkeypatch):
    """The open claims the timelapse before working out its plan: a page loaded meanwhile was told none was open, and
    the app then stayed in timelapse mode with none on the page (CodeRabbit). It waits for the plan."""
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(timed_atlas(tmp_path))
        gate, planning, plan = threading.Event(), threading.Event(), s._replan

        def slow(*args, **kwargs):  # (the plan takes a while)
            planning.set()
            gate.wait(5)
            plan(*args, **kwargs)

        monkeypatch.setattr(s, "_replan", slow)
        opened: list = []
        threading.Thread(target=lambda: opened.append(s.replay_open()), daemon=True).start()
        assert planning.wait(5)  # (claimed, its plan being worked out)
        t, got, at_lock = read_aside(s, monkeypatch)
        assert at_lock.wait(5)  # (it asked for the lock)
        t.join(0.2)
        assert t.is_alive()  # (and waits for the plan there)
        gate.set()
        t.join(5)
        assert wait_until(lambda: opened)
        assert got[0]["n_steps"] == opened[0]["n_steps"] > 0
    finally:
        s.shutdown()


def test_an_open_whose_plan_fails_lets_the_timelapse_go(quiet_locks, tmp_path, monkeypatch):
    """One whose plan failed stayed claimed, refusing every edit with no timelapse on the page to close."""
    s = AtlasSession(settings={}, worker=False)
    try:
        s.open_atlas(timed_atlas(tmp_path))

        def broken(*args, **kwargs):
            raise RuntimeError("no plan")

        monkeypatch.setattr(s, "_replan", broken)
        with pytest.raises(RuntimeError):
            s.replay_open()
        assert not s.timelapse_open() and s.edit_refused() is None
        assert s.replay_now() is None
    finally:
        s.shutdown()


def test_the_plan_carries_each_maps_step_as_its_tiles_do(viewing):
    """The hover lit paths to maps the timelapse hadn't revealed (it took them from the whole atlas): the plan says the
    step each map comes in at, the same steps its tiles carry (one source), for the page to light only those."""
    s, _kept = viewing
    steps = s.replay_payload()["node_step"]
    assert len(steps) == len(s.V["nodes"])
    assert steps == [round(float(v), 3) for v in s.replay_steps()["node"]]


def test_a_timelapse_setting_changed_is_said_in_the_log(viewing):
    """Its settings wrote no Log tab line (user's rule: every change made through an input), said as every settings
    change is (settings_change_text)."""
    s, _kept = viewing
    s.set_replay_settings({"type": "spiral", "per_step": 2})
    assert s.events.log_lines[-1].endswith("Timelapse changed: type spiral, per step 2")
    # its values as its controls show them (the log said "speed 2" where the panel says 2x: app check)
    s.set_replay_settings({"speed": 2, "length": 30})
    assert s.events.log_lines[-1].endswith("Timelapse changed: speed 2x, length 30 s")


def test_the_page_says_a_refused_edit_in_the_apps_own_words():
    """The page and the app said the same refusal two ways (user's rule: one way): the page's TIMELAPSE_OPEN is the
    app's TIMELAPSE_VIEW_ONLY, word for word."""
    store = Path(__file__).resolve().parents[1] / "frontend" / "src" / "store" / "AppStore.ts"
    if not store.exists():
        pytest.skip("no page sources here")
    said = re.search(r'export const TIMELAPSE_OPEN = "([^"]*)"', store.read_text(encoding="utf-8"))
    assert said and said.group(1) == TIMELAPSE_VIEW_ONLY
