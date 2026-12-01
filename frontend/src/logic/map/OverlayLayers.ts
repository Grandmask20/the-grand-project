import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from "maplibre-gl";
import type { Meta } from "@/domain/app/Meta";
import type { UiSettings } from "@/domain/app/UiSettings";
import type { Geo } from "@/logic/Geo";
import { findRing, mapColours, ringSymbol, visibility } from "./AtlasLayers";
import { ringTint } from "./RingTint";
import { ringRadius, worldSize } from "./Sizes";

/**
 * The layers of what the page draws over the tiles, each over a GeoJSON source of the same name (the source a layer
 * names is the one the component drawing it fills). `on` shows or hides them.
 */
type Spec = LayerSpecification;

const hollow = (colour: string, width: number) => ({
	"circle-color": "rgba(0,0,0,0)",
	"circle-stroke-color": colour,
	"circle-stroke-width": width,
});

/** The selection: the game's favoured-map glow on a map node or an icon (user's pick), or a whole path lit up (as the
 * old window). */
export function selectionLayers(geo: Geo, meta: Meta, ringOn: boolean): Spec[] {
	const ring = ringSymbol("selected", "ring-selected", { source: "selected" }, geo);
	return [
		{
			id: "selected-path",
			type: "line",
			source: "selected-path",
			layout: { "line-cap": "round", "line-join": "round" },
			paint: { "line-color": meta.colours.select, "line-width": 4, "line-opacity": 0.95 },
		},
		{ ...ring, layout: { ...ring.layout, visibility: visibility(ringOn) } } as Spec,
	];
}

/** A search's results, ringed as Find's highlight is. */
export const hitLayers = (geo: Geo): Spec[] => [findRing("hits", { source: "hits" }, geo)];

/** The red mark of a go-to. */
export const gotoLayer = (): Spec => ({
	id: "goto",
	type: "circle",
	source: "goto",
	paint: { "circle-radius": 12, ...hollow("#ff4040", 3) },
});

/** The routes' green: every route shown has the route planner's look (user: a saved route showed the old look). */
const ROUTE_GREEN = "#7cff6b";
const ROUND = { "line-cap": "round" as const, "line-join": "round" as const };
type From = { source: string; filter?: FilterSpecification };

/** A route's line in the route planner's look: `id` in its green (`colour`) over `<id>-casing`, black. */
function routeLine(id: string, from: From, layout: Record<string, unknown>, colour: unknown = ROUTE_GREEN): Spec[] {
	return [
		{
			id: `${id}-casing`,
			type: "line",
			...from,
			layout,
			paint: { "line-color": "#000000", "line-width": 9, "line-opacity": 0.7 },
		},
		{ id, type: "line", ...from, layout, paint: { "line-color": colour, "line-width": 5 } },
	] as Spec[];
}

/** A route's maps ringed in its green. */
function routeMaps(id: string, from: From, geo: Geo, layout?: Record<string, unknown>): Spec {
	return {
		id,
		type: "circle",
		...from,
		...(layout && { layout }),
		paint: { "circle-radius": ringRadius(geo, 1), ...hollow(ROUTE_GREEN, 3) },
	} as Spec;
}

/** The route: the way ahead a green line edged in black (`route`) with dark dashes marching along it toward where it
 * goes (`route-dash`, RouteLayers animates them), the part run greyed (`route-run`, on a route tracked), its maps
 * ringed (`route-nodes`), the next map ringed as the runner (`route-next`: the Route page's "next" wears the same dot),
 * and the runner walking to it (`route-runner`). */
export function routeLayers(
	geo: Geo,
	on: boolean,
): { run: Spec; line: Spec[]; nodes: Spec; here: Spec; next: Spec; runner: Spec } {
	const shown = { visibility: visibility(on) };
	const layout = { ...shown, ...ROUND };
	return {
		run: {
			id: "route-run",
			type: "line",
			source: "route-run",
			layout,
			paint: { "line-color": "#8a8a8a", "line-width": 4, "line-opacity": 0.6 },
		},
		line: [
			...routeLine("route", { source: "route" }, layout),
			{
				id: "route-dash",
				type: "line",
				source: "route",
				layout: shown,
				paint: { "line-color": "#0b3d0b", "line-width": 2.5, "line-dasharray": [0, 4, 3] },
			},
		],
		nodes: routeMaps("route-nodes", { source: "route-nodes" }, geo, shown),
		// the map you are on, on a route tracked: filled, so it stands out from the rings still to run
		here: {
			id: "route-here",
			type: "circle",
			source: "route-here",
			layout: { visibility: visibility(on) },
			paint: {
				"circle-radius": ringRadius(geo, 1),
				"circle-color": ROUTE_GREEN,
				"circle-opacity": 0.55,
				"circle-stroke-color": "#000000",
				"circle-stroke-width": 2,
			},
		},
		// the next map (on a route tracked): ringed white and dark green, as the runner walking to it
		next: {
			id: "route-next",
			type: "circle",
			source: "route-next",
			layout: { visibility: visibility(on) },
			paint: {
				"circle-radius": ringRadius(geo, 1),
				"circle-opacity": 0,
				"circle-stroke-color": "#ffffff",
				"circle-stroke-width": 3,
			},
		},
		// the runner: a white dot walking the route (to the next map, on a route tracked)
		runner: {
			id: "route-runner",
			type: "circle",
			source: "route-runner",
			layout: { visibility: visibility(on) },
			paint: {
				"circle-radius": 6,
				"circle-color": "#ffffff",
				"circle-stroke-color": "#0b3d0b",
				"circle-stroke-width": 2.5,
			},
		},
	};
}

/** Hover peek's teal: the hovered map's paths and the maps they go to (user: teal is fine). */
export const HOVER_TEAL = "#5dcaa5";

/** Hover peek (HoverPeek): the map under the mouse in the game's glow (user's pick: gembgroundglow), its paths and
 * the maps they go to lit in teal. */
export function hoverLayers(geo: Geo): { lines: Spec; maps: Spec; ring: Spec } {
	return {
		lines: {
			id: "hover-lines",
			type: "line",
			source: "hover-peek",
			filter: ["==", ["geometry-type"], "LineString"],
			layout: { "line-cap": "round", "line-join": "round" },
			paint: { "line-color": HOVER_TEAL, "line-width": 4, "line-opacity": 0.9 },
		},
		// its neighbours: the gem glow in teal (user: teal is fine, but the right picture)
		maps: ringSymbol(
			"hover-maps",
			ringTint(HOVER_TEAL),
			{ source: "hover-peek", filter: ["all", ["==", ["geometry-type"], "Point"], ["!", ["get", "here"]]] },
			geo,
		),
		ring: ringSymbol(
			"hover-ring",
			"ring-hover",
			{ source: "hover-peek", filter: ["all", ["==", ["geometry-type"], "Point"], ["get", "here"]] },
			geo,
		),
	};
}

/** A colour turned inside out (white <-> black, blue <-> orange), worked out by MapLibre from any colour value. */
export function invertColour(c: string | ExpressionSpecification): ExpressionSpecification {
	const rgba: ExpressionSpecification = ["to-rgba", ["to-color", c] as ExpressionSpecification];
	const ch = (i: number): ExpressionSpecification => ["-", 255, ["at", i, rgba]];
	return ["rgb", ch(0), ch(1), ch(2)];
}

/** Box select's blue: the box dragged, the picked maps' rings, their fill in the map icons style. */
export const PICK_BLUE = "#4da3ff";

/**
 * The maps a shift-drag box picked, filled (user): a disc filling the ring's whole circle, sized as the ring is (an
 * overlay of the map's own style didn't grow as the ring did): blue in the map icons style; as circles or squares in
 * the map's inverted colour, bordered ones edged in their border's inverted colour. Over the atlas's own map layer,
 * only the picked ones.
 */
export function pickedMapLayers(geo: Geo, meta: Meta, style: UiSettings["style"], ids: number[]): Spec[] {
	const { mapColour, solid, iconFill, border } = mapColours(meta, style);
	const icons = style.map_style === "map icons";
	const disc = ringSymbol(
		"box-picked-maps",
		"ring-disc",
		{ source: "atlas", "source-layer": "maps", filter: ["in", ["get", "id"], ["literal", ids]] as FilterSpecification },
		geo,
	);
	return [
		{
			...disc,
			paint: {
				"icon-color": icons ? PICK_BLUE : invertColour(solid ? mapColour : iconFill),
				"icon-opacity": 0.9,
				...(icons || solid ? {} : { "icon-halo-color": invertColour(border), "icon-halo-width": 2 }),
			},
		} as Spec,
	];
}

/** The maps a shift-drag box picked (BoxSelect): the gem glow in blue (as the other rings: the game's glows). */
export const boxPickedLayer = (geo: Geo): Spec =>
	ringSymbol("box-picked", ringTint(PICK_BLUE), { source: "box-picked" }, geo);

/** The screenshots added last, outlined, the newest brightest. */
export const recentLayer = (meta: Meta, on: boolean): Spec => ({
	id: "recent",
	type: "line",
	source: "recent",
	layout: { visibility: visibility(on) },
	paint: {
		"line-color": ["case", ["get", "picked"], "#ffffff", meta.colours.recent],
		"line-width": ["case", ["==", ["get", "age"], 0], 3, 2],
		"line-opacity": ["get", "opacity"],
	},
});

/** The bookmarks, as dots a little above their spot. */
/** A bookmark pin's radius in screen px: `size` times the pin's atlas units, growing with the zoom as the map's
 * icons do (user: the pins were tiny and didn't scale), from 3 px far out to twice its units close in. */
const pinRadius = (geo: Geo, meta: Meta, size: number) => worldSize(geo, meta.bookmark_pin * size, 3 * size, 2);

export const bookmarkLayer = (geo: Geo, meta: Meta, on: boolean, size = 1): Spec => {
	return {
		id: "bookmarks",
		type: "circle",
		source: "bookmarks",
		// the pin: for a bookmark without an icon, or round its icon (not a symbol's, nor one without a ring)
		filter: ["any", ["==", ["get", "icon"], ""], ["==", ["get", "ring"], true]],
		layout: { visibility: visibility(on) },
		paint: {
			// (a pin with an icon: a ring of its colour round it, the icon inside: bookmarkIconLayer)
			"circle-radius": pinRadius(geo, meta, size),
			// its own colour, else its group's (BookmarkLayer), else the page's
			"circle-color": ["coalesce", ["get", "colour"], meta.colours.bookmark],
			"circle-stroke-color": "#000000",
			"circle-stroke-width": 1.5,
		},
	};
};

/** The icons of bookmarks that have one (their own or their group's: user), on their pins. The pictures are the map
 * icons' (MapSprites loads one when it is first asked for). */
export const bookmarkIconLayer = (geo: Geo, meta: Meta, on: boolean, size = 1): Spec => ({
	id: "bookmark-icons",
	type: "symbol",
	source: "bookmarks",
	filter: ["!=", ["get", "icon"], ""],
	layout: {
		visibility: visibility(on),
		"icon-image": ["get", "icon"],
		// the pictures are 64 px: 0.8 of the pin's width, growing with it
		"icon-size": worldSize(geo, (1.6 * meta.bookmark_pin * size) / 64, (4.8 * size) / 64, 2),
		"icon-allow-overlap": true,
		"icon-ignore-placement": true,
	},
});

/** The saved routes shown (Bookmarks: a route's eye): their lines, dashed in the bookmarks' colour, a branch (a map
 * added off a route's side) in its own colour (user's sketch: the branch apart from the main path), under the route
 * being tracked. */
export const savedRouteLayer = (meta: Meta, on: boolean): Spec => ({
	id: "saved-routes",
	type: "line",
	source: "saved-routes",
	layout: { visibility: visibility(on), "line-cap": "round", "line-join": "round" },
	paint: {
		"line-color": ["case", ["get", "branch"], ROUTE_BRANCH, meta.colours.bookmark],
		"line-width": 3,
		"line-opacity": 0.85,
		"line-dasharray": [2, 1.5],
	},
});

/** A saved route's branches on the map. */
export const ROUTE_BRANCH = "#4dff6a"; // green, as in the user's sketch (a light blue was lost among the paths)

/** The saved route lit up (clicked in Bookmarks, or its maps being changed): the route planner's look, whatever the
 * switches and its eye say. */
export function litRouteLayers(geo: Geo): Spec[] {
	// the route planner's look (routeLayers), its dashes marching (UseRouteRun), branches in their own green
	const lines: FilterSpecification = ["==", ["geometry-type"], "LineString"];
	return [
		...routeLine("route-lit", { source: "route-lit", filter: lines }, ROUND, [
			"case",
			["get", "branch"],
			ROUTE_BRANCH,
			ROUTE_GREEN,
		]),
		{
			id: "route-lit-dash",
			type: "line",
			source: "route-lit",
			filter: lines,
			paint: { "line-color": "#0b3d0b", "line-width": 2.5, "line-dasharray": [0, 4, 3] },
		},
		routeMaps("route-lit-maps", { source: "route-lit", filter: ["==", ["geometry-type"], "Point"] }, geo),
	];
}

/** The debug marks: lines between two maps (dashed for a missing path) and rings on the spot. */
export function markLayers(on: boolean): Spec[] {
	const layout = { visibility: visibility(on) };
	const lineOf = ["==", ["geometry-type"], "LineString"];
	return [
		{
			id: "marks-line",
			type: "line",
			source: "marks",
			filter: ["all", lineOf, ["!=", ["get", "kind"], "missing path"]],
			layout,
			paint: { "line-color": "#ff00ff", "line-width": 2 },
		},
		{
			id: "marks-dashed",
			type: "line",
			source: "marks",
			filter: ["all", lineOf, ["==", ["get", "kind"], "missing path"]],
			layout,
			paint: { "line-color": "#ff00ff", "line-width": 2, "line-dasharray": [1, 2] },
		},
		{
			id: "marks-point",
			type: "circle",
			source: "marks",
			filter: ["==", ["geometry-type"], "Point"],
			layout,
			paint: { "circle-radius": 9, ...hollow("#ff00ff", 2) },
		},
	] as Spec[];
}

/** The outline of the screenshot being placed by hand. */
export const ghostLineLayer = (): Spec => ({
	id: "ghost-line",
	type: "line",
	source: "ghost-line",
	paint: { "line-color": "#ffdc00", "line-width": 2 },
});

/** A question's screenshot, outlined (the dialog says so), and the maps it agrees with: what it would join (user:
 * it wasn't visible what it connected to). */
export const previewLayers = (): Spec[] => [
	{
		id: "preview-line",
		type: "line",
		source: "preview-line",
		paint: { "line-color": "#ffdc00", "line-width": 2, "line-dasharray": [3, 2] },
	},
	{
		id: "preview-agree",
		type: "circle",
		source: "preview-agree",
		paint: { "circle-radius": 9, ...hollow("#ffdc00", 2.5) },
	},
];

/** The screenshots coming in while the timelapse plays: only the current step's outline shows (by opacity, at once:
 * setting new outline data on every step was handled in the background and trailed the replay, user). */
export const outlineLayer = (step: number | null): Spec => ({
	id: "outline",
	type: "line",
	source: "outline",
	paint: {
		"line-color": "#ffffff",
		"line-width": 1.2,
		"line-opacity": step === null ? 0 : ["case", ["==", ["get", "step"], step], 0.9, 0],
	},
});
