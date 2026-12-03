import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boxPlace, deleteMapText, detailsPlace, SelectionBox } from "@/components/map/SelectionBox";
import { TIMELAPSE_OPEN, useAppStore } from "@/store/AppStore";
import { fakeMap } from "@/test/FakeMap";
import { nodeInfo } from "@/test/Fixtures";
import { geo, renderOnMap } from "@/test/RenderOnMap";
import { resetStore } from "@/test/RenderWithApp";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

const map = {
	...nodeInfo,
	heading: "Map #12",
	seen: [4, 7] as [number, number],
	reason: ["confirmed by several screenshots"],
	detected: "1.31",
	icons: [
		{ name: "Breach", label: "Breach" },
		{ name: "Breach", label: "Breach" },
		{ name: "Delirium", label: "Delirium" },
	],
	connected: [11, 13],
	links: [
		[
			[440, 200],
			[400, 180],
		],
	] as [number, number][][],
};

const graph = {
	nodes: [
		{ id: 12, x: 440, y: 200, icons: [], status: "confirmed" },
		{ id: 13, x: 500, y: 200, icons: [], status: "confirmed" },
	],
	edges: [{ a: 12, b: 13 }],
};
const on = (more: Record<string, unknown>) => ({ "GET /api/graph": graph, ...more });

describe("SelectionBox", () => {
	let fm: ReturnType<typeof fakeMap>;
	beforeEach(() => {
		fm = fakeMap();
		// a map of the fake's screen size, centred on map #12 (off the view, the box hides)
		const box = fm.map.getContainer();
		Object.defineProperty(box, "clientWidth", { value: 1000 });
		Object.defineProperty(box, "clientHeight", { value: 800 });
		const [lng, lat] = geo.toLngLat(440, 200);
		fm.map.jumpTo({ center: { lng, lat } } as never);
		useAppStore.getState().setMap(fm.map as never);
	});
	afterEach(resetStore);

	it("the details beside the box: right where they fit, else left, else moved in to stay on the map", () => {
		expect(detailsPlace(100, 300, 200, 1000)).toBe(300); // (right of it)
		expect(detailsPlace(700, 280, 200, 1000)).toBe(-200); // (near the right edge: left of it)
		// a narrow map, room on neither side (CodeRabbit's case): on the map, over the box
		const x = detailsPlace(140, 320, 220, 600);
		expect(140 + x).toBeGreaterThanOrEqual(8);
		expect(140 + x + 220).toBeLessThanOrEqual(600 - 8);
	});

	it("shows nothing while nothing is selected", () => {
		renderOnMap(<SelectionBox />, {}, fm);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("a map: the game's header by its rarity and kind, its icons, its paths, and its details beside it on ⋯", async () => {
		const { user } = renderOnMap(<SelectionBox />, on({ "GET /api/info": map }), fm);
		act(() => useAppStore.getState().select(map));
		expect(await screen.findByRole("dialog", { name: "Selected: Map #12" })).toBeInTheDocument();
		const box = screen.getByRole("dialog");
		// three icons: rare; Delirium names its kind (user's order); each type once
		expect(box.querySelector(".poe-hdr-rare")).not.toBeNull();
		expect(box).toHaveTextContent("Delirious Map");
		expect(screen.getAllByText("Breach")).toHaveLength(1);
		expect(box).toHaveTextContent("Paths: 2");
		// the screenshots that show it clearly / all those of its area (user: "Screenshots: 4/7"), its Details the same
		expect(box).toHaveTextContent("Screenshots: 4/7");
		expect(screen.queryByRole("region", { name: "Details" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /#13/ })).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Details" }));
		const details = screen.getByRole("region", { name: "Details" });
		expect(details).toHaveTextContent("Seen: in 4 of 7 screenshots");
		expect(details).toHaveTextContent("Detected last: v1.31");
		expect(details).toHaveTextContent("Detection reason: confirmed by several screenshots");
		expect(details).toHaveTextContent("Position: 440, 200");
		expect(screen.getByRole("button", { name: /#11/ })).toBeInTheDocument(); // (the maps it connects to)
		// its number alone: "map" was said twice (user)
		expect(screen.getByRole("button", { name: /#13/ })).toHaveTextContent(/^#13 · Map$/);
		// room kept for the longest kind read whole, so opening the list didn't widen the box
		expect(box.querySelector("[aria-hidden='true'].invisible")).toHaveTextContent("#00000 · Irradiated Map");
	});

	it("Details writes its Log tab lines; Screenshots opens its dialog, said as every dialog is (user's rule)", async () => {
		const { user, calls } = renderOnMap(
			<SelectionBox />,
			on({ "GET /api/info": map, "POST /api/log": { ok: true } }),
			fm,
		);
		act(() => useAppStore.getState().select(map));
		await screen.findByRole("dialog");
		await user.click(screen.getByRole("button", { name: "Details" }));
		await user.click(screen.getByRole("button", { name: "Details" }));
		await user.click(screen.getByRole("button", { name: "Screenshots" }));
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		await waitFor(() => expect(said()).toEqual([`Details of ${map.title} shown`, `Details of ${map.title} hidden`]));
		// (Screenshots opens its dialog, said where every dialog is: pageChanges)
		expect(useAppStore.getState().sources).toEqual({ at: [map.x, map.y], map: map.id });
	});

	it("Bookmark, Route here and Screenshots act on it; Delete deletes a plain map after asking (user)", async () => {
		const { user, calls } = renderOnMap(
			<SelectionBox />,
			on({ "GET /api/info": map, "POST /api/map-edit": { ok: true } }),
			fm,
		);
		act(() => useAppStore.getState().select(map));
		await user.click(await screen.findByRole("button", { name: "Bookmark" }));
		expect(useAppStore.getState().bookmarkEdit).toMatchObject({ id: null, x: 440, y: 200, name: "Breach" });
		await user.click(screen.getByRole("button", { name: "Screenshots" }));
		expect(useAppStore.getState().sources).toEqual({ at: [440, 200], map: 12 });
		await user.click(screen.getByRole("button", { name: "Delete" }));
		expect(useAppStore.getState().confirm?.text).toMatch(/^Delete map #12\?/);
		act(() => useAppStore.getState().confirm?.onYes());
		await waitFor(() =>
			expect(calls.find((c) => c.path === "/api/map-edit")?.body).toEqual({ x: 440, y: 200, op: "remove", kind: "" }),
		);
		await waitFor(() => expect(useAppStore.getState().selected).toBeNull()); // (it's gone)
	});

	it("a bookmarked map edits its bookmark (with its look) and Delete removes it", async () => {
		const marked = {
			...map,
			bookmark: 0,
			bookmark_of: { id: 0, name: "big boss", group: "Boss", note: "daily", colour: "#ff0000", icon: "" },
		};
		const { user, calls } = renderOnMap(
			<SelectionBox />,
			on({ "GET /api/info": marked, "POST /api/bookmarks/delete": { ok: true } }),
			fm,
		);
		act(() => useAppStore.getState().select(marked));
		await user.click(await screen.findByRole("button", { name: "Edit bookmark" }));
		expect(useAppStore.getState().bookmarkEdit).toEqual({
			id: 0,
			x: 440,
			y: 200,
			name: "big boss",
			group: "Boss",
			note: "daily",
			colour: "#ff0000",
			icon: "",
		});
		// two things to delete: the bookmark or the map, from its list
		await user.click(screen.getByRole("button", { name: "Delete" }));
		await user.click(await screen.findByRole("menuitem", { name: "Remove bookmark" }));
		expect(useAppStore.getState().confirm?.text).toBe('Remove the bookmark "big boss"?');
		act(() => useAppStore.getState().confirm?.onYes());
		await waitFor(() => expect(calls.some((c) => c.path === "/api/bookmarks/delete")).toBe(true));
		expect(useAppStore.getState().selected?.id).toBe(12); // the map stays selected
	});

	it("a connected map named in it is selected and gone to", async () => {
		const { user, calls } = renderOnMap(<SelectionBox />, on({ "GET /api/info": map }), fm);
		act(() => useAppStore.getState().select(map));
		await user.click(await screen.findByRole("button", { name: "Details" }));
		await user.click(screen.getByRole("button", { name: /#13/ }));
		await waitFor(() =>
			expect(calls.some((c) => c.path === "/api/info" && (c.params as { id: number }).id === 13)).toBe(true),
		);
	});

	it("stands over the spot, pointing at it; off the view it hides", async () => {
		renderOnMap(<SelectionBox />, on({ "GET /api/info": map }), fm);
		act(() => useAppStore.getState().select(map));
		const box = await screen.findByRole("dialog");
		expect(box.style.transform).toMatch(/^translate\(/);
		const [lng, lat] = geo.toLngLat(440 + 1e6, 200);
		act(() => fm.map.jumpTo({ center: { lng, lat } } as never));
		expect(box.style.visibility).toBe("hidden");
	});

	it("goes above the spot where it fits, else below; fitting neither, on the roomier side, cut short (app check)", () => {
		// (a map 740 px high, a box 300 px high with 26 px of padding and border; GAP 18, EDGE 8)
		expect(boxPlace(500, 740, 300, 26)).toEqual({ top: 182, cut: null }); // above
		expect(boxPlace(200, 740, 300, 26)).toEqual({ top: 218, cut: null }); // no room above: below
		// details open, 600 px: neither side has room; below has more (522 vs 174), cut to it
		expect(boxPlace(200, 740, 600, 26)).toEqual({ top: 218, cut: 488 });
		// above has more: cut to it, its top at the map's edge
		expect(boxPlace(600, 740, 700, 26)).toEqual({ top: 8, cut: 548 });
	});

	it("a map with no icons still has its separator, under Paths (user)", async () => {
		const plain = { ...map, icons: [] };
		const { container } = renderOnMap(<SelectionBox />, on({ "GET /api/info": plain }), fm);
		act(() => useAppStore.getState().select(plain));
		const box = await screen.findByRole("dialog");
		expect(box.querySelector(".poe-hdr-normal")).not.toBeNull();
		expect(container.querySelectorAll(".poe-sep")).toHaveLength(1);
	});

	it("the gear: the edits (what the map is), as the right-click menu has them (user)", async () => {
		const { user } = renderOnMap(<SelectionBox />, on({ "GET /api/info": map }), fm);
		act(() => useAppStore.getState().select(map));
		await user.click(await screen.findByRole("button", { name: "Edit" }));
		expect(await screen.findByRole("menuitem", { name: "This map is a…" })).toBeInTheDocument();
		expect(screen.queryByRole("menuitem", { name: "Bookmark this…" })).toBeNull(); // (the box has its own)
	});

	it("a bookmarked map: the gear has Edit and Remove bookmark (user: there was no Remove on a clicked map)", async () => {
		const marked = { ...map, bookmark: 0, bookmark_of: { id: 0, name: "big boss", group: "Boss", note: "" } };
		const { user, calls } = renderOnMap(
			<SelectionBox />,
			on({ "GET /api/info": marked, "POST /api/bookmarks/delete": { deleted: [] } }),
			fm,
		);
		act(() => useAppStore.getState().select(marked));
		await user.click(await screen.findByRole("button", { name: "Edit" }));
		expect(await screen.findByRole("menuitem", { name: "Edit bookmark…" })).toBeInTheDocument();
		await user.click(screen.getByRole("menuitem", { name: "Remove bookmark" }));
		act(() => useAppStore.getState().confirm?.onYes());
		await waitFor(() => expect(calls.find((c) => c.path === "/api/bookmarks/delete")?.body).toEqual({ ids: [0] }));
	});

	it("a bookmarked map: its mark in the header's left end, and Delete / Hide bookmark buttons (user)", async () => {
		const marked = {
			...map,
			bookmark: 0,
			bookmark_of: { id: 0, name: "big boss", group: "Boss", note: "", hidden: false },
		};
		const { user, calls } = renderOnMap(
			<SelectionBox />,
			on({ "GET /api/info": marked, "POST /api/bookmarks/toggle": { ok: true }, "POST /api/bookmarks/delete": {} }),
			fm,
		);
		act(() => useAppStore.getState().select(marked));
		const box = await screen.findByRole("dialog");
		expect(box.querySelector(".poe-hdr svg")).not.toBeNull(); // (the bookmark sign in its colour)
		await user.click(screen.getByRole("button", { name: "Hide bookmark" }));
		await waitFor(() => expect(calls.find((c) => c.path === "/api/bookmarks/toggle")?.body).toEqual({ id: 0 }));
		await user.click(screen.getByRole("button", { name: "Delete bookmark" }));
		act(() => useAppStore.getState().confirm?.onYes());
		await waitFor(() => expect(calls.find((c) => c.path === "/api/bookmarks/delete")?.body).toEqual({ ids: [0] }));
	});

	it("a bookmark on no map: the bookmark itself at its spot, its mark, group and note, Edit / Hide (user)", async () => {
		const pin = {
			kind: "bookmark" as const,
			id: 3,
			title: "★ fari",
			name: "fari",
			group: "Fog",
			note: "past the river",
			colour: "#00ff00",
			icon: "",
			hidden: false,
			lines: ["group: Fog", "past the river", "position 440, 200"],
			x: 440,
			y: 200,
		};
		const { user, calls } = renderOnMap(
			<SelectionBox />,
			on({ "GET /api/info": pin, "POST /api/bookmarks/toggle": { ok: true } }),
			fm,
		);
		act(() => useAppStore.getState().select(pin as never));
		const box = await screen.findByRole("dialog", { name: "Selected: ★ fari" });
		expect(box.querySelector(".poe-hdr")).toHaveTextContent("fari");
		expect(box.querySelector(".poe-hdr")).not.toHaveTextContent("★");
		expect(box.querySelector(".poe-hdr svg")).not.toBeNull(); // (its mark)
		expect(box).toHaveTextContent("Group: Fog");
		expect(box).toHaveTextContent("past the river");
		// nothing of a map's (no map there)
		expect(screen.queryByRole("button", { name: /Route here/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /I'm here/ })).toBeNull();
		expect(screen.getByRole("button", { name: /Screenshots/ })).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Edit bookmark" }));
		expect(useAppStore.getState().bookmarkEdit).toMatchObject({ id: 3, name: "fari", group: "Fog" });
		await user.click(screen.getByRole("button", { name: "Hide bookmark" }));
		await waitFor(() => expect(calls.find((c) => c.path === "/api/bookmarks/toggle")?.body).toEqual({ id: 3 }));
		expect(screen.getByRole("button", { name: "Delete" })).toHaveAttribute("title", "Remove bookmark");
	});

	it("while the timelapse is open: no edit in the box (it only shows the atlas: user); hiding a bookmark stays", async () => {
		const marked = {
			...map,
			bookmark: 0,
			bookmark_of: { id: 0, name: "big boss", group: "Boss", note: "", hidden: false },
		};
		renderOnMap(<SelectionBox />, on({ "GET /api/info": marked }), fm);
		act(() => {
			useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
			useAppStore.getState().select(marked);
		});
		await screen.findByRole("dialog");
		expect(screen.queryByRole("button", { name: "Edit" })).toBeNull(); // (the gear: what it is, debug marks)
		// greyed out, still reached by mouse and keyboard: the reason in the tip, and as a note when used (its tip never
		// showed on a disabled button; CodeRabbit)
		// (a route and your position too: user, they'd conflict with the timelapse)
		for (const name of ["Delete", /Edit bookmark/, /Delete bookmark/, /Route here/, /I'm here/]) {
			const b = screen.getByRole("button", { name });
			expect(b).toHaveAttribute("aria-disabled", "true");
			expect(b).toHaveAttribute("title", TIMELAPSE_OPEN);
			expect(b).not.toHaveAttribute("disabled");
		}
		fireEvent.click(screen.getByRole("button", { name: /Route here/ }));
		expect(useAppStore.getState().route).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: /Edit bookmark/ }));
		expect(useAppStore.getState()).toMatchObject({ bookmarkEdit: null, error: TIMELAPSE_OPEN, errorBrief: true });
		expect(screen.getByRole("button", { name: /Hide bookmark/ })).not.toHaveAttribute("aria-disabled"); // (its look)
		expect(screen.getByRole("button", { name: /Screenshots/ })).toBeEnabled();
		act(() => useAppStore.setState({ replay: null }));
	});

	it("a map without a bookmark: no bookmark row, no mark", async () => {
		renderOnMap(<SelectionBox />, on({ "GET /api/info": map }), fm);
		act(() => useAppStore.getState().select(map));
		const box = await screen.findByRole("dialog");
		expect(screen.queryByRole("button", { name: "Delete bookmark" })).toBeNull();
		expect(box.querySelector(".poe-hdr svg")).toBeNull();
	});

	it("an icon: its picture in the header, Icon on map #N, Bookmark and Screenshots, no Route here / I'm here (user)", async () => {
		const icon = {
			kind: "icon" as const,
			id: 4,
			title: "Corruption",
			lines: ["seen in 2 screenshot(s)"],
			x: 440,
			y: 176,
			node: 12,
			icon: "Corruption",
		};
		renderOnMap(<SelectionBox />, on({ "GET /api/info": icon }), fm);
		act(() => useAppStore.getState().select(icon));
		const box = await screen.findByRole("dialog");
		expect(box.querySelector(".poe-hdr-one img")).not.toBeNull(); // (its picture in the header)
		expect(screen.getByRole("button", { name: "Icon on map #12" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Bookmark" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Screenshots" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Route here" })).toBeNull();
		expect(screen.queryByRole("button", { name: "I'm here" })).toBeNull();
	});

	it("a bookmarked icon: Go to map (its map's box edits the bookmark), no bookmark editing on the icon (user)", async () => {
		const icon = {
			kind: "icon" as const,
			id: 4,
			title: "Hideout",
			lines: [],
			x: 440,
			y: 176,
			node: 12,
			icon: "Hideout",
			bookmark: 3,
			bookmark_of: { id: 3, name: "Hideout", group: "Other", note: "" },
		};
		const { user, calls } = renderOnMap(<SelectionBox />, on({ "GET /api/info": icon }), fm);
		act(() => useAppStore.getState().select(icon));
		await screen.findByRole("dialog");
		expect(screen.queryByRole("button", { name: "Edit bookmark" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Delete bookmark" })).toBeNull();
		expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled(); // (nothing of the icon's own to delete)
		await user.click(screen.getByRole("button", { name: "Go to map" }));
		await waitFor(() =>
			expect(calls.some((c) => c.path === "/api/info" && String(c.params?.id ?? "") === "12")).toBe(true),
		);
	});

	it("a path: compact, both its maps named (a click goes there), Screenshots, nothing else (user)", async () => {
		const path = {
			kind: "path" as const,
			id: 5,
			title: "Path: map #12 - map #13",
			lines: ["traced along its dashes"],
			x: 470,
			y: 200,
			ends: [12, 13] as [number, number],
			line: [
				[440, 200],
				[500, 200],
			] as [number, number][],
		};
		const { user, calls } = renderOnMap(<SelectionBox />, on({ "GET /api/info": path }), fm);
		act(() => useAppStore.getState().select(path));
		const box = await screen.findByRole("dialog");
		expect(box.querySelector(".poe-hdr-one svg")).not.toBeNull(); // (the path's mark)
		expect(box.querySelector(".poe-hdr-one")).toHaveTextContent("Path");
		expect(screen.getByRole("button", { name: /map #12/ })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Screenshots" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Bookmark" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Route here" })).toBeNull();
		await user.click(screen.getByRole("button", { name: /map #13/ }));
		await waitFor(() =>
			expect(calls.some((c) => c.path === "/api/info" && String(c.params?.id ?? "") === "13")).toBe(true),
		);
	});

	it("its x closes it", async () => {
		const { user } = renderOnMap(<SelectionBox />, on({ "GET /api/info": map }), fm);
		act(() => useAppStore.getState().select(map));
		await user.click(await screen.findByRole("button", { name: "Close" }));
		expect(useAppStore.getState().selected).toBeNull();
	});

	it("closes when its map is deleted elsewhere (the right-click menu: app check)", async () => {
		renderOnMap(<SelectionBox />, on({ "GET /api/info": { ...map, removed: true } }), fm);
		act(() => useAppStore.getState().select(map));
		await waitFor(() => expect(useAppStore.getState().selected).toBeNull());
	});

	it("deleting a map you added says it goes for good", () => {
		expect(deleteMapText({ ...map, added: true })).toBe("Delete map #12? You added it: it goes for good.");
		expect(deleteMapText(map)).toMatch(/^Delete map #12\? \(Kept in the atlas/);
	});

	it("a map added by hand: its screenshots counted as any map's, none found it (user: Screenshots: 4/7)", async () => {
		const mine = { ...map, added: true, seen: [0, 3] as [number, number] };
		const { user } = renderOnMap(<SelectionBox />, on({ "GET /api/info": mine }), fm);
		act(() => useAppStore.getState().select(mine));
		expect(await screen.findByRole("dialog", { name: "Selected: Map #12" })).toHaveTextContent("Screenshots: 0/3");
		await user.click(screen.getByRole("button", { name: "Details" }));
		expect(screen.getByRole("region", { name: "Details" })).toHaveTextContent(
			"Seen: in 0 of 3 screenshots, added by you",
		);
	});
});
