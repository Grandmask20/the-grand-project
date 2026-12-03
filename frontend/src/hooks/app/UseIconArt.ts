import { useAppState } from "@/hooks/app/UseAppState";
import { useSettings } from "@/hooks/app/UseSettings";
import { iconRooms } from "@/logic/map/Sizes";

/** The icon pictures' art version (their URLs carry it: asked for again only when a picture can have changed). */
export function useIconArt(): string | undefined {
	return useAppState().data?.map?.sprite.art;
}

/** The types drawn bigger in an icon style (their rings reach past the plain one: iconRooms); the View tab's style
 * when none is given. */
export function useIconRooms(style?: string): Record<string, number> {
	const info = useAppState().data?.map ?? undefined;
	const settings = useSettings();
	return iconRooms(info, style ?? settings?.style.icon_style);
}
