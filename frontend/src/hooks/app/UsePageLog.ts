import { useEffect, useRef } from "react";
import type { AppClient } from "@/api/AppClient";
import { sameAtlas } from "@/api/Http";
import { useAppClient } from "@/hooks/app/UseAppClient";
import type { MapMode, Tour } from "@/store/AppStore";
import { type AppStoreState, useAppStore } from "@/store/AppStore";

// the side panel's tabs as you see them
const TABS: Record<string, string> = {
	find: "Find",
	view: "View",
	auto: "Auto-add",
	bookmarks: "Bookmarks",
	atlases: "Saved atlases",
	route: "Route",
	log: "Log",
	debug: "Debug",
};

// a map mode starting, in plain words (its end says "... ended")
const MODES: Record<MapMode["kind"], string> = {
	normal: "",
	lasso: "Biome select",
	bookmark: "Add bookmark",
	player: "I'm here (click your map)",
	ghost: "Placing a screenshot by hand",
	"debug-link": "Debug: missing path (click the second map)",
	route: "Route (click two maps)",
	"route-edit": "Adjust route",
};

/** What you did on the page between two store states, as log lines anyone can read ("Opened the Bookmarks tab",
 * "Biome select started", "Selected Map #12: Breach"): no ids or app names (user: the log has to make sense to
 * players, not only to developers). */
export function pageChanges(s: AppStoreState, before: AppStoreState): string[] {
	const out: string[] = [];
	if (s.tab !== before.tab) out.push(`Opened the ${TABS[s.tab] ?? s.tab} tab`);
	if (s.mode.kind !== before.mode.kind) {
		if (before.mode.kind !== "normal") out.push(`${MODES[before.mode.kind]} ended`);
		if (s.mode.kind !== "normal") out.push(`${MODES[s.mode.kind]} started`);
	}
	const sel = s.selected;
	const was = before.selected;
	if (sel?.kind !== was?.kind || sel?.id !== was?.id) out.push(sel ? `Selected ${sel.title}` : "Selection cleared");
	out.push(...dialogChanges(s, before));
	out.push(...routeChanges(s.route, before.route));
	// the map extras too (they left no line: user's rule, every change in the log, one way for all)
	out.push(...boxChanges(s.boxPicked, before.boxPicked));
	out.push(...tourChanges(s.tour, before.tour));
	if (s.routeLit !== before.routeLit)
		out.push(s.routeLit !== null ? "Saved route lit up" : "Saved route no longer lit");
	// a type opened in Find's list, or folded (it said nothing: app check); a search is said by its box
	if (s.listed?.label !== before.listed?.label)
		out.push(s.listed ? `Find: opened "${s.listed.label}"` : `Find: folded "${before.listed?.label}"`);
	if (!!s.replay !== !!before.replay) out.push(s.replay ? "Timelapse opened" : "Timelapse closed");
	else if (s.replay && before.replay && s.replay.playing !== before.replay.playing)
		// (at its end it stopped by itself, or a jump there stopped it: "paused" said someone paused it: app check)
		out.push(
			s.replay.playing
				? "Timelapse playing"
				: s.replay.pos >= s.replay.plan.n_steps
					? "Timelapse stopped at its end"
					: "Timelapse paused",
		);
	if (s.error && s.error !== before.error) out.push(`Error shown: ${s.error}`);
	return out;
}

/** The dialogs the page holds that are open, each by what the log calls it (as its title reads). The one place every
 * dialog's opening and closing is said, however it closed: its buttons, Esc, a click outside, another atlas opened,
 * the page left (user: "closing dialogs should log yes, whether they were closed manually, esc closed, hidden after
 * refresh whatever"). The app's own questions say their answers themselves. */
export function openDialogs(s: AppStoreState): Map<string, string> {
	const open = new Map<string, string>();
	const b = s.bookmarkEdit;
	if (b) open.set("bookmark", b.route ? "Save route" : b.id === null ? "New bookmark" : `Edit bookmark "${b.name}"`);
	if (s.groupEdit) open.set("group", `Edit group "${s.groupEdit.name}"`);
	if (s.prompt) open.set("prompt", s.prompt.title);
	if (s.filePick) open.set("files", s.filePick.title);
	if (s.confirm) open.set("confirm", s.confirm.title);
	if (s.sources) open.set("sources", `Screenshots of ${s.sources[0].toFixed(0)}, ${s.sources[1].toFixed(0)}`);
	if (s.recheckAtlas) open.set("recheck", `Re-check "${atlasName(s.recheckAtlas)}"`);
	if (s.deleteAtlas) open.set("delete", `Remove or delete "${atlasName(s.deleteAtlas)}"`);
	if (s.keepCopies) open.set("keep", "Keep copies of the screenshots");
	return open;
}

/** A saved atlas by its folder's name (the name it gets unless renamed), from its atlas file's path. */
function atlasName(json: string): string {
	const parts = json.split(/[\\/]/).filter(Boolean);
	return parts.at(-2) ?? parts.at(-1) ?? json;
}

/** The dialogs that closed and opened between two store states (a question asked says what it asks). */
function dialogChanges(s: AppStoreState, before: AppStoreState): string[] {
	const now = openDialogs(s);
	const was = openDialogs(before);
	const out: string[] = [];
	for (const [k, name] of was) if (now.get(k) !== name) out.push(`${name}: dialog closed`);
	for (const [k, name] of now)
		if (was.get(k) !== name)
			out.push(k === "confirm" && s.confirm ? `Asked: ${s.confirm.text}` : `${name}: dialog opened`);
	return out;
}

/** Box select's picks in words: how many are picked, or that they were let go. */
function boxChanges(now: number[], was: number[]): string[] {
	if (now === was) return [];
	if (!now.length) return was.length ? ["Box select: picks let go"] : [];
	return [`Box select: ${now.length} map${now.length === 1 ? "" : "s"} picked`];
}

/** The bookmark tour in words: started on a group, playing or paused, ended (each stop it moves on to: no line). */
function tourChanges(now: Tour | null, was: Tour | null): string[] {
	if (now === was) return [];
	if (!now) return was ? ["Bookmark tour ended"] : [];
	if (!was || was.group !== now.group) return [`Bookmark tour of "${now.group}" started`];
	if (was.playing !== now.playing) return [now.playing ? "Bookmark tour playing" : "Bookmark tour paused"];
	return [];
}

/** A route's changes in words (user: Route here left no line in the log): tracked, on to the next map, stopped, or
 * why there is none. */
function routeChanges(r: AppStoreState["route"], was: AppStoreState["route"]): string[] {
	if (r === was) return [];
	if (!r) return was?.at !== undefined ? ["Stopped tracking the route"] : [];
	if (r.at === undefined) return r.message ? [`Route: ${r.message}`] : [];
	const same = was && was.path.length === r.path.length && was.path.every((m, i) => m === r.path[i]);
	if (same && was.at !== r.at) return [`Next map: on map #${r.path[r.at]}, ${r.message}`];
	if (same) return [];
	const what = r.saved !== undefined ? "a saved route" : "a route";
	return [`Tracking ${what}: map #${r.path[0]} to map #${r.path[r.path.length - 1]}, ${r.message}`];
}

/** Find's line for a search: the search, once its box loses the focus (user: not while typing), or that it was
 * cleared (its x, Esc, the map's Esc). One wording wherever it is said. */
export function findLine(search: string): string {
	const q = search.trim();
	return q ? `Find: searched "${q}"` : "Find: search cleared";
}

/** A box whose typed value is said in the Log tab once it loses the focus, if it changed while it had it (user: Find's
 * search "logs once unfocused instead of in progress"): the one way for every typed box (Find's search, the tour's
 * time between maps, which said nothing: app check). `said(now)`: the value was said another way meanwhile (a clear
 * says so at once), so the blur after it says nothing more. */
export function useSaidOnBlur<T>(value: T, line: (v: T) => string, same: (a: T, b: T) => boolean = Object.is) {
	const app = useAppClient();
	const atFocus = useRef<{ v: T } | null>(null);
	return {
		onFocus: () => {
			atFocus.current = { v: value };
		},
		onBlur: () => {
			const was = atFocus.current;
			atFocus.current = null;
			if (was && !same(was.v, value)) logOnPage(app, [line(value)]);
		},
		said: (now: T) => {
			if (atFocus.current) atFocus.current = { v: now };
		},
	};
}

// one request after another for every line the page sends: sent side by side, two could be logged the wrong way round
let queue: Promise<unknown> = Promise.resolve();

/** Send lines to the Log tab, after those sent before (a log line never bothers you with an error). The one way the
 * page logs: what the store says (usePageLog) and what a control does that the store doesn't hold (a menu's choice,
 * a panel shown), in one order (user's rule: every change made through an input has its line). */
export function logOnPage(app: AppClient, lines: string[]): void {
	if (!lines.length) return;
	// sent only while the atlas it was said in is still open, checked in the same step as the send (the request then
	// carries that atlas, and the app refuses it once another is open); dropped otherwise, never written into the next
	// atlas's log (it waited in the queue and went out with the atlas of then: CodeRabbit)
	const same = sameAtlas();
	queue = queue.then(() => (same() ? app.log(lines) : undefined)).catch(() => {});
}

/** Tell the app what you do on the page, for the Log tab and the log file (user: "every user made change should be
 * listed"). Sent at once, so the lines keep their order with the app's own (a biome drawn after its selection). */
export function usePageLog() {
	const app = useAppClient();
	useEffect(() => useAppStore.subscribe((s, before) => logOnPage(app, pageChanges(s, before))), [app]);
	// the page left or reloaded with a dialog open: its closing said too (user: "hidden after refresh"), sent at once
	// and kept alive past the page (the queue's turn would never come)
	useEffect(() => {
		const left = () => {
			const lines = [...openDialogs(useAppStore.getState()).values()].map((n) => `${n}: dialog closed (page left)`);
			if (lines.length) app.log(lines, { keepalive: true }).catch(() => {});
		};
		window.addEventListener("pagehide", left);
		return () => window.removeEventListener("pagehide", left);
	}, [app]);
}
