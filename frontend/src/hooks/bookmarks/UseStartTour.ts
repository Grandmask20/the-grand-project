import { useCallback } from "react";
import { useCloseTimelapse } from "@/hooks/replay/UseCloseTimelapse";
import { useAppStore } from "@/store/AppStore";

/** Start a group's bookmark tour; the timelapse, open, closes first (both take the camera and the map: user; the
 * timelapse opening ends a tour in turn, AppStore.setReplay). */
export function useStartTour(): (group: string) => void {
	const closeTimelapse = useCloseTimelapse();
	const startTour = useAppStore((s) => s.startTour);
	return useCallback(
		(group: string) => {
			if (useAppStore.getState().replay) void closeTimelapse();
			startTour(group);
		},
		[closeTimelapse, startTour],
	);
}
