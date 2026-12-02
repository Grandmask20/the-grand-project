"""app.bookmarks: part of AtlasSession (a mixin; see app/session.py): bookmarks and their groups.

Bookmarks are kept in the atlas file ({uid, name, group, note, x, y, created, hidden?, route?}). A saved route is a
bookmark with a "route" ({from, to, maps, legs}: its first and last map's numbers, how many maps it runs, and its legs:
the main one, then a branch for each map added off its side, each {maps, line}: its maps' spots and the line along its
paths, in atlas units, kept so it draws, fits and is tracked after the atlas is rebuilt; a branch starts on a map of
the route). Routes saved before branches held one "line" and no maps. A route has no pin on the map and doesn't hold
its spot. A bookmark's id is its uid,
which stays when others are deleted (it was its place in the list: a page still holding an old number deleted or
edited the bookmark that moved into that place, CodeRabbit); atlases from before get uids when first read.
A bookmark and a group can have a look of their own: a colour ("#rrggbb") and an icon (a map icon's or a place's
picture by its raw name, or a plain symbol "sym:<name>"), with "plain" for an icon drawn without a ring of the colour,
in the bookmark ("colour", "icon", "plain") and in the atlas's group_looks; a bookmark without one takes its group's
(the page draws it). Groups hidden on the map, and groups folded shut in the Bookmarks tab, are kept
per atlas in the settings (settings["hidden_groups" / "folded_groups"][atlas path]; renamed and deleted with their
group). Empty groups made with New group last until the app closes, unless a bookmark is put in them.
"""

from __future__ import annotations

import math
import re
import time

from .atlaslock import atlas_edit
from .constants import BOOKMARK_GROUP_SETS, CATEGORIES, LOOK_ICON_MAX, ROUTE_LEGS_MAX, ROUTE_POINTS_MAX, SAME_SPOT
from .events import StaleAtlas
from .icons import icon_label, icon_name


def bm_group(b: dict) -> str:
    """Return the group a bookmark belongs to (older atlases stored it as "category").

    Args:
        b: A bookmark dict.

    Returns:
        The group name ("Other" when it has none).
    """
    return b.get("group") or b.get("category") or "Other"


def _points(pts, least: int, what: str) -> list[list[float]]:
    if not isinstance(pts, list) or len(pts) < least:
        raise ValueError(f"a route's {what} needs {least} points or more")
    return [[round(float(p[0]), 1), round(float(p[1]), 1)] for p in pts]


def clean_route(route: dict) -> dict:
    """Check a route sent to be saved and keep only what a saved route holds.

    Args:
        route: {"from", "to", "maps", "legs": [{"maps": [[x, y], ...], "line": [[x, y], ...]}, ...]} from the page.

    Returns:
        The route, with plain numbers.

    Raises:
        ValueError: When it isn't a route (no legs, a leg without two maps or its line, or too long).
    """
    legs = route.get("legs")
    if not isinstance(legs, list) or not 1 <= len(legs) <= ROUTE_LEGS_MAX:
        raise ValueError(f"a route needs 1 to {ROUTE_LEGS_MAX} legs")
    if sum(len(g.get("line") or []) + len(g.get("maps") or []) for g in legs if isinstance(g, dict)) > ROUTE_POINTS_MAX:
        raise ValueError("that route is too long to save")
    out = [{"maps": _points(g.get("maps"), 2, "leg"), "line": _points(g.get("line"), 2, "line")} for g in legs]
    return {"from": int(route["from"]), "to": int(route["to"]), "maps": int(route.get("maps", 0)), "legs": out}


def clean_look(colour, icon, plain=None) -> dict:
    """Check a look sent by the page: a colour "#rrggbb" and an icon's raw name, each "" (or None) for none, and
    whether the icon has no ring (user: an option for no border).

    Args:
        colour: The colour, "" or None.
        icon: The icon's raw name ("sym:<name>": a plain symbol), "" or None.
        plain: No ring ("none" as the colour): for the icon it shows, its own or its group's (a bookmark's choice
            was dropped without an icon of its own: CodeRabbit).

    Returns:
        {"colour"?, "icon"?, "plain"?}: only what is set.

    Raises:
        ValueError: A colour that isn't "#rrggbb", or an icon name that isn't one.
    """
    out = {}
    if colour:
        if not isinstance(colour, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", colour):
            raise ValueError("a colour is #rrggbb")
        out["colour"] = colour.lower()
    if icon:
        if not isinstance(icon, str) or len(icon) > LOOK_ICON_MAX or not icon.strip():
            raise ValueError("not an icon's name")
        out["icon"] = icon.strip()
    if plain:
        out["plain"] = True
    return out


class BookmarksMixin:
    """AtlasSession mixin: bookmarks (see the module docstring)."""

    def _bookmarks_changed(self) -> None:
        """Save the atlas and tell the page (it draws the bookmarks itself: the map's tiles stay as they are). The looks
        of groups no longer there (emptied, deleted) go first: a new group of that name starts plain."""
        # (under the lock: a group renamed between the names read and the pruning lost its look: CodeRabbit)
        with self._lock:
            if self.atlas is not None and self.atlas.group_looks:
                names = set(self.groups())
                for g in [g for g in self.atlas.group_looks if g not in names]:
                    del self.atlas.group_looks[g]
        if self.atlas is not None and self.path is not None:
            with self._lock:
                self.atlas.save(self.path)
        self.events.publish("bookmarks", None)

    def bookmarks_by_id(self) -> list[tuple[int, dict]]:
        """Return the open atlas's bookmarks with their ids (uids, given to the ones without).

        Returns:
            [(uid, bookmark dict)], in the list's order.
        """
        if not self.atlas:
            return []
        at = self.atlas
        with self._lock:
            # the next id is past every id read (an atlas from before keeps none), so no deletion lowers it
            at.bookmark_next_uid = max([at.bookmark_next_uid] + [int(b["uid"]) + 1 for b in at.bookmarks if "uid" in b])
            for b in at.bookmarks:
                if "uid" not in b:
                    b["uid"] = at.bookmark_next_uid
                    at.bookmark_next_uid += 1
            return [(int(b["uid"]), b) for b in at.bookmarks]

    def _bookmark(self, uid: int) -> dict:
        """Return a bookmark.

        Args:
            uid: Its id.

        Returns:
            The bookmark dict.

        Raises:
            ValueError: With no atlas open or no bookmark with that id (deleted meanwhile).
        """
        for u, b in self.bookmarks_by_id():
            if u == uid:
                return b
        raise ValueError("no such bookmark (deleted meanwhile?)")

    def groups(self) -> list[str]:
        """List every bookmark group (used ones and empty ones made with New group).

        Returns:
            The names, sorted case-insensitively.
        """
        g = {bm_group(b) for b in (self.atlas.bookmarks if self.atlas else [])} | self._extra_groups
        return sorted(g, key=str.lower)

    def _group_set(self, kind: str) -> set[str]:
        """A set of groups kept per atlas in the settings, for the open atlas.

        Args:
            kind: One of BOOKMARK_GROUP_SETS: "hidden_groups" (hidden on the map) or "folded_groups" (folded
                in the Bookmarks tab).

        Returns:
            The group names.
        """
        key = str(self.path) if self.path else ""
        return set(self.settings.get(kind, {}).get(key, []))

    def _put_group_set(self, kind: str, names: set[str]) -> None:
        """Keep a set of groups for the open atlas (see _group_set), saved at once."""
        key = str(self.path) if self.path else ""
        self.settings.setdefault(kind, {})[key] = sorted(names)
        self.save_settings()

    def hidden_groups(self) -> set[str]:
        """Return the groups hidden on the map for the open atlas.

        Returns:
            The group names.
        """
        return self._group_set("hidden_groups")

    def bookmark_shown(self, b: dict) -> bool:
        """Tell whether a bookmark is drawn on the map (neither its group nor itself hidden).

        Args:
            b: A bookmark dict.

        Returns:
            True when shown.
        """
        return bm_group(b) not in self.hidden_groups() and not b.get("hidden")

    def bookmarks_payload(self) -> dict:
        """Return the bookmarks and groups for the Bookmarks tab.

        Returns:
            {"groups": [{"name", "hidden", "folded", "colour"?, "icon"?, "plain"?, "items": [{"id", "name", "note",
            "x", "y", "created", "hidden", "shown", "colour"?, "icon"?, "plain"?, "route"?, "map"?}]}]}: each one's own
            look (none: the group's, then the page's); "map" the map it stands on (bookmark_maps: the page's hover tip
            and box select ask the same rule, not one of their own).
        """
        hidden = self.hidden_groups()
        folded = self._group_set("folded_groups")
        looks = self.atlas.group_looks if self.atlas else {}
        by_group: dict[str, list] = {g: [] for g in self.groups()}
        maps = self.bookmark_maps()
        for i, b in self.bookmarks_by_id():
            by_group.setdefault(bm_group(b), []).append(
                {
                    "id": i,
                    "name": b["name"],
                    "note": b.get("note", ""),
                    "x": b["x"],
                    "y": b["y"],
                    "created": b.get("created", ""),
                    "hidden": bool(b.get("hidden")),
                    "shown": self.bookmark_shown(b),
                    **{k: b[k] for k in ("colour", "icon", "plain") if b.get(k)},
                    **({"route": b["route"]} if b.get("route") else {}),
                    **({"map": maps[i]} if i in maps else {}),
                }
            )
        return {
            "groups": [
                {
                    "name": g,
                    "hidden": g in hidden,
                    "folded": g in folded,
                    **{k: v for k, v in looks.get(g, {}).items() if k in ("colour", "icon", "plain")},
                    "items": sorted(items, key=lambda t: t["name"].lower()),
                }
                for g, items in sorted(by_group.items(), key=lambda t: t[0].lower())
            ]
        }

    def bookmark_at(self, x: float, y: float) -> int | None:
        """Find a bookmark already on this spot (closer than SAME_SPOT).

        Args:
            x: Atlas x.
            y: Atlas y.

        Returns:
            Its id, or None.
        """
        best, bd = None, SAME_SPOT
        for i, b in self.bookmarks_by_id():
            if b.get("route"):  # (a saved route is no pin on its first map)
                continue
            d = math.hypot(b["x"] - x, b["y"] - y)
            if d < bd:
                best, bd = i, d
        return best

    def default_name(self, kind: str, i: int) -> tuple[str, str]:
        """Suggest a bookmark name and group for a map node, icon or landmark.

        Args:
            kind: "node", "icon" or "landmark".
            i: Index in the model list.

        Returns:
            (name, group).
        """
        if kind == "landmark":
            k = self.V["landmarks"][i]["kind"]
            return self.landmark_name(i), k if k in CATEGORIES else "Other"
        raws = self.V["nodes"][i].get("icons", []) if kind == "node" else [self.V["icons"][i]["name"]]
        raw = next((r for r in raws if r != "Unidentified"), raws[0] if raws else "")
        groups = (("Boss", "Boss"), ("Abyss", "Abyss"), ("Delirium", "Delirium"))
        groups += (("Unique map", "Unique"), ("Breach", "Breach"))
        cat = next((c for c, key in groups if key in raw), "Other")
        name = icon_label(self.V["icons"][i]) if kind == "icon" else (icon_name(raw) if raw else f"Map #{i}")
        return name, cat

    def add_bookmark(
        self,
        x: float,
        y: float,
        name: str,
        group: str = "Other",
        note: str = "",
        quiet=False,
        gen: int | None = None,
        route: dict | None = None,
        colour: str | None = None,
        icon: str | None = None,
        plain: bool = False,
    ) -> int:
        """Add a bookmark unless one already sits on that spot.

        Args:
            x: Atlas x.
            y: Atlas y.
            name: Its name.
            group: Its group.
            note: Free text.
            quiet: Only add it (the caller saves once after many).
            gen: The atlas generation the page made it for (refused for another).
            route: A saved route's maps (no spot of its own).
            colour: Its own colour ("#rrggbb"), or none (its group's).
            icon: Its own icon (a raw name), or none.
            plain: Its icon without a ring.

        Returns:
            Its id (-1 when a bookmark was already there).

        Raises:
            ValueError: With no atlas open or no name.
        """
        if not self.atlas:
            raise ValueError("open an atlas first")
        if not name.strip():
            raise ValueError("a bookmark needs a name")
        look = clean_look(colour, icon, plain)
        with self._lock:  # the spot check and the append together (CodeRabbit)
            # (the timelapse in view: user; checked here, with the append: before the lock, it could open in between,
            # CodeRabbit)
            if why := self.edit_refused():
                raise ValueError(why)
            if gen is not None and not self.owns(gen):  # made for an atlas no longer open (CodeRabbit)
                raise StaleAtlas()
            route = clean_route(route) if route else None
            if route is None and self.bookmark_at(x, y) is not None:
                return -1
            # one past every id this atlas has had, kept in the atlas (a deleted one's id is never given again)
            self.bookmarks_by_id()
            i = self.atlas.bookmark_next_uid
            self.atlas.bookmark_next_uid += 1
            self.atlas.bookmarks.append(
                {
                    "uid": i,
                    "name": name.strip(),
                    "group": group.strip() or "Other",
                    "note": note,
                    "x": float(x),
                    "y": float(y),
                    "created": time.strftime("%Y-%m-%d %H:%M"),
                    **look,
                    **({"route": route} if route else {}),
                }
            )
        if not quiet:
            self._bookmarks_changed()
            self.events.log(f"bookmarked {name}")
        return i

    @atlas_edit
    def bookmark_items(self, items: list[tuple[str, int]], group: str) -> tuple[int, int]:
        """Bookmark many map nodes / icons / landmarks into one group (Find > Bookmark all).

        Args:
            items: (kind, index) pairs.
            group: The group.

        Returns:
            (added, skipped because a bookmark was already there).
        """
        added = skipped = 0
        for kind, i in items:
            if kind == "bookmark":
                continue
            x, y = self.item_pos(kind, i)
            name, _ = self.default_name(kind, i)
            if self.add_bookmark(x, y, name, group, quiet=True) >= 0:
                added += 1
            else:
                skipped += 1
        self._bookmarks_changed()
        msg = f'bookmarked {added} into "{group}"' + (f" ({skipped} were already bookmarked)" if skipped else "")
        self.events.set_status(msg)
        self.events.log(msg)
        return added, skipped

    @atlas_edit
    def edit_bookmark(
        self,
        i: int,
        name: str,
        group: str,
        note: str,
        colour: str | None = None,
        icon: str | None = None,
        plain: bool | None = None,
    ) -> None:
        """Change a bookmark's name, group, note and look.

        Args:
            i: Its id.
            name: New name.
            group: New group.
            note: New note.
            colour: Its own colour ("#rrggbb"; "": none, its group's), or None to keep it.
            icon: Its own icon (a raw name; "": none), or None to keep it.
            plain: Its icon without a ring, or None to keep it as it is.

        Raises:
            ValueError: With no such bookmark, no name, or a look that isn't one.
        """
        b = self._bookmark(i)
        if not name.strip():
            raise ValueError("a bookmark needs a name")
        look = clean_look(colour, icon, True)  # (checked before anything changes)
        old = b["name"]
        b.update(name=name.strip(), group=group.strip() or "Other", note=note)
        b.pop("category", None)
        for k, v in (("colour", colour), ("icon", icon)):
            if v is None:
                continue
            if k in look:
                b[k] = look[k]
            else:
                b.pop(k, None)
        if plain is not None:
            b["plain"] = True
            if not plain:
                b.pop("plain")
        self._bookmarks_changed()
        # (every change made through the page gets a Log tab line: user's rule; editing, moving, deleting and hiding
        # wrote none)
        self.events.log(f"bookmark {old!r} edited" + (f", now {b['name']!r}" if b["name"] != old else ""))

    @atlas_edit
    def set_bookmark_route(self, i: int, route: dict, gen: int | None = None) -> None:
        """Change a saved route's maps (Adjust route on it in Bookmarks).

        Args:
            i: The route bookmark's id.
            route: The route as it is now (see clean_route).
            gen: The atlas generation the page made it in (checked under the lock: another atlas opened meanwhile
                would get it on its bookmark with that id, CodeRabbit).

        Raises:
            ValueError: With no such bookmark, one that isn't a route, or no route.
            StaleAtlas: When it was made for an atlas no longer open.
        """
        route = clean_route(route)
        with self._lock:
            if gen is not None and not self.owns(gen):
                raise StaleAtlas()
            b = self._bookmark(i)
            if "route" not in b:
                raise ValueError(f"{b['name']} isn't a route")
            b["route"] = route
        self._bookmarks_changed()
        branches = len(route["legs"]) - 1
        self.events.log(
            f"Route {b['name']} changed: map #{route['from']} to map #{route['to']}, {route['maps']} maps"
            + (f", {branches} branch{'es' if branches != 1 else ''}" if branches else "")
        )

    @atlas_edit
    def delete_bookmarks(self, ids: list[int]) -> list[str]:
        """Delete bookmarks.

        Args:
            ids: Their ids (ones no longer there are skipped).

        Returns:
            Their names.
        """
        if not self.atlas:
            return []
        gone = set(ids)
        names = [b["name"] for u, b in self.bookmarks_by_id() if u in gone]
        with self._lock:
            self.atlas.bookmarks[:] = [b for u, b in self.bookmarks_by_id() if u not in gone]
        if names:
            self.events.log(f"deleted bookmark(s): {', '.join(repr(n) for n in names)}")
            self._bookmarks_changed()
        return names

    @atlas_edit
    def move_bookmarks(self, ids: list[int], group: str) -> None:
        """Move bookmarks to a group.

        Args:
            ids: Their ids.
            group: The group.
        """
        to = group.strip() or "Other"
        for i in ids:
            self._bookmark(i)["group"] = to
        self._bookmarks_changed()
        self.events.log(f"moved {len(ids)} bookmark(s) to group {to!r}")

    @atlas_edit
    def new_group(self, name: str) -> None:
        """Add an empty group (kept until the app closes unless a bookmark is put in it).

        Args:
            name: The group name.
        """
        if name.strip():
            self._extra_groups.add(name.strip())
            self.events.log(f"new bookmark group {name.strip()!r}")
            self.events.publish("bookmarks", None)

    @atlas_edit
    def rename_group(self, old: str, new: str) -> None:
        """Rename a group.

        Args:
            old: Its name.
            new: The new name.
        """
        new = new.strip()
        if not new or not self.atlas:
            return
        for b in self.atlas.bookmarks:
            if bm_group(b) == old:
                b["group"] = new
        if old in self._extra_groups:
            self._extra_groups.discard(old)
            self._extra_groups.add(new)
        # its look goes with it (onto a group of that name already there: the renamed one's, if it has one)
        look = self.atlas.group_looks.pop(old, None)
        if look:
            self.atlas.group_looks[new] = look
        # a hidden group stays hidden under its new name (user: renaming showed it again), a folded one folded
        for kind in BOOKMARK_GROUP_SETS:
            names = self._group_set(kind)
            if old in names:
                self._put_group_set(kind, (names - {old}) | {new})
        self.events.log(f"bookmark group {old!r} renamed to {new!r}")
        self._bookmarks_changed()

    @atlas_edit
    def style_group(self, name: str, colour: str | None, icon: str | None, plain: bool = False) -> None:
        """Give a group its own look (its bookmarks without one of their own take it), or take it away.

        Args:
            name: The group's name.
            colour: Its colour ("#rrggbb"), or ""/None for none.
            icon: Its icon (a raw name), or ""/None for none.
            plain: Its icon without a ring.

        Raises:
            ValueError: With no atlas open, no such group, or a look that isn't one.
        """
        if not self.atlas:
            raise ValueError("open an atlas first")
        if name not in self.groups():
            raise ValueError("no such group")
        look = clean_look(colour, icon, plain)
        if look:
            self.atlas.group_looks[name] = look
        else:
            self.atlas.group_looks.pop(name, None)
        what = ", ".join(f"{k} {v}" for k, v in look.items() if k != "plain") or "no colour or icon of its own"
        what += ", no border" if look.get("plain") else ""
        self.events.log(f"bookmark group {name!r}: {what}")
        self._bookmarks_changed()

    @atlas_edit
    def delete_groups(self, names: list[str]) -> int:
        """Delete empty groups (a group with bookmarks goes when its last bookmark does).

        Args:
            names: The group names.

        Returns:
            How many were deleted.
        """
        if not self.atlas:
            return 0
        used = {bm_group(b) for b in self.atlas.bookmarks}
        gone = [n for n in names if n in self._extra_groups and n not in used]
        for n in gone:
            self._extra_groups.discard(n)
        if gone:
            for kind in BOOKMARK_GROUP_SETS:
                names = self._group_set(kind)
                if names & set(gone):
                    self._put_group_set(kind, names - set(gone))
            self.events.log(f"deleted empty bookmark group(s): {', '.join(gone)}")
            # a look of theirs goes with them (saved: the atlas holds it)
            if any(n in self.atlas.group_looks for n in gone):
                self._bookmarks_changed()
            else:
                self.events.publish("bookmarks", None)
        return len(gone)

    @atlas_edit(in_view=True)
    def fold_groups(self, names: list[str], folded: bool) -> None:
        """Fold groups shut in the Bookmarks tab, or open them (kept per atlas: user: Fold all was forgotten).

        Args:
            names: The group names.
            folded: Fold (True) or open.
        """
        cur = self._group_set("folded_groups")
        new = cur | set(names) if folded else cur - set(names)
        if new == cur:
            return
        self._put_group_set("folded_groups", new)
        self.events.log(f"{'Folded' if folded else 'Opened'} bookmark group(s): {', '.join(sorted(set(names)))}")
        self.events.publish("bookmarks", None)

    @atlas_edit(in_view=True)
    def toggle_group(self, g: str) -> None:
        """Hide a group on the map, or show it again (kept per atlas in the settings).

        Args:
            g: The group name.
        """
        key = str(self.path) if self.path else ""
        hg = self.settings.setdefault("hidden_groups", {})
        cur = set(hg.get(key, []))
        cur.symmetric_difference_update({g})
        hg[key] = sorted(cur)
        self.save_settings()
        self.events.log(f"bookmark group {g!r} {'hidden' if g in cur else 'shown'} on the map")
        self.events.publish("bookmarks", None)  # (drawn by the page: no tiles made again, user: it was slow)

    @atlas_edit(in_view=True)
    def toggle_bookmark(self, i: int) -> None:
        """Hide one bookmark on the map, or show it again; in a hidden group, the group is shown and only this
        bookmark of it.

        Args:
            i: Its id.
        """
        b = self._bookmark(i)
        g = bm_group(b)
        if g in self.hidden_groups():
            key = str(self.path) if self.path else ""
            hg = self.settings.setdefault("hidden_groups", {})
            hg[key] = sorted(set(hg.get(key, [])) - {g})
            self.save_settings()
            for o in self.atlas.bookmarks:
                if bm_group(o) == g:
                    o["hidden"] = o is not b  # (the bookmark itself: a list place isn't its id, CodeRabbit)
        else:
            b["hidden"] = not b.get("hidden")
        self._bookmarks_changed()
        self.events.log(f"bookmark {b['name']!r} {'hidden' if b.get('hidden') else 'shown'} on the map")
