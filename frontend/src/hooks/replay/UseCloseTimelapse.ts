import { useCallback } from "react";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useAppStore } from "@/store/AppStore";

/** Close the timelapse: the page's (its panel ends a recording or an export with it) and the app's (the map shows
 * everything again). Its tab's button, its panel's, and a bookmark tour starting (useStartTour) close it alike. */
export function useCloseTimelapse(): () => Promise<void> {
	const app = useAppClient();
	const setReplay = useAppStore((s) => s.setReplay);
	const showError = useAppStore((s) => s.showError);
	return useCallback(async () => {
		setReplay(null);
		await app.closeReplay().catch(showError);
	}, [app, setReplay, showError]);
}
