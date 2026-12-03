"""Map node states named by the ring-colour decider (detect.node_states), on drawn map nodes."""

import numpy as np
import pytest

from grand_project import icon_refs
from grand_project.detect import constants as K
from grand_project.detect import node_states
from tests.node_states.drawing import screenshot

N_FEATURES = len(node_states.ring_features(np.zeros((icon_refs.SIZE, icon_refs.SIZE, 3), np.uint8)))


def _fit(rng: np.random.Generator, states=K.NODE_STATES) -> dict:
    """A decider fitted on three drawn map nodes per state."""
    spots = [(200 + 100 * k, 300 + 100 * j, s) for j, s in enumerate(states) for k in range(3)]
    img = screenshot(rng, spots)
    return node_states.fit_decider(
        [icon_refs.crop(img, x, y, node_states.WIDE) for x, y, _s in spots], [s for *_xy, s in spots]
    )


@pytest.fixture
def rng(seed) -> np.random.Generator:
    """The background noise's generator (numpy), seeded with `seed`."""
    return np.random.default_rng(seed)


@pytest.fixture
def decider(tmp_path, monkeypatch, rng):
    """A decider of the four drawn states saved as NODE_STATES_FILE."""
    path = tmp_path / "node_states.npz"
    node_states.save_state_decider(path, _fit(rng))
    monkeypatch.setattr(K, "NODE_STATES_FILE", path)
    return path


def test_each_state_is_named_also_with_the_middle_a_few_px_off(decider, rng):
    img = screenshot(rng, [(900, 500, "blue"), (1000, 520, "green"), (1100, 480, "grey"), (1200, 500, "red")])
    exact = [{"x": 900, "y": 500}, {"x": 1000, "y": 520}, {"x": 1100, "y": 480}, {"x": 1200, "y": 500}]
    off = [{"x": 903, "y": 498}, {"x": 997, "y": 522}, {"x": 1100, "y": 483}, {"x": 1202, "y": 497}]  # centring
    assert node_states.name_states(img, exact) == ["blue", "green", "grey", "red"]
    assert node_states.name_states(img, off) == ["blue", "green", "grey", "red"]


def test_centring_finds_the_glow(rng):
    img = screenshot(rng, [(500, 500, "blue")])
    wide = icon_refs.crop(img, 503, 498, node_states.WIDE)  # the given middle 3 px right of and 2 px above the node
    assert node_states.centre(wide) == (-3, 2)


def test_guessed_map_nodes_and_ones_off_the_screenshot_are_unsure(decider, rng):
    img = screenshot(rng, [(900, 500, "blue"), (8, 500, "blue")])
    nodes = [{"x": 900, "y": 500, "hidden": True}, {"x": 900, "y": 500, "unverified": True}, {"x": 8, "y": 500}]
    assert node_states.name_states(img, nodes) == [None, None, None]


def test_near_the_edge_the_middle_is_named_uncentred(decider, rng):
    img = screenshot(rng, [(19, 500, "green")])  # the wide crop leaves the screenshot, the ring crop doesn't
    assert icon_refs.crop(img, 19, 500, node_states.WIDE) is None
    assert node_states.name_states(img, [{"x": 19, "y": 500}]) == ["green"]


def test_no_decider_means_every_state_is_unsure(tmp_path, monkeypatch, rng):
    monkeypatch.setattr(K, "NODE_STATES_FILE", tmp_path / "missing.npz")
    img = screenshot(rng, [(900, 500, "blue")])
    assert node_states.name_states(img, [{"x": 900, "y": 500}]) == [None]
    assert node_states.states_stamp() == "-"


def test_a_state_less_likely_than_the_minimum_is_unsure(tmp_path, monkeypatch, rng):
    flat = {
        "states": list(K.NODE_STATES),
        "mean": np.zeros(N_FEATURES),
        "scale": np.ones(N_FEATURES),
        "coef": np.zeros((4, N_FEATURES)),
        "intercept": np.zeros(4),
    }  # every state 0.25
    node_states.save_state_decider(tmp_path / "flat.npz", flat)
    monkeypatch.setattr(K, "NODE_STATES_FILE", tmp_path / "flat.npz")
    img = screenshot(rng, [(900, 500, "blue")])
    assert node_states.name_state(img, 900, 500) == (None, pytest.approx(0.25))


def test_the_stamp_follows_the_decider_file(decider, rng):
    first = node_states.states_stamp()
    node_states.save_state_decider(decider, _fit(rng, ("grey", "blue", "green")))
    assert node_states.states_stamp() not in (first, "-")
    assert node_states.state_decider()["states"] == ["blue", "green", "grey"]


def test_a_decider_file_can_be_given(decider, tmp_path, rng):
    other = tmp_path / "other.npz"
    node_states.save_state_decider(other, _fit(rng, ("grey", "red")))
    assert node_states.state_decider(other)["states"] == ["grey", "red"]
    assert node_states.state_decider()["states"] == sorted(K.NODE_STATES)


def test_a_decider_of_two_states_keeps_a_row_per_state_and_names_both(tmp_path, monkeypatch, rng):
    """scikit-learn fits two states as one row: the decider keeps one per state."""
    two = _fit(rng, ("grey", "blue"))
    assert two["states"] == ["blue", "grey"] and two["coef"].shape[0] == 2
    node_states.save_state_decider(tmp_path / "two.npz", two)
    monkeypatch.setattr(K, "NODE_STATES_FILE", tmp_path / "two.npz")
    img = screenshot(rng, [(900, 500, "blue"), (1100, 480, "grey")])
    assert node_states.name_states(img, [{"x": 900, "y": 500}, {"x": 1100, "y": 480}]) == ["blue", "grey"]


def test_one_state_is_nothing_to_decide(rng):
    with pytest.raises(ValueError, match="two states"):
        _fit(rng, ("blue",))


def test_the_file_is_plain_arrays(decider):
    with np.load(decider, allow_pickle=False) as z:
        assert set(z.files) == set(node_states.DECIDER_KEYS)


def test_saving_refuses_unknown_states_and_shapes_that_dont_fit(tmp_path, rng):
    good = _fit(rng)
    with pytest.raises(ValueError, match="unknown state"):
        node_states.save_state_decider(tmp_path / "x.npz", dict(good, states=["purple", "grey", "blue", "red"]))
    with pytest.raises(ValueError, match="wrong shape: coef"):
        node_states.save_state_decider(tmp_path / "x.npz", dict(good, coef=good["coef"][:, :-1]))


def test_ring_features_see_the_blue_middle(rng):
    img = screenshot(rng, [(300, 300, "blue"), (500, 300, "grey")])
    blue, grey = (node_states.ring_features(icon_refs.crop(img, x, 300)) for x in (300, 500))
    assert blue[0] > 0.9 and grey[0] == 0.0  # the core's blue glow share
    assert blue[-1] < grey[-1]  # a bluer (lower b*) core than ground
