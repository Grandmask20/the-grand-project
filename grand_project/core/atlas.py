"""core.atlas (from atlas_builder_core.py)"""

from __future__ import annotations

import json
import math
import threading
import time
from pathlib import Path

import cv2
import numpy as np

from grand_project import fileio as atlas_io

from . import frame as _frame
from .constants import (
    COPY_SHA_CHARS,
    DROP_MIN_INLIERS,
    ICON_MERGE,
    LANDMARK_MERGE,
    MERGE_TOL,
    MIN_INLIERS,
    MIN_NCC,
    MIN_OVERLAP_RATIO,
    PARALLAX_MIN_INLIERS,
    PARALLAX_RATIO,
    PARALLAX_TOL,
    SCREENSHOT_COPIES,
    SCREENSHOT_COPY_QUALITY,
    SCREENSHOTS_DUMP,
    SCREENSHOTS_USED,
    TERRAIN_MIN_AGREE,
    TERRAIN_MIN_NCC,
    TERRAIN_SCALE,
)
from .frame import Frame, row_bases
from .geometry import apply, persp, rectifier, screen_to_atlas
from .register import Registration, _horizon_of, _inside_rect, mutual_pairs, refine, register
from .terrain import _valid_mask, terrain_ncc


# ------------------------------------------------------------------ terrain verification
def find_screenshot(p: str, atlas_dir: Path) -> str:
    """Find a screenshot path saved in an atlas, wherever the atlas now is.

    Relative paths are relative to the atlas file; an absolute path that no longer exists (atlas folder moved,
    or copied to another computer) falls back to the same file name next to the atlas.

    Args:
        p: The path as saved in the atlas.
        atlas_dir: Folder of the atlas file.

    Returns:
        The path to use (unchanged when nothing better is found).
    """
    q = Path(p)
    if not q.is_absolute():
        return str((atlas_dir / q).resolve())
    if not q.exists():
        # next to the atlas, or in its used/ folder (detected originals are moved there: app/keeping.py), also when
        # the atlas json still names the place before a move it didn't save
        for there in (atlas_dir / q.name, atlas_dir / SCREENSHOTS_USED / q.name, atlas_dir / SCREENSHOTS_DUMP / q.name):
            if there.exists():
                return str(there)
    return p


def box_corners(frame: Frame, M: np.ndarray) -> dict[int, np.ndarray]:
    """Where the boxes of a screenshot's RF-DETR map nodes lie on the combined image.

    Args:
        frame: The screenshot; its map nodes with a "box" (xyxy, screen px) count.
        M: Its 2x3 placement (flat map coordinates -> atlas).

    Returns:
        Map node index -> (4, 2) corners of its box in atlas units (the camera tilt undone, then placed).
    """
    boxed = [i for i, n in enumerate(frame.nodes) if n.get("box")]
    if not boxed:
        return {}
    corners = [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]] for x0, y0, x1, y1 in (frame.nodes[i]["box"] for i in boxed)]
    quads = apply(M, persp(frame.R, corners)).reshape(-1, 4, 2)
    return dict(zip(boxed, quads, strict=True))


# ------------------------------------------------------------------ the atlas
def _compact_descriptors(d: np.ndarray) -> np.ndarray:
    """Return SIFT descriptors in the smallest type that keeps them exactly, for Atlas._feat_cache.

    OpenCV's SIFT gives float32 descriptors holding whole numbers 0..255, so uint8 keeps them exactly at a quarter
    of the size; other values (another OpenCV) are kept as float16, as before.

    Args:
        d: (n, 128) float32 descriptors.

    Returns:
        (n, 128) uint8 or float16 array.
    """
    d8 = d.astype(np.uint8)
    return d8 if np.array_equal(d8, d) else d.astype(np.float16)


class Atlas:
    """The stitched atlas: placed screenshots and the map nodes, paths, landmarks and icons merged from them.

    Positions are in atlas units (the first screenshot's flat map coordinates).

    Attributes:
        nodes: Merged map nodes {x, y, n, frames, tower, icon, hidden, guessed_in, sources}; n = times seen.
        edges: Paths keyed by (node index, node index) -> {seen, could, confirmed}.
        landmarks: Merged landmarks {kind, x, y, n, conf, source}.
        bookmarks: {name, category, note, x, y} set in the viewer.
        group_looks: {group: {"colour"?, "icon"?}} bookmark groups' own colour and icon (app.bookmarks).
        icons: Every icon (badge), merged across screenshots {name, x, y, bx, by, n, frames, score, source};
            (bx, by) is the map base under the icon's row.
        final: Atlas-wide clean-up result (atlas_finalize), or None.
        city_types: {x, y, type} cities whose type was set by hand.
        city_auto: {x, y, d: [..]} cached look-alike distances per city type.
        landmark_edits: {x, y, kind[, on]} set by hand in the viewer; kind "" = deleted.
        map_edits: {x, y, op} maps deleted ("remove") or added ("add") by hand (app.model applies them).
        biome_edits: {"biome": "Vaal city"... or "" (none), "maps": [[x, y], ...]} lassoed by hand.
        biome_kept: {x, y, "biome" ("" = none)} maps whose biome a Re-check left as it was (app.recheck_choices).
        last_check: {"time", "version"} of the last whole-atlas Re-check, or None (none since 1.23).
        locks: {x, y, n} hand icons = locked Breach strongholds.
        lock_scanned: Screenshots already searched for the hand icon.
        frames: Placed screenshots {name, path, sha, w, h, M, horizon, stats, new_nodes, matched_nodes,
            hud_nodes_dropped}.
        frames_dir: Folder of the saved detections (set by load and save).
    """

    def __init__(self):
        """Create an empty atlas."""
        self.nodes: list[dict] = []  # {x,y,n,frames,tower}
        self.edges: dict[tuple[int, int], dict] = {}
        self.landmarks: list[dict] = []
        self.bookmarks: list[dict] = []  # {uid,name,group,note,x,y,created,hidden?} (app.bookmarks)
        # the id the next bookmark gets: one past every id this atlas has had, so a deleted one's id is never given
        # again (a page still holding it would act on the new bookmark: CodeRabbit)
        self.bookmark_next_uid = 0
        self.group_looks: dict[str, dict] = {}  # {group: {colour?, icon?}} (app.bookmarks)
        self.icons: list[dict] = []  # every badge, merged across screenshots
        self.final: dict | None = None  # atlas-wide clean-up result (atlas_finalize)
        self.city_types: list[dict] = []  # {x,y,type} cities whose type was set by hand
        self.city_auto: list[dict] = []  # {x,y,d:[..]} cached look-alike distances per city type
        self.landmark_edits: list[dict] = []  # {x,y,kind[,on]} set by hand in the viewer; kind "" = deleted
        self.map_edits: list[dict] = []  # {x,y,op} maps deleted ("remove") or added ("add") by hand
        self.biome_edits: list[
            dict
        ] = []  # {"biome": "Vaal city"... or "" (none), "maps": [[x, y], ...]} lassoed by hand
        self.biome_kept: list[dict] = []  # {x,y,biome} biomes a Re-check left as they were (you unticked Biomes)
        self.last_check: dict | None = None  # {time, version} of the last whole-atlas Re-check (its prompt says)
        self.locks: list[dict] = []  # {x,y,n} hand badges = locked Breach strongholds
        self.lock_scanned: list[str] = []  # screenshots already searched for the hand badge
        self.frames: list[dict] = []  # {name,path,sha,w,h,M,stats}
        # the 1080p copies of the screenshots (the atlas folder's terrain/): the pictures are read from them when a
        # screenshot is gone (user: screenshots safe to delete once detected); set by load and save
        self.copies_dir: Path | None = None
        self._images: dict[str, np.ndarray] = {}  # (not pickled: __getstate__)
        self.images_used = 0.0  # time.monotonic() of the last screenshot read (the app lets them go when idle)

    def __getstate__(self) -> dict:
        """Pickle without the decoded screenshot cache (up to IMAGE_CACHE pictures, ~6 MB each).

        Fix seams pickles the atlas as its process's input under the session lock: the cache made that write
        long and held everyone else up (CodeRabbit).
        """
        state = self.__dict__.copy()
        state["_images"] = {}
        return state

    def __setstate__(self, state: dict) -> None:
        """Restore a pickled atlas (its screenshot cache empty)."""
        self.__dict__.update(state)
        self.__dict__.setdefault("_images", {})
        self.__dict__.setdefault("images_used", 0.0)

    # -------- image access
    IMAGE_CACHE = 90  # decoded screenshots kept in memory (~6 MB each; a terrain
    # check of one screenshot reads ~60 neighbours)

    _image_lock = threading.Lock()  # the viewer reads images while a worker places

    def copy_path(self, path: str, sha: str | None = None) -> Path | None:
        """Return where a screenshot's 1080p copy is kept (the atlas folder's terrain/), there or not.

        Args:
            path: The screenshot file path.
            sha: Its file's SHA-256 (core.Frame.sha), when it isn't in atlas.frames yet; else looked up there.

        Returns:
            terrain/<its file name>.<sha's start>.webp, or None for an atlas not saved anywhere yet. The whole file
            name (a.png and a.jpg shared one copy by stem, self review) and its content: two screenshots of one name
            from different folders shared one copy, and the second showed the first's pixels once deleted (CodeRabbit).
            The same wherever the screenshot moves (used/, dump/).
        """
        d = getattr(self, "copies_dir", None)
        if d is None:
            return None
        sha = sha or self._sha_of(path)
        name = Path(path).name
        return Path(d) / (f"{name}.{sha[:COPY_SHA_CHARS]}.webp" if sha else f"{name}.webp")

    def _sha_of(self, path: str) -> str | None:
        """Return the SHA-256 of the screenshot at this path in atlas.frames, or None: through an index made again
        when the frames change (a path missing, moved, frames added or taken out)."""
        key = str(path)
        d = self.__dict__
        idx = d.get("_sha_index")
        f = None
        if idx is not None and d.get("_sha_frames") is self.frames and d.get("_sha_count") == len(self.frames):
            f = idx.get(key)
        if f is None or f.get("path") != key:
            idx = {str(g["path"]): g for g in list(self.frames)}
            d["_sha_index"], d["_sha_frames"], d["_sha_count"] = idx, self.frames, len(self.frames)
            f = idx.get(key)
        return None if f is None else f.get("sha")

    def picture(self, path: str) -> str | None:
        """Return the file a screenshot's picture is read from: the screenshot, else its copy (copy_path).

        Only pictures come from a copy (the map image, the sharp ground, Fix seams, the atlas-wide check's looks at
        a spot): the detector never runs on one, its result is kept with the atlas.

        Args:
            path: The screenshot file path.

        Returns:
            That file's path, or None when neither is there (the screenshot's picture is lost).
        """
        if Path(path).exists():
            return str(path)
        c = self.copy_path(path)
        return str(c) if c is not None and c.exists() else None

    def has_picture(self, path: str) -> bool:
        """Tell whether a screenshot's picture can be read (picture)."""
        return self.picture(path) is not None

    def write_copy(self, path: str, sha: str | None = None) -> bool:
        """Keep a 1080p copy of a screenshot (copy_path), unless there is one already: WebP at
        SCREENSHOT_COPY_QUALITY, written whole or not at all.

        Args:
            path: The screenshot file path (read as the detector reads it: 1440p / 4K scaled to 1080p).
            sha: Its SHA-256 when it isn't in atlas.frames yet (just detected), else None.

        Returns:
            Whether a copy is there now.
        """
        c = self.copy_path(path, sha)
        if c is None:
            return False
        if c.exists():
            return True
        img = self.image(path)
        if img is None:
            return False
        ok, buf = cv2.imencode(".webp", img, [cv2.IMWRITE_WEBP_QUALITY, SCREENSHOT_COPY_QUALITY])
        if not ok:
            return False
        c.parent.mkdir(parents=True, exist_ok=True)
        atlas_io.write_bytes_atomic(c, buf.tobytes())
        return True

    def image(self, path: str, keep: bool = True) -> np.ndarray | None:
        """Return a screenshot image, read through a small most-recently-used cache: the screenshot, else its copy
        (picture).

        IMAGE_CACHE decoded screenshots are kept (~6 MB each; a terrain check of one screenshot reads ~60
        neighbours). Thread-safe: the viewer reads images while a worker places.

        Args:
            path: Screenshot file path (the cache key, also when read from its copy).
            keep: Keep a screenshot read here in the cache; False (the zoomed-in ground, which keeps a few of its
                own): one already kept is still given, a new one isn't kept (panning filled the placements' 90).

        Returns:
            BGR image as read by read_screenshot, or None while it can't be read (not kept: a file put back is
            read again, CodeRabbit).
        """
        self.images_used = time.monotonic()
        with Atlas._image_lock:
            if path in self._images:
                img = self._images.pop(path)
                self._images[path] = img  # most recently used last
                return img
        src = self.picture(path)
        img = _frame.read_screenshot(src) if src is not None else None
        if img is None and src == str(path):  # gone between the check and the read (moved to dump/, deleted): its copy
            c = self.copy_path(path)
            img = _frame.read_screenshot(c) if c is not None and c.exists() else None
        if img is None or not keep:
            return img
        with Atlas._image_lock:
            self._images[path] = img
            while len(self._images) > self.IMAGE_CACHE:
                self._images.pop(next(iter(self._images)))
        return img

    def trim_images(self) -> None:
        """Let the oldest decoded screenshots go down to IMAGE_CACHE (after lowering it: a cache already full is
        otherwise only trimmed at the next screenshot read anew)."""
        with Atlas._image_lock:
            while len(self._images) > self.IMAGE_CACHE:
                self._images.pop(next(iter(self._images)))

    def release_images(self) -> int:
        """Let the decoded screenshots go (they are read again when next asked for).

        Returns:
            How many were let go.
        """
        with Atlas._image_lock:
            n = len(self._images)
            self._images.clear()
        return n

    def points(self) -> np.ndarray:
        """Return the atlas's map node positions.

        Returns:
            (n, 2) float array of atlas points.
        """
        return np.array([[n["x"], n["y"]] for n in self.nodes], float).reshape(-1, 2)

    @staticmethod
    def frame_R(f: dict) -> np.ndarray:
        """Return the rectifier of a placed screenshot.

        Args:
            f: A placed screenshot's record from Atlas.frames.

        Returns:
            3x3 homography: screen px -> flat map coords.
        """
        return rectifier(f["w"], f["h"], f.get("horizon"))

    def central_views(self, x: float, y: float, n: int = 3, limit: float = 0.42):
        """Find the screenshots that show an atlas point closest to their middle.

        Args:
            x: Atlas x (atlas units).
            y: Atlas y (atlas units).
            n: Most screenshots to return.
            limit: Only screenshots where the point's offset from the middle is under this (0..0.5, as a fraction of
                the width / height).

        Returns:
            Up to n (offset from the middle 0..0.5, frame record, screen point) tuples, most central first.
        """
        out = []
        for f in self.frames:
            Hi = np.linalg.inv(screen_to_atlas(np.array(f["M"], float), self.frame_R(f)))
            p = persp(Hi, [[x, y]])[0]
            c = max(abs(p[0] / f["w"] - 0.5), abs(p[1] / f["h"] - 0.5))
            if c < limit:
                out.append((c, f, p))
        return sorted(out, key=lambda t: t[0])[:n]

    def footprints(self):
        """Return every placed screenshot's footprint.

        Returns:
            List of (M, w, h, R) per placed screenshot: 2x3 placement, size in px and 3x3 rectifier.
        """
        return [(np.array(f["M"], float), f["w"], f["h"], self.frame_R(f)) for f in self.frames]

    # -------- adding frames
    def add_frame(
        self,
        frame: Frame,
        verify: bool = True,
        hints: list[str] | None = None,
        seeds: list | None = None,
        commit: bool = True,
    ) -> Registration:
        """Place a screenshot by the map layout, with terrain as the fallback.

        When too few maps are in the overlap (fog at the atlas edge, big pans), fall back to terrain features
        against the screenshots named in `hints`. The first screenshot is placed at the origin.
        commit=False only works out the placement (reg.ok, reg.M); commit it with commit_frame.

        Args:
            frame: The new screenshot.
            verify: Check the placement with terrain correlation (and allow the terrain fallbacks).
            hints: Names of placed screenshots to try terrain features against when the maps don't decide it.
            seeds: Shifts to try first when the maps fail, each (shift, label[, where the terrain lines up]).
            commit: Add the screenshot to the atlas when placed.

        Returns:
            The Registration; reg.ok False with reg.reason when it could not be placed.
        """
        if any(f["sha"] == frame.sha for f in self.frames):
            return Registration(False, "this screenshot is already in the atlas")
        if not self.frames:
            reg0 = Registration(True, "first frame", np.array([[1, 0, 0], [0, 1, 0]], float))
            if commit:
                self._ingest(frame, reg0.M, reg0)
            return reg0
        reg, tried = register(frame, self.points(), self.footprints())
        reg.candidates = [(r.inliers, round(r.rmse, 2), round(r.ratio, 2)) for r in tried[:4]]
        why = None
        if reg.M is None:
            why = "no match"
        elif reg.inliers < MIN_INLIERS:
            why = f"only {reg.inliers} nodes agree (need {MIN_INLIERS})"
        elif reg.ratio < MIN_OVERLAP_RATIO and not self._parallax_ok(frame, reg):
            why = f"only {reg.ratio:.0%} of overlapping nodes agree (need {MIN_OVERLAP_RATIO:.0%})"
        elif verify:
            self._verify(frame, reg)
            if reg.ncc_pixels < 15000:
                why = "overlap too small to verify with terrain"
            elif reg.ncc < MIN_NCC:
                why = f"terrain does not match (NCC {reg.ncc:.2f} < {MIN_NCC})"
        if why is not None:
            alt = None
            for seed in seeds or []:  # (shift, label[, where the terrain lines up])
                shift, label = seed[0], seed[1]
                at = np.asarray(seed[2], float) if len(seed) > 2 else None
                alt = self._check_shift(frame, np.asarray(shift, float), label, at) if verify else None
                if alt is not None:
                    break
            if alt is None and verify and hints:
                alt = self._terrain_register(frame, hints)
            if alt is None:
                reg.reason = why
                return reg
            reg = alt
        reg.ok, reg.reason = True, (reg.reason or "merged")
        if commit:
            self._ingest(frame, reg.M, reg)
        return reg

    def place_near(self, frame: Frame, x: float, y: float, near: float = 900.0, strict: bool = False) -> Registration:
        """Line up a screenshot dropped by hand with its centre near (x, y) in atlas coordinates.

        Only placements within `near` of that spot count (maps first, then terrain).  Does not
        commit; reg.ok False when nothing near there fits.  strict=True keeps the normal evidence
        thresholds (the spot is only a search hint, e.g. what the window shows); otherwise the
        spot counts as evidence (a hand drop) and fewer agreeing maps are accepted.

        Args:
            frame: The dropped screenshot.
            x: Atlas x of the drop point (atlas units).
            y: Atlas y of the drop point (atlas units).
            near: Largest distance from the drop point to the placement's shift (atlas units).
            strict: Keep the normal evidence thresholds.

        Returns:
            The Registration; when nothing fits, reg.ok is False and reg.M is a plain shift to (x, y).
        """
        if any(f["sha"] == frame.sha for f in self.frames):
            return Registration(False, "this screenshot is already in the atlas")
        seed = np.array([x, y], float)
        if not self.frames:
            return Registration(True, "first frame", np.array([[1, 0, 0], [0, 1, 0]], float))
        best = None
        _, tried = register(frame, self.points(), self.footprints())
        # also refine straight from the dropped position (the vote may not list a peak there)
        src = frame.pts[frame.usable]
        if len(src) and len(self.nodes):
            M, pairs, rmse = refine(src, self.points(), (x, y))
            moved = apply(M, src)
            inside = np.zeros(len(src), bool)
            for FM, fw, fh, FR in self.footprints():
                inside |= _inside_rect(moved, FM, fw, fh, FR)
            n_in = int(inside.sum())
            tried = list(tried) + [Registration(False, "", M, len(pairs), rmse, n_in, n_in, len(pairs) / max(1, n_in))]
        for r in sorted(tried, key=lambda r: (-r.inliers, r.rmse)):
            if r.M is None or np.hypot(*(r.M[:, 2] - seed)) > near:
                continue
            if r.inliers < (MIN_INLIERS if strict else DROP_MIN_INLIERS) or r.ratio < MIN_OVERLAP_RATIO:
                continue
            self._verify(frame, r)
            # the drop point is evidence too: fewer agreeing maps are enough when the terrain
            # check is the stricter one used for terrain-only placements
            need = MIN_NCC if (strict or r.inliers >= MIN_INLIERS or r.ratio >= 0.5) else TERRAIN_MIN_NCC
            if r.ncc_pixels >= 15000 and r.ncc >= need:
                best = r
                break
        if best is None:  # terrain against the screenshots around the spot
            centres = []
            for f in self.frames:
                H = screen_to_atlas(np.array(f["M"], float), self.frame_R(f))
                c = persp(H, [[f["w"] / 2, f["h"] / 2]])[0]
                centres.append((float(np.hypot(*(c - seed))), f["name"]))
            hints = [n for d, n in sorted(centres)[:10] if d < near + 2500]
            alt = self._terrain_register(frame, hints) if hints else None
            if alt is not None and np.hypot(*(alt.M[:, 2] - seed)) <= near:
                best = alt
        if best is None:
            return Registration(
                False,
                f"nothing within {near:.0f} units of where it was dropped lines up",
                np.array([[1, 0, x], [0, 1, y]], float),
            )
        best.ok = True
        best.reason = best.reason or "placed near the drop point"
        return best

    def _parallax_ok(self, frame: Frame, reg: Registration) -> bool:
        """Give a placement a second chance on mountainous ground.

        Raised maps shift up to ~45 units between screenshots, so few land within the 5 px the agreement count
        uses.  Second chance: enough exact matches AND most maps within PARALLAX_TOL (wrong spots stay under 20%
        there; the terrain check follows).

        Args:
            frame: The new screenshot.
            reg: Its placement from register; reg.reason is set when accepted.

        Returns:
            True when the looser agreement is enough.
        """
        if reg.M is None or reg.inliers < PARALLAX_MIN_INLIERS:
            return False
        src = frame.pts[frame.usable]
        moved = apply(reg.M, src)
        P = self.points()
        n = max(1, min(reg.overlap_src, reg.overlap_dst))
        loose = len(mutual_pairs(moved, P, PARALLAX_TOL)) / n
        if loose >= PARALLAX_RATIO:
            reg.reason = f"merged (raised ground: {loose:.0%} of maps within {PARALLAX_TOL:.0f} px)"
            return True
        return False

    def commit_frame(self, frame: Frame, reg: Registration) -> None:
        """Add a frame placed with add_frame(..., commit=False) (nothing happens if it is already in).

        Args:
            frame: The screenshot.
            reg: Its accepted placement.
        """
        if any(f["sha"] == frame.sha for f in self.frames):
            return
        self._ingest(frame, reg.M, reg)

    def _ingest(self, frame: Frame, M: np.ndarray, reg: Registration) -> None:
        """Merge a placed screenshot's map nodes, paths, landmarks and icons into the atlas.

        Map nodes merge one-to-one with the closest atlas node (closest pairs first), otherwise they are added; a
        "node" on the game UI never enters the atlas. An RF-DETR map node (one with a box) is the atlas node inside
        its box on the combined image (box_corners), and the boxes' middles are the atlas node's position: the mean
        of its boxed sightings ("boxed" counts them), which a sighting without a box (the classical detector, a
        guessed map) never moves (user: the model's box is more precise than the classical finder). A map node
        without a box merges within MERGE_TOL, positions averaged. Each sighting's RF-DETR class is kept
        ("node_classes"), and a City's RF-DETR type ("city_types"), for the atlas-wide check to vote on. A path
        counts as seen when this screenshot shows it and "could" be seen when both of its ends are visible here.
        Landmarks of the same kind within LANDMARK_MERGE merge. The screenshot's record is appended to `frames`.

        Args:
            frame: The screenshot.
            M: Its 2x3 placement (flat map coordinates -> atlas).
            reg: Its Registration (stats and reason are stored; reason defaults to "merged").
        """
        moved = apply(M, frame.pts)
        atlas_pts = self.points()
        mapping: dict[int, int] = {}
        # greedy one-to-one node merge, closest pairs first; only the pairs in reach are sorted (every pair,
        # screenshot nodes x atlas nodes, was measured and sorted: slow on a big atlas, GPT audit)
        if len(atlas_pts) and len(moved):
            from scipy.spatial import cKDTree

            tree = cKDTree(atlas_pts)
            near = tree.query_ball_point(moved, MERGE_TOL)
            for i, quad in box_corners(frame, M).items():  # an RF-DETR map node: the atlas nodes inside its box
                x0, y0 = quad.min(axis=0)
                x1, y1 = quad.max(axis=0)
                reach = float(np.max(np.hypot(*(quad - moved[i]).T)))
                near[i] = [
                    j
                    for j in tree.query_ball_point(moved[i], reach)
                    if x0 <= atlas_pts[j, 0] <= x1 and y0 <= atlas_pts[j, 1] <= y1
                ]
            pairs = sorted((float(np.hypot(*(moved[i] - atlas_pts[j]))), i, j) for i, js in enumerate(near) for j in js)
            used_a = set()
            for _d, i, j in pairs:
                if i in mapping or j in used_a:
                    continue
                mapping[i] = j
                used_a.add(j)
        new_nodes = 0
        on_hud = getattr(frame, "on_hud", np.zeros(len(moved), bool))
        hud_skipped = 0
        for i, p in enumerate(moved):
            if on_hud[i] and i not in mapping:
                hud_skipped += 1
                continue  # a "node" on the game UI: never enters the atlas
            n = frame.nodes[i]
            if i in mapping:
                a = self.nodes[mapping[i]]
                if n.get("box"):  # the mean of the boxes' middles; the first box replaces an unboxed position
                    k = a.get("boxed", 0)
                    a["x"] = (a["x"] * k + p[0]) / (k + 1)
                    a["y"] = (a["y"] * k + p[1]) / (k + 1)
                    a["boxed"] = k + 1
                elif not a.get("boxed"):
                    a["x"] = (a["x"] * a["n"] + p[0]) / (a["n"] + 1)
                    a["y"] = (a["y"] * a["n"] + p[1]) / (a["n"] + 1)
                a["n"] += 1
                if n.get("node_class"):
                    a.setdefault("node_classes", []).append(n["node_class"])
                a["frames"].append(frame.name)
                a["tower"] = a["tower"] or bool(n["tower"])
                a["icon"] = a.get("icon") or n.get("icon", "")
                a["hidden"] = a["hidden"] and bool(n["hidden"] or n["unverified"])
                if n["hidden"] or n["unverified"]:
                    a.setdefault("guessed_in", []).append(frame.name)  # only a guess there (no map base seen)
                a.setdefault("sources", []).append(str(n.get("source", "")).split("#")[0])
            else:
                mapping[i] = len(self.nodes)
                self.nodes.append(
                    {
                        "x": float(p[0]),
                        "y": float(p[1]),
                        "n": 1,
                        "frames": [frame.name],
                        "tower": bool(n["tower"]),
                        "icon": n.get("icon", ""),
                        "hidden": bool(n["hidden"] or n["unverified"]),
                        "guessed_in": [frame.name] if (n["hidden"] or n["unverified"]) else [],
                        "sources": [str(n.get("source", "")).split("#")[0]],
                        **({"boxed": 1} if n.get("box") else {}),
                        **({"node_classes": [n["node_class"]]} if n.get("node_class") else {}),
                    }
                )
                new_nodes += 1
        mapped_ids = set(mapping.values())
        seen_now = set()
        for a, b, _conf, status in frame.edges:
            ia, ib = mapping.get(a), mapping.get(b)
            if ia is None or ib is None or ia == ib:
                continue
            key = (min(ia, ib), max(ia, ib))
            seen_now.add(key)
            e = self.edges.setdefault(key, {"seen": 0, "could": 0, "confirmed": False})
            e["seen"] += 1
            e["confirmed"] = e["confirmed"] or status == "confirmed"
        # an edge "could" have been seen by this frame when both of its ends were visible in it
        for key, e in self.edges.items():
            if key[0] in mapped_ids and key[1] in mapped_ids:
                e["could"] += 1
        # landmarks: merge same kind nearby, otherwise add
        for lm in frame.landmarks:
            p = apply(M, persp(frame.R, [[lm["x"], lm["y"]]]))[0]
            for ex in self.landmarks:
                if ex["kind"] == lm["kind"] and math.hypot(ex["x"] - p[0], ex["y"] - p[1]) < LANDMARK_MERGE:
                    ex["x"] = (ex["x"] * ex["n"] + p[0]) / (ex["n"] + 1)
                    ex["y"] = (ex["y"] * ex["n"] + p[1]) / (ex["n"] + 1)
                    ex["n"] += 1
                    ex["conf"] = max(ex["conf"], lm["conf"])
                    if lm.get("city_type"):
                        ex.setdefault("city_types", []).append(lm["city_type"])
                    break
            else:
                self.landmarks.append(
                    {
                        "kind": lm["kind"],
                        "x": float(p[0]),
                        "y": float(p[1]),
                        "n": 1,
                        "conf": lm["conf"],
                        "source": lm["source"],
                        **({"city_types": [lm["city_type"]]} if lm.get("city_type") else {}),
                    }
                )
        self._merge_icons(frame, M)
        reg.reason = reg.reason or "merged"
        self.frames.append(
            {
                "name": frame.name,
                "path": frame.path,
                "sha": frame.sha,
                "w": frame.w,
                "h": frame.h,
                "M": M.tolist(),
                "horizon": _horizon_of(frame),
                "stats": {
                    "inliers": reg.inliers,
                    "rmse": round(reg.rmse, 2),
                    "ncc": round(reg.ncc, 3),
                    "ratio": round(reg.ratio, 2),
                    "reference": reg.ref_frame,
                    "reason": reg.reason,
                },
                "new_nodes": new_nodes,
                "matched_nodes": len(frame.pts) - new_nodes - hud_skipped,
                "hud_nodes_dropped": hud_skipped,
            }
        )

    def _verify(self, frame: Frame, reg: Registration) -> None:
        """Terrain NCC against the placed screenshots that overlap the new one most.

        Sets reg.ncc (best correlation, at least 0), reg.ncc_pixels and reg.ref_frame. Screenshots whose centres
        are more than 1.6 screen widths apart are skipped.

        Args:
            frame: The new screenshot.
            reg: Its proposed placement (reg.M); updated in place.
        """
        img_new = self.image(frame.path)  # (the screenshot, else the copy kept right after its detection)
        if img_new is None:  # deleted while it was being placed, with no copy: no terrain to compare
            reg.ncc, reg.ncc_pixels, reg.ref_frame = 0.0, 0, ""
            return
        best_ncc, best_n, best_ref = -1.0, 0, ""
        H_new = screen_to_atlas(reg.M, frame.R)
        c_new = persp(H_new, [[frame.w / 2, frame.h / 2]])[0]
        for f in self.frames:
            H_ref = screen_to_atlas(np.array(f["M"], float), self.frame_R(f))
            c_ref = persp(H_ref, [[f["w"] / 2, f["h"] / 2]])[0]
            if np.hypot(*(c_ref - c_new)) > 1.6 * max(f["w"], frame.w):
                continue  # too far apart to overlap: skip the pixel check
            img_ref = self.image(f["path"])
            if img_ref is None:
                continue  # (gone, its copy too: no picture to compare)
            ncc, n = terrain_ncc(img_ref, img_new, np.linalg.inv(H_ref) @ H_new)
            if n >= 15000 and ncc > best_ncc:
                best_ncc, best_n, best_ref = ncc, n, f["name"]
        reg.ncc, reg.ncc_pixels, reg.ref_frame = max(best_ncc, 0.0), best_n, best_ref

    # -------- terrain fallback
    _feat_cache: dict = {}

    def _features(self, path: str, R: np.ndarray):
        """Return SIFT terrain features of a screenshot in flattened coordinates (cached).

        6000 features: dark / foggy screenshots need many to find enough matches. Up to 300 screenshots are cached
        with uint8 descriptors (~0.8 MB each): OpenCV's SIFT values are whole numbers 0..255, so nothing is lost
        (float16 took twice that, ~450 MB with the cache full).

        Args:
            path: Screenshot file path (the cache key).
            R: The screenshot's 3x3 rectifier.

        Returns:
            (pts, desc): (n, 2) feature positions in flat map coordinates and (n, 128) float32 descriptors
            (None when there are none).
        """
        key = path
        if key in Atlas._feat_cache:
            pts, dk = Atlas._feat_cache[key]
            return pts, (None if dk is None else dk.astype(np.float32))
        img = self.image(path)
        if img is None:  # (gone, its copy too)
            return np.zeros((0, 2)), None
        sift = cv2.SIFT_create(6000)  # dark / foggy screenshots need many to find enough matches
        k, d = sift.detectAndCompute(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), _valid_mask(img))
        pts = persp(R, np.float32([p.pt for p in k])) if k else np.zeros((0, 2))
        Atlas._feat_cache[key] = (pts, None if d is None else _compact_descriptors(d))  # ~0.8 MB each
        while len(Atlas._feat_cache) > 300:
            Atlas._feat_cache.pop(next(iter(Atlas._feat_cache)))
        return pts, d

    def _terrain_register(self, frame: Frame, hints: list[str]) -> Registration | None:
        """Find a shift from terrain features (flattened coordinates) against hinted screenshots.

        The game reuses identical terrain pieces in different places, so the result must also pass a
        stricter whole-overlap terrain check, and any maps in the overlap must agree.

        Args:
            frame: The new screenshot.
            hints: Names of placed screenshots to match against.

        Returns:
            An accepted Registration (see _check_shift), or None.
        """
        by_name = {f["name"]: f for f in self.frames}
        pn, dn = self._features(frame.path, frame.R)
        if dn is None or len(pn) < 50:
            return None
        matcher = cv2.BFMatcher()
        best = None
        for name in hints:
            f = by_name.get(name)
            if f is None:
                continue
            pr, dr = self._features(f["path"], self.frame_R(f))
            if dr is None or len(pr) < 50:
                continue
            m = matcher.knnMatch(dn, dr, k=2)
            g = [x[0] for x in m if len(x) == 2 and x[0].distance < 0.75 * x[1].distance]
            if len(g) < TERRAIN_MIN_AGREE:
                continue
            d = pr[[x.trainIdx for x in g]] - pn[[x.queryIdx for x in g]]
            votes = [(int((np.hypot(*(d - d[k]).T) < 6).sum()), k) for k in range(len(d))]
            n_agree, k = max(votes)
            if n_agree < TERRAIN_MIN_AGREE:
                continue
            inl = np.hypot(*(d - d[k]).T) < 6
            t_ref = np.array(f["M"], float)[:, 2]
            raw = np.median(d[inl], axis=0)
            if best is None or n_agree > best[0]:
                best = (n_agree, t_ref + raw / TERRAIN_SCALE, name, t_ref + raw)
        if best is None:
            return None
        n_agree, shift, ref, at = best
        return self._check_shift(frame, shift, f"terrain ({n_agree} features agree vs {ref})", at)

    def _check_shift(
        self, frame: Frame, shift: np.ndarray, label: str, terrain_at: np.ndarray | None = None
    ) -> Registration | None:
        """Accept a terrain-proposed shift only if it is backed by the whole overlap.

        The whole overlap must correlate (stricter than the map route) and the maps in the overlap must not clearly
        contradict it.  `shift` is in map units; `terrain_at` is where the terrain pixels line up (TERRAIN_SCALE
        parallax): the pixel check is done there, the map position is what gets stored. Thin far-away overlaps (top
        strip of a screenshot, under the header, in fog) show different maps to each screenshot, so map agreement
        only vetoes a clear contradiction; maps that agree refine the shift.

        Args:
            frame: The new screenshot.
            shift: Proposed (tx, ty) in atlas units.
            label: Reason stored in the Registration when accepted.
            terrain_at: Where the terrain pixels line up (atlas units), or None to check at `shift`.

        Returns:
            The accepted Registration (ok still False, reason = label), or None.
        """
        M = np.array([[1, 0, shift[0]], [0, 1, shift[1]]], float)
        src = frame.pts[frame.usable]
        M2, pairs, rmse = (
            refine(src, self.points(), (shift[0], shift[1])) if len(src) and len(self.nodes) else (M, [], 99.0)
        )
        moved = apply(M, src)
        inside = np.zeros(len(src), bool)
        for FM, fw, fh, FR in self.footprints():
            inside |= _inside_rect(moved, FM, fw, fh, FR)
        n_in = int(inside.sum())
        ratio = len(pairs) / max(1, n_in)
        # Thin far-away overlaps (top strip of a screenshot, under the header, in fog) show
        # different maps to each screenshot, so map agreement only vetoes a clear contradiction.
        loose = len(mutual_pairs(moved[inside], self.points(), 20)) if n_in else 0
        if n_in >= 12 and loose == 0:
            return None
        if len(pairs) >= 3 and np.hypot(*(M2[:, 2] - shift)) < 10:
            M = M2  # maps refine the terrain shift
        reg = Registration(False, "", M, len(pairs), rmse, n_in, n_in, ratio)
        if terrain_at is not None:  # pixel check where the terrain lines up
            chk = Registration(False, "", M.copy(), len(pairs), rmse, n_in, n_in, ratio)
            chk.M[:, 2] += np.asarray(terrain_at, float) - shift
            self._verify(frame, chk)
            reg.ncc, reg.ncc_pixels, reg.ref_frame = chk.ncc, chk.ncc_pixels, chk.ref_frame
        else:
            self._verify(frame, reg)
        if reg.ncc_pixels < 15000 or reg.ncc < TERRAIN_MIN_NCC:
            return None
        reg.reason = label
        return reg

    def terrain_link(self, a: Frame, b: Frame) -> tuple[int, np.ndarray]:
        """Match terrain features between two screenshots (placed or not).

        Args:
            a: First screenshot.
            b: Second screenshot.

        Returns:
            (n_agree, shift): how many features agree on one shift, and that shift in flattened coordinates
            (t_b = t_a + shift); (0, zeros) when too few match.
        """
        pa, da = self._features(a.path, a.R)
        pb, db = self._features(b.path, b.R)
        if da is None or db is None or len(pa) < 50 or len(pb) < 50:
            return 0, np.zeros(2)
        m = cv2.BFMatcher().knnMatch(db, da, k=2)
        g = [x[0] for x in m if len(x) == 2 and x[0].distance < 0.75 * x[1].distance]
        if len(g) < TERRAIN_MIN_AGREE:
            return 0, np.zeros(2)
        d = pa[[x.trainIdx for x in g]] - pb[[x.queryIdx for x in g]]
        n_agree, k = max((int((np.hypot(*(d - d[q]).T) < 6).sum()), q) for q in range(len(d)))
        inl = np.hypot(*(d - d[k]).T) < 6
        return n_agree, np.median(d[inl], axis=0) / TERRAIN_SCALE

    def _merge_icons(self, frame: Frame, M: np.ndarray) -> None:
        """Merge a placed screenshot's icons (badges) into the atlas's.

        The same icon (or an unidentified ring at the same spot) within ICON_MERGE merges. Each icon's map
        base is its ROW's base, found in this screenshot's own pixels (up to 5 icons side by side, ~36 px
        apart, the map under the row's middle - user): grouping rows later from merged atlas positions split
        rows whose copies from two passes landed a little apart, and doubled their map.

        Args:
            frame: The screenshot (its `icons` in screen px).
            M: Its 2x3 placement (flat map coordinates -> atlas).
        """
        icons = getattr(frame, "icons", [])
        base_of = row_bases(icons)
        for k, m in enumerate(icons):
            p = apply(M, persp(frame.R, [[m["x"], m["y"]]]))[0]
            b = apply(M, persp(frame.R, [base_of[k]]))[0]
            for ex in self.icons:
                same = ex["name"] == m["name"] or "Unidentified" in (ex["name"], m["name"])
                if same and math.hypot(ex["x"] - p[0], ex["y"] - p[1]) < ICON_MERGE:
                    k = ex["n"]
                    for key, v in (("x", p[0]), ("y", p[1]), ("bx", b[0]), ("by", b[1])):
                        ex[key] = (ex[key] * k + float(v)) / (k + 1)
                    ex["n"] += 1
                    ex["frames"].append(frame.name)
                    if ex["name"] == "Unidentified" and m["name"] != "Unidentified":
                        ex["name"], ex["source"] = m["name"], m["source"]
                    ex["score"] = max(ex["score"], m["score"])
                    break
            else:
                self.icons.append(
                    {
                        "name": m["name"],
                        "x": float(p[0]),
                        "y": float(p[1]),
                        "bx": float(b[0]),
                        "by": float(b[1]),
                        "n": 1,
                        "frames": [frame.name],
                        "score": m["score"],
                        "source": m["source"],
                    }
                )

    def rebuild_icons(self, frames_by_name: dict) -> None:
        """Re-merge every screenshot's icons from its (re-labelled) detection.

        E.g. after icons were re-detected or taught.  Screenshots without a detection are skipped.

        Args:
            frames_by_name: Screenshot name -> Frame.
        """
        self.icons = []
        for f in self.frames:
            fr = frames_by_name.get(f["name"])
            if fr is not None:
                self._merge_icons(fr, np.array(f["M"], float))

    # -------- export
    def terrain_key(self) -> str:
        """Return the key of the stitched map image: a hash of every screenshot's name and placement.

        A cached map image (map_image_files) is used only when its key matches; the viewer and the web map share it.

        Returns:
            The hex digest.
        """
        import hashlib

        h = hashlib.sha1()
        for f in self.frames:
            h.update(f["name"].encode())
            h.update(np.round(np.array(f["M"], float), 2).tobytes())
        return h.hexdigest()

    # what an atlas file holds (to_json's fields, besides its version), and which of it is set by hand: Undo puts
    # everything else back as it was before the add (it restored a picked few, and the locked strongholds found in
    # the screenshots it took away stayed: GPT audit)
    SAVED = (
        "frames",
        "nodes",
        "edges",
        "landmarks",
        "bookmarks",
        "bookmark_next_uid",
        "group_looks",
        "icons",
        "city_types",
        "city_auto",
        "landmark_edits",
        "map_edits",
        "biome_edits",
        "biome_kept",
        "last_check",
        "locks",
        "lock_scanned",
        "final",
    )
    HAND_EDITS = (
        "bookmarks",
        "bookmark_next_uid",
        "group_looks",
        "city_types",
        "landmark_edits",
        "map_edits",
        "biome_edits",
    )

    def to_json(self) -> dict:
        """Return the atlas as the dict saved in atlas.json.

        Returns:
            Dict with version, frames (stats flattened in), nodes (with ids, floats rounded to 0.01), edges (with
            strength = seen / could), landmarks, bookmarks, icons, city and biome edits, locks and final.
        """

        def strength(e):
            """Return how often a path was seen out of the times it could have been.

            Args:
                e: A path record {seen, could, ...}.

            Returns:
                seen / could (could counted as at least 1).
            """
            return e["seen"] / max(1, e["could"])

        return {
            "version": "atlas-builder-0.2",
            "frames": [{**{k: v for k, v in f.items() if k != "stats"}, **f["stats"]} for f in self.frames],
            "nodes": [
                {"id": i, **{k: (round(v, 2) if isinstance(v, float) else v) for k, v in n.items()}}
                for i, n in enumerate(self.nodes)
            ],
            "edges": [
                {
                    "a": a,
                    "b": b,
                    "seen": e["seen"],
                    "could": e["could"],
                    "strength": round(strength(e), 2),
                    "confirmed": e["confirmed"],
                }
                for (a, b), e in sorted(self.edges.items())
            ],
            "landmarks": self.landmarks,
            "bookmarks": self.bookmarks,
            "bookmark_next_uid": self.bookmark_next_uid,
            "group_looks": self.group_looks,
            "icons": self.icons,
            "city_types": self.city_types,
            "city_auto": self.city_auto,
            "landmark_edits": self.landmark_edits,
            "map_edits": self.map_edits,
            "biome_edits": self.biome_edits,
            "biome_kept": self.biome_kept,
            "last_check": self.last_check,
            "locks": self.locks,
            "lock_scanned": self.lock_scanned,
            "final": self.final,
        }

    def save(self, path) -> None:
        """Write the atlas to a .json file (atomically).

        Saved detections live next to the atlas; a copy saved elsewhere (undo snapshot) has none, so keep
        pointing at the real ones (v1.00: every auto-add re-traced ~100 screenshots from their images).

        Args:
            path: Output .json path.
        """
        atlas_io.write_text_atomic(path, json.dumps(self.to_json(), indent=1))
        # saved detections live next to the atlas; a copy saved elsewhere (undo snapshot) has none, so keep
        # pointing at the real ones (v1.00: every auto-add re-traced ~100 screenshots from their images)
        new_dir = Path(path).with_name(Path(path).stem + "_frames")
        if getattr(self, "frames_dir", None) is None or new_dir.is_dir():
            self.frames_dir = new_dir
        # the screenshots' copies likewise: an undo snapshot saved elsewhere keeps the atlas folder's
        copies = Path(path).parent / SCREENSHOT_COPIES
        if getattr(self, "copies_dir", None) is None or copies.is_dir():
            self.copies_dir = copies

    @staticmethod
    def load(path) -> Atlas:
        """Read an atlas from a .json file.

        Screenshot paths are resolved with find_screenshot, so a moved atlas folder still finds them.

        Args:
            path: The atlas .json path.

        Returns:
            The Atlas, with frames_dir set to "<stem>_frames" next to it (saved detections: paths, dashes).
        """
        d = json.loads(Path(path).read_text(encoding="utf-8"))
        at = Atlas()
        at.frames_dir = Path(path).with_name(Path(path).stem + "_frames")  # saved detections (paths, dashes)
        at.copies_dir = Path(path).parent / SCREENSHOT_COPIES  # the screenshots' 1080p copies (picture)
        at.nodes = [
            {
                "x": n["x"],
                "y": n["y"],
                "n": n["n"],
                "frames": n["frames"],
                "tower": n["tower"],
                "icon": n.get("icon", ""),
                "hidden": n["hidden"],
                "sources": n.get("sources", []),
                **{k: n[k] for k in ("guessed_in", "boxed", "node_classes") if k in n},
            }
            for n in d["nodes"]
        ]
        at.edges = {
            (e["a"], e["b"]): {"seen": e["seen"], "could": e["could"], "confirmed": e["confirmed"]} for e in d["edges"]
        }
        at.landmarks = d["landmarks"]
        at.bookmarks = d.get("bookmarks", [])
        at.bookmark_next_uid = int(d.get("bookmark_next_uid", 0))
        at.group_looks = d.get("group_looks") or {}
        at.icons = d.get("icons", [])
        at.final = d.get("final")
        at.city_types = d.get("city_types", [])
        at.city_auto = d.get("city_auto", [])
        at.landmark_edits = d.get("landmark_edits", [])
        at.map_edits = d.get("map_edits", [])
        at.biome_edits = d.get("biome_edits", [])
        at.biome_kept = d.get("biome_kept", [])
        at.last_check = d.get("last_check")
        at.locks = d.get("locks", [])
        at.lock_scanned = d.get("lock_scanned", [])
        keys = ("inliers", "rmse", "ncc", "ratio", "reference", "reason")
        at.frames = [
            {**{k: v for k, v in f.items() if k not in keys}, "stats": {k: f.get(k) for k in keys}} for f in d["frames"]
        ]
        base = Path(path).resolve().parent
        for f in at.frames:
            f["path"] = find_screenshot(f["path"], base)
        return at

    # -------- composite image
    def composite(self, max_pixels: int = 36_000_000, with_weight: bool = False, progress=None):
        """Stitch the terrain: each spot from the screenshot that shows it most centrally.

        Moved or deleted screenshots are skipped. with_weight also returns the per-pixel weight, so screenshots can
        be pasted in later (paste_into) without rebuilding everything.

        Args:
            max_pixels: Largest canvas size in pixels; bigger atlases are scaled down.
            with_weight: Also return the weight map.
            progress: Called after each screenshot is pasted (the app's heartbeat for the map image), or None.

        Returns:
            (canvas, (x0, y0, scale)) or, with with_weight, (canvas, (x0, y0, scale), weight): BGR uint8 canvas,
            origin such that atlas (x, y) is canvas px ((x - x0) * scale, (y - y0) * scale), and (h, w) float32
            weight (distance from the screenshot's masked edge).
        """
        corners = []
        frames = [f for f in self.frames if self.has_picture(f["path"])]  # gone, copy too: skipped
        if not frames:
            empty = (np.zeros((1, 1, 3), np.uint8), (0, 0, 1.0))
            return (*empty, np.zeros((1, 1), np.float32)) if with_weight else empty
        for f in frames:
            c = np.array([[0, 0], [f["w"], 0], [f["w"], f["h"]], [0, f["h"]]], float)
            corners.append(persp(screen_to_atlas(np.array(f["M"], float), self.frame_R(f)), c))
        allc = np.vstack(corners)
        x0, y0 = np.floor(allc.min(axis=0)).astype(int)
        x1, y1 = np.ceil(allc.max(axis=0)).astype(int)
        W, H = int(x1 - x0), int(y1 - y0)
        scale = min(1.0, math.sqrt(max_pixels / max(1, W * H)))
        CW, CH = max(1, int(W * scale)), max(1, int(H * scale))
        best_w = np.zeros((CH, CW), np.float32)
        canvas = np.zeros((CH, CW, 3), np.uint8)
        self.paste_into(canvas, best_w, (x0, y0, scale), frames, progress=progress)
        if with_weight:
            return canvas, (x0, y0, scale), best_w
        return canvas, (x0, y0, scale)

    def paste_into(self, canvas, best_w, origin, frames, labels=None, names=None, progress=None) -> bool:
        """Warp screenshots into an existing stitched canvas, each only into its own patch.

        A pixel is taken where this screenshot's weight (distance from its masked edge) beats the current one.

        Args:
            canvas: BGR canvas, changed in place.
            best_w: (h, w) float32 weight map of the canvas, changed in place.
            origin: (x0, y0, scale) of the canvas.
            frames: Placed screenshot records to paste (missing files are skipped).
            labels: Optional (h, w) int map of which screenshot owns each pixel (a clean map's ownership map,
                core.seams); updated with indices into `names`.
            names: Screenshot names for `labels`; new names are appended.
            progress: Called after each screenshot (a heartbeat), or None.

        Returns:
            False when one falls outside the canvas (then rebuild with composite), else True.
        """
        x0, y0, scale = origin
        CH, CW = best_w.shape
        T = np.array([[scale, 0, -x0 * scale], [0, scale, -y0 * scale], [0, 0, 1]], float)
        inside = True
        for f in frames:
            if progress is not None:
                progress()
            if not self.has_picture(f["path"]):  # (gone, its copy too)
                continue
            Hc = T @ screen_to_atlas(np.array(f["M"], float), self.frame_R(f))
            c = persp(Hc, [[0, 0], [f["w"], 0], [f["w"], f["h"]], [0, f["h"]]])
            if c[:, 0].min() < -1 or c[:, 1].min() < -1 or c[:, 0].max() > CW + 1 or c[:, 1].max() > CH + 1:
                inside = False
            bx0, by0 = np.maximum(np.floor(c.min(axis=0)).astype(int), 0)
            bx1, by1 = np.minimum(np.ceil(c.max(axis=0)).astype(int), [CW, CH])
            if bx1 <= bx0 or by1 <= by0:
                continue
            Hroi = np.array([[1, 0, -bx0], [0, 1, -by0], [0, 0, 1]], float) @ Hc
            size = (int(bx1 - bx0), int(by1 - by0))
            img = self.image(f["path"])
            if img is None:  # deleted since the check above, with no copy (user: aggressive checking)
                continue
            valid = (_valid_mask(img) > 0).astype(np.uint8) * 255  # (the cached mask is read-only)
            dist = cv2.distanceTransform(valid, cv2.DIST_L2, 3)
            wmap = cv2.warpPerspective(dist, Hroi, size, flags=cv2.INTER_LINEAR, borderValue=0)
            pix = cv2.warpPerspective(img, Hroi, size, flags=cv2.INTER_LINEAR, borderValue=0)
            sub_w = best_w[by0:by1, bx0:bx1]
            take = wmap > sub_w
            canvas[by0:by1, bx0:bx1][take] = pix[take]
            sub_w[take] = wmap[take]
            if labels is not None:  # a clean map's ownership map (core.seams): these pixels are this shot's now
                if f["name"] not in names:
                    names.append(f["name"])
                labels[by0:by1, bx0:bx1][take] = names.index(f["name"])
        return inside
