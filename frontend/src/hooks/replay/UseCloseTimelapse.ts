import { useCallback } from "react";
import type { AppClient } from "@/api/AppClient";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { inTimelapseOrder } from "@/hooks/replay/TimelapseOrder";
import { useAppStore } from "@/store/AppStore";

/** Close the timelapse (its panel's button), after the timelapse's actions chosen before it (inTimelapseOrder).
 * Resolves as closeTimelapseNow; false too when chosen on an atlas no longer open (left out). */
export function useCloseTimelapse(): () => Promise<boolean> {
	const app = useAppClient();
	return useCallback(() => inTimelapseOrder(() => closeTimelapseNow(app), false), [app]);
}

/** The close itself, for an action already in the timelapse's order (its panel's button, its tab's, a bookmark tour
 * starting: useStartTour): the app's (the map shows everything again), then the page's (its panel ends a recording or
 * an export with it). Resolves true once closed. False when the app couldn't (the error shown): it stays open on both
 * sides, its button there to try again (the page closed first left the app refusing edits with no timelapse to close:
 * CodeRabbit). False too when another atlas came in meanwhile: the close belongs to its atlas, as every change (the app
 * refuses it, a late answer is stale: Http), and the switch closed that one; a timelapse open now is the new atlas's
 * (user). */
export async function closeTimelapseNow(app: AppClient): Promise<boolean> {
	const { setReplay, showError } = useAppStore.getState();
	try {
		await app.closeReplay();
	} catch (e) {
		showError(e);
		return false;
	}
	setReplay(null);
	return true;
}
