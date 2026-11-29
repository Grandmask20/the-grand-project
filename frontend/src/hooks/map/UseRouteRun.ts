import type { GeoJSONSource } from "maplibre-gl";
import { useEffect } from "react";
import { mapAlive, useMapLibre } from "@/hooks/map/UseMapLibre";
import type { LngLat } from "@/logic/Geo";
import { collection, EMPTY, point } from "@/logic/map/Features";
import { alongLine, dashAt, RUN_MS_PER_MAP } from "@/logic/RouteRun";

/** Whether the system asks for less motion: then the dashes stand still and the runner waits at the leg's end. */
const stillPlease = () =>
	typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The dashed lines that march: the route found or tracked, and a saved route lit up (Bookmarks, Adjust route). */
export const DASH_LAYERS = ["route-dash", "route-lit-dash"];

/**
 * Sets the routes going: their dashes marching along them (DASH_LAYERS, the ones on the map) and the runner walking
 * its leg (`route-runner`) over and over, a frame at a time (the map's own calls: no React render a frame).
 *
 * Args: `leg`: the runner's line (map coordinates, empty: no runner); `maps`: how many maps it walks (its pace);
 * `on`: the route shown (the runner walks); `march`: a dashed route shown (the dashes march; the route's own by
 * default). Less motion asked for: nothing moves, the runner waits at the leg's end.
 */
export function useRouteRun(leg: LngLat[], maps: number, on: boolean, march = on) {
	const map = useMapLibre();
	useEffect(() => {
		const runner = () => map.getSource("route-runner") as GeoJSONSource | undefined;
		const dashes = (d: number[]) => {
			for (const id of DASH_LAYERS) if (map.getLayer(id)) map.setPaintProperty(id, "line-dasharray", d);
		};
		const run = on && leg.length >= 2;
		if (!run) runner()?.setData(EMPTY);
		if (!run && !march) return;
		if (stillPlease()) {
			if (run) runner()?.setData(collection([point(leg[leg.length - 1])]));
			return;
		}
		const period = Math.max(1, maps - 1) * RUN_MS_PER_MAP;
		const start = performance.now();
		let frame = 0;
		let lastDash: number[] | null = null;
		const tick = (now: number) => {
			if (!mapAlive(map)) return;
			const ms = now - start;
			if (run) runner()?.setData(collection([point(alongLine(leg, (ms % period) / period))]));
			const d = dashAt(ms);
			if (d !== lastDash) dashes(d);
			lastDash = d;
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(frame);
			if (mapAlive(map) && run) runner()?.setData(EMPTY);
		};
	}, [map, leg, maps, on, march]);
}
