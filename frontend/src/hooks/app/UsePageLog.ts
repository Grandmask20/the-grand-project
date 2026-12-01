import { useEffect } from "react";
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
	if (s.bookmarkEdit && !before.bookmarkEdit)
		out.push(s.bookmarkEdit.id === null ? "New bookmark: dialog opened" : `Editing bookmark "${s.bookmarkEdit.name}"`);
	if (s.prompt && !before.prompt) out.push(`${s.prompt.title}: dialog opened`);
	if (s.filePick && !before.filePick) out.push(`${s.filePick.title}: dialog opened`);
	if (s.confirm && !before.confirm) out.push(`Asked: ${s.confirm.text}`);
	out.push(...routeChanges(s.route, before.route));
	// the map extras too (they left no line: user's rule, every change in the log, one way for all)
	out.push(...boxChanges(s.boxPicked, before.boxPicked));
	out.push(...tourChanges(s.tour, before.tour));
	if (s.routeLit !== before.routeLit)
		out.push(s.routeLit !== null ? "Saved route lit up" : "Saved route no longer lit");
	if (!!s.replay !== !!before.replay) out.push(s.replay ? "Timelapse opened" : "Timelapse closed");
	if (s.error && s.error !== before.error) out.push(`Error shown: ${s.error}`);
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

/** Tell the app what you do on the page, for the Log tab and the log file (user: "every user made change should be
 * listed"). Sent at once, so the lines keep their order with the app's own (a biome drawn after its selection). */
export function usePageLog() {
	const app = useAppClient();
	useEffect(() => {
		// one request after another: sent side by side, two could be logged the wrong way round
		let queue: Promise<unknown> = Promise.resolve();
		return useAppStore.subscribe((s, before) => {
			const lines = pageChanges(s, before);
			if (!lines.length) return;
			queue = queue.then(() => app.log(lines)).catch(() => {}); // (a log line never bothers you with an error)
		});
	}, [app]);
}
