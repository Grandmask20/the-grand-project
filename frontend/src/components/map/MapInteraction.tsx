import { useQueryClient } from "@tanstack/react-query";
import type { MapLayerMouseEvent, MapMouseEvent } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppQueryKeys } from "@/api/AppQueryKeys";
import { sameAtlas } from "@/api/Http";
import type { ItemInfo } from "@/domain/map/ItemInfo";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useAppState } from "@/hooks/app/UseAppState";
import { logOnPage } from "@/hooks/app/UsePageLog";
import { usePlayer, useSettings, useUpdateSettings } from "@/hooks/app/UseSettings";
import { useBookmarks } from "@/hooks/bookmarks/UseBookmarks";
import { useClearFind } from "@/hooks/find/UseClearFind";
import { useAdjustRoute } from "@/hooks/map/UseAdjustRoute";
import { useLoadRouteGraph, useRouteGraph } from "@/hooks/map/UseGraph";
import { useMapKeys } from "@/hooks/map/UseMapKeys";
import { useMapLibre } from "@/hooks/map/UseMapLibre";
import { useMapView } from "@/hooks/map/UseMapView";
import { savedRoute, useRoutes } from "@/hooks/map/UseRoutes";
import { bookmarkOf, newBookmark } from "@/logic/BookmarkOf";
import type { Point } from "@/logic/Geo";
import { modeCursor } from "@/logic/ModeHint";
import { wasDrag } from "@/logic/map/PanGuard";
import { pickDrawn3d } from "@/logic/map/PickDrawn";
import { routeBetween } from "@/logic/Routes";
import { hiddenInTimelapse, type MapMode, useAppStore } from "@/store/AppStore";
import { BiomeMenu } from "./BiomeMenu";
import { LassoDraw } from "./draw/LassoDraw";
import { MapMenu } from "./MapMenu";
import { RouteMenu } from "./RouteMenu";

const HOVER = ["maps", "landmarks", "bookmarks", "icons", "paths"];

/** A click (left or right) off the maps, on the ground, lets box select's picks go, as Esc does (user); true when
 * there were picks. */
export function unpick(hit: ItemInfo | null): boolean {
	const st = useAppStore.getState();
	if (hit?.kind === "node" || !st.boxPicked.length) return false;
	st.setBoxPicked([]);
	return true;
}

/** Clicks, drags and keys on the map, by mode: select, draw a city biome, add a bookmark, place a screenshot by
 * hand, set your position, link two maps for a debug mark; and the right-click menu. */
export function MapInteraction() {
	const map = useMapLibre();
	const { geo, meta } = useMapView();
	const app = useAppClient();
	const clearFind = useClearFind();
	const queryClient = useQueryClient();
	const mode = useAppStore((s) => s.mode);
	const setMode = useAppStore((s) => s.setMode);
	const select = useAppStore((s) => s.select);
	const setTab = useAppStore((s) => s.setTab);
	const editBookmark = useAppStore((s) => s.editBookmark);
	const setRouteDraft = useAppStore((s) => s.setRouteDraft);
	const bookmarks = useBookmarks();
	const showError = useAppStore((s) => s.showError);
	const settings = useSettings();
	const update = useUpdateSettings();
	const atlasFile = usePlayer().atlas; // your position is kept with the atlas it was set in
	const debug = !!useAppState().data?.debug;
	// (loaded as these modes start; a click that comes first waits for it)
	useRouteGraph(mode.kind === "player" || mode.kind === "route" || mode.kind === "route-edit");
	const loadGraph = useLoadRouteGraph();

	const routes = useRoutes();
	const [menu, setMenu] = useState<{ x: number; y: number; at: Point; hit: ItemInfo | null } | null>(null);
	const lassoSeq = useRef(0);
	const [lasso, setLasso] = useState<{ polygon: Point[]; x: number; y: number; maps: number } | null>(null);
	// a route found between the two maps clicked (Route), waiting for Track now or Save route
	const [routeMenu, setRouteMenu] = useState<{ path: number[]; x: number; y: number } | null>(null);
	const drag = useRef<{ start: Point; centre: Point } | null>(null);

	const atlasAt = useCallback((e: MapMouseEvent): Point => geo.toAtlas(e.lngLat.lng, e.lngLat.lat), [geo]);
	// the ground point under the mouse (in 3D, whatever stands there is picked from the picture first: pick3d)
	const clickAt = atlasAt;
	const pick = useCallback(
		(at: Point) => app.pick(at[0], at[1], geo.pxPerUnit(map.getZoom()), settings?.layers),
		[app, geo, map, settings?.layers],
	);

	// tilted: what is drawn under the mouse, read back from the picture (pickDrawn3d: the hover's pick too), else what
	// lies on the ground there
	const pick3d = useCallback(
		async (e: MapMouseEvent): Promise<ItemInfo | null> => {
			if (map.getPitch() > 1) {
				const hit = await pickDrawn3d(map, e.point.x, e.point.y);
				if (hit) return app.getInfo(hit.kind, hit.id);
			}
			return pick(clickAt(e));
		},
		[map, app, pick, clickAt],
	);

	// Adjust route: its edits run per route in click order (useAdjustRoute)
	const adjust = useAdjustRoute(pick);
	const adjustRoute = useCallback(
		(at: Point, add: boolean, started: MapMode) =>
			adjust(at, add, started, ROUTE_EDIT_REACH_PX / geo.pxPerUnit(map.getZoom())),
		[adjust, geo, map],
	);

	// --- clicks
	useEffect(() => {
		const onClick = async (e: MapMouseEvent) => {
			if (wasDrag()) return; // a pan, not a click
			const at = mode.kind === "normal" ? clickAt(e) : atlasAt(e);
			// what was clicked, for a mode still on once the answer comes: left meanwhile (Esc, another tab, another
			// mode), the click is dropped (it opened the bookmark dialog after Add bookmark had ended: CodeRabbit)
			const pickHere = async () => {
				const hit = await pick(at);
				return useAppStore.getState().mode === mode ? { hit } : null;
			};
			// what was clicked and the map's paths, for a mode still on once both are in (Esc while the paths loaded
			// still set your position: CodeRabbit)
			const pickWithPaths = async () => {
				const [hit, graph] = await Promise.all([pick(at), loadGraph()]);
				return useAppStore.getState().mode === mode ? { hit, graph } : null;
			};
			try {
				switch (mode.kind) {
					case "normal": {
						const hit = await pick3d(e);
						unpick(hit); // (and the click selects what is there, as ever)
						select(hit);
						if (hit) setTab("find");
						break;
					}
					case "bookmark": {
						// a map that has a bookmark opens that one (before: a second bookmark on the same map)
						const still = await pickHere();
						if (!still) break;
						const { hit } = still;
						setMode({ kind: "normal" });
						editBookmark(bookmarkOf(hit) ?? newBookmark(hit, at));
						break;
					}
					case "player": {
						const still = await pickWithPaths();
						if (!still) break;
						const { hit, graph } = still;
						const node = hit?.kind === "node" ? hit.id : (hit?.node ?? graph.nearest(at[0], at[1]));
						const p = node !== null ? graph.at(node) : undefined;
						if (node !== null && p) update.mutate({ ui: { player: { x: p[0], y: p[1], node, atlas: atlasFile } } });
						setMode({ kind: "normal" });
						break;
					}
					case "route": {
						// the first map, then the last: the route between them, fewest maps (user)
						const still = await pickWithPaths();
						if (!still) break;
						const { hit, graph } = still;
						const node = hit?.kind === "node" ? hit.id : (hit?.node ?? graph.nearest(at[0], at[1]));
						if (node === null) break;
						if (mode.from === null) {
							setMode({ kind: "route", from: node });
							// ringed at once (user: nothing showed until the second map)
							setRouteDraft([node]);
							break;
						}
						setMode({ kind: "normal" });
						// the first map is where you start, whatever its state; the rest only over maps that can still be
						// run (routeBetween); the first map clicked again is no route
						const found =
							node === mode.from
								? `No known path from map #${node} to map #${node}.`
								: routeBetween(graph, mode.from, node);
						if (typeof found === "string") {
							setRouteDraft(null);
							showError(found, true);
							break;
						}
						setRouteDraft(found);
						setRouteMenu({ path: found, x: e.point.x, y: e.point.y });
						break;
					}
					case "route-edit":
						await adjustRoute(at, true, mode); // a left click adds a map (user)
						break;
					case "debug-link": {
						const still = await pickHere();
						if (!still) break;
						const { hit } = still;
						const other = hit?.kind === "node" ? hit.id : (hit?.node ?? null);
						if (other !== null && other !== mode.from) {
							await app.addDebugMark({
								kind: "missing path",
								reason: "there should be a path between these maps",
								note: mode.note,
								maps: [mode.from, other],
							});
						} else showError("Debug: no second map clicked - link cancelled.");
						setMode({ kind: "normal" });
						break;
					}
					default:
						break;
				}
			} catch (err) {
				showError(err);
			}
		};
		map.on("click", onClick);
		return () => {
			map.off("click", onClick);
		};
	}, [
		map,
		mode,
		atlasAt,
		pick,
		select,
		setTab,
		editBookmark,
		setRouteDraft,
		setMode,
		loadGraph,
		update,
		app,
		showError,
		clickAt,
		pick3d,
		atlasFile,
		adjustRoute,
	]);

	// a mode ended, however (Esc, End, its button, another mode, the timelapse): what it left goes. Route's picked maps
	// (a route tracked stays), a lasso drawn and its count still coming, a ghost drag (it moved the next ghost:
	// CodeRabbit)
	useEffect(() => {
		if (mode.kind !== "route" && !routeMenu) setRouteDraft(null);
		if (mode.kind !== "lasso") {
			lassoSeq.current++;
			setLasso(null);
		}
		if (mode.kind !== "ghost") drag.current = null;
	}, [mode, routeMenu, setRouteDraft]);

	// the timelapse opened: Route's menu goes (no route is made in it, and the route picked hides: the one check)
	const replaying = useAppStore(hiddenInTimelapse);
	useEffect(() => {
		if (replaying) setRouteMenu(null);
	}, [replaying]);

	// Biome select's menu up: its note would still say to draw (MapNotes)
	useEffect(() => {
		useAppStore.setState({ lassoAsked: lasso !== null });
	}, [lasso]);

	// a saved route deleted (its row, its group, Delete with it ticked): what was going on with it ends: tracking it,
	// lighting it up, adjusting it (user: deleting a route while adjusting it left the mode on, and a click went to it)
	useEffect(() => {
		const groups = bookmarks.data?.groups;
		if (groups) useAppStore.getState().bookmarksAre(new Set(groups.flatMap((g) => g.items.map((b) => b.id))));
	}, [bookmarks.data]);

	// --- double click: place the ghost, else zoom in
	useEffect(() => {
		const onDouble = (e: MapMouseEvent) => {
			if (mode.kind === "ghost") {
				e.preventDefault();
				void placeGhost();
				return;
			}
			map.easeTo({ center: e.lngLat, zoom: Math.min(map.getMaxZoom(), map.getZoom() + 1), duration: 300 });
		};
		const placeGhost = async () => {
			if (mode.kind !== "ghost") return;
			try {
				await app.placeByHand(mode.ghost.path, mode.centre[0], mode.centre[1]);
				setMode({ kind: "normal" });
			} catch (err) {
				showError(err);
			}
		};
		map.on("dblclick", onDouble);
		return () => {
			map.off("dblclick", onDouble);
		};
	}, [map, mode, app, setMode, showError]);

	// --- the lasso (drawn by LassoDraw): how many maps it holds, then their biome is picked
	const lassoDrawn = useCallback(
		async (polygon: Point[], at: { x: number; y: number }) => {
			if (polygon.length < 3) {
				setMode({ kind: "normal" });
				return;
			}
			const mine = ++lassoSeq.current;
			// another lasso drawn meanwhile, or another atlas opened (its answer can be accepted before the switch
			// shows: CodeRabbit)
			const still = sameAtlas();
			const current = () => mine === lassoSeq.current && still();
			try {
				const { maps } = await app.lassoCount(polygon);
				if (!current()) return;
				if (!maps) {
					showError("No maps inside the lasso.", true); // (closes on the next click)
					setMode({ kind: "normal" });
					return;
				}
				setLasso({ polygon, x: at.x, y: at.y, maps });
			} catch (err) {
				if (current()) showError(err);
			}
		},
		[app, setMode, showError],
	);
	const lassoStarted = useCallback(() => {
		lassoSeq.current++; // the one before's count, still coming, is dropped
		setLasso(null);
	}, []);

	// --- drags: the ghost (panning is MapPan's, off in these modes)
	useEffect(() => {
		map.getCanvas().style.cursor = modeCursor(mode);
		if (mode.kind !== "ghost") return;

		const down = (e: MapMouseEvent) => {
			if (e.originalEvent.button === 0) drag.current = { start: atlasAt(e), centre: mode.centre };
		};
		const move = (e: MapMouseEvent) => {
			if (!drag.current) return;
			const [x, y] = atlasAt(e);
			const { start, centre } = drag.current;
			setMode({ ...mode, centre: [centre[0] + x - start[0], centre[1] + y - start[1]] });
		};
		const up = () => {
			drag.current = null;
		};
		map.on("mousedown", down);
		map.on("mousemove", move);
		map.on("mouseup", up);
		return () => {
			map.off("mousedown", down);
			map.off("mousemove", move);
			map.off("mouseup", up);
		};
	}, [map, mode, atlasAt, setMode]);

	// --- keys: Esc cancels, Enter places the ghost
	// (the map's keys, one listener and one order: useMapKeys, KEY_ORDER; a key a dialog used isn't the map's, isMapKey:
	// app check, after a right-click outside a dialog the Esc that closed it cleared the map too. The selected box is
	// the map's own: its Esc closes it)
	useMapKeys("mode", (e) => {
		if (e.key === "Escape" && mode.kind !== "normal") {
			setMode({ kind: "normal" }); // (what the mode left behind goes: the effect below)
			return true;
		}
		if (e.key === "Enter" && mode.kind === "ghost") {
			const { ghost, centre } = mode;
			app
				.placeByHand(ghost.path, centre[0], centre[1])
				.then(() => setMode({ kind: "normal" }))
				.catch(showError);
			return true;
		}
		return false;
	});
	useMapKeys("map", (e) => {
		if (e.key === "Escape") {
			// one Esc lets every selected map go at once (user's rule): the map selected (its box), Find's results and
			// rings (as the search box's x) and box select's picks; before, the selection went first, Find on a second
			const s = useAppStore.getState();
			s.select(null);
			clearFind(); // (Find cleared the one way: a search cleared says so)
			s.setBoxPicked([]);
			return true;
		}
		if (e.key === "0") {
			useAppStore.getState().requestFit();
			return true;
		}
		return false;
	});

	// --- right click
	useEffect(() => {
		const onMenu = async (e: MapMouseEvent) => {
			if (mode.kind === "route-edit") {
				// a right click takes a map off the route being adjusted (user)
				try {
					await adjustRoute(atlasAt(e), false, mode);
				} catch (err) {
					showError(err);
				}
				return;
			}
			if (mode.kind !== "normal") return;
			const at = clickAt(e);
			let hit: ItemInfo | null = null;
			try {
				hit = await pick3d(e);
			} catch {
				hit = null;
			}
			if (unpick(hit)) return; // (the picks go; no menu)
			// the menu only: a right-click no longer selects what it is on (user: it did both)
			setMenu({ x: e.point.x, y: e.point.y, at, hit });
		};
		map.on("contextmenu", onMenu);
		return () => {
			map.off("contextmenu", onMenu);
		};
	}, [map, mode, clickAt, pick3d, adjustRoute, atlasAt, showError]);

	// --- pointer over things that can be clicked
	useEffect(() => {
		const enter = () => {
			if (useAppStore.getState().mode.kind === "normal") map.getCanvas().style.cursor = "pointer";
		};
		const leave = () => {
			if (useAppStore.getState().mode.kind === "normal") map.getCanvas().style.cursor = "";
		};
		const layers = HOVER.filter((id) => map.getLayer(id));
		for (const id of layers) {
			map.on("mouseenter", id, enter as (e: MapLayerMouseEvent) => void);
			map.on("mouseleave", id, leave as (e: MapLayerMouseEvent) => void);
		}
		return () => {
			for (const id of layers) {
				map.off("mouseenter", id, enter as (e: MapLayerMouseEvent) => void);
				map.off("mouseleave", id, leave as (e: MapLayerMouseEvent) => void);
			}
		};
	}, [map]);

	const chooseRoute = async (what: "track" | "save" | null) => {
		const r = routeMenu;
		setRouteMenu(null);
		setRouteDraft(null); // tracked, saved or cancelled: the route tracked before stays unless it's Track now
		if (!r) return;
		if (what === "track") routes.trackRoute(r.path);
		else if (what === "save") {
			const still = sameAtlas(); // (the route is this atlas's: another opened meanwhile, it isn't saved there)
			const graph = await loadGraph();
			if (!still()) return;
			const start = graph.at(r.path[0]) ?? [0, 0];
			// numbered after the routes saved so far: route1, route2, ...
			const saved = (bookmarks.data?.groups ?? []).flatMap((g) => g.items).filter((b) => b.route).length;
			editBookmark({
				id: null,
				x: start[0],
				y: start[1],
				name: `route${saved + 1}`,
				group: "Routes",
				note: "",
				route: savedRoute(graph, r.path),
			});
		}
	};

	const chooseBiome = async (biome: string | null) => {
		const l = lasso;
		setLasso(null);
		setMode({ kind: "normal" });
		if (l && biome === null) logOnPage(app, ["Biome select: cancelled, nothing changed"]);
		if (!l || biome === null) return;
		try {
			await app.setBiome(l.polygon, biome);
		} catch (err) {
			showError(err);
		}
	};

	return (
		<>
			{mode.kind === "lasso" && <LassoDraw onStart={lassoStarted} onDrawn={lassoDrawn} />}
			{menu && (
				<MapMenu
					x={menu.x}
					y={menu.y}
					at={menu.at}
					hit={menu.hit}
					meta={meta}
					debug={debug}
					onClose={() => {
						setMenu(null);
						void queryClient.invalidateQueries({ queryKey: AppQueryKeys.debug });
					}}
				/>
			)}
			{lasso && <BiomeMenu x={lasso.x} y={lasso.y} maps={lasso.maps} meta={meta} onChoose={chooseBiome} />}
			{routeMenu && (
				<RouteMenu
					x={routeMenu.x}
					y={routeMenu.y}
					from={routeMenu.path[0]}
					to={routeMenu.path[routeMenu.path.length - 1]}
					maps={new Set(routeMenu.path).size} // (the whole count, its first map too, as tracking says it: user)
					onChoose={chooseRoute}
				/>
			)}
		</>
	);
}

const ROUTE_EDIT_REACH_PX = 24; // Remove maps: a click this near (screen px) to a map of the route takes that map
