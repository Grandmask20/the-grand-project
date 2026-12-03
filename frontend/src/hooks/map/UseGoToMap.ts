import { useCallback } from "react";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { useAppStore } from "@/store/AppStore";

/** Go to a map: the camera there and the map selected (a map named in the selected box, or the right-click menu's Go to
 * map: one way, each had its own). With the maps not in yet, to where its details say once they came, if it is still
 * the one selected (it was selected and the camera stayed: CodeRabbit). */
export function useGoToMap(): (id: number) => void {
	const app = useAppClient();
	const graph = useRouteGraph();
	const flyTo = useAppStore((s) => s.flyTo);
	const selectLoaded = useAppStore((s) => s.selectLoaded);
	const showError = useAppStore((s) => s.showError);
	return useCallback(
		(id: number) => {
			const p = graph?.at(id);
			if (p) flyTo(p[0], p[1], 1);
			selectLoaded(app.getInfo("node", id))
				.then((mine) => {
					// (its own selection only: one made meanwhile, of the same map too, isn't this request's: CodeRabbit)
					const now = useAppStore.getState().selected;
					if (mine && !p && now?.kind === "node" && now.id === id) flyTo(now.x, now.y, 1);
				})
				.catch(showError);
		},
		[app, graph, flyTo, selectLoaded, showError],
	);
}
