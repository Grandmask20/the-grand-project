import { act, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sameAtlas, setAtlasGen } from "@/api/Http";
import { findLine, logOnLeave, logOnPage, openDialogs, pageChanges, usePageLog } from "@/hooks/app/UsePageLog";
import { useAppStore } from "@/store/AppStore";
import { nodeInfo } from "@/test/Fixtures";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

/** The page's Log lines, as the page sends them (usePageLog). */
function Logger() {
	usePageLog();
	return null;
}

afterEach(resetStore);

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
		// played and paused: inputs too (user's rule); the timeline's moves aren't (its step buttons say theirs)
		const playing = { ...replay, playing: true };
		expect(pageChanges({ ...st, replay: playing }, { ...st, replay })).toEqual(["Timelapse playing"]);
		expect(pageChanges({ ...st, replay }, { ...st, replay: playing })).toEqual(["Timelapse paused"]);
		// at its end it stopped by itself, or a jump there stopped it: nobody paused it (it said so: app check)
		const ended = { ...replay, plan: { n_steps: 4 } as never, pos: 4 };
		expect(pageChanges({ ...st, replay: ended }, { ...st, replay: { ...ended, pos: 3.9, playing: true } })).toEqual([
			"Timelapse stopped at its end",
		]);
	});

	it("says every dialog's opening and closing, however it closed (user: closing dialogs should log)", () => {
		const st = useAppStore.getState();
		const edit = { id: 3, x: 0, y: 0, name: "big boss", group: "Boss", note: "" };
		const opens: [Partial<typeof st>, string][] = [
			[{ bookmarkEdit: { ...edit, id: null } }, "Add bookmark"], // (as its title reads: it said "New": app check)
			[{ bookmarkEdit: edit }, 'Edit bookmark "big boss"'],
			[{ groupEdit: { name: "Boss", colour: "", icon: "", plain: false } }, 'Edit group "Boss"'],
			[{ prompt: { title: "New group", label: "", value: "", onOk: () => {} } }, "New group"],
			[
				{ filePick: { title: "Open your screenshot folder", folders: true, onPick: () => {} } as never },
				"Open your screenshot folder",
			],
			[{ sources: { at: [440.4, 199.6], map: 12 } }, "Screenshots of 440, 200"],
			[{ recheckAtlas: "C:\\atlases\\Crawl\\atlas.json" }, 'Re-check "Crawl"'],
			[{ deleteAtlas: "/home/me/atlases/Old one/atlas.json" }, 'Remove or delete "Old one"'],
			[{ keepCopies: true }, "Keep copies of the screenshots"],
		];
		for (const [open, name] of opens) {
			expect(pageChanges({ ...st, ...open }, st)).toEqual([`${name}: dialog opened`]);
			expect(pageChanges(st, { ...st, ...open })).toEqual([`${name}: dialog closed`]);
		}
		// a question asked says what it asks; one dialog in place of another: the one closed, then the one opened
		const confirm = {
			title: "Remove bookmark",
			text: 'Remove the bookmark "big boss"?',
			yes: "Remove",
			onYes: () => {},
		};
		expect(pageChanges({ ...st, confirm }, st)).toEqual(['Asked: Remove the bookmark "big boss"?']);
		expect(pageChanges(st, { ...st, confirm })).toEqual(["Remove bookmark: dialog closed"]);
		const a = { title: "New group", label: "", value: "", onOk: () => {} };
		expect(pageChanges({ ...st, prompt: { ...a, title: "Move bookmarks" } }, { ...st, prompt: a })).toEqual([
			"New group: dialog closed",
			"Move bookmarks: dialog opened",
		]);
		expect(pageChanges({ ...st, prompt: { ...a } }, { ...st, prompt: a })).toEqual([]); // (the same one, still open)
	});

	it("says the side panel's tab and the page of it you picked, in the words their buttons show (app check)", () => {
		const st = useAppStore.getState();
		// (the Atlases tab was "Saved atlases", its first page's name)
		expect(pageChanges({ ...st, tab: "atlases" }, { ...st, tab: "find" })).toEqual(["Opened the Atlases tab"]);
		const onBookmarks = { ...st, tab: "bookmarks" };
		expect(pageChanges({ ...onBookmarks, pages: { bookmarks: "route" } }, onBookmarks)).toEqual([
			"Opened the Route page",
		]);
		expect(
			pageChanges(
				{ ...onBookmarks, pages: { bookmarks: "bookmarks" } },
				{ ...onBookmarks, pages: { bookmarks: "route" } },
			),
		).toEqual(["Opened the Bookmarks page"]);
		expect(pageChanges({ ...st, tab: "view", pages: { view: "3d" } }, { ...st, tab: "view" })).toEqual([
			"Opened the 3D view settings page",
		]);
		// a page of another tab asked for (the old Route tab): both; back on a tab still on its page: the tab alone
		expect(pageChanges({ ...st, tab: "bookmarks", pages: { bookmarks: "route" } }, { ...st, tab: "find" })).toEqual([
			"Opened the Bookmarks tab",
			"Opened the Route page",
		]);
		const kept = { pages: { bookmarks: "route" } };
		expect(pageChanges({ ...st, ...kept, tab: "bookmarks" }, { ...st, ...kept, tab: "find" })).toEqual([
			"Opened the Bookmarks tab",
		]);
	});

	it("says a type opened in Find's list, and folded again (they said nothing: app check)", () => {
		const st = useAppStore.getState();
		const breach = { label: "Breach", icon: "Breach" };
		expect(pageChanges({ ...st, listed: breach }, { ...st, listed: null })).toEqual(['Find: opened "Breach"']);
		// another opened in its place: both, as a dialog in another's place says (it said only the one opened: app check)
		expect(pageChanges({ ...st, listed: { label: "City", icon: null } }, { ...st, listed: breach })).toEqual([
			'Find: folded "Breach"',
			'Find: opened "City"',
		]);
		expect(pageChanges({ ...st, listed: null }, { ...st, listed: breach })).toEqual(['Find: folded "Breach"']);
		expect(pageChanges({ ...st, listed: { ...breach } }, { ...st, listed: breach })).toEqual([]); // (the same one)
	});

	it("Find's line: the search, or that it was cleared (one wording wherever it is said)", () => {
		expect(findLine("  vaal ")).toBe('Find: searched "vaal"');
		expect(findLine(" ")).toBe("Find: search cleared");
	});

	it("every line the page sends goes out after the ones before it, in one queue (one way for all)", async () => {
		const sent: string[][] = [];
		let release: () => void = () => {};
		const app = {
			log: vi.fn((lines: string[]) => {
				sent.push(lines);
				return lines[0] === "first" ? new Promise<void>((r) => (release = r)) : Promise.resolve();
			}),
		};
		logOnPage(app as never, ["first"]);
		logOnPage(app as never, []); // (nothing to say: nothing sent)
		logOnPage(app as never, ["second"]);
		await waitFor(() => expect(sent).toEqual([["first"]])); // (the second waits for the first)
		release();
		await waitFor(() => expect(sent).toEqual([["first"], ["second"]]));
	});

	it("the page left or reloaded with a dialog open says it closed, at once (user: hidden after refresh too)", async () => {
		const { calls, unmount } = renderWithApp(createElement(Logger), { "POST /api/log": { ok: true } });
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		act(() => useAppStore.getState().showSources([10, 20]));
		await waitFor(() => expect(said()).toEqual(["Screenshots of 10, 20: dialog opened"]));
		expect([...openDialogs(useAppStore.getState()).values()]).toEqual(["Screenshots of 10, 20"]);
		act(() => window.dispatchEvent(new Event("pagehide")));
		await waitFor(() =>
			expect(said()).toEqual([
				"Screenshots of 10, 20: dialog opened",
				"Screenshots of 10, 20: dialog closed (page left)",
			]),
		);
		unmount(); // (its listener goes with it)
	});

	it("the page left: the lines still waiting go first, with its last ones, in one request that outlives it (CodeRabbit)", async () => {
		const sent: { lines: string[]; kept?: boolean }[] = [];
		let release: () => void = () => {};
		const app = {
			log: vi.fn((lines: string[], opts?: { keepalive?: boolean }) => {
				sent.push({ lines, kept: opts?.keepalive });
				return lines[0] === "held" ? new Promise<void>((r) => (release = r)) : Promise.resolve();
			}),
		};
		logOnPage(app as never, ["held"]); // (on its way)
		logOnPage(app as never, ["New group: dialog opened"]); // (waiting behind it)
		await waitFor(() => expect(sent).toHaveLength(1));
		logOnLeave(app as never, ["New group: dialog closed (page left)"]);
		// each kept alive past the page: the one on its way isn't cut off, the rest go in their order
		expect(sent).toEqual([
			{ lines: ["held"], kept: true },
			{ lines: ["New group: dialog opened", "New group: dialog closed (page left)"], kept: true },
		]);
		// the page stayed after all (back from the browser's cache): the queue sends none of them again
		release();
		logOnPage(app as never, ["after"]);
		await waitFor(() => expect(sent.at(-1)?.lines).toEqual(["after"]));
		expect(sent).toHaveLength(3);
	});

	it("lines telling of something done in an atlas no longer open are dropped, as waiting ones are (CodeRabbit)", async () => {
		setAtlasGen(1);
		const typedIn = sameAtlas(); // (a value typed, picks made: in atlas 1)
		setAtlasGen(2);
		const sent: string[][] = [];
		const app = {
			log: vi.fn(async (lines: string[]) => {
				sent.push(lines);
			}),
		};
		logOnPage(app as never, ["of atlas 1"], typedIn);
		logOnPage(app as never, ["in atlas 2"]);
		await waitFor(() => expect(sent).toEqual([["in atlas 2"]]));
		setAtlasGen(null);
	});

	it("a line still waiting when another atlas opens is dropped, never written into its log (CodeRabbit)", async () => {
		setAtlasGen(1);
		const sent: string[][] = [];
		let release: () => void = () => {};
		const app = {
			log: vi.fn((lines: string[]) => {
				sent.push(lines);
				return lines[0] === "held" ? new Promise<void>((r) => (release = r)) : Promise.resolve();
			}),
		};
		logOnPage(app as never, ["held"]);
		logOnPage(app as never, ["said in atlas 1"]);
		await waitFor(() => expect(sent).toEqual([["held"]]));
		setAtlasGen(2); // (another atlas opened while it waited)
		logOnPage(app as never, ["said in atlas 2"]);
		release();
		await waitFor(() => expect(sent).toEqual([["held"], ["said in atlas 2"]]));
		setAtlasGen(null);
	});
});
