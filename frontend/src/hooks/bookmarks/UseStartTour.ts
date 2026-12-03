import { useCallback } from "react";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { inTimelapseOrder } from "@/hooks/replay/TimelapseOrder";
import { closeTimelapseNow } from "@/hooks/replay/UseCloseTimelapse";
import { useAppStore } from "@/store/AppStore";

/** Start a group's bookmark tour; the timelapse, open, closes first (both take the camera and the map: user; the
 * timelapse opening ends a tour in turn, AppStore.setReplay). Not closed (the app's error shown), no tour. In the
 * timelapse's order (inTimelapseOrder): of two picked quickly, the one picked last is the tour; one picked while the
 * timelapse opens closes it once it is open (CodeRabbit). */
export function useStartTour(): (group: string) => Promise<void> {
	const app = useAppClient();
	const startTour = useAppStore((s) => s.startTour);
	return useCallback(
		(group: string) =>
			inTimelapseOrder(async () => {
				if (useAppStore.getState().replay && !(await closeTimelapseNow(app))) return;
				startTour(group);
			}, undefined),
		[app, startTour],
	);
}
