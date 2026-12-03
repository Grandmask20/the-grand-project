import { ICON_STYLE_DEFAULT } from "@/domain/app/UiSettings";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useIconArt, useIconRooms } from "@/hooks/app/UseIconArt";
import { cn } from "@/utils/Cn";

/** An icon type's picture (the game's art when the app has it). A type whose ring reaches past the plain one is drawn
 * that much bigger over its place, which stays `size` (its art as big as any other's, its ring sticking out). */
export function IconPicture({ name, size = 22, className }: { name: string; size?: number; className?: string }) {
	const app = useAppClient();
	const art = useIconArt();
	const room = useIconRooms(ICON_STYLE_DEFAULT)[name] ?? 1; // (its picture is the game's art: iconUrl)
	return (
		<img
			src={app.iconUrl(name, Math.round(size * room * 2), art)}
			alt=""
			width={size}
			height={size}
			loading="lazy"
			className={cn("shrink-0", className)}
			style={room > 1 ? { transform: `scale(${room})` } : undefined}
		/>
	);
}
