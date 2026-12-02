import { useMemo } from "react";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useAppStore } from "@/store/AppStore";

/** A question asked before removing: its title, text and the yes button's word. */
export type RemoveAsk = { title: string; text: string; yes: string };

/**
 * The bookmark changes the map and the Bookmarks tab offer (the selected box, the right-click menu, box select's bar,
 * the tab's list), done one way (user's rule: one way for what features share; the tab had its own): asked first
 * where they remove, an error shown; the list, the map and the details follow by themselves (the app's "bookmarks"
 * event refreshes them: each place refreshed them by hand as well, self review).
 */
export function useBookmarkActions() {
	const app = useAppClient();
	const askConfirm = useAppStore((s) => s.askConfirm);
	const showError = useAppStore((s) => s.showError);
	return useMemo(
		() => ({
			/** Remove bookmarks (and empty groups: the tab's picks) after asking; `done` once they are gone. */
			remove: (ids: number[], ask: RemoveAsk, done?: () => void, emptyGroups: string[] = []) =>
				askConfirm({
					...ask,
					danger: true,
					onYes: () =>
						void Promise.all([
							ids.length ? app.deleteBookmarks(ids) : null,
							emptyGroups.length ? app.deleteGroups(emptyGroups) : null,
						])
							.then(() => done?.())
							.catch(showError),
				}),
			/** Hide a bookmark, or show it again. */
			toggle: (id: number) => void app.toggleBookmark(id).catch(showError),
		}),
		[app, askConfirm, showError],
	);
}
