"""The timelapse only shows the atlas (user: a view only mode): no edit changes it while it is in view. A direct edit
is refused then, unless it only changes how things look; work queued meanwhile waits and runs once it is closed; it
doesn't open while work runs (app.atlaslock.atlas_edit, app.replay_data, app.adding's worker)."""

import time

import pytest

from grand_project import cities
from grand_project.app.constants import TIMELAPSE_VIEW_ONLY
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
