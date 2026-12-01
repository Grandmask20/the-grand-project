import type { MapLayerMouseEvent } from "maplibre-gl";
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LookMark } from "@/components/bookmarks/LookPicker";
import { useBookmarkMark } from "@/hooks/bookmarks/UseBookmarkMark";
import { useBookmarks } from "@/hooks/bookmarks/UseBookmarks";
import { useIconLabels } from "@/hooks/find/UseIconLabels";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { useMapLibre } from "@/hooks/map/UseMapLibre";
import { useMapView } from "@/hooks/map/UseMapView";
import { bookmarkOnMap } from "@/logic/BookmarkOf";
import { mapLook } from "@/logic/MapRarity";
import { collection, EMPTY, line, point } from "@/logic/map/Features";
import { STYLE_PX } from "@/logic/map/Sizes";
import { tipPlace } from "@/logic/map/TipPlace";
import { useAppStore } from "@/store/AppStore";
import { HoverPeekLayer } from "./layers/HoverPeekLayer";
import { OneLineHeader, PathEnd, PathMark, PeekCard } from "./MapTooltip";

/** The layers a map node is drawn in (the style picked shows one of them). */
const MAP_LAYERS = ["maps", "maps-square", "maps-icon"];
/** Screen px between the mouse and the tip. */
const OFF = 14;
/** The 3D view (no flat map layer to ask): how many screen px from the mouse a map's spot can be and still be the
 * one hovered. */
const REACH = 18;

/** The map whose spot on the screen is nearest a point, within `reach` px (`spots`: [id, x, y]); null: none. */
export function nearestSpot(spots: [number, number, number][], x: number, y: number, reach: number): number | null {
	let best: number | null = null;
	let bestD = reach;
	for (const [id, sx, sy] of spots) {
		const d = Math.hypot(sx - x, sy - y);
		if (d <= bestD) [best, bestD] = [id, d];
	}
	return best;
}

/**
 * Hover peek (MapLibre's "Create a hover effect" and "Display a popup on hover"): the map under the mouse glows, its
 * paths and the maps they go to light up in teal (HoverPeekLayer), and a tip by the mouse in the game's item tooltip
 * look (user's design: the header by the map's rarity and kind, its paths, its icons) names it, to read the atlas
 * without clicking every map. With no map mode on and no button held. Flat, the map drawn under the mouse; in 3D
 * (user: it didn't work there), the map whose spot is nearest the mouse on the screen, within REACH px.
 */
export function HoverPeek() {
	const map = useMapLibre();
	const { geo } = useMapView();
	const graph = useRouteGraph(true);
	const labels = useIconLabels();
	// a map, or a path (path: its id, the flat map only: user, paths need the same hover)
	const [hover, setHover] = useState<{ id: number; x: number; y: number; path?: boolean } | null>(null);
	// the selected map has no tip (its box says it), the others still do (user): a click selecting the map under the
	// mouse takes its tip away at once
	// (a path too: its tip stayed when the path was selected, CodeRabbit)
	const selected = useAppStore((s) => (s.selected ? `${s.selected.kind} ${s.selected.id}` : null));
	useEffect(() => {
		if (selected) setHover((h) => (h && `${h.path ? "path" : "node"} ${h.id}` === selected ? null : h));
	}, [selected]);

	// what is under the mouse, with the maps as they are when it moves (the listeners stay on through a refetch)
	const move = useEffectEvent((e: MapLayerMouseEvent) => {
		const layers = MAP_LAYERS.filter((id) => map.getLayer(id));
		// the maps near the ground under the mouse (a few REACH across, in atlas units there), put on the screen
		const spotNear = (x: number, y: number): number | null => {
			if (!graph) return null;
			const here = map.unproject([x, y]);
			const side = map.unproject([x + REACH * 3, y]);
			const [ax, ay] = geo.toAtlas(here.lng, here.lat);
			const [bx, by] = geo.toAtlas(side.lng, side.lat);
			const r = Math.hypot(bx - ax, by - ay);
			if (!Number.isFinite(r)) return null; // (the sky, over the horizon)
			const spots = graph.positions().flatMap(([id, [px, py]]): [number, number, number][] => {
				if (Math.hypot(px - ax, py - ay) > r) return [];
				const s = map.project(geo.toLngLat(px, py));
				return [[id, s.x, s.y]];
			});
			return nearestSpot(spots, x, y, REACH);
		};
		// not with a map mode on or a button held; not on the selected map (user: its box says it already)
		const st = useAppStore.getState();
		// only zoomed in, from where maps take their style (user: far out, the tips were too much)
		const near = geo.pxPerUnit(map.getZoom()) >= STYLE_PX;
		const calm = near && st.mode.kind === "normal" && !(e.originalEvent?.buttons ?? 0);
		const own = st.selected?.kind === "node" ? st.selected.id : null;
		const ownPath = st.selected?.kind === "path" ? st.selected.id : null;
		const flat = map.getPitch() <= 1 && layers.length > 0;
		let id: unknown = null;
		let path: unknown = null;
		if (calm && flat) id = map.queryRenderedFeatures(e.point, { layers })[0]?.properties?.id;
		else if (calm) id = spotNear(e.point.x, e.point.y);
		// off the maps, a path drawn under the mouse (a few px round it: a dashed line is thin)
		if (calm && flat && typeof id !== "number" && map.getLayer("paths")) {
			const box: [[number, number], [number, number]] = [
				[e.point.x - 4, e.point.y - 4],
				[e.point.x + 4, e.point.y + 4],
			];
			path = map.queryRenderedFeatures(box, { layers: ["paths"] })[0]?.properties?.id;
		}
		setHover((h) => {
			if (typeof id === "number" && id !== own) return { id, x: e.point.x, y: e.point.y };
			if (typeof path === "number" && path !== ownPath && graph?.pathEnds(path))
				return { id: path, x: e.point.x, y: e.point.y, path: true };
			return h ? null : h;
		});
	});
	useEffect(() => {
		const onMove = (e: MapLayerMouseEvent) => move(e);
		// gone: the mouse off the map; the camera moving under a still mouse (a zoom, a pan, a flight: the map it showed
		// moved away from the mouse, CodeRabbit; the next move of the mouse finds what is there); a right-click (the
		// menu shows the tip itself: MapMenu)
		const out = () => setHover(null);
		map.on("mousemove", onMove);
		map.on("mouseout", out);
		map.on("movestart", out);
		map.on("contextmenu", out);
		return () => {
			map.off("mousemove", onMove);
			map.off("mouseout", out);
			map.off("movestart", out);
			map.off("contextmenu", out);
		};
	}, [map]);

	const id = hover && !hover.path ? hover.id : null;
	const pathEnds = hover?.path ? graph?.pathEnds(hover.id) : undefined;
	const lit = useMemo(() => {
		if (pathEnds && graph) {
			// a path: lit end to end, both its maps ringed (none the "here" one)
			const [a, b] = pathEnds;
			return collection([
				line(graph.line([a, b]).map(([x, y]) => geo.toLngLat(x, y))),
				...[a, b].flatMap((n) => {
					const p = graph.at(n);
					return p ? [point(geo.toLngLat(p[0], p[1]), { id: n, here: false })] : [];
				}),
			]);
		}
		if (id === null || !graph?.has(id)) return EMPTY;
		const at = (n: number) => {
			const p = graph.at(n);
			return p ? geo.toLngLat(p[0], p[1]) : null;
		};
		const next = graph.neighbours(id);
		return collection([
			...next.map((n) => line(graph.line([id, n]).map(([x, y]) => geo.toLngLat(x, y)))),
			...[id, ...next].flatMap((n) => {
				const c = at(n);
				return c ? [point(c, { id: n, here: n === id })] : [];
			}),
		]);
	}, [id, pathEnds, graph, geo]);
	const icons = id !== null && graph ? graph.iconsOf(id) : [];
	// a bookmark on it: its mark in the header's left end (user), as its pin is drawn
	const groups = useBookmarks(true).data?.groups;
	const mark = useBookmarkMark(id !== null && groups ? bookmarkOnMap(groups, id, graph?.at(id)) : null);
	const look = id !== null && graph ? mapLook(icons, graph.countOf(id), graph.landmarkOf(id)) : null;

	return (
		<>
			<HoverPeekLayer data={lit} />
			{hover && pathEnds && graph && (
				<Tip x={hover.x} y={hover.y}>
					<OneLineHeader mark={<PathMark />}>Path</OneLineHeader>
					<div className="poe-tip-body flex flex-col items-center gap-0.5">
						{pathEnds.map((n) => (
							<PathEnd key={n} id={n} icons={graph.iconsOf(n)} landmark={graph.landmarkOf(n)} />
						))}
					</div>
				</Tip>
			)}
			{hover && look && (
				<Tip x={hover.x} y={hover.y}>
					<PeekCard
						look={look}
						title={`Map #${hover.id}`}
						paths={graph ? graph.neighbours(hover.id).length : 0}
						icons={icons}
						labels={labels}
						mark={mark ? <LookMark {...mark} size={20} /> : undefined}
					/>
				</Tip>
			)}
		</>
	);
}

/** A tip by the mouse at (x, y), on the side where it fits on the map (tipPlace, its own size measured), placed
 * straight on its element as it is drawn. */
function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
	const map = useMapLibre();
	const ref = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const box = map.getContainer();
		const p = tipPlace(x, y, el.offsetWidth, el.offsetHeight, box.clientWidth, box.clientHeight, OFF);
		const px = (v?: number) => (v === undefined ? "" : `${v}px`);
		Object.assign(el.style, { left: px(p.left), right: px(p.right), top: px(p.top), bottom: px(p.bottom) });
	});
	return (
		<div
			ref={ref}
			role="tooltip"
			className="pointer-events-none absolute z-30 w-max drop-shadow-[0_2px_8px_rgb(0_0_0/0.7)]"
		>
			{children}
		</div>
	);
}
