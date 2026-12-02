import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoxSelect, mapsInBox } from "@/components/map/BoxSelect";
import { TIMELAPSE_OPEN, useAppStore } from "@/store/AppStore";
import { features, renderOnMap } from "@/test/RenderOnMap";
import { resetStore } from "@/test/RenderWithApp";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

const graph = {
	nodes: [
		{ id: 1, x: 0, y: 0, icons: [], status: "" },
		{ id: 2, x: 0, y: 0, icons: [], status: "" },
		{ id: 3, x: 0, y: 0, icons: [], status: "" },
	],
	edges: [],
};

const mouse = (target: EventTarget, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
	act(() => {
		target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...extra }));
	});

describe("BoxSelect", () => {
	afterEach(resetStore);

	it("the maps whose spot is in the box, drawn either way", () => {
		const at: [number, number][] = [
			[10, 10],
			[50, 60],
			[200, 10],
		];
		expect(mapsInBox(at, [1, 2, 3], { x0: 0, y0: 0, x1: 100, y1: 100 })).toEqual([1, 2]);
		expect(mapsInBox(at, [1, 2, 3], { x0: 100, y0: 100, x1: 0, y1: 0 })).toEqual([1, 2]);
	});

	it("Shift-drag draws a box and picks the maps in it: ringed, a bar to bookmark them", async () => {
		const { fm } = renderOnMap(<BoxSelect />, { "GET /api/graph": graph });
		const el = fm.map.getCanvasContainer();
		// every map at the screen's middle (500, 400): a box round it picks the three
		(fm.map as unknown as { project: () => { x: number; y: number } }).project = () => ({ x: 500, y: 400 });
		await new Promise((r) => setTimeout(r, 50)); // (the graph comes)
		mouse(el, "mousedown", 450, 350, { button: 0, shiftKey: true });
		mouse(window, "mousemove", 560, 470);
		expect(screen.getByTestId("box-select")).toBeInTheDocument();
		mouse(window, "mouseup", 560, 470);
		expect(screen.queryByTestId("box-select")).toBeNull();
		await waitFor(() => expect(useAppStore.getState().boxPicked).toHaveLength(3));
		expect(screen.getByRole("toolbar", { name: "Maps picked" })).toHaveTextContent("Picked: 3 maps"); // (the game's look: user)
		expect(screen.getByRole("button", { name: "Bookmark all" })).toBeInTheDocument();
		await waitFor(() => expect(features(fm, "box-picked")).toHaveLength(3));
	});

	it("without Shift, or barely moved (a click), nothing is picked", async () => {
		const { fm } = renderOnMap(<BoxSelect />, { "GET /api/graph": graph });
		const el = fm.map.getCanvasContainer();
		await new Promise((r) => setTimeout(r, 50));
		mouse(el, "mousedown", 450, 350, { button: 0 });
		mouse(window, "mouseup", 560, 470);
		mouse(el, "mousedown", 498, 398, { button: 0, shiftKey: true });
		mouse(window, "mouseup", 501, 401);
		expect(useAppStore.getState().boxPicked).toEqual([]);
	});

	it("Esc during a drag lets it go: letting go of the mouse picks nothing (CodeRabbit)", async () => {
		const { fm } = renderOnMap(<BoxSelect />, { "GET /api/graph": graph });
		const el = fm.map.getCanvasContainer();
		(fm.map as unknown as { project: () => { x: number; y: number } }).project = () => ({ x: 500, y: 400 });
		await new Promise((r) => setTimeout(r, 50));
		mouse(el, "mousedown", 450, 350, { button: 0, shiftKey: true });
		mouse(window, "mousemove", 560, 470);
		act(() => {
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		});
		expect(screen.queryByTestId("box-select")).toBeNull();
		mouse(window, "mouseup", 560, 470);
		expect(useAppStore.getState().boxPicked).toEqual([]);
	});

	it("Un-bookmark all done lets its own picks go, not a box drawn meanwhile (CodeRabbit)", async () => {
		let answer: (v: unknown) => void = () => {};
		const marks = {
			groups: [
				{
					name: "Boss",
					hidden: false,
					items: [{ id: 5, name: "a", note: "", x: 1, y: 1, created: "", hidden: false, shown: true, map: 1 }],
				},
			],
		};
		const { user } = renderOnMap(<BoxSelect />, {
			"GET /api/graph": graph,
			"GET /api/bookmarks": marks,
			"POST /api/bookmarks/delete": () => new Promise((r) => (answer = r)),
		});
		act(() => useAppStore.getState().setBoxPicked([1, 2]));
		await user.click(await screen.findByRole("button", { name: "Un-bookmark all" }));
		act(() => useAppStore.getState().confirm?.onYes());
		act(() => useAppStore.getState().setBoxPicked([3])); // (a new box while it saves)
		await act(async () => answer({ deleted: ["a"] }));
		expect(useAppStore.getState().boxPicked).toEqual([3]);
	});

	it("its x lets the picked maps go", async () => {
		renderOnMap(<BoxSelect />, { "GET /api/graph": graph });
		act(() => useAppStore.getState().setBoxPicked([1, 2]));
		await screen.findByRole("toolbar", { name: "Maps picked" });
		act(() => screen.getByRole("button", { name: "Let the picked maps go" }).click());
		expect(useAppStore.getState().boxPicked).toEqual([]);
	});

	it("Bookmark all done, the picked maps and the bar go", async () => {
		const { user } = renderOnMap(<BoxSelect />, {
			"GET /api/graph": graph,
			"POST /api/bookmarks/all": { added: 2, skipped: 0 },
		});
		act(() => useAppStore.getState().setBoxPicked([1, 2]));
		await user.click(await screen.findByRole("button", { name: "Bookmark all" }));
		expect(useAppStore.getState().prompt?.label).toBe("Bookmark all 2 maps into group:"); // (maps, not "results")
		act(() => useAppStore.getState().prompt?.onOk("Picked"));
		await waitFor(() => expect(useAppStore.getState().boxPicked).toEqual([]));
		expect(screen.queryByRole("toolbar", { name: "Maps picked" })).toBeNull();
	});

	it("Un-bookmark all: the bookmarks on the picked maps go, after asking, with the picks (user)", async () => {
		const marks = {
			groups: [
				{
					name: "Boss",
					hidden: false,
					items: [
						{ id: 5, name: "a", note: "", x: 1, y: 1, created: "", hidden: false, shown: true, map: 1 },
						{ id: 6, name: "b", note: "", x: 900, y: 900, created: "", hidden: false, shown: true },
					],
				},
			],
		};
		const { user, calls } = renderOnMap(<BoxSelect />, {
			"GET /api/graph": graph,
			"GET /api/bookmarks": marks,
			"POST /api/bookmarks/delete": { deleted: ["a"] },
		});
		act(() => useAppStore.getState().setBoxPicked([1, 2]));
		await user.click(await screen.findByRole("button", { name: "Un-bookmark all" }));
		const confirm = useAppStore.getState().confirm;
		expect(confirm?.text).toBe("Remove the bookmark on the picked maps?"); // (only the one on them)
		act(() => confirm?.onYes());
		await waitFor(() => expect(calls.find((c) => c.path === "/api/bookmarks/delete")?.body).toEqual({ ids: [5] }));
		await waitFor(() => expect(useAppStore.getState().boxPicked).toEqual([]));
	});

	it("no bookmark on the picked maps: no Un-bookmark all", async () => {
		renderOnMap(<BoxSelect />, { "GET /api/graph": graph, "GET /api/bookmarks": { groups: [] } });
		act(() => useAppStore.getState().setBoxPicked([1]));
		await screen.findByRole("toolbar", { name: "Maps picked" });
		expect(screen.queryByRole("button", { name: "Un-bookmark all" })).toBeNull();
	});

	it("while the timelapse is open, a Shift-drag draws no box, picks nothing and says why (it takes the map: user)", async () => {
		const { fm } = renderOnMap(<BoxSelect />, { "GET /api/graph": graph });
		const el = fm.map.getCanvasContainer();
		(fm.map as unknown as { project: () => { x: number; y: number } }).project = () => ({ x: 500, y: 400 });
		await new Promise((r) => setTimeout(r, 50));
		act(() => useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } }));
		mouse(el, "mousedown", 450, 350, { button: 0, shiftKey: true });
		mouse(window, "mousemove", 560, 470);
		expect(screen.queryByTestId("box-select")).toBeNull();
		mouse(window, "mouseup", 560, 470);
		expect(useAppStore.getState().boxPicked).toEqual([]);
		// said as a map mode refused is (it said nothing: user's rule, one way)
		expect(useAppStore.getState()).toMatchObject({ error: TIMELAPSE_OPEN, errorBrief: true });
	});
});
