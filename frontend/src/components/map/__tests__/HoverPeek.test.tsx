import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HoverPeek, nearestSpot } from "@/components/map/HoverPeek";
import { useAppStore } from "@/store/AppStore";
import { types } from "@/test/Fixtures";
import { features, geo, renderOnMap } from "@/test/RenderOnMap";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

const graph = {
	nodes: [
		{ id: 1, x: 0, y: 0, icons: [], status: "" },
		{ id: 2, x: 10, y: 0, icons: ["Breach", "Breach"], status: "" },
		{ id: 3, x: 20, y: 0, icons: [], status: "" },
		{ id: 4, x: 90, y: 90, icons: [], status: "" },
	],
	edges: [
		{ a: 1, b: 2, id: 7 },
		{ a: 2, b: 3, id: 8 },
	],
};

const setup = () => {
	const r = renderOnMap(<HoverPeek />, { "GET /api/graph": graph, "GET /api/types": types });
	r.fm.map.addLayer({ id: "maps", type: "circle", source: "atlas" });
	r.fm.map.jumpTo({ zoom: geo.zoomFor(1) } as never); // (zoomed in: 1 px per atlas unit, the tips show)
	return r;
};
const over = (fm: ReturnType<typeof setup>["fm"], id: number | null, buttons = 0) => {
	vi.mocked(fm.map.queryRenderedFeatures).mockReturnValue(id === null ? [] : [{ properties: { id } }]);
	act(() => fm.fire("mousemove", { point: { x: 100, y: 50 }, originalEvent: { buttons } }));
};

describe("HoverPeek", () => {
	it("a map under the mouse: it and its paths lit, its neighbours ringed, a tip naming it with its icons", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50)); // (the graph comes)
		over(fm, 2);
		const tip = await screen.findByRole("tooltip");
		// the game's item tooltip look (user's design): the header by its rarity and kind, its paths, its icons
		expect(tip).toHaveTextContent("Map #2");
		expect(tip).toHaveTextContent("Paths: 2");
		expect(tip.querySelector(".poe-hdr-magic")).not.toBeNull(); // (two Breach icons: magic)
		await waitFor(() => expect(tip).toHaveTextContent("Breach"));
		expect(tip.style.left).toBe("114px");
		const lit = features(fm, "hover-peek");
		expect(lit.filter((f) => f.geometry.type === "LineString")).toHaveLength(2);
		const maps = lit.filter((f) => f.geometry.type === "Point");
		expect(maps.map((f) => [f.properties?.id, f.properties?.here])).toEqual([
			[2, true],
			[1, false],
			[3, false],
		]);
		over(fm, 1);
		await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Map #1"));
		expect(screen.getByRole("tooltip")).toHaveTextContent("Paths: 1");
		expect(screen.getByRole("tooltip").querySelector(".poe-hdr-normal")).not.toBeNull(); // (no icons: normal)
	});

	it("the selected map has no tip, the others still do; selecting the map under the mouse takes it away (user)", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50));
		over(fm, 2);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();
		act(() => useAppStore.getState().select({ kind: "node", id: 3 } as never)); // (another map selected)
		expect(screen.getByRole("tooltip")).toHaveTextContent("Map #2");
		act(() => useAppStore.getState().select({ kind: "node", id: 2 } as never)); // (this one)
		expect(screen.queryByRole("tooltip")).toBeNull();
		over(fm, 2);
		expect(screen.queryByRole("tooltip")).toBeNull();
		over(fm, 1);
		expect(screen.getByRole("tooltip")).toHaveTextContent("Map #1");
		act(() => fm.fire("contextmenu"));
		expect(screen.queryByRole("tooltip")).toBeNull(); // (the right-click menu shows its own)
	});

	it("a path under the mouse (off the maps): its tip names both its maps, lit end to end (user)", async () => {
		const { fm } = setup();
		fm.map.addLayer({ id: "paths", type: "line", source: "atlas" });
		await new Promise((r) => setTimeout(r, 50));
		// no map under the mouse; the path layer has path 8 (maps 2 and 3)
		vi.mocked(fm.map.queryRenderedFeatures).mockImplementation(((_p: unknown, o?: { layers?: string[] }) =>
			o?.layers?.includes("paths") ? [{ properties: { id: 8 } }] : []) as never);
		act(() => fm.fire("mousemove", { point: { x: 100, y: 50 }, originalEvent: { buttons: 0 } }));
		const tip = await screen.findByRole("tooltip");
		expect(tip).toHaveTextContent("Path");
		expect(tip).toHaveTextContent("map #2 · Map");
		expect(tip).toHaveTextContent("map #3 · Map");
		const lit = features(fm, "hover-peek");
		expect(lit.filter((f) => f.geometry.type === "LineString")).toHaveLength(1);
		expect(lit.filter((f) => f.geometry.type === "Point").map((f) => f.properties?.id)).toEqual([2, 3]);
		act(() => useAppStore.getState().select({ kind: "path", id: 8 } as never)); // (the selected path: no tip)
		expect(screen.queryByRole("tooltip")).toBeNull(); // (at once, the mouse still: CodeRabbit)
		act(() => fm.fire("mousemove", { point: { x: 101, y: 50 }, originalEvent: { buttons: 0 } }));
		expect(screen.queryByRole("tooltip")).toBeNull();
	});

	it("only zoomed in, from where maps take their style; the camera moving takes the tip away (user)", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50));
		act(() => fm.map.jumpTo({ zoom: geo.zoomFor(0.41) } as never));
		over(fm, 2);
		expect(screen.queryByRole("tooltip")).toBeNull();
		act(() => fm.map.jumpTo({ zoom: geo.zoomFor(0.5) } as never));
		over(fm, 2);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();
		act(() => fm.fire("movestart")); // (any zoom, pan or flight under the still mouse: CodeRabbit)
		expect(screen.queryByRole("tooltip")).toBeNull();
	});

	it("the separator always, under Paths, with or without icons (user)", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50));
		over(fm, 1); // (no icons)
		expect((await screen.findByRole("tooltip")).querySelector(".poe-sep")).not.toBeNull();
	});

	it("off a map, the mouse out, a map mode on or a button held: nothing", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50));
		over(fm, 2);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();
		over(fm, null);
		expect(screen.queryByRole("tooltip")).toBeNull();
		over(fm, 2);
		act(() => fm.fire("mouseout"));
		expect(screen.queryByRole("tooltip")).toBeNull();
		over(fm, 2, 1);
		expect(screen.queryByRole("tooltip")).toBeNull();
		act(() => useAppStore.getState().setMode({ kind: "lasso" }));
		over(fm, 2);
		expect(screen.queryByRole("tooltip")).toBeNull();
		act(() => useAppStore.getState().setMode({ kind: "normal" }));
	});

	it("in 3D (tilted: no flat layer to ask), the map whose spot is nearest the mouse on the screen", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50));
		act(() => fm.map.jumpTo({ pitch: 50 }));
		const at = fm.map.project(geo.toLngLat(10, 0)); // (map 2's spot on the screen)
		act(() => fm.fire("mousemove", { point: { x: at.x + 5, y: at.y - 4 }, originalEvent: { buttons: 0 } }));
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Map #2");
		expect(fm.map.queryRenderedFeatures).not.toHaveBeenCalled();
		act(() => fm.fire("mousemove", { point: { x: at.x + 300, y: at.y + 300 }, originalEvent: { buttons: 0 } }));
		expect(screen.queryByRole("tooltip")).toBeNull(); // (nothing near)
	});

	it("the nearest spot within reach, or none", () => {
		const spots: [number, number, number][] = [
			[1, 0, 0],
			[2, 10, 0],
		];
		expect(nearestSpot(spots, 7, 0, 18)).toBe(2);
		expect(nearestSpot(spots, 2, 1, 18)).toBe(1);
		expect(nearestSpot(spots, 100, 100, 18)).toBeNull();
	});
});
