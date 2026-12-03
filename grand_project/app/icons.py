"""app.icons: names, search aliases, colours, row positions and pictures of the map content icon types."""

from __future__ import annotations

import contextlib
import io
import os
import re
import time
import zipfile
from collections.abc import Callable
from typing import TypeVar

import cv2
import numpy as np
from PIL import Image, ImageDraw

from grand_project import paths as rc_paths

from .constants import (
    CITY_CITADEL,
    ICON_ART_ALPHA,
    ICON_ART_RECHECK,
    ICON_CONTENT_NAME,
    ICON_CROP_RIM,
    ICON_DISC_REACH,
    ICON_DISC_RGB,
    ICON_DRAW_REV,
    ICON_FRAME_MARGIN,
    ICON_FRAME_OF,
    ICON_FRAME_SOLID,
    ICON_INFO,
    ICON_INNER_FILL,
    ICON_PICTURES_KEPT,
    ICON_ROOM_PROBE,
    ICON_ROW_DY,
    ICON_ROW_STEP,
    ICON_STYLES,
)

_T = TypeVar("_T")
_MISSING = object()  # (not kept: None is a value too, a ring that isn't there)


class _ArtCache:
    """What is worked out from the icon art, kept per art version (icon_art_version). The pictures, the rings and the
    rooms each kept it and let old art go their own way, and the same bug was found in two of them (CodeRabbit): one
    way for all three (user's rule).

    A value is looked at once (another request may let it go between two looks: CodeRabbit), worked out before it is
    kept (a request meanwhile works it out too, never takes half of one: self review) and kept under its art version: a
    new version lets every older one's values go (each art change kept its own copies for good: CodeRabbit). Past
    `limit` values it starts again (pictures come in many sizes).
    """

    def __init__(self, limit: int | None = None):
        """Args:
        limit: Values kept at most (None: no limit).
        """
        self.values: dict[tuple, object] = {}
        self.limit = limit

    def get(self, key: tuple, make: Callable[[], _T]) -> _T:
        """The value for `key` with the current art, worked out by `make` when not kept yet."""
        full = (icon_art_version(), *key)
        hit = self.values.get(full, _MISSING)
        if hit is not _MISSING:
            return hit  # type: ignore[return-value]
        value = make()
        for old in [k for k in list(self.values) if k[0] != full[0]]:
            self.values.pop(old, None)
        if self.limit is not None and len(self.values) >= self.limit:
            self.values.clear()
        self.values[full] = value
        return value

    def clear(self) -> None:
        """Let every value go."""
        self.values.clear()


_PICTURES = _ArtCache(ICON_PICTURES_KEPT)  # PNG bytes per (type, size, style) (icon_png)


_ART_VERSION: tuple[float, str] | None = None  # (when worked out, the version)


def icon_art_version() -> str:
    """Return the version of the icon pictures, worked out at most every ICON_ART_RECHECK seconds.

    Worked out on every call, it read the poe2db folder (a file check per picture) for each icon picture asked for
    (CodeRabbit); a taught crop or new art still shows within a couple of seconds.
    """
    global _ART_VERSION
    now = time.monotonic()
    kept = _ART_VERSION
    if kept is not None and now - kept[0] < ICON_ART_RECHECK:
        return kept[1]
    version = _art_version()
    _ART_VERSION = (now, version)
    return version


def _art_version() -> str:
    """Return the version of the icon pictures: of how they are drawn and of what they are drawn from.

    The page's picture URLs carry it, so the browser (which keeps them for a year) asks again exactly when a picture
    can have changed: the drawing code (ICON_DRAW_REV), the game's art, poe2db's art, or the taught crops of the
    icon database ("from screenshots" changed with every icon taught, and stayed old: the page had a hand-bumped
    version instead).

    Returns:
        Short text, e.g. "3-1a2b3c4d".
    """
    import hashlib

    from grand_project import icon_refs

    h = hashlib.blake2b(digest_size=4)
    for p in (
        rc_paths.ref("atlas_icons.zip"),
        rc_paths.ref("poe2db_icons"),
        rc_paths.ref("atlas_icon_content"),
        icon_refs.DB_PATH,
    ):
        try:
            h.update(str(p.stat().st_mtime_ns).encode())
        except OSError:
            h.update(b"-")
    # the newest picture in each art folder too: one overwritten in place changes its own time, not its folder's
    # (CodeRabbit; the game's atlas art as well as poe2db's: self review)
    for folder in ("poe2db_icons", "atlas_icon_content"):
        with contextlib.suppress(OSError), os.scandir(rc_paths.ref(folder)) as it:
            h.update(str(max((e.stat().st_mtime_ns for e in it if e.is_file()), default=0)).encode())
    return f"{ICON_DRAW_REV}-{h.hexdigest()}"


def hex_bgr(h: str, default):
    """Convert a "#rrggbb" colour to BGR.

    Args:
        h: Colour text such as "#ffcc00" (the leading # is optional); empty or malformed text gives the default.
        default: Value returned when h is not a valid colour.

    Returns:
        (b, g, r) ints 0-255, or default.
    """
    try:
        h = (h or "").lstrip("#")
        return (int(h[4:6], 16), int(h[2:4], 16), int(h[0:2], 16)) if len(h) == 6 else default
    except ValueError:
        return default


def bgr_hex(c) -> str:
    """Convert a BGR colour to "#rrggbb".

    Args:
        c: (b, g, r) values 0-255.

    Returns:
        The colour as "#rrggbb" text.
    """
    return f"#{int(c[2]):02x}{int(c[1]):02x}{int(c[0]):02x}"


def icon_rows(nodes: list[dict], icons: list[dict], icon_node: dict[int, int]) -> np.ndarray:
    """Where each icon is drawn: in a row above its map node, by the detector's rule.

    An icon's stored position is the average of where screenshots found it, so it drifts a few units off the row.
    The icons of one map node are put in a row ICON_ROW_DY above it, ICON_ROW_STEP apart, centred on it, in their
    left-to-right order. Icons without a map node keep their own position.

    Args:
        nodes: Map node dicts with "x", "y" (atlas units).
        icons: Icon dicts with "x", "y".
        icon_node: Icon index -> map node index (cities.icon_maps).

    Returns:
        (len(icons), 2) float array of positions in atlas units.
    """
    pts = np.array([[ic["x"], ic["y"]] for ic in icons], float).reshape(-1, 2)
    rows: dict[int, list[int]] = {}
    for i, v in icon_node.items():
        rows.setdefault(v, []).append(i)
    for v, members in rows.items():
        members.sort(key=lambda i: pts[i, 0])
        n = nodes[v]
        for k, i in enumerate(members):
            pts[i] = (n["x"] + (k - (len(members) - 1) / 2) * ICON_ROW_STEP, n["y"] - ICON_ROW_DY)
    return pts


def icon_aliases(raw: str) -> str:
    """Every name an icon type can be searched by.

    Args:
        raw: The icon's raw (game) name, e.g. "MapBoss".

    Returns:
        Lower-case text with the nice name, the aliases from ICON_INFO and the raw name.
    """
    info = ICON_INFO.get(raw)
    return f"{info[0]} {info[2]} {raw}".lower() if info else raw.lower()


def icon_name(raw: str) -> str:
    """The nice name of an icon type.

    Args:
        raw: The icon's raw (game) name.

    Returns:
        The name from ICON_INFO, else the raw name split into words ("MapBoss" -> "Map boss").
    """
    if raw in ICON_INFO:
        return ICON_INFO[raw][0]
    return re.sub(r"(?<!^)(?=[A-Z])", " ", raw).capitalize()


def icon_label(ic: dict) -> str:
    """The text shown for an icon.

    Args:
        ic: Icon dict ("name" and an optional "label").

    Returns:
        Its label if it has one, else the nice name of its type.
    """
    return ic.get("label") or icon_name(ic["name"])


def citadel_label(ic: dict, landmarks: list[dict], city_type: dict[int, tuple[str, str]]) -> str:
    """The text shown for an icon, a City's Deadly Map Boss icon named after its citadel once the City's type is known.

    The atlas-wide check labels a Deadly Map Boss icon by the building it belongs to ("Deadly Map Boss (City)", the
    nearest City or Hall within SETTLE_BADGE of its map), before the City's type is decided (cities.city_types); here
    that City's type names its citadel: "Deadly Map Boss (Copper Citadel)", "(Iron Citadel?)" when guessed by look.

    Args:
        ic: Icon dict ("name", an optional "label", its map's spot "bx", "by", else "x", "y").
        landmarks: The view's landmarks ("kind", "x", "y", "status").
        city_type: Landmark index -> (type, how) (cities.biomes).

    Returns:
        The text: icon_label's, with the citadel named when it is a typed City's.
    """
    from grand_project.finalize.constants import SETTLE_BADGE

    label = icon_label(ic)
    boss = icon_name("MapBossSpecial")
    if label != f"{boss} (City)":
        return label
    bx, by = ic.get("bx", ic["x"]), ic.get("by", ic["y"])
    near = [
        (d, i)
        for i, lm in enumerate(landmarks)
        if lm["kind"] == "City"
        and not lm["status"].startswith("removed")
        and (d := float(np.hypot(lm["x"] - bx, lm["y"] - by))) < SETTLE_BADGE
    ]
    typed = city_type.get(min(near)[1]) if near else None
    if not typed or typed[0] not in CITY_CITADEL:
        return label
    typ, how = typed
    return f"{boss} ({CITY_CITADEL[typ]}{'?' if how == 'look-alike' else ''})"


def icon_col(raw: str):
    """The colour of an icon type.

    Args:
        raw: The icon's raw (game) name.

    Returns:
        BGR tuple from ICON_INFO, violet (230, 140, 255) for unknown types.
    """
    return ICON_INFO.get(raw, ("", (230, 140, 255), ""))[1]


def _zip_art(raw: str) -> Image.Image | None:
    """The game's own picture of an icon type from atlas_icons.zip (cropped to the icon, rim included), or None."""
    try:
        with zipfile.ZipFile(rc_paths.ref("atlas_icons.zip")) as z:
            want = {f"AtlasIconContent{raw}.webp", f"{raw}.webp"}
            name = next((n for n in z.namelist() if n.split("/")[-1] in want), None)
            if not name:
                return None
            im = Image.open(io.BytesIO(z.read(name))).convert("RGBA")
    except (OSError, zipfile.BadZipFile, ValueError):
        return None
    return _cut_to_art(im)


def _cut_to_art(im: Image.Image) -> Image.Image:
    """A picture cut to its solid part (ICON_ART_ALPHA: its soft edge and shadow left out of the box)."""
    bbox = im.getchannel("A").point(lambda a: 255 if a > ICON_ART_ALPHA else 0).getbbox()
    return im.crop(bbox) if bbox else im


_FRAMES = _ArtCache()  # ring name -> _frame's ring, or None (no such ring)


def _frame(kind: str = "") -> tuple | None:
    """A ring of the game's atlas icons (atlasiconframe<kind>): (picture, its hole's centre x and y, its outer edge's
    and its hole's radius from there), measured on its solid part; None without it. Kept per art version (_ArtCache).
    """

    def measure() -> tuple | None:
        with contextlib.suppress(OSError, ValueError):
            im = Image.open(rc_paths.ref("atlas_icon_content") / f"atlasiconframe{kind}.webp").convert("RGBA")
            return _measure_ring(im)
        return None

    return _FRAMES.get((kind,), measure)


def _measure_ring(im: Image.Image) -> tuple | None:
    """A ring's measures (see _frame), from the centre of its hole: the see-through part round the middle of its solid
    part (the solid part's own box is lopsided where goo, vines or the shadow reach further, which set the picture 2-3
    px off the hole's middle: self review)."""
    solid = np.array(im.getchannel("A")) >= ICON_FRAME_SOLID
    ys, xs = np.nonzero(solid)
    if not len(xs):
        return None
    mx, my = int((xs.min() + xs.max()) // 2), int((ys.min() + ys.max()) // 2)
    cx, cy = (xs.min() + xs.max() + 1) / 2, (ys.min() + ys.max() + 1) / 2
    if not solid[my, mx]:
        _n, label = cv2.connectedComponents((~solid).astype(np.uint8), connectivity=4)
        hy, hx = np.nonzero(label == label[my, mx])
        if hx.min() > 0 and hy.min() > 0 and hx.max() < solid.shape[1] - 1 and hy.max() < solid.shape[0] - 1:
            cx, cy = (hx.min() + hx.max() + 1) / 2, (hy.min() + hy.max() + 1) / 2  # (a hole, not the outside)
    d = np.hypot(xs + 0.5 - cx, ys + 0.5 - cy)
    return im, cx, cy, float(d.max()), float(d.min())


def _in_frame(art: Image.Image, raw: str, size: int) -> Image.Image | None:
    """An icon's picture (the art inside the ring) set in its type's ring as the atlas draws it, cut at the ring's outer
    edge, the whole ring kept (icon_room: how much further than the plain ring it reaches), drawn `size` px; None
    without the plain ring."""
    plain = _frame()
    if plain is None:
        return None
    im, fx, fy, out_r, _hole = _frame(ICON_FRAME_OF.get(raw, "")) or plain
    edge = out_r + ICON_FRAME_MARGIN
    a = np.array(art.getchannel("A"))
    ys, xs = np.nonzero(a > ICON_ART_ALPHA)
    if len(xs):
        ax, ay = (xs.min() + xs.max() + 1) / 2, (ys.min() + ys.max() + 1) / 2
    else:
        ax, ay = art.width / 2, art.height / 2
    pad = int(np.ceil(max(edge, art.width, art.height, im.width, im.height))) + 2
    canvas = Image.new("RGBA", (2 * pad, 2 * pad), (0, 0, 0, 0))
    canvas.alpha_composite(art, (round(pad - ax), round(pad - ay)))
    canvas.alpha_composite(im, (round(pad - fx), round(pad - fy)))
    out = canvas.crop((round(pad - edge), round(pad - edge), round(pad + edge), round(pad + edge)))
    n = out.width
    yy, xx = np.mgrid[:n, :n]
    d = np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2)
    fade = np.clip((edge - d) / ICON_FRAME_MARGIN, 0, 1)  # (round: the square's corners past the ring cleared)
    out.putalpha(Image.fromarray((np.array(out.getchannel("A")) * fade).astype(np.uint8)))
    return out.resize((size, size), Image.LANCZOS)


def _hole_disc(hole: float) -> tuple[int, np.ndarray]:
    """A disc as big as a ring's hole and ICON_DISC_REACH more (under the ring: no gap at its edge): its size in px and
    its coverage, 0..1."""
    n = int(np.ceil(hole * 2)) + 4
    yy, xx = np.mgrid[:n, :n]
    return n, np.clip(hole + ICON_DISC_REACH - np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2), 0, 1)


def _crop_in_ring(crop: np.ndarray, raw: str, size: int) -> Image.Image | None:
    """A taught on-screen crop (RGB, cut at the rim's outer edge) as the game's art draws icons: what is inside its rim,
    set in the plain ring (app check: the types with no game art drew bigger than the rest, their rim cut off)."""
    plain = _frame()
    if plain is None:
        return None
    hh, ww = crop.shape[:2]
    r = min(hh, ww) / 2 * plain[4] / (plain[3] + ICON_FRAME_MARGIN)  # (the rim's share of the radius left out)
    cy, cx = hh / 2, ww / 2
    inner = crop[int(cy - r) : int(np.ceil(cy + r)), int(cx - r) : int(np.ceil(cx + r))]
    n, disc = _hole_disc(plain[4])
    pic = Image.fromarray(np.ascontiguousarray(inner), "RGB").resize((n, n), Image.LANCZOS).convert("RGBA")
    pic.putalpha(Image.fromarray((disc * 255).astype(np.uint8)))
    return _in_frame(pic, raw, size)


def icon_room(raw: str, style: str = "game art") -> float:
    """How much further than the plain ring a type's picture reaches in an icon style (1: drawn in the plain ring, or
    not in a ring): the page draws it this much bigger, so its art is as big as any other type's.

    Asked of the drawing itself (_draw: in its type's ring or not): worked out apart from it, from which files there
    were, it told the page to draw bigger pictures drawn without that ring (poe2db's whole icons: self review).
    """
    kind = ICON_FRAME_OF.get(raw)
    plain, ring = _frame(), _frame(kind) if kind else None
    if plain is None or ring is None or not _draw(raw, ICON_ROOM_PROBE, style)[1]:
        return 1.0
    return (ring[3] + ICON_FRAME_MARGIN) / (plain[3] + ICON_FRAME_MARGIN)


_ROOMS = _ArtCache()  # () -> icon_rooms


def icon_rooms() -> dict[str, dict[str, float]]:
    """icon_room of every type whose picture reaches past the plain ring, per icon style (the page's map info:
    sprite.rooms[style]); worked out once per art version (_ArtCache)."""
    return _ROOMS.get(
        (),
        lambda: {
            style: {raw: k for raw in ICON_FRAME_OF if (k := round(icon_room(raw, style), 3)) > 1.0}
            for style in ICON_STYLES
        },
    )


def _square_in_ring(f, raw: str, size: int) -> Image.Image | None:
    """Square art (a file) cut round on a dark disc the size of the plain ring's hole (reaching a little under the
    ring) and set in the ring, or None (no such file, no ring, or a damaged picture)."""
    plain = _frame()
    if plain is None or not f.exists():
        return None
    try:
        art = Image.open(f).convert("RGBA")
    except (OSError, ValueError):
        return None
    n, disc = _hole_disc(plain[4])
    pic = Image.new("RGBA", (n, n), (*ICON_DISC_RGB, 255))
    s = round(2 * plain[4] * ICON_INNER_FILL)
    pic.alpha_composite(art.resize((s, s), Image.LANCZOS), ((n - s) // 2, (n - s) // 2))
    pic.putalpha(Image.fromarray((np.array(pic.getchannel("A")) * disc).astype(np.uint8)))
    return _in_frame(pic, raw, size)


def _tree_art(raw: str, size: int) -> Image.Image | None:
    """The game's own square art of a type (references/atlas_icon_content/atlastree<type>: its skill icons, the atlas
    tree's for most; tools.import_atlas_icons) in the plain ring, or None. User: the game's native files."""
    return _square_in_ring(rc_paths.ref("atlas_icon_content") / f"atlastree{raw.lower()}.webp", raw, size)


def _content_art(raw: str, size: int) -> Image.Image | None:
    """The game's atlas icon of a type (references/atlas_icon_content): its picture in its ring, or None."""
    f = rc_paths.ref("atlas_icon_content") / f"atlasiconcontent{ICON_CONTENT_NAME.get(raw, raw).lower()}.webp"
    try:  # (none, or a damaged picture: the next source)
        art = Image.open(f).convert("RGBA")
    except (OSError, ValueError):
        return None
    return _in_frame(art, raw, size)


def _game_art(raw: str, size: int) -> tuple[Image.Image | None, bool]:
    """The game's art of a type, in order: its atlas icon in its ring (references/atlas_icon_content: user, the lists
    and the map showed boxed pictures for some), its own square art in the ring, its icon from atlas_icons.zip (with
    the rim it has). (picture, set in its type's ring), or (None, False)."""
    img = _content_art(raw, size) or _tree_art(raw, size)
    if img is not None:
        return img, True
    return _zip_art(raw), False


def _poe2db_art(raw: str, size: int) -> tuple[Image.Image | None, bool]:
    """poe2db's sharp art of an icon type (references/poe2db_icons): the whole icon, or the inner art set in the game's
    ring (user: the db pictures had no rim; then: the atlas's own ring). (picture, set in its type's ring), or
    (None, False); a damaged picture falls through to the next source (CodeRabbit)."""
    folder = rc_paths.ref("poe2db_icons")
    try:
        full = folder / f"full__{raw}.webp"
        if full.exists():
            return _cut_to_art(Image.open(full).convert("RGBA")).resize((size, size), Image.LANCZOS), False
        img = _square_in_ring(folder / f"inner__{raw}.webp", raw, size)
    except (OSError, ValueError):
        return None, False
    return img, img is not None


def _taught_crop(raw: str) -> np.ndarray | None:
    """A taught on-screen crop of a type (the icon database), RGB, cut at the rim's outer edge; None without one."""
    from grand_project import icon_refs as atlas_icon_refs

    try:
        refs = atlas_icon_refs.load(raw)[:1]
    except Exception:  # no icon database (a fresh install)
        return None
    if not refs or refs[0][1] is None:
        return None
    c = cv2.cvtColor(refs[0][1], cv2.COLOR_BGR2RGB)
    hh, ww = c.shape[:2]
    r = min(ICON_CROP_RIM, min(hh, ww) / 2)  # the rim's outer edge in the crop
    cy, cx = hh / 2, ww / 2
    return c[int(cy - r) : int(cy + r) + 1, int(cx - r) : int(cx + r) + 1]


def _crop_as_is(c: np.ndarray) -> Image.Image:
    """A taught crop as the screenshots show it, cut round."""
    hh, ww = c.shape[:2]
    yy, xx = np.mgrid[:hh, :ww]
    alpha = (np.hypot(xx - ww / 2 + 0.5, yy - hh / 2 + 0.5) <= min(hh, ww) / 2).astype(np.uint8) * 255
    return Image.fromarray(np.dstack([c, alpha]), "RGBA")


def _draw(raw: str, size: int, style: str) -> tuple[Image.Image, bool]:
    """An icon type's picture in an icon style, and whether it is set in its type's ring (icon_room).

    The sources by style: "game art" the game's art (_game_art), then poe2db's, then a taught crop in the plain ring;
    "poe2db art" poe2db's first; "from screenshots" the taught crop as the screenshots show it (the game's art for a
    type with none); "flat colour" and "outline" drawn from the type's colour. Last, a dot in the type's colour.
    """
    if style in ("flat colour", "outline"):  # drawn from the type's colour (View tab: icon style)
        b, g, r = icon_col(raw)
        S = size * 4
        img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        if style == "flat colour":
            d.ellipse((2, 2, S - 3, S - 3), fill=(r, g, b, 255), outline=(15, 15, 15, 255), width=S // 16)
        else:
            d.ellipse((S // 10, S // 10, S - S // 10 - 1, S - S // 10 - 1), outline=(r, g, b, 255), width=S // 8)
        return img.resize((size, size), Image.LANCZOS), False
    if style == "from screenshots":
        crop = _taught_crop(raw)
        if crop is not None:
            return _crop_as_is(crop), False
    sources = (_poe2db_art, _game_art) if style == "poe2db art" else (_game_art, _poe2db_art)
    for source in sources:
        img, in_ring = source(raw, size)
        if img is not None:
            return img, in_ring
    if style != "from screenshots" and (crop := _taught_crop(raw)) is not None:
        img = _crop_in_ring(crop, raw, size)
        return (img, True) if img is not None else (_crop_as_is(crop), False)
    b, g, r = icon_col(raw)  # no picture: a dot in the type's colour
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(img).ellipse((4, 4, size - 4, size - 4), fill=(r, g, b, 255))
    return img, False


def icon_picture(raw: str, size: int, style: str = "game art") -> Image.Image:
    """Return the picture of an icon type in an icon style (_draw), every source drawn to the same size (rim to the
    edge).

    Args:
        raw: The icon's raw (game) name, e.g. "LostTower".
        size: Width and height in px.
        style: The icon style (View tab).

    Returns:
        PIL RGBA image of size (size, size).
    """
    return _draw(raw, size, style)[0].resize((size, size), Image.LANCZOS)


def icon_png(raw: str, size: int = 64, style: str = "game art") -> bytes:
    """Return an icon type's picture as PNG bytes, cached per type and size.

    Args:
        raw: The icon's raw (game) name.
        size: Width and height in px.

    Returns:
        The PNG file's bytes.
    """

    def draw() -> bytes:
        buf = io.BytesIO()
        icon_picture(raw, size, style).save(buf, "PNG")
        return buf.getvalue()

    return _PICTURES.get((raw, size, style), draw)  # (a taught crop or new art: a new art version, drawn again)
