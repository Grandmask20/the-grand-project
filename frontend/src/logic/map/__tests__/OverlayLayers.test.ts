import { describe, expect, it } from "vitest";
import { Geo } from "@/logic/Geo";
import { mapColours } from "@/logic/map/AtlasLayers";
import {
	bookmarkLayer,
	boxPickedLayer,
	hitLayers,
	invertColour,
	markLayers,
	outlineLayer,
	pickedMapLayers,
	recentLayer,
	routeLayers,
	selectionLayers,
} from "@/logic/map/OverlayLayers";
import { mapInfo, meta, style } from "@/test/Fixtures";

const geo = new Geo(mapInfo);
const vis = (s: { layout?: unknown }) => (s.layout as { visibility?: string } | undefined)?.visibility;

describe("OverlayLayers", () => {
	it("shows or hides each by its toggle", () => {
		expect(vis(recentLayer(meta, false))).toBe("none");
		expect(vis(bookmarkLayer(geo, meta, true))).toBe("visible");
		for (const s of markLayers(false)) expect(vis(s)).toBe("none");
		const route = routeLayers(geo, false);
		for (const s of [...route.line, route.nodes]) expect(vis(s)).toBe("none");
	});

	it("draws each over the source of its own name, the route's over the route", () => {
		expect(bookmarkLayer(geo, meta, true)).toMatchObject({ id: "bookmarks", source: "bookmarks" });
		expect(routeLayers(geo, true).line.map((s) => [s.id, "source" in s && s.source])).toEqual([
			["route-casing", "route"],
			["route", "route"],
		]);
		expect(hitLayers(geo).map((s) => s.id)).toEqual(["hits"]); // (one layer: its glow drawn over itself)
	});

	it("rings the selection unless lit up otherwise", () => {
		const [path, ring] = selectionLayers(geo, meta, false);
		expect(path.id).toBe("selected-path");
		expect(vis(ring)).toBe("none");
		expect(vis(selectionLayers(geo, meta, true)[1])).toBe("visible");
	});

	it("shows only the current step's screenshots coming in", () => {
		expect(outlineLayer(3).paint).toMatchObject({ "line-opacity": ["case", ["==", ["get", "step"], 3], 0.9, 0] });
		expect(outlineLayer(null).paint).toMatchObject({ "line-opacity": 0 }); // done, or not playing
	});

	it("dashes a missing path's debug line", () => {
		const [solid, dashed] = markLayers(true);
		expect(solid.paint).not.toHaveProperty("line-dasharray");
		expect(dashed.paint).toHaveProperty("line-dasharray");
	});

	it("box select's picked maps: a disc sized as the ring, blue with map icons, else inverted (user)", () => {
		const ids = [3, 7];
		type L = { type: string; filter: unknown; layout: Record<string, unknown>; paint: Record<string, unknown> };
		const [icons] = pickedMapLayers(geo, meta, { ...style, map_style: "map icons" }, ids) as never as [L];
		expect(icons.type).toBe("symbol");
		expect(icons.layout["icon-image"]).toBe("ring-disc");
		expect(icons.layout["icon-size"]).toEqual(boxPickedLayer(geo).layout?.["icon-size" as never]); // (as the ring)
		expect(icons.filter).toEqual(["in", ["get", "id"], ["literal", ids]]); // (only the picked ones)
		expect(icons.paint["icon-color"]).toBe("#4da3ff");
		const circles = { ...style, map_style: "circles" as const, map_col: "#33ccff" };
		const [solid] = pickedMapLayers(geo, meta, circles, ids) as never as [L];
		// the map's colour as shown (its state's, else the style's) inverted
		expect(solid.paint["icon-color"]).toEqual(invertColour(mapColours(meta, circles).mapColour));
		expect(solid.paint["icon-halo-color"]).toBeUndefined();
		const [bordered] = pickedMapLayers(
			geo,
			meta,
			{ ...style, map_style: "circles", map_fill: "bordered", map_border: "#ff0000" },
			ids,
		) as never as [L];
		expect(bordered.paint["icon-halo-color"]).toEqual(invertColour("#ff0000")); // (its border inverted too)
		expect(invertColour("#000000")).toEqual([
			"rgb",
			["-", 255, ["at", 0, ["to-rgba", ["to-color", "#000000"]]]],
			["-", 255, ["at", 1, ["to-rgba", ["to-color", "#000000"]]]],
			["-", 255, ["at", 2, ["to-rgba", ["to-color", "#000000"]]]],
		]);
	});
});
