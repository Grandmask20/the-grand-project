import { sameAtlas } from "@/api/Http";

let last: Promise<unknown> = Promise.resolve();

/**
 * Carry out one of the timelapse's actions on the page (opening it, closing it, a tour that closes it) once the ones
 * chosen before it are done: one at a time, in the order chosen, each asking the app only after the one before has
 * its answer, and deciding then (open or closed by then). Side by side, a slower earlier answer undid a later choice:
 * a late close cleared a timelapse opened after it, an earlier group's tour replaced the one picked last (CodeRabbit).
 * One chosen on an atlas no longer open is left out (resolves `skipped`): it was that atlas's, and the switch closed
 * its timelapse.
 */
export function inTimelapseOrder<T>(action: () => Promise<T> | T, skipped: T): Promise<T> {
	const same = sameAtlas();
	const run = last.then(() => (same() ? action() : skipped));
	last = run.catch(() => undefined);
	return run;
}

/** Forget what waits (tests: one left waiting on an answer that never comes would hold the next test's). */
export function resetTimelapseOrder(): void {
	last = Promise.resolve();
}
