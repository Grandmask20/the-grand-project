import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Bookmark, SavedRoute } from "@/domain/bookmarks/Bookmarks";
import { routeTitle, useRoutes } from "@/hooks/map/UseRoutes";
import { TIMELAPSE_OPEN, useAppStore, useEditsRefused } from "@/store/AppStore";

interface Props {
	x: number;
	y: number;
	bookmark: Bookmark & { route: SavedRoute };
	onClose: () => void;
}

/** A saved route's right-click menu in Bookmarks (user): track it now, or adjust it (on the map: a click adds a map,
 * a right-click takes one off). */
export function SavedRouteMenu({ x, y, bookmark: b, onClose }: Props) {
	const routes = useRoutes(); // (the map's paths load when the menu opens)
	const lightRoute = useAppStore((s) => s.lightRoute);
	const setMode = useAppStore((s) => s.setMode);
	const showError = useAppStore((s) => s.showError);
	// the timelapse open: no route tracked or adjusted (user: they'd conflict), left out as the map's menu leaves edits
	// out; with nothing left, the menu says why
	const viewOnly = useEditsRefused() !== null;
	const adjust = () => {
		lightRoute(b.id);
		setMode({ kind: "route-edit", id: b.id });
	};
	return (
		<DropdownMenu open onOpenChange={(open) => !open && onClose()}>
			<DropdownMenuTrigger asChild>
				<span className="pointer-events-none fixed size-px" style={{ left: x, top: y }} />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start">
				<DropdownMenuLabel>{routeTitle(b.name, b.route)}</DropdownMenuLabel>
				{viewOnly ? (
					<DropdownMenuItem disabled>{TIMELAPSE_OPEN}</DropdownMenuItem>
				) : (
					<>
						<DropdownMenuItem
							disabled={!routes.graph}
							onSelect={() => {
								if (!routes.trackSaved(b.route, b.id))
									showError("This route's maps aren't on this atlas any more.", true);
							}}
						>
							Start tracking now
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem onSelect={adjust}>Adjust route</DropdownMenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
