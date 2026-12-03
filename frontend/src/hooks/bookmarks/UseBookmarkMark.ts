import { useMeta } from "@/hooks/app/UseMeta";
import { useBookmarks } from "@/hooks/bookmarks/UseBookmarks";
import { bookmarkLook, type Look } from "@/logic/BookmarkLook";

/** A bookmark's mark as the map draws its pin (bookmarkLook: its own look, else its group's, else the page's colour),
 * its group named; null without a bookmark, or before the page's colours are in. For the map's header (BookmarkMark)
 * and its hover tip: the group's look was left out there (self review). */
export function useBookmarkMark(
	b: (Look & { group: string }) | null | undefined,
): { colour: string; icon: string; plain: boolean } | null {
	const groups = useBookmarks(!!b).data?.groups;
	const page = useMeta().data?.colours.bookmark;
	if (!b || !page) return null;
	const look = bookmarkLook(b, groups?.find((g) => g.name === b.group) ?? {});
	return { ...look, colour: look.colour || page };
}
