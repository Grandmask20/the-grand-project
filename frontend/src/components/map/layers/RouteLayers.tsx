import { useMemo } from "react";
import { Source } from "react-map-gl/maplibre";
import { useShownSettings } from "@/hooks/app/UseShownSettings";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { useMapView } from "@/hooks/map/UseMapView";
import { useRouteRun } from "@/hooks/map/UseRouteRun";
import type { LngLat } from "@/logic/Geo";
import { layerOn } from "@/logic/map/AtlasLayers";
import { collection, EMPTY, line, point } from "@/logic/map/Features";
import { routeLayers } from "@/logic/map/OverlayLayers";
import { routeParts, runLeg } from "@/logic/RouteRun";
import { routeMarks } from "@/logic/Routes";
import { hiddenInTimelapse, useAppStore } from "@/store/AppStore";
import { MapLayer, MapLayers } from "./MapLayer";

/** The route found (Route tab) or being picked (Route, top bar): the line along its paths, its dashes marching
 * toward where it goes, and its maps ringed; untracked, a runner walks the whole route. Tracked, the map shows what the
 * Route page's steps say: the maps run greyed, the map you are on marked, the next map ringed as the runner walking to
 * it (its "next" wears the same dot), and the way ahead with its dashes marching. Hidden while the timelapse is open,
 * kept for after (user). */
export function RouteLayers() {
	const { geo } = useMapView();
	const tracked = useAppStore((s) => s.route);
	const draft = useAppStore((s) => s.routeDraft);
	// the route being picked shows over the one tracked until it is tracked, saved or cancelled
	const route = useMemo(() => (draft ? { path: draft, at: undefined } : tracked), [draft, tracked]);
	const graph = useRouteGraph(!!route);
	const settings = useShownSettings(); // (with the layers you're working on: user)
	const hidden = useAppStore(hiddenInTimelapse);
	const on = (!settings || layerOn(settings, "Route")) && !hidden;

	const { run, path, nodes, here, next, leg, legMaps } = useMemo(() => {
		const none = { run: EMPTY, path: EMPTY, nodes: EMPTY, here: EMPTY, next: EMPTY, leg: [] as LngLat[], legMaps: 0 };
		if (!route || !graph || route.path.length < 1) return none;
		const lineOf = (ids: number[]) => {
			const coords = ids.length > 1 ? graph.line(ids).map(([x, y]) => geo.toLngLat(x, y)) : [];
			return coords.length > 1 ? collection([line(coords)]) : EMPTY;
		};
		const marks = routeMarks(route.path, route.at);
		const points = (ids: number[]) =>
			collection(
				ids.flatMap((id) => {
					const p = graph.at(id);
					return p ? [point(geo.toLngLat(p[0], p[1]), { id })] : [];
				}),
			);
		const parts = routeParts(route.path, route.at);
		const walk = runLeg(route.path, route.at);
		const to = route.at !== undefined && walk.length ? [walk[walk.length - 1]] : [];
		return {
			run: lineOf(parts.run),
			path: lineOf(parts.ahead),
			nodes: points(marks.rings.filter((id) => !to.includes(id))),
			here: points(marks.here !== null ? [marks.here] : []),
			next: points(to),
			leg: walk.length ? graph.line(walk).map(([x, y]) => geo.toLngLat(x, y)) : [],
			legMaps: walk.length,
		};
	}, [geo, route, graph]);
	const specs = useMemo(() => routeLayers(geo, on), [geo, on]);
	// a saved route lit up (Bookmarks, Adjust route) marches too, as every route shown does
	// (none while the timelapse is open: the lit route hides then, as every route does)
	const lit = useAppStore((s) => (s.routeLit !== null || s.mode.kind === "route-edit") && !hiddenInTimelapse(s));
	useRouteRun(leg, legMaps, on, (on && !!route && route.path.length > 1) || lit);

	return (
		<>
			<Source id="route-run" type="geojson" data={run}>
				<MapLayer spec={specs.run} />
			</Source>
			<Source id="route" type="geojson" data={path}>
				<MapLayers specs={specs.line} />
			</Source>
			<Source id="route-nodes" type="geojson" data={nodes}>
				<MapLayer spec={specs.nodes} />
			</Source>
			<Source id="route-here" type="geojson" data={here}>
				<MapLayer spec={specs.here} />
			</Source>
			<Source id="route-next" type="geojson" data={next}>
				<MapLayer spec={specs.next} />
			</Source>
			<Source id="route-runner" type="geojson" data={EMPTY}>
				<MapLayer spec={specs.runner} />
			</Source>
		</>
	);
}
