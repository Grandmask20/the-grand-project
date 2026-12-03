"""Drawn map nodes of each state, for the map node state tests (detect.node_states, tools.node_state_sheet)."""

from __future__ import annotations

import cv2
import numpy as np

# the glowing middle of a map node per state (BGR): blue, green, grey (no glow), red
GLOW = {"blue": (255, 150, 90), "green": (70, 235, 60), "grey": (175, 175, 175), "red": (50, 40, 230)}


def draw_map_node(img: np.ndarray, x: int, y: int, state: str) -> None:
    """A map node as the atlas shows one: a gold rim, a dark ring and its glowing middle."""
    cv2.circle(img, (x, y), 13, (40, 140, 200), 2)
    cv2.circle(img, (x, y), 10, (60, 60, 60), -1)
    cv2.circle(img, (x, y), 6, GLOW[state], -1)


def screenshot(rng: np.random.Generator, nodes: list[tuple[int, int, str]]) -> np.ndarray:
    """A 1080p screenshot of dark noise with the given map nodes (x, y, state) drawn on it."""
    img = rng.integers(20, 60, (1080, 1920, 3), dtype=np.uint8)
    for x, y, state in nodes:
        draw_map_node(img, x, y, state)
    return img
