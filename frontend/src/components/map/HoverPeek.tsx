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
import { type Picked, pickDrawn3d } from "@/logic/map/PickDrawn";
import { STYLE_PX } from "@/logic/map/Sizes";
import { tipPlace } from "@/logic/map/TipPlace";
import { mapRevealed } from "@/logic/Replay";
import { useAppStore } from "@/store/AppStore";
import { HoverPeekLayer } from "./layers/HoverPeekLayer";
import { OneLineHeader, PathEnd, PathMark, PeekCard } from "./MapTooltip";

/** The layers a map node is drawn in (the style picked shows one of them). */
const MAP_LAYERS = ["maps", "maps-square", "maps-icon"];
/** Screen px between the mouse and the tip. */
const OFF = 14;

/**
 * Hover peek (MapLibre's "Create a hover effect" and "Display a popup on hover"): the map under the mouse glows, its
 * paths and the maps they go to light up in teal (HoverPeekLayer), and a tip by the mouse in the game's item tooltip
 * look (user's design: the header by the map's rarity and kind, its paths, its icons) names it, to read the atlas
 * without clicking every map. With no map mode on and no button held. Found as a click finds it (user's rule: one way;
 * the hover had its own search, which found maps the timelapse hides and no paths in 3D): flat, the map drawn under
 * the mouse, else a path as near as a click takes one (the app's reach, from the meta); in 3D (user: it didn't work
 * there), what the view draws there (pickDrawn3d, a click's own pick). While the timelapse plays, only what it has
 * revealed is found and lit (mapRevealed, by the steps the tiles carry).
 */
export function HoverPeek() {
	const map = useMapLibre();
	const { geo, meta } = useMapView();
	const graph = useRouteGraph(true);
	const labels = useIconLabels();
	// a map, or a path (path: its id; user, paths need the same hover)
	const [hover, setHover] = useState<{ id: number; x: number; y: number; path?: boolean } | null>(null);
	// the selected map has no tip (its box says it), the others still do (user): a click selecting the map under the
	// mouse takes its tip away at once
	// (a path too: its tip stayed when the path was selected, CodeRabbit)
	const selected = useAppStore((s) => (s.selected ? `${s.selected.kind} ${s.selected.id}` : null));
	useEffect(() => {
		if (selected) setHover((h) => (h && `${h.path ? "path" : "node"} ${h.id}` === selected ? null : h));
	}, [selected]);
	// the timelapse open: what it has revealed so far only
	const plan = useAppStore((s) => s.replay?.plan ?? null);
	const pos = useAppStore((s) => (s.replay ? s.replay.pos : null));

	// a map or a path found under the mouse (or nothing): its tip, unless it is the selected one (user: its box says it)
	const show = useEffectEvent((hit: Picked | null, x: number, y: number) => {
		const own = useAppStore.getState().selected;
		const mine = hit !== null && own?.kind === hit.kind && own.id === hit.id;
		setHover((h) => {
			if (hit?.kind === "node" && !mine) return { id: hit.id, x, y };
			if (hit?.kind === "path" && !mine && graph?.pathEnds(hit.id)) return { id: hit.id, x, y, path: true };
			return h ? null : h;
		});
	});
	// flat: the map drawn under the mouse, else a path as near as a click takes one (meta.pick: one reach for both)
	const flatPick = (x: number, y: number): Picked | null => {
		const rp = useAppStore.getState().replay;
		const shown = (id: unknown): id is number => typeof id === "number" && (!rp || mapRevealed(rp.plan, id, rp.pos));
		const layers = MAP_LAYERS.filter((id) => map.getLayer(id));
		const onMap = layers.length ? map.queryRenderedFeatures([x, y], { layers }) : [];
		const id = onMap.map((f) => f.properties?.id).find(shown);
		if (id !== undefined) return { kind: "node", id };
		if (!map.getLayer("paths")) return null;
		const r = meta.pick.path_px;
		const box: [[number, number], [number, number]] = [
			[x - r, y - r],
			[x + r, y + r],
		];
		for (const f of map.queryRenderedFeatures(box, { layers: ["paths"] })) {
			const ends = typeof f.properties?.id === "number" ? graph?.pathEnds(f.properties.id) : undefined;
			if (ends && shown(ends[0]) && shown(ends[1])) return { kind: "path", id: f.properties?.id as number };
		}
		return null;
	};
	// 3D: asked of the view's picture one at a time, the newest spot next; an answer for a spot the mouse has left, or
	// once it is off the map, shows nothing
	const queued = useRef<{ x: number; y: number } | null>(null);
	const asking = useRef(false);
	const still = useRef(false);
	const pick3d = (x: number, y: number) => {
		queued.current = { x, y };
		if (asking.current) return;
		asking.current = true;
		void (async () => {
			try {
				for (let at = queued.current; at; at = queued.current) {
					queued.current = null;
					const hit = await pickDrawn3d(map, at.x, at.y);
					if (!queued.current && still.current) show(hit, at.x, at.y);
				}
			} finally {
				asking.current = false;
			}
		})();
	};

	// what is under the mouse, with the maps as they are when it moves (the listeners stay on through a refetch)
	const move = useEffectEvent((e: MapLayerMouseEvent) => {
		// not with a map mode on or a button held; only zoomed in, from where maps take their style (user: far out, the
		// tips were too much)
		const near = geo.pxPerUnit(map.getZoom()) >= STYLE_PX;
		const calm = near && useAppStore.getState().mode.kind === "normal" && !(e.originalEvent?.buttons ?? 0);
		still.current = calm;
		if (!calm) show(null, 0, 0);
		else if (map.getPitch() > 1) pick3d(e.point.x, e.point.y);
		else show(flatPick(e.point.x, e.point.y), e.point.x, e.point.y);
	});
	useEffect(() => {
		const onMove = (e: MapLayerMouseEvent) => move(e);
		// gone: the mouse off the map; the camera moving under a still mouse (a zoom, a pan, a flight: the map it showed
		// moved away from the mouse, CodeRabbit; the next move of the mouse finds what is there); a right-click (the
		// menu shows the tip itself: MapMenu)
		const out = () => {
			still.current = false;
			queued.current = null;
			setHover(null);
		};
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
	// its paths and neighbours as the timelapse shows them so far (they lit paths to maps not revealed yet)
	const neighbours = useMemo(
		() => (id !== null && graph ? graph.neighbours(id).filter((n) => pos === null || mapRevealed(plan, n, pos)) : []),
		[id, graph, plan, pos],
	);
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
		return collection([
			...neighbours.map((n) => line(graph.line([id, n]).map(([x, y]) => geo.toLngLat(x, y)))),
			...[id, ...neighbours].flatMap((n) => {
				const c = at(n);
				return c ? [point(c, { id: n, here: n === id })] : [];
			}),
		]);
	}, [id, neighbours, pathEnds, graph, geo]);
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
						paths={neighbours.length}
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
