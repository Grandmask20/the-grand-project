import { useCallback, useRef } from "react";
import type { SavedRoute } from "@/domain/bookmarks/Bookmarks";
import { usePlayer, useSettings, useUpdateSettings } from "@/hooks/app/UseSettings";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { type RouteGraph, routeBetween, routeFromNearestBlue } from "@/logic/Routes";
import { legsOf, routeLines, savedRouteOf, visitOrder } from "@/logic/SavedRoutes";
import { editsRefused, useAppStore } from "@/store/AppStore";
import { plural } from "@/utils/Format";

/** Directions: your position (a map) and routes from it, fewest maps first. */
export function useRoutes() {
	const graph = useRouteGraph();
	const { player, atlas } = usePlayer();
	const update = useUpdateSettings();
	const settings = useSettings();
	const setRoute = useAppStore((s) => s.setRoute);
	const setMode = useAppStore((s) => s.setMode);

	// while the timelapse is open no route or position is set, changed or flown to (user: "it should just refuse,
	// since it would conflict"; both are hidden meanwhile, never cleared): the one check for every caller (the box,
	// the map's menu, the Route tab, a saved route's menu), said as a refused map mode is
	const refused = useCallback(() => {
		const st = useAppStore.getState();
		const why = editsRefused(st);
		if (why) st.showError(why, true);
		return why !== null;
	}, []);

	const setPlayer = useCallback(
		(node: number) => {
			if (refused()) return;
			const p = graph?.at(node);
			if (p) update.mutate({ ui: { player: { x: p[0], y: p[1], node, atlas } } });
		},
		[graph, update, atlas, refused],
	);

	const need = useCallback(() => {
		if (player && graph?.has(player.node)) return player.node;
		setRoute({ path: [], message: "Set your position first: click the map you are on." });
		setMode({ kind: "player" });
		return null;
	}, [player, graph, setRoute, setMode]);

	// a route found is tracked as every route is (user: Route here showed a list, Track now maps left and Next map);
	// a string is why there is none
	const show = useCallback(
		(found: number[] | string) =>
			typeof found === "string" ? setRoute({ path: [], message: found }) : trackRef.current(found),
		[setRoute],
	);

	const routeTo = useCallback(
		(node: number) => {
			if (refused()) return;
			const from = need();
			if (from === null || !graph) return;
			show(routeBetween(graph, from, node));
		},
		[need, graph, show, refused],
	);

	const routeToNearest = useCallback(
		(icon: string, label = icon) => {
			if (refused()) return;
			const from = need();
			if (from === null || !graph) return;
			show(
				graph.shortest(from, (u) => graph.iconsOf(u).includes(icon), { runnable: true }) ??
					`No reachable map with ${label} that can still be run.`,
			);
		},
		[need, graph, show, refused],
	);

	/** Route here from nearest map: from the blue map the fewest maps away, whatever your position (user). */
	const routeFromNearest = useCallback(
		(node: number) => {
			if (refused()) return;
			// said, not dropped: the click would otherwise do nothing
			if (!graph) {
				setRoute({ path: [], message: "The maps are still loading: try again in a moment." });
				return;
			}
			show(routeFromNearestBlue(graph, node));
		},
		[graph, show, refused, setRoute],
	);

	const clear = useCallback(() => {
		if (!refused()) setRoute(null);
	}, [setRoute, refused]);

	/** Forget your position (user: an "I'm here" clicked by mistake couldn't be taken back). */
	const clearPlayer = useCallback(() => {
		if (refused()) return;
		update.mutate({ ui: { player: null } });
		setRoute(null);
	}, [update, setRoute, refused]);

	const flyTo = useAppStore((s) => s.flyTo);
	const setTab = useAppStore((s) => s.setTab);

	/** Track a route (Route in the top bar: Track now; Route here; a saved route: Start tracking now): it starts on its
	 * first map, the Route page shows how many maps are left, and Next map moves on one (user). The route marks where
	 * you are on it; your position (I'm here) stays as it is. `saved`: the saved route's bookmark, when it is one.
	 * The Routes button goes on when it was saved only or off: asked for, the route shows (user: Route here, Track
	 * now and a saved route showed nothing but the route picked did), and pressed again it hides. A saved route lit
	 * up lets go (the store: the route tracked is the one shown). */
	const routeOff = settings?.layers?.Route === false;
	const trackRoute = useCallback(
		(path: number[], saved?: number) => {
			if (path.length < 1 || refused()) return;
			if (routeOff) update.mutate({ layers: { Route: true, "Saved routes": true } });
			setRoute({ path, message: tracking(path, 0), at: 0, ...(saved !== undefined ? { saved } : {}) });
			const p = graph?.at(path[0]);
			if (p) flyTo(p[0], p[1], 0.6);
			setTab("route");
		},
		[setRoute, graph, flyTo, setTab, update, routeOff, refused],
	);
	const trackRef = useRef(trackRoute);
	trackRef.current = trackRoute;

	/** Track a saved route (Start tracking now on it in Bookmarks): its maps as they are on this atlas, branches run
	 * where they split off. False when its maps aren't on this atlas any more (refused in the timelapse: true, the
	 * reason said already). */
	const trackSaved = useCallback(
		(r: SavedRoute, id: number) => {
			if (refused()) return true;
			const legs = graph ? legsOf(r, graph) : null;
			if (!legs) return false;
			trackRoute(visitOrder(legs), id);
			return true;
		},
		[graph, trackRoute, refused],
	);

	/** The next map of the route tracked, and the map goes there (the maps passed again on the way back from a branch
	 * are skipped: they're run already). Your position moves on to it with the route (user: "you are here" should
	 * follow Next map). */
	const nextMap = useCallback(() => {
		const r = useAppStore.getState().route;
		if (!r || r.at === undefined || refused()) return;
		const at = nextNew(r.path, r.at);
		if (at === null) return;
		setRoute({ ...r, at, message: tracking(r.path, at) });
		setPlayer(r.path[at]);
		const p = graph?.at(r.path[at]);
		if (p) flyTo(p[0], p[1], 0.6);
	}, [setRoute, setPlayer, graph, flyTo, refused]);

	return {
		graph,
		player,
		setPlayer,
		clearPlayer,
		routeTo,
		routeToNearest,
		routeFromNearest,
		clear,
		trackRoute,
		trackSaved,
		nextMap,
	};
}

/** The place in a route tracked of the next map not run yet, or null at its end. */
export function nextNew(path: number[], at: number): number | null {
	const run = new Set(path.slice(0, at + 1));
	for (let i = at + 1; i < path.length; i++) if (!run.has(path[i])) return i;
	return null;
}

/** How many maps of a route tracked are left to run, the one you are on too (user: a route of 6 starts at 6 left,
 * then 3 left, 2 left, the last map), each once: the maps passed again on the way back from a branch are run
 * already. */
export function mapsLeft(path: number[], at: number): number {
	const run = new Set(path.slice(0, at));
	return new Set(path.slice(at).filter((m) => !run.has(m))).size;
}

/** How far along a route tracked is, 0 at its start to 1 at its last map (by its maps, each once). */
export function routeDone(path: number[], at: number): number {
	const maps = new Set(path).size;
	return maps > 1 ? (maps - mapsLeft(path, at)) / (maps - 1) : 1;
}

/** What the Route page says while a route is tracked: how many maps are left (each once), at the last one that you
 * are there. */
export function tracking(path: number[], at: number): string {
	const left = mapsLeft(path, at);
	return left > 1 ? `${plural(left, "map")} left` : "You're there: the route's last map.";
}

/** A route to save as a bookmark (Save route): its ends' numbers, how many maps it runs, its maps and its line. */
export function savedRoute(graph: RouteGraph, path: number[]): SavedRoute {
	return savedRouteOf([path], graph);
}

/** A route bookmark's name in the list: "route1 (map #252 -> map #262)" (user). */
export function routeTitle(name: string, r: SavedRoute): string {
	return `${name} (map #${r.from} -> map #${r.to})`;
}

/** The area a saved route covers, with room round it so it doesn't touch the view's edges (user's example: about a
 * tenth of its size each side), as [x0, y0, x1, y1] in atlas units. */
export function routeBox(r: SavedRoute): [number, number, number, number] {
	const pts = routeLines(r).flat();
	if (!pts.length) return [0, 0, 0, 0];
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const pad = Math.max(x1 - x0, y1 - y0, 200) * ROUTE_PAD;
	return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

const ROUTE_PAD = 0.12; // a saved route fitted in the view: room round it, a share of its longest side
