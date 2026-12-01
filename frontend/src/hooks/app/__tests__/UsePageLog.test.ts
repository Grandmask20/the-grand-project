import { describe, expect, it } from "vitest";
import { pageChanges } from "@/hooks/app/UsePageLog";
import { useAppStore } from "@/store/AppStore";
import { nodeInfo } from "@/test/Fixtures";

describe("pageChanges", () => {
	it("names what changed on the page", () => {
		const before = useAppStore.getState();
		const after = {
			...before,
			tab: "find", // (the page starts on Bookmarks: user)
			mode: { kind: "bookmark" as const },
			selected: nodeInfo,
			error: "no maps inside the lasso",
		};
		// in plain words, no ids (user: the log has to make sense to players)
		expect(pageChanges(after, before)).toEqual([
			"Opened the Find tab",
			"Add bookmark started",
			"Selected Map #12: Breach",
			"Error shown: no maps inside the lasso",
		]);
		expect(pageChanges({ ...before, mode: { kind: "normal" } }, { ...before, mode: { kind: "lasso" } })).toEqual([
			"Biome select ended",
		]);
		// a file or folder picker too (CodeRabbit: opening one wasn't logged)
		const pick = { title: "Open your screenshot folder", folders: true, onPick: () => {} };
		expect(pageChanges({ ...before, filePick: pick }, before)).toEqual(["Open your screenshot folder: dialog opened"]);
		expect(pageChanges(before, before)).toEqual([]);
	});

	it("says what happened to the route (user: Route here left no line)", () => {
		const st = useAppStore.getState();
		const at = (route: typeof st.route) => ({ ...st, route });
		const tracked = { path: [4, 5, 6], message: "2 maps left", at: 0 };
		expect(pageChanges(at(tracked), at(null))).toEqual(["Tracking a route: map #4 to map #6, 2 maps left"]);
		expect(pageChanges(at({ ...tracked, at: 1, message: "1 map left" }), at(tracked))).toEqual([
			"Next map: on map #5, 1 map left",
		]);
		expect(pageChanges(at(null), at(tracked))).toEqual(["Stopped tracking the route"]);
		expect(pageChanges(at({ ...tracked, saved: 3 }), at(null))[0]).toMatch(/^Tracking a saved route/);
		expect(pageChanges(at({ path: [], message: "No reachable map with Breach." }), at(null))).toEqual([
			"Route: No reachable map with Breach.",
		]);
	});

	it("a map mode refused in the timelapse is said, so it is logged", () => {
		useAppStore.setState({ replay: {} as never });
		useAppStore.getState().setMode({ kind: "player" });
		expect(useAppStore.getState()).toMatchObject({ mode: { kind: "normal" }, errorBrief: true });
		expect(useAppStore.getState().error).toMatch(/timelapse only shows the atlas/);
		useAppStore.setState({ replay: null, error: null });
	});

	it("says what the map extras did: box select, the bookmark tour, a saved route lit, the timelapse (user)", () => {
		const st = useAppStore.getState();
		expect(pageChanges({ ...st, boxPicked: [4, 5] }, { ...st, boxPicked: [] })).toEqual(["Box select: 2 maps picked"]);
		expect(pageChanges({ ...st, boxPicked: [4] }, { ...st, boxPicked: [4, 5] })).toEqual(["Box select: 1 map picked"]);
		expect(pageChanges({ ...st, boxPicked: [] }, { ...st, boxPicked: [4, 5] })).toEqual(["Box select: picks let go"]);
		expect(pageChanges({ ...st, boxPicked: [] }, { ...st, boxPicked: [] })).toEqual([]); // (an atlas opened: none)
		const tour = { group: "Bosses", id: null, at: 0, playing: false };
		expect(pageChanges({ ...st, tour }, { ...st, tour: null })).toEqual(['Bookmark tour of "Bosses" started']);
		expect(pageChanges({ ...st, tour: { ...tour, playing: true } }, { ...st, tour })).toEqual([
			"Bookmark tour playing",
		]);
		expect(pageChanges({ ...st, tour: { ...tour, id: 3, at: 1 } }, { ...st, tour })).toEqual([]); // (each stop)
		expect(pageChanges({ ...st, tour: null }, { ...st, tour })).toEqual(["Bookmark tour ended"]);
		expect(pageChanges({ ...st, routeLit: 7 }, { ...st, routeLit: null })).toEqual(["Saved route lit up"]);
		expect(pageChanges({ ...st, routeLit: null }, { ...st, routeLit: 7 })).toEqual(["Saved route no longer lit"]);
		const replay = { plan: {} as never, pos: 0, playing: false, recording: false };
		expect(pageChanges({ ...st, replay }, { ...st, replay: null })).toEqual(["Timelapse opened"]);
		expect(pageChanges({ ...st, replay: { ...replay, pos: 3 } }, { ...st, replay })).toEqual([]); // (playing)
		expect(pageChanges({ ...st, replay: null }, { ...st, replay })).toEqual(["Timelapse closed"]);
	});
});
