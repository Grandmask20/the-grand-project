import type { MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Source } from "react-map-gl/maplibre";
import { IconPicture } from "@/components/common/IconPicture";
import { useTypes } from "@/hooks/find/UseTypes";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { useMapLibre } from "@/hooks/map/UseMapLibre";
import { useMapView } from "@/hooks/map/UseMapView";
import { collection, EMPTY, line, point } from "@/logic/map/Features";
import { hoverLayers } from "@/logic/map/OverlayLayers";
import { useAppStore } from "@/store/AppStore";
import { MapLayer } from "./layers/MapLayer";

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
 * Hover peek (MapLibre's "Create a hover effect" and "Display a popup on hover"): the map under the mouse, its paths
 * and the maps they go to light up in teal, and a small tip by the mouse names it with its icons, to read the atlas
 * without clicking every map. With no map mode on and no button held. Flat, the map drawn under the mouse; in 3D
 * (user: it didn't work there), the map whose spot is nearest the mouse on the screen, within REACH px.
 */
export function HoverPeek() {
	const map = useMapLibre();
	const { geo } = useMapView();
	const graph = useRouteGraph(true);
	const types = useTypes();
	const [hover, setHover] = useState<{ id: number; x: number; y: number } | null>(null);

	const graphRef = useRef(graph);
	graphRef.current = graph;

	useEffect(() => {
		const layers = () => MAP_LAYERS.filter((id) => map.getLayer(id));
		// the maps near the ground under the mouse (a few REACH across, in atlas units there), put on the screen
		const spotNear = (x: number, y: number): number | null => {
			const g = graphRef.current;
			if (!g) return null;
			const here = map.unproject([x, y]);
			const side = map.unproject([x + REACH * 3, y]);
			const [ax, ay] = geo.toAtlas(here.lng, here.lat);
			const [bx, by] = geo.toAtlas(side.lng, side.lat);
			const r = Math.hypot(bx - ax, by - ay);
			if (!Number.isFinite(r)) return null; // (the sky, over the horizon)
			const spots = g.positions().flatMap(([id, [px, py]]): [number, number, number][] => {
				if (Math.hypot(px - ax, py - ay) > r) return [];
				const s = map.project(geo.toLngLat(px, py));
				return [[id, s.x, s.y]];
			});
			return nearestSpot(spots, x, y, REACH);
		};
		const move = (e: MapLayerMouseEvent) => {
			const calm = useAppStore.getState().mode.kind === "normal" && !(e.originalEvent?.buttons ?? 0);
			const flat = map.getPitch() <= 1 && layers().length > 0;
			let id: unknown = null;
			if (calm && flat) id = map.queryRenderedFeatures(e.point, { layers: layers() })[0]?.properties?.id;
			else if (calm) id = spotNear(e.point.x, e.point.y);
			setHover((h) => {
				if (typeof id !== "number") return h ? null : h;
				return { id, x: e.point.x, y: e.point.y };
			});
		};
		const out = () => setHover(null);
		map.on("mousemove", move);
		map.on("mouseout", out);
		return () => {
			map.off("mousemove", move);
			map.off("mouseout", out);
		};
	}, [map, geo]);

	const id = hover?.id ?? null;
	const lit = useMemo(() => {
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
	}, [id, graph, geo]);
	const specs = useMemo(() => hoverLayers(geo), [geo]);
	const labelOf = useMemo(
		() =>
			new Map((types.data?.sections.find((s) => s.title === "Map icons")?.rows ?? []).map((r) => [r.icon, r.label])),
		[types.data],
	);
	const icons = id !== null && graph ? [...new Set(graph.iconsOf(id))] : [];

	return (
		<>
			<Source id="hover-peek" type="geojson" data={lit}>
				<MapLayer spec={specs.lines} />
				<MapLayer spec={specs.maps} />
			</Source>
			{hover && (
				<div
					role="tooltip"
					className="pointer-events-none absolute z-30 flex max-w-64 flex-col gap-1 rounded-md border bg-card/95 px-2 py-1 text-xs shadow"
					style={{ left: hover.x + OFF, top: hover.y + OFF }}
				>
					<span className="font-semibold">
						Map #{hover.id}
						{graph ? ` · ${graph.neighbours(hover.id).length} paths` : ""}
					</span>
					{icons.length > 0 && (
						<span className="flex flex-wrap gap-1">
							{icons.map((ic) => (
								<span key={ic} className="flex items-center gap-1">
									<IconPicture name={ic} size={14} />
									{labelOf.get(ic) ?? ic}
								</span>
							))}
						</span>
					)}
				</div>
			)}
		</>
	);
}
