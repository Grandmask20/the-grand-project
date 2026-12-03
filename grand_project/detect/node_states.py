"""Map node states: grey (unreachable), blue (can be pathed to), green (cleared), red (failed: cities and halls, and
Unique maps).

Finding vs naming: RF-DETR or the classical map finder finds and places the map node; this module names its state
from the colour of its glowing middle, so a new decider never changes what is found.

1. Centre: the given middle can be a few px off. The glow is the brightest round blob near it, the strongest response
   of a difference of Gaussians on the brightness (NODE_STATE_CENTRE_*).
2. Measure: the colours ring by ring around the new middle (``ring_features``): per ring the share of pixels that glow
   blue, green or red, and the mean Lab a*, b*, saturation and value. Rings keep the glow apart from what surrounds
   it (water, snow, fog, an Expedition map's spikes, icon rims).
3. Decide: a multinomial logistic regression on the standardised features, P(state) = softmax(coef @ z + intercept);
   the most likely state, unsure (None) below NODE_STATE_MIN_P.

The decider is plain arrays in ``NODE_STATES_FILE``: ``fit_decider`` fits it (``python -m tools.node_state_sheet
freeze``, on the hand-checked ``states.json`` files); without the file every state is unsure. It replaced matching
against stored pictures (2026-12): on 1,713 unseen map nodes 3 wrong or unsure instead of 10, at a tenth of the time
per map node.
"""

from __future__ import annotations

import hashlib
import io
from pathlib import Path

import cv2
import numpy as np

from grand_project import fileio, icon_refs

from . import constants as K

DECIDER_KEYS = ("states", "mean", "scale", "coef", "intercept")  # the arrays in NODE_STATES_FILE
_S = icon_refs.SIZE  # the crop the rings are measured in (34 px at 1080p)
WIDE = _S + 2 * K.NODE_STATE_CENTRE_PAD  # px: the wider crop the middle is looked for in (fit_decider's crops)
_yy, _xx = np.mgrid[:_S, :_S]
_R = np.hypot(_xx - _S / 2 + 0.5, _yy - _S / 2 + 0.5)
_RINGS = [(lo <= _R) & (hi > _R) for lo, hi in K.NODE_STATE_RINGS]

_loaded: tuple[tuple, dict] | None = None  # ((path, size, modified time), decider), reloaded when the file changes


def _no_decider() -> dict:
    """No file: every state is unsure."""
    return {"states": [], "stamp": "-"}


def centre(wide: np.ndarray, dx: int = 0, dy: int = 0) -> tuple[int, int]:
    """Where the map node's glow is in a wide crop: the brightest round blob near a point.

    Args:
        wide: BGR crop of WIDE px centred on the given middle.
        dx: Start x, px from the crop's middle (the fit's moved copies start off the middle).
        dy: Start y, px from the crop's middle.

    Returns:
        (x, y) px from the crop's middle: the strongest difference-of-Gaussians response within
        NODE_STATE_CENTRE_REACH px of the start, never further than NODE_STATE_CENTRE_PAD px from the middle.
    """
    v = wide.max(axis=2).astype(np.float32)  # HSV value: the brightness of the brightest channel
    s1, s2 = K.NODE_STATE_CENTRE_SIGMAS
    dog = cv2.GaussianBlur(v, (0, 0), s1) - cv2.GaussianBlur(v, (0, 0), s2)
    mid, reach, pad = wide.shape[0] // 2, K.NODE_STATE_CENTRE_REACH, K.NODE_STATE_CENTRE_PAD
    best, at = -np.inf, (dx, dy)
    for oy in range(dy - reach, dy + reach + 1):
        for ox in range(dx - reach, dx + reach + 1):
            if abs(ox) <= pad and abs(oy) <= pad and dog[mid + oy, mid + ox] > best:
                best, at = dog[mid + oy, mid + ox], (ox, oy)
    return at


def ring_features(crop: np.ndarray) -> np.ndarray:
    """The colours of a map node's middle, ring by ring (NODE_STATE_RINGS): the decider's input.

    Args:
        crop: BGR crop of icon_refs.SIZE px centred on the map node.

    Returns:
        (len(NODE_STATE_RINGS) * 7 + 1,) float32: per ring the share of its pixels in each glow band
        (NODE_STATE_GLOW_BANDS order: blue, green, red), its mean Lab b*, a* (0 = no tint), HSV saturation and value;
        then the core's b* minus the ground's (the glow against the ground).
    """
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV).astype(np.float32)
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).astype(np.float32)
    H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    a, b = lab[..., 1] - 128.0, lab[..., 2] - 128.0
    glows = [
        np.any([(lo <= H) & (hi >= H) for lo, hi in hues], axis=0) & (s_min <= S) & (v_min <= V)
        for hues, s_min, v_min in K.NODE_STATE_GLOW_BANDS.values()
    ]
    out, bs = [], []
    for m in _RINGS:
        bs.append(float(b[m].mean()))
        out += [float(g[m].mean()) for g in glows]
        out += [bs[-1], float(a[m].mean()), float(S[m].mean()), float(V[m].mean())]
    out.append(bs[0] - bs[-1])
    return np.array(out, np.float32)


def features_at(wide: np.ndarray, dx: int = 0, dy: int = 0) -> np.ndarray:
    """ring_features at the map node's glow, found from a point of a wide crop (centre).

    Args:
        wide: BGR crop of WIDE px centred on the given middle.
        dx: Start x, px from the crop's middle.
        dy: Start y, px from the crop's middle.
    """
    cx, cy = centre(wide, dx, dy)
    top = wide.shape[0] // 2 - _S // 2
    return ring_features(wide[top + cy : top + cy + _S, top + cx : top + cx + _S])


def node_features(img: np.ndarray, x: float, y: float) -> np.ndarray | None:
    """The decider's input for a map node of a screenshot: centred when the wide crop fits on the screenshot, else
    at the given middle; None when not even the ring crop fits."""
    wide = icon_refs.crop(img, x, y, WIDE)
    if wide is not None:
        return features_at(wide)
    crop = icon_refs.crop(img, x, y, _S)
    return None if crop is None else ring_features(crop)


def state_decider(path: Path | None = None) -> dict:
    """The decider, loaded once and again whenever the file changes (a new freeze).

    Args:
        path: The decider file; None: NODE_STATES_FILE.

    Returns:
        {"states": the state of each row of coef, "mean", "scale", "coef", "intercept": float32 arrays, "stamp":
        states_stamp()}; {"states": [], "stamp": "-"} when there is no file.
    """
    global _loaded
    path = Path(K.NODE_STATES_FILE if path is None else path)
    try:
        st = path.stat()
    except OSError:
        return _no_decider()
    key = (str(path), st.st_size, st.st_mtime_ns)
    if _loaded is None or _loaded[0] != key:
        data = path.read_bytes()
        with np.load(io.BytesIO(data), allow_pickle=False) as z:
            decider = {k: z[k].astype(np.float32) for k in DECIDER_KEYS if k != "states"}
            decider["states"] = [str(s) for s in z["states"]]
        decider["stamp"] = hashlib.sha1(data).hexdigest()
        _loaded = (key, decider)
    return _loaded[1]


def states_stamp() -> str:
    """Which decider named the states (a hash of the file, "-" without one): saved with each screenshot's detection,
    so states named by another decider are named again (finalize.traces) without finding everything again."""
    return state_decider()["stamp"]


def decide(features: np.ndarray, decider: dict) -> tuple[str | None, float]:
    """The decider's state for one feature vector.

    Returns:
        (state, its probability): state None when the probability is below NODE_STATE_MIN_P.
    """
    z = (features - decider["mean"]) / decider["scale"]
    logits = decider["coef"] @ z + decider["intercept"]
    p = np.exp(logits - logits.max())
    p /= p.sum()
    k = int(np.argmax(p))
    return (decider["states"][k] if p[k] >= K.NODE_STATE_MIN_P else None), float(p[k])


def name_state(img: np.ndarray, x: float, y: float, decider: dict | None = None) -> tuple[str | None, float]:
    """Name one map node's state.

    Args:
        img: BGR screenshot (1080p).
        x: The map node's middle x, screen px.
        y: The map node's middle y, screen px.
        decider: state_decider(); None loads it.

    Returns:
        (state, its probability): state None when unsure (no decider, off the screenshot, or less likely than
        NODE_STATE_MIN_P; probability 0.0 when nothing was decided).
    """
    decider = decider if decider is not None else state_decider()
    features = node_features(img, x, y) if decider["states"] else None
    return (None, 0.0) if features is None else decide(features, decider)


def name_states(img: np.ndarray, nodes: list[dict], decider: dict | None = None) -> list[str | None]:
    """Name the state of every found map node of one screenshot.

    Args:
        img: BGR screenshot (1080p).
        nodes: Detected map nodes (dicts with "x", "y" in screen px; "hidden" / "unverified" ones are only guesses
            of where a map is, so their state is never named).
        decider: state_decider(); None loads it. A caller that saves the names with their stamp passes the decider
            it takes the stamp from, so a freeze in between can't pair names with another decider's stamp.

    Returns:
        One state (or None when unsure) per node, in order.
    """
    decider = decider if decider is not None else state_decider()
    return [
        None if n.get("hidden") or n.get("unverified") else name_state(img, n["x"], n["y"], decider)[0] for n in nodes
    ]


def fit_decider(crops: list[np.ndarray], states: list[str]) -> dict:
    """Fit the decider: a multinomial logistic regression (C = NODE_STATE_C; balanced class weights, so the few red
    map nodes count as much as the many blue ones) on the standardised features of every crop, each at its own middle
    and moved NODE_STATE_JITTER px in four directions (off-centre middles).

    Args:
        crops: BGR crops of WIDE px, each centred on a hand-checked map node.
        states: Each crop's state (of NODE_STATES).

    Returns:
        The decider's arrays (save_state_decider).

    Raises:
        ValueError: Fewer than two states to tell apart.
    """
    from sklearn.linear_model import LogisticRegression

    if len(set(states)) < 2:
        raise ValueError("the decider needs map nodes of at least two states")
    j = K.NODE_STATE_JITTER
    moves = [(0, 0), (j, 0), (-j, 0), (0, j), (0, -j)]
    X = np.array([features_at(c, dx, dy) for c in crops for dx, dy in moves], np.float64)
    y = np.repeat(np.asarray(states), len(moves))
    mean, scale = X.mean(axis=0), X.std(axis=0)
    scale[scale < 1e-6] = 1.0  # a feature that never changes (e.g. no red glow anywhere)
    m = LogisticRegression(C=K.NODE_STATE_C, class_weight="balanced", max_iter=5000).fit((X - mean) / scale, y)
    coef, intercept = m.coef_, m.intercept_
    if len(m.classes_) == 2:  # scikit-learn keeps one row for two classes: the second's logit against the first
        coef, intercept = np.vstack([-coef / 2, coef / 2]), np.array([-intercept[0] / 2, intercept[0] / 2])
    return {"states": list(m.classes_), "mean": mean, "scale": scale, "coef": coef, "intercept": intercept}


def save_state_decider(path, decider: dict) -> None:
    """Store the decider as plain arrays in a compressed .npz file (no pickled code).

    Args:
        path: Output .npz path (normally NODE_STATES_FILE).
        decider: {"states": state names (of NODE_STATES), "mean", "scale": (d,), "coef": (len(states), d),
            "intercept": (len(states),)}.

    Raises:
        ValueError: A state outside NODE_STATES, or arrays whose shapes don't fit together.
    """
    states = [str(s) for s in decider["states"]]
    bad = sorted(set(states) - set(K.NODE_STATES))
    if bad:
        raise ValueError(f"unknown state(s): {', '.join(bad)}")
    arrays = {k: np.asarray(decider[k], np.float32) for k in DECIDER_KEYS if k != "states"}
    d = len(ring_features(np.zeros((_S, _S, 3), np.uint8)))
    shapes = {"mean": (d,), "scale": (d,), "coef": (len(states), d), "intercept": (len(states),)}
    wrong = [k for k, shape in shapes.items() if arrays[k].shape != shape]
    if wrong:
        raise ValueError(f"wrong shape: {', '.join(wrong)} (states {len(states)}, features {d})")
    data = io.BytesIO()
    np.savez_compressed(data, states=np.array(states, dtype=str), **arrays)
    # in one step: a failed write keeps the decider there was (the detector reads it whenever the file changes)
    fileio.write_bytes_atomic(path, data.getvalue())
