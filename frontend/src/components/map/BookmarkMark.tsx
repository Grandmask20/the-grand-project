import { LookMark } from "@/components/bookmarks/LookPicker";
import type { ItemInfo } from "@/domain/map/ItemInfo";
import { useBookmarkMark } from "@/hooks/bookmarks/UseBookmarkMark";
import { bookmarkOf } from "@/logic/BookmarkOf";

/** The mark of the bookmark on a map, or of a bookmark itself (as its pin: its own look, else its group's, else the
 * page's), for the header's left end (user: where the abyss symbol shows); null when it has none. */
export function BookmarkMark({ info, size = 20 }: { info: ItemInfo; size?: number }) {
	const look = useBookmarkMark(bookmarkOf(info));
	return look && <LookMark {...look} size={size} />;
}
