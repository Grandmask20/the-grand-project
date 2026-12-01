import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppQueryKeys } from "@/api/AppQueryKeys";
import { sameAtlas } from "@/api/Http";
import { KEEP_ASKING } from "@/api/ReactQuery";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useAppState } from "@/hooks/app/UseAppState";
import { inTimelapseOrder } from "@/hooks/replay/TimelapseOrder";
import { useAppStore } from "@/store/AppStore";

/** A page loaded while the app has a timelapse open (reloaded, or crashed, with it open): it comes back, at its end as
 * when opened (user: a reload brings back what was on). Without it the app stayed in timelapse mode, refusing every
 * edit, with no timelapse on the page to close (app check). The app's own record says what is open: opening another
 * atlas closes it there, so one open is the open atlas's (a close dropped as stale can't leave one behind). Asked once
 * per page, first in the timelapse's order; not over one opened meanwhile. */
export function useTimelapseBack(): void {
	const app = useAppClient();
	const queryClient = useQueryClient();
	const loaded = !!useAppState().data;
	const asked = useRef(false);
	useEffect(() => {
		if (!loaded || asked.current) return;
		asked.current = true;
		void inTimelapseOrder(async () => {
			const same = sameAtlas();
			const { setReplay, showError } = useAppStore.getState();
			try {
				// through the query client, asked again as the state is: one failed read left the app in timelapse mode
				// with none on the page until the next reload (CodeRabbit). Read here, in the timelapse's order, not by
				// a query of its own: after whatever the page asked of the timelapse before it
				const plan = await queryClient.fetchQuery({
					queryKey: AppQueryKeys.replay,
					queryFn: () => app.getReplay(),
					staleTime: 0, // (the app's answer now, never a kept one)
					...KEEP_ASKING,
				});
				// still the atlas it was asked for: one opened meanwhile closed that timelapse (CodeRabbit)
				if (plan && same() && !useAppStore.getState().replay)
					setReplay({ plan, pos: plan.n_steps, playing: false, recording: false });
			} catch (e) {
				if (same()) showError(e);
			}
		}, undefined);
	}, [loaded, app, queryClient]);
}
