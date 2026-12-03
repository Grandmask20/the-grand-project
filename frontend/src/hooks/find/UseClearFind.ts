import { useCallback } from "react";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { findLine, logOnPage } from "@/hooks/app/UsePageLog";
import { useAppStore } from "@/store/AppStore";

/** Clear Find (its search, a type opened, the rings on the map) and say so in the Log tab: the one way for the search
 * box's x and Esc, the results' own x, a type folded and the map's Esc (the results' x cleared without a line: app
 * check). A search cleared is said here; a type folded is said by the store's change lines (pageChanges). */
export function useClearFind(): () => void {
	const app = useAppClient();
	return useCallback(() => {
		const s = useAppStore.getState();
		if (s.findText.trim() || s.query.trim()) logOnPage(app, [findLine("")]);
		s.clearFind();
	}, [app]);
}
