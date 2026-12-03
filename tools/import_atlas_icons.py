"""The game's atlas icon pictures (references/atlas_icon_content), copied from its interface art.

    python -m tools.import_atlas_icons --ui "<the game's UI folder>" [--out references/atlas_icon_content]

The atlas draws a content icon as its picture (ingame/atlasscreen/atlasiconcontent/atlasiconcontent<type>.png: the
art inside the ring) in a ring (atlasiconframe*.png there: the plain one for every icon, its own for a few types:
app.constants ICON_FRAME_OF). The map's other icons (the atlas tree's legends and the like) have square art, from the
game's skill icons (TREE, matched to poe2db's copies by picture, and for four types with none there, the user's
pick): copied as atlastree<type>.webp, app.icons cuts it round inside the plain ring. All as lossless webp
(© Grinding Gear Games); user: the lists and the map showed boxed pictures for some types, then: the game's own files.

Red hideout's picture isn't in the UI files: references/atlas_icon_content/atlasiconcontentarchon.webp is poe2db's
(cdn.poe2db.tw .../AtlasIconContent/AtlasIconContentArchon.webp, user's pick), put at the game's pictures' scale
(94 px of art); this tool leaves it as it is.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image

from grand_project import paths as rc_paths

OUT = rc_paths.ref("atlas_icon_content")
FOLDER = Path("ingame") / "atlasscreen" / "atlasiconcontent"  # in the game's UI folder
PREFIXES = ("atlasiconcontent", "atlasiconframe")
SKILLS = Path("skillicons")  # in the game's UI folder
# icon type -> its square art in the game's skill icons (under SKILLS, without .png)
TREE = {
    "AffluentArmies": "passives/atlastrees/bossmapdrops",
    "AncientTrove": "passives/atlastrees/strongboxnotable2",
    "ArcaneOrProsperous": "passives/atlastrees/itemquantityandrarity",
    "ArcaneOrProsperous2": "passives/atlastrees/itemquantity",
    "AzmeriBloodline": "passives/atlastrees/anarchy4",  # (user's pick)
    "AzmeriChampion": "passives/atlastrees/bossnotableazmerispirit",
    "AzmeriEnergisation": "passives/atlastrees/morewildwisps",
    "BehemothsBounty": "passives/atlastrees/exceptionalitemsweaponsshields",
    "BreachHive": "passives/atlastrees/breachnotable4",
    "ChaoticCacophony": "passives/atlastrees/eldershapernotable1",
    "CorruptedMirage": "passives/corrupteddefences",
    "CrystalisedTwinning": "passives/atlastrees/essencenotable1",
    "DesertInfluence": "passives/atlastrees/desertbiome",
    "EchoesOfPower": "passives/necromancer/genericminionnotable",
    "EnergizedLeyLines": "passives/captivatedinterestkeystone",
    "ExceptionalFind": "passives/atlastrees/exceptionalitemsbodyarmour",
    "FleeingExile": "passives/atlastrees/anarchynotable2",
    "ForestInfluence": "passives/atlastrees/forestbiome",
    "FragmentOfImmortality": "passives/increaseminionlifenode",
    "GiganticUprising": "passives/minionsandmananotable",
    "GlimmeringMutation": "passives/atlastrees/currencynode",
    "GrassInfluence": "passives/atlastrees/grassbiome",
    "GreatBeast": "passives/companionsnotable1",
    "Headhunters": "passives/skullcracking",
    "HuntingGrounds": "passives/hunter",
    "IndomitableEssence": "passives/atlastrees/essencenotable2",
    "LargeCongregation": "passives/atlastrees/shrinesnode",
    "MapAreaModified": "passives/atlastrees/mapnode",
    "MirageOfRiches": "passives/atlastrees/currency2",
    "MountainInfluence": "passives/atlastrees/mountainbiome",
    "NatureShrines": "passives/atlastrees/hybridshrineazmerispirit",
    "NotableLocation": "passives/atlastrees/atlasmasterybiome",
    "PersistentDevotion": "passives/atlastrees/greedshrinenoteble",
    "PowerOfFaith": "passives/atlastrees/shrines",
    "PowerStruggle": "passives/atlastrees/bossnotablespawnbeyondmonsters",
    "RitesOfTheRogues": "passives/atlastrees/anarchy5",
    "SacredSpirit": "passives/atlastrees/moresacredwisps",  # (user's pick)
    "ScatteredStones": "passives/atlastrees/stonecirclesnode",
    "SekhemasStudent": "sorceresssanddjinncorpsebeetles",
    "Simulacrum": "passives/atlastrees/deliriumnotable7",
    "SpiritMigration": "passives/atlastrees/vividprimalwildwisps",
    "SurprisingAlliances": "passives/atlastrees/anarchynode1",
    "SwampInfluence": "passives/atlastrees/swampbiome",
    "SwarmingSpirits": "passives/endurancefrenzypowerchargenode",
    "TightPockets": "passives/atlastrees/bossnotabledropmoreitems",
    "TrialmastersTrainee": "passives/atlastrees/vaalnotable1",
    "TwiceLockedBoxes": "passives/atlastrees/strongboxnotable1",
    "TwinnedTerrors": "passives/atlastrees/stonecircles",
    "WaterInfluence": "passives/atlastrees/waterbiome",
    "WisdomsTeachings": "passives/atlastrees/bossnotablegrantmoreexperience",
    "ZealousReverence": "passives/atlastrees/bossnotablespawnadditionalshrine",  # (user's pick)
}


def best_file(skills: Path, rel: str) -> Path | None:
    """A skill icon's picture, its 4k copy when the game has one (user: the 4k versions; their 4k folder sits at
    different depths: passives/4k/atlastrees/, passives/necromancer/4k/, 4k/), else the plain one; None without it."""
    parts = Path(rel).parts
    found = [skills / Path(*parts[:i], "4k", *parts[i:]).with_suffix(".png") for i in range(len(parts))]
    found = [f for f in found if f.exists()] + [f for f in [(skills / rel).with_suffix(".png")] if f.exists()]
    return max(found, key=lambda f: Image.open(f).size[0], default=None)  # (the 4k one first: kept on a tie)


def _save(src: Path, dst: Path) -> None:
    Image.open(src).convert("RGBA").save(dst, "WEBP", lossless=True, quality=100, method=6)


def copy_art(ui: Path, out: Path = OUT, tree: dict[str, str] = TREE) -> list[str]:
    """Copy the atlas icon pictures, their rings and the square art of `tree` from the game's UI folder into `out`.

    Args:
        ui: The game's UI folder (the one holding ingame/ and skillicons/).
        out: Where they go.
        tree: Icon type -> its square art under skillicons/ (without .png); one missing is left out.

    Returns:
        The names written, sorted.
    """
    out.mkdir(parents=True, exist_ok=True)
    done = []
    for f in sorted((ui / FOLDER).glob("*.png")):
        if f.stem.lower().startswith(PREFIXES):
            _save(f, out / f"{f.stem.lower()}.webp")
            done.append(f"{f.stem.lower()}.webp")
    for raw, rel in tree.items():
        f = best_file(ui / SKILLS, rel)
        if f is not None:
            _save(f, out / f"atlastree{raw.lower()}.webp")
            done.append(f"atlastree{raw.lower()}.webp")
    return sorted(done)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--ui", required=True, type=Path, help="the game's UI folder (holding ingame/ and skillicons/)")
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args(argv)
    done = copy_art(a.ui, a.out)
    print(f"{len(done)} pictures into {a.out}")
    return 0 if done else 1


if __name__ == "__main__":
    raise SystemExit(main())
