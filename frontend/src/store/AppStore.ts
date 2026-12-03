import type { Map as MapLibreMap } from "maplibre-gl";
import { create } from "zustand";
import { useShallow } from "zustand/shallow";
import { isStale } from "@/api/Http";
import type { Ghost } from "@/domain/adding/Ghost";
import type { SavedRoute } from "@/domain/bookmarks/Bookmarks";
import type { ResultRow } from "@/domain/find/SearchResult";
import type { SourcesSpot } from "@/domain/find/Sources";
import type { ItemInfo } from "@/domain/map/ItemInfo";
import type { ReplayPlan } from "@/domain/replay/ReplayPlan";
import type { Point } from "@/logic/Geo";
import { TOUR_SECS } from "@/logic/TourLook";

/** What a click on the map does. */
/** The tabs that became pages of another (user's side panel: Find, View, Bookmarks, Atlases, Log): id -> [tab, page].
 * The app still asks for "auto" (screenshots waiting for a place) and the page's own code for the others. */
export const PAGE_OF: Record<string, [string, string]> = {
	auto: ["atlases", "auto"],
	route: ["bookmarks", "route"],
	debug: ["log", "debug"],
	experimental: ["log", "experimental"],
};

/** The side panel's tabs and their pages as their buttons read: the panel shows these words and the Log tab names them
 * the same way (it had its own copy, and called the Atlases tab "Saved atlases": app check). */
export const TAB_NAMES: Record<string, string> = {
	find: "Find",
	view: "View",
	bookmarks: "Bookmarks",
	atlases: "Atlases",
	log: "Log",
};
export const PAGE_NAMES: Record<string, string> = {
	bookmarks: "Bookmarks",
	route: "Route",
	atlases: "Saved atlases",
	auto: "Auto-add",
	log: "Log",
	debug: "Debug",
	experimental: "Experimental",
	"2d": "Map settings",
	"3d": "3D view settings",
};

export type MapMode =
	| { kind: "normal" }
	| { kind: "lasso" }
	| { kind: "bookmark" }
	| { kind: "player" }
	| { kind: "ghost"; ghost: Ghost; centre: Point }
	| { kind: "debug-link"; from: number; note: string }
	// Route (top bar): the first map picked, then the last
	| { kind: "route"; from: number | null }
	// Adjust route on a saved route (Bookmarks, right-click): a map clicked goes on it, a map right-clicked comes off
	| { kind: "route-edit"; id: number };

export type FilePick = {
	title: string;
	folders: boolean; // pick a folder (else files)
	multiple?: boolean;
	save?: string; // a file name to save as (new atlas): the folder is picked, the name typed
	start?: string;
	onPick: (paths: string[]) => void;
};

export type Prompt = {
	title: string;
	label: string;
	value: string;
	options?: string[];
	/** Pick one of these (a dropdown) instead of typing. */
	choices?: string[];
	onOk: (value: string) => void;
};

export type Confirm = {
	title: string;
	text: string;
	yes: string;
	danger?: boolean;
	onYes: () => void;
};

export type BookmarkEdit = {
	id: number | null;
	x: number;
	y: number;
	name: string;
	group: string;
	note: string;
	/** Saving a route (Save route): it goes in as a route bookmark. */
	route?: SavedRoute;
	/** Its own look as it is now ("": none); unknown (left out), the edit keeps it. */
	colour?: string;
	icon?: string;
	plain?: boolean;
};

/** A bookmark group being renamed or given a look (its pen in Bookmarks). */
export type GroupEdit = {
	name: string;
	colour: string;
	icon: string;
	plain: boolean;
	onRenamed?: (to: string) => void;
};

export type Camera = { x: number; y: number; px: number; bearing: number; pitch: number };

export interface ReplayUi {
	plan: ReplayPlan;
	pos: number;
	playing: boolean;
	recording: boolean;
}

/** What is said of an edit refused while the timelapse is open (it only shows the atlas: user): the app's own words
 * (TIMELAPSE_VIEW_ONLY, test_app_timelapse_view checks they stay the same), so a refusal reads alike whether the page
 * or the app makes it (they said it two ways). */
export const TIMELAPSE_OPEN = "the timelapse only shows the atlas: close it to change the atlas";

/** Why an atlas edit can't start on the page now, else null: the timelapse in view, as the app's edit_refused() says.
 * The one check every edit the page offers asks (user's rule: one way; the box, the menu, the map modes and box select
 * each checked it themselves). */
export function editsRefused(st: Pick<AppStoreState, "replay">): string | null {
	return st.replay ? TIMELAPSE_OPEN : null;
}

/** editsRefused for a part of the page (drawn again when it changes). */
export function useEditsRefused(): string | null {
	return useAppStore(editsRefused);
}

/** While the timelapse is open the map hides what isn't part of how the atlas was made: bookmarks, saved routes, the
 * route tracked and your position (user: bookmarks showed from the start; a route and I'm here too, "just visually
 * toggled off", never cleared). The one check every such part of the map asks. */
export function hiddenInTimelapse(st: Pick<AppStoreState, "replay">): boolean {
	return st.replay !== null;
}

/** The props of a control that starts an edit while editsRefused says no (none while edits can run): it stays where
 * the mouse and the keyboard reach it, greyed out (aria-disabled: `disabled` took it out of reach of both, so its tip
 * with the reason never showed: CodeRabbit), its tip is the reason, and using it says the reason as a brief note, as a
 * refused map mode does (user's rule: one way). Spread after the control's own title and onClick. */
export function refusedControl(why: string | null): { "aria-disabled"?: true; title?: string; onClick?: () => void } {
	return why ? { "aria-disabled": true, title: why, onClick: () => useAppStore.getState().showError(why, true) } : {};
}

/** How the camera flies to a spot (flyTo). */
export type FlyOptions = { clearTop?: number; tag?: string };

/** A bookmark group's tour: the bookmark shown (`id`; null: the one at `at`, where a tour starts), where it is in the
 * group's list (`at`: the stop in its place is shown when it is taken out of the group, not the first again), and
 * whether it goes on by itself (`playing`). The bookmark is kept, not its place: one added or taken out before it moved
 * the tour to another (self review). */
export type Tour = { group: string; id: number | null; at: number; playing: boolean };

export interface AppStoreState {
	map: MapLibreMap | null;
	setMap: (map: MapLibreMap | null) => void;
	camera: Camera | null;
	setCamera: (c: Camera | null) => void;
	tab: string;
	/** Open a tab, or a page of one by its own id ("auto", "route", "debug": they were tabs of their own). */
	setTab: (tab: string) => void;
	/** The page each tab with pages shows (Atlases: atlases / auto; Bookmarks: bookmarks / route; Log: log / debug). */
	pages: Record<string, string>;
	setPage: (tab: string, page: string) => void;
	/** The View tab's sections open ("2d:Paths", "3d:Icons"...): none at first (user: all view settings folded on
	 * first open), then as you left them while the app is open. */
	viewOpen: string[];
	toggleViewSection: (key: string) => void;
	/** Layers shown because you changed one of their View settings (cleared when you leave the tab). */
	/** The layers shown because a View setting of theirs is in use (RevealWhileUsed), and notices (VIEW_NOTICE). */
	editing: string[];
	/** A layer's setting is in use: it shows until the returned release (user: only while a slider is held or a
	 * dropdown open; no timer). */
	hold: (layer: string) => () => void;
	selected: ItemInfo | null;
	select: (info: ItemInfo | null) => void;
	/** The saved route lit up on the map (its bookmark id): clicked in Bookmarks, or being changed (user: it didn't
	 * light up as a bookmark does). Selecting anything else puts it out. */
	routeLit: number | null;
	lightRoute: (id: number | null) => void;
	/** The bookmarks there are now: a saved route deleted ends what was going on with it (tracking it, lit up,
	 * adjusting it). */
	bookmarksAre: (ids: Set<number>) => void;
	/** Select what a click loads, unless something else was selected (or clicked) meanwhile (CodeRabbit). Resolves true
	 * when this load was selected (go to map flies only then: useGoToMap). */
	selectLoaded: (load: Promise<ItemInfo>) => Promise<boolean>;
	results: ResultRow[];
	resultsTitle: string;
	setResults: (rows: ResultRow[], title: string) => void;
	/** Find: the search box's text, the search made from it, and a type listed from the type list. */
	findText: string;
	setFindText: (t: string) => void;
	query: string;
	/** Search: a new search takes the rings of the one before off the map (user: different finds piled up). */
	setQuery: (q: string) => void;
	listed: { label: string; icon: string | null } | null;
	/** List a type's items (its icon lit up on the map), in place of a search. */
	listType: (label: string, icon: string | null) => void;
	/** Empty Find: the box, the results and every ring it put on the map (the x button, Esc in the box or on the map). */
	clearFind: () => void;
	highlight: string | null;
	setHighlight: (type: string | null) => void;
	/** The maps a shift-drag box picked (BoxSelect): ringed, with a bar to bookmark them all. None picked while the
	 * timelapse is open; picking ends a bookmark tour (its panel and the bar share the map's bottom: the newest stays). */
	boxPicked: number[];
	setBoxPicked: (ids: number[]) => void;
	mode: MapMode;
	/** A map mode starts or ends; none starts while the timelapse is open (user: Route, then the timelapse, and a
	 * click in it took a map). */
	setMode: (mode: MapMode) => void;
	/** Biome select's menu is up (its note would still say to draw). */
	lassoAsked: boolean;
	/** A spot to show, at least `px` screen px per atlas unit; clearTop: the window's y above which it would be hidden
	 * (a box over the map's top); tag: what the flight's own events carry (flyTag), so who asked can follow it. */
	fly: ({ x: number; y: number; px?: number; n: number } & FlyOptions) | null;
	flyTo: (x: number, y: number, px?: number, options?: FlyOptions) => void;
	/** A bookmark group's tour (BookmarkTour): the camera flying from one bookmark to the next. */
	tour: Tour | null;
	setTour: (tour: Tour | null) => void;
	/** A group's tour from its first bookmark, not playing; the maps picked by box select go (their bar and the tour's
	 * panel share the map's bottom). The timelapse closes for it too: useStartTour (the app is told). */
	startTour: (group: string) => void;
	/** s between the tour's maps while it plays (typed in the tour's panel; the page's own, kept while the page is open). */
	tourSecs: number;
	setTourSecs: (secs: number) => void;
	fitAtlas: number;
	requestFit: () => void;
	/** Fit an area of the atlas in the view (a saved route: its whole line, with room round it). */
	fitTo: { box: [number, number, number, number]; n: number } | null;
	fitArea: (box: [number, number, number, number]) => void;
	goto: Point | null;
	setGoto: (p: Point | null) => void;
	/** The route shown; `at` while tracking it (Track now): the place in it of the map you are on. */
	route: RouteShown | null;
	setRoute: (r: RouteShown | null) => void;
	/** Route (top bar) while its maps are picked: the first map, then the route found, until Track now / Save route /
	 * Cancel. Apart from `route`, so a route tracked meanwhile stays (user: the first click replaced it, Esc threw
	 * it away). */
	routeDraft: number[] | null;
	setRouteDraft: (path: number[] | null) => void;
	replay: ReplayUi | null;
	setReplay: (r: ReplayUi | null) => void;
	patchReplay: (r: Partial<ReplayUi>) => void;
	filePick: FilePick | null;
	pickFiles: (p: FilePick | null) => void;
	prompt: Prompt | null;
	ask: (p: Prompt | null) => void;
	confirm: Confirm | null;
	askConfirm: (c: Confirm | null) => void;
	bookmarkEdit: BookmarkEdit | null;
	editBookmark: (b: BookmarkEdit | null) => void;
	groupEdit: GroupEdit | null;
	editGroup: (g: GroupEdit | null) => void;
	/** The Screenshots window: its spot, and the map there (its own screenshots split: shown clearly, the rest). */
	sources: SourcesSpot | null;
	showSources: (at: Point | null, map?: number | null) => void;
	deleteAtlas: string | null;
	askDeleteAtlas: (json: string | null) => void;
	/** The atlas (its .json file) the Re-check prompt asks about. */
	recheckAtlas: string | null;
	askRecheck: (json: string | null) => void;
	/** The "Keep copies" prompt is open (about the open atlas: closed when another opens). */
	keepCopies: boolean;
	askKeep: (open: boolean) => void;
	error: string | null;
	/** The error is a brief note about the last click (no maps inside a lasso): it closes on the next click. */
	errorBrief: boolean;
	showError: (e: unknown, brief?: boolean) => void;
	frameLog: boolean;
	setFrameLog: (on: boolean) => void;
	/** Forget what belonged to the atlas open before (another atlas was opened, made or closed). */
	resetAtlas: () => void;
}

/** The route on the map. While it is tracked (Track now, Start tracking now): `at`, the place in it of the map you are
 * on (its own marker: tracking leaves your position as it is, user: deleting a tracked route left a stray "I'm
 * here"), and `saved`, the saved route's bookmark when it is one (deleting it ends the tracking). */
export type RouteShown = { path: number[]; message: string; at?: number; saved?: number };

/** The View settings in use, per layer (AppStoreState.hold). */
const holds = new Map<string, number>();
let holdEra = 0;
/** Let go of every View setting held (another atlas; a test's end: the registry is outside the store). */
export function releaseHolds(): void {
	useAppStore.setState(letGoAll());
}

function letGoAll(): { editing: string[] } {
	holds.clear();
	holdEra++;
	return { editing: [] };
}

/** Counts selections: a click's answer that comes back after a newer selection is dropped. */
let selectSeq = 0;

export const useAppStore = create<AppStoreState>()((set) => ({
	map: null,
	setMap: (map) => set({ map }),
	camera: null,
	setCamera: (camera) => set({ camera }),
	// the Bookmarks tab first (user: "starting on the bookmarks tab is good")
	tab: "bookmarks",
	// leaving the Bookmarks tab ends "Add bookmark" (user: it stayed on, and a later click on the map added one)
	setTab: (asked) =>
		set((st) => {
			const [tab, page] = PAGE_OF[asked] ?? [asked, null];
			return {
				tab,
				// leaving the View tab: the layers its settings showed go back to their switches
				...(tab !== st.tab && st.editing.length ? letGoAll() : {}),
				...(page ? { pages: { ...st.pages, [tab]: page } } : {}),
				...((st.mode.kind === "bookmark" || st.mode.kind === "route-edit") && tab !== "bookmarks"
					? { mode: { kind: "normal" } as MapMode }
					: {}),
			};
		}),
	pages: {},
	setPage: (tab, page) => set((st) => ({ pages: { ...st.pages, [tab]: page } })),
	viewOpen: [],
	toggleViewSection: (key) =>
		set((st) => ({
			viewOpen: st.viewOpen.includes(key) ? st.viewOpen.filter((k) => k !== key) : [...st.viewOpen, key],
		})),
	editing: [],
	hold: (layer) => {
		const era = holdEra;
		holds.set(layer, (holds.get(layer) ?? 0) + 1);
		set({ editing: [...holds.keys()] });
		let done = false;
		return () => {
			if (done || era !== holdEra) return; // (let go twice, or all let go meanwhile: the tab changed)
			done = true;
			const n = (holds.get(layer) ?? 1) - 1;
			if (n > 0) holds.set(layer, n);
			else holds.delete(layer);
			useAppStore.setState({ editing: [...holds.keys()] });
		};
	},
	selected: null,
	select: (selected) => {
		selectSeq++;
		set({ selected, routeLit: null });
	},
	selectLoaded: async (load) => {
		const mine = ++selectSeq;
		const info = await load;
		if (mine !== selectSeq) return false;
		set({ selected: info, routeLit: null });
		return true;
	},
	routeLit: null,
	bookmarksAre: (ids) =>
		set((st) => ({
			...(st.route?.saved !== undefined && !ids.has(st.route.saved) ? { route: null } : {}),
			...(st.routeLit !== null && !ids.has(st.routeLit) ? { routeLit: null } : {}),
			...(st.mode.kind === "route-edit" && !ids.has(st.mode.id) ? { mode: { kind: "normal" } as MapMode } : {}),
		})),
	// another route lit up while one is adjusted: the adjusting ends (it stayed on the first: review)
	lightRoute: (routeLit) => {
		selectSeq++;
		set((st) => ({
			routeLit,
			...(routeLit !== null ? { selected: null } : {}),
			...(st.mode.kind === "route-edit" && st.mode.id !== routeLit ? { mode: { kind: "normal" } as MapMode } : {}),
		}));
	},
	results: [],
	resultsTitle: "",
	setResults: (results, resultsTitle) => set({ results, resultsTitle }),
	findText: "",
	setFindText: (findText) => set({ findText }),
	query: "",
	setQuery: (query) => set(query.trim() ? { query, highlight: null, goto: null } : { query }),
	listed: null,
	// (the results before go at once: they showed under the type opened until its own came)
	listType: (label, icon) =>
		set({
			findText: "",
			query: "",
			listed: { label, icon },
			highlight: icon,
			goto: null,
			results: [],
			resultsTitle: "",
		}),
	clearFind: () =>
		set({ findText: "", query: "", listed: null, highlight: null, goto: null, results: [], resultsTitle: "" }),
	highlight: null,
	setHighlight: (highlight) => set({ highlight }),
	boxPicked: [],
	setBoxPicked: (boxPicked) =>
		set((st) => (boxPicked.length ? (editsRefused(st) ? {} : { boxPicked, tour: null }) : { boxPicked })),
	mode: { kind: "normal" },
	// refused while the timelapse is open, and said so (user: it was dropped without a word, not even in the log)
	// planning a route lets a saved route lit up go: both have the route planner's look, and the two showed alike
	// (self review of the map extras: which was which?), as tracking one lets it go
	setMode: (mode) =>
		set((st) => {
			const why = mode.kind !== "normal" ? editsRefused(st) : null;
			return why
				? { error: why, errorBrief: true }
				: { mode, ...(mode.kind === "route" && st.mode.kind !== "route" ? { routeLit: null } : {}) };
		}),
	lassoAsked: false,
	fly: null,
	flyTo: (x, y, px, options) => set((s) => ({ fly: { x, y, px, ...options, n: (s.fly?.n ?? 0) + 1 } })),
	tour: null,
	setTour: (tour) => set({ tour }),
	startTour: (group) => set({ tour: { group, id: null, at: 0, playing: false }, boxPicked: [] }),
	tourSecs: TOUR_SECS,
	setTourSecs: (tourSecs) => set({ tourSecs }),
	fitAtlas: 0,
	requestFit: () => set((s) => ({ fitAtlas: s.fitAtlas + 1 })),
	fitTo: null,
	fitArea: (box) => set((s) => ({ fitTo: { box, n: (s.fitTo?.n ?? 0) + 1 } })),
	goto: null,
	setGoto: (goto) => set({ goto }),
	route: null,
	// tracking another route while adjusting one ends the adjusting (map clicks went on changing it: CodeRabbit)
	// tracking a route puts out a saved route lit up: they look alike, the route tracked is the one shown (as planning
	// one does: setMode)
	setRoute: (route) =>
		set((st) => ({
			route,
			...(route?.at !== undefined ? { routeLit: null } : {}),
			...(st.mode.kind === "route-edit" && route?.at !== undefined && route.saved !== st.mode.id
				? { mode: { kind: "normal" } as MapMode }
				: {}),
		})),
	routeDraft: null,
	setRouteDraft: (routeDraft) => set({ routeDraft }),
	replay: null,
	// opening the timelapse ends a map mode, Route's picked maps, box select's picks and a bookmark tour: it takes the
	// map and the camera (user; the tour kept flying through the replay: CodeRabbit)
	setReplay: (replay) =>
		set((st) => ({
			replay,
			...(replay && !st.replay
				? { mode: { kind: "normal" } as MapMode, routeDraft: null, boxPicked: [], tour: null }
				: {}),
		})),
	patchReplay: (r) => set((s) => (s.replay ? { replay: { ...s.replay, ...r } } : {})),
	filePick: null,
	pickFiles: (filePick) => set({ filePick }),
	prompt: null,
	ask: (prompt) => set({ prompt }),
	confirm: null,
	askConfirm: (confirm) => set({ confirm }),
	bookmarkEdit: null,
	editBookmark: (bookmarkEdit) => set({ bookmarkEdit }),
	groupEdit: null,
	editGroup: (groupEdit) => set({ groupEdit }),
	sources: null,
	showSources: (at, map = null) => set({ sources: at ? { at, map } : null }),
	deleteAtlas: null,
	askDeleteAtlas: (deleteAtlas) => set({ deleteAtlas }),
	recheckAtlas: null,
	askRecheck: (recheckAtlas) => set({ recheckAtlas }),
	keepCopies: false,
	askKeep: (keepCopies) => set({ keepCopies }),
	error: null,
	errorBrief: false,
	// an answer for the atlas open before isn't an error: the page just draws the new one
	showError: (e, brief = false) => {
		if (isStale(e)) return;
		set({ error: e == null ? null : e instanceof Error ? e.message : String(e), errorBrief: e != null && brief });
	},
	frameLog: false,
	setFrameLog: (frameLog) => set({ frameLog }),
	// the selection, search, highlight, route, replay, a placement or lasso waiting for a click, dialogs about one of
	// its items and the camera all belonged to the atlas open before (user: they showed or acted on the new one; the
	// new map opened at the old atlas's spot). Kept: the tab, the file picker and the atlas dialogs (not one atlas's).
	resetAtlas: () => {
		selectSeq++; // a click's selection still loading belongs to the atlas before (CodeRabbit)
		set({
			...letGoAll(), // (View settings held belonged to the map before: review)
			camera: null,
			selected: null,
			routeLit: null,
			results: [],
			resultsTitle: "",
			query: "",
			findText: "",
			listed: null,
			highlight: null,
			mode: { kind: "normal" },
			fly: null,
			fitTo: null,
			goto: null,
			route: null,
			routeDraft: null,
			replay: null,
			prompt: null,
			confirm: null,
			keepCopies: false, // (its numbers were the atlas before's)
			bookmarkEdit: null,
			groupEdit: null,
			sources: null,
			recheckAtlas: null, // (asked about the atlas open before: another one opened meanwhile, self review)
			boxPicked: [], // (the atlas before's map numbers: Bookmark all took the new atlas's maps of those numbers)
			tour: null, // (the atlas before's bookmark group)
		});
	},
}));

/** Stands for "a replay is open" in useAppStoreCalm (its contents left out). */
const REPLAY_OPEN = {} as ReplayUi;

/**
 * The whole store for components that read many of its parts, without the replay's position: the replay moves it
 * every frame, and every such component drew again each frame while playing (the page fell seconds behind and a
 * pause came late: user). `replay` here only says whether one is open.
 */
export function useAppStoreCalm(): AppStoreState {
	return useAppStore(useShallow((st) => ({ ...st, replay: st.replay ? REPLAY_OPEN : null })));
}
