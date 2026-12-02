import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HoverPeek } from "@/components/map/HoverPeek";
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

	it("in 3D, what the view draws under the mouse, by a click's own pick: a map, a path, or nothing (user's rule)", async () => {
		const { fm } = setup();
		// the 3D view's layers, read back from their picture (a model's pick code is its map's id + 1: logic/Pick)
		let model = 3;
		let path: number | null = null;
		fm.map.addLayer({ id: "paths-3d-gl", type: "custom", pickAt: async () => path } as never);
		fm.map.addLayer({ id: "models-3d-gl", type: "custom", pickAt: async () => model } as never);
		await new Promise((r) => setTimeout(r, 50));
		act(() => fm.map.jumpTo({ pitch: 50 }));
		const move = () => act(() => fm.fire("mousemove", { point: { x: 100, y: 50 }, originalEvent: { buttons: 0 } }));
		move();
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Map #2");
		expect(fm.map.queryRenderedFeatures).not.toHaveBeenCalled(); // (no flat layer asked)
		path = 8; // (a path in front: it hovers in 3D too, it never did)
		move();
		await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("map #3 · Map"));
		[path, model] = [null, 0]; // (nothing drawn there: one the timelapse hides isn't drawn)
		move();
		await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
	});

	it("a path as near the mouse as a click takes one (the app's reach, from the meta: one for both)", async () => {
		const { fm } = setup();
		fm.map.addLayer({ id: "paths", type: "line", source: "atlas" });
		await new Promise((r) => setTimeout(r, 50));
		vi.mocked(fm.map.queryRenderedFeatures).mockImplementation(((_p: unknown, o?: { layers?: string[] }) =>
			o?.layers?.includes("paths") ? [{ properties: { id: 8 } }] : []) as never);
		act(() => fm.fire("mousemove", { point: { x: 100, y: 50 }, originalEvent: { buttons: 0 } }));
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Path");
		const calls = vi.mocked(fm.map.queryRenderedFeatures).mock.calls as unknown as [unknown, { layers?: string[] }?][];
		const box = calls.find((c) => c[1]?.layers?.includes("paths"))?.[0];
		expect(box).toEqual([
			[93, 43],
			[107, 57],
		]); // (meta.pick.path_px: 7, as the app's pick; it looked 4 px out)
	});

	it("while the timelapse plays: only maps it has revealed hover, and only their revealed paths light (user's rule)", async () => {
		const { fm } = setup();
		await new Promise((r) => setTimeout(r, 50));
		// maps 1 and 2 come in at step 1, map 3 at step 9; the replay is at step 3
		const replay = { plan: { node_step: [0, 1, 1, 9, 0] } as never, pos: 3, playing: false, recording: false };
		act(() => useAppStore.setState({ replay }));
		over(fm, 3); // (drawn see-through under the fog: not revealed yet)
		expect(screen.queryByRole("tooltip")).toBeNull();
		over(fm, 2);
		const tip = await screen.findByRole("tooltip");
		expect(tip).toHaveTextContent("Paths: 1"); // (its path to map 3 isn't revealed yet)
		const lit = features(fm, "hover-peek");
		expect(lit.filter((f) => f.geometry.type === "LineString")).toHaveLength(1);
		expect(lit.filter((f) => f.geometry.type === "Point").map((f) => f.properties?.id)).toEqual([2, 1]);
		act(() => useAppStore.setState({ replay: { ...replay, pos: 10 } })); // (played on: map 3 comes in)
		await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Paths: 2"));
		act(() => useAppStore.setState({ replay: null }));
	});

	it("a seek back that hides the map or path under a still mouse takes its tip and light away (CodeRabbit)", async () => {
		const { fm } = setup();
		fm.map.addLayer({ id: "paths", type: "line", source: "atlas" });
		await new Promise((r) => setTimeout(r, 50));
		const replay = { plan: { node_step: [0, 1, 1, 9, 0] } as never, pos: 3, playing: false, recording: false };
		act(() => useAppStore.setState({ replay }));
		over(fm, 2);
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Map #2");
		act(() => useAppStore.setState({ replay: { ...replay, pos: 0.5 } })); // (back before map 2 came in)
		expect(screen.queryByRole("tooltip")).toBeNull();
		expect(features(fm, "hover-peek")).toEqual([]);
		act(() => useAppStore.setState({ replay })); // (on again: the mouse is still on it)
		expect(screen.getByRole("tooltip")).toHaveTextContent("Map #2");
		// a path: both its maps (2 and 3) shown at step 10, map 3 not at step 3
		act(() => useAppStore.setState({ replay: { ...replay, pos: 10 } }));
		vi.mocked(fm.map.queryRenderedFeatures).mockImplementation(((_p: unknown, o?: { layers?: string[] }) =>
			o?.layers?.includes("paths") ? [{ properties: { id: 8 } }] : []) as never);
		act(() => fm.fire("mousemove", { point: { x: 100, y: 50 }, originalEvent: { buttons: 0 } }));
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Path");
		act(() => useAppStore.setState({ replay }));
		expect(screen.queryByRole("tooltip")).toBeNull();
		act(() => useAppStore.setState({ replay: null }));
	});

	it("a 3D answer coming after the view went flat and the mouse moved doesn't replace the newer tip (CodeRabbit)", async () => {
		const { fm } = setup();
		let answer: (code: number) => void = () => {};
		fm.map.addLayer({
			id: "models-3d-gl",
			type: "custom",
			pickAt: () => new Promise<number>((r) => (answer = r)),
		} as never);
		await new Promise((r) => setTimeout(r, 50));
		act(() => fm.map.jumpTo({ pitch: 50 }));
		act(() => fm.fire("mousemove", { point: { x: 100, y: 50 }, originalEvent: { buttons: 0 } })); // (asked, slow)
		act(() => fm.map.jumpTo({ pitch: 0 })); // (flat again)
		over(fm, 1);
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Map #1");
		await act(async () => answer(3)); // (map 2's pillar: the old spot's answer)
		expect(screen.getByRole("tooltip")).toHaveTextContent("Map #1");
	});

	it("a 3D spot waiting behind another pick keeps the count of the move that asked: a later flat tip stays (CodeRabbit)", async () => {
		const { fm } = setup();
		const answers: ((code: number) => void)[] = [];
		fm.map.addLayer({
			id: "models-3d-gl",
			type: "custom",
			pickAt: () => new Promise<number>((r) => answers.push(r)),
		} as never);
		await new Promise((r) => setTimeout(r, 50));
		act(() => fm.map.jumpTo({ pitch: 50 }));
		const move3d = (x: number) =>
			act(() => fm.fire("mousemove", { point: { x, y: 50 }, originalEvent: { buttons: 0 } }));
		move3d(100); // (asked)
		move3d(110); // (waits behind it)
		act(() => fm.map.jumpTo({ pitch: 0 })); // (flat again)
		over(fm, 1);
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Map #1");
		await act(async () => answers[0](3)); // (the first spot's answer: older than the flat move)
		await waitFor(() => expect(answers).toHaveLength(2)); // (the waiting spot asked in its turn)
		await act(async () => answers[1](4)); // (map 3: also from before the flat move)
		expect(screen.getByRole("tooltip")).toHaveTextContent("Map #1");
	});
});
